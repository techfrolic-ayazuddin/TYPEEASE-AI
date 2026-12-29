/**
 * A local stand-in for OpenAI's sign-in service, written from the public documentation.
 *
 * It is stricter than a mock: every request must look exactly as documented, codes work once, refresh tokens rotate
 * and a reused one ends the session. It listens on 127.0.0.1 only. Passing against it proves that TypeEase AI follows
 * the documentation. It does not prove that OpenAI's real service answers the same way.
 */
import { createCipheriv, createDecipheriv, createHash, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { createServer, request, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { ChatGptAccount, type AccountOptions } from "../../src/main/chatgpt/account";
import { CredentialVault, type VaultFile, type VaultPersistence } from "../../src/main/chatgpt/credential-vault";
import { OAuthClient, type FetchFn } from "../../src/main/chatgpt/oauth-client";
import type { AuthEndpoints } from "../../src/main/chatgpt/protocol";
import type { SecretCrypto } from "../../src/main/storage/secret-store";
import type { ChatGptState } from "../../src/shared/chatgpt";

export const ALL_SCOPES = "chatgpt.tokens.use.direct email offline_access openid profile resource.invoke";
export const IDENTITY_SCOPES = "email openid profile";
const HOST = /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const KEY_ID = "stand-in-key";
export const signingJwk = { ...publicKey.export({ format: "jwk" }), kid: KEY_ID, use: "sig", alg: "RS256" };

export function signToken(
  claims: Record<string, unknown>,
  header: Record<string, unknown> = {},
  key: KeyObject = privateKey,
): string {
  const part = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
  const body = `${part({ alg: "RS256", kid: KEY_ID, typ: "JWT", ...header })}.${part(claims)}`;
  return `${body}.${sign("RSA-SHA256", Buffer.from(body), key).toString("base64url")}`;
}

/** What the person does in the browser. */
export interface Choice {
  deny?: boolean;
  scopes?: string;
  subject?: string;
  email?: string;
  /** Changes the callback address before the browser opens it. */
  callback?: (url: URL) => void;
}

interface Grant {
  clientId: string;
  challenge: string;
  redirectUri: string;
  nonce: string;
  scopes: string;
  subject: string;
  email: string;
}

export interface SeenRequest {
  path: string;
  form: Record<string, string>;
}

export class ChatGptStandIn {
  /** Requests to the service, in order. Browser visits are in `visits`. */
  readonly requests: SeenRequest[] = [];
  readonly visits: URL[] = [];
  /** Every secret ever handed out, for leak checks. */
  readonly secrets: string[] = [];
  readonly revoked: string[] = [];
  /** Replaces the next answers of one path. */
  readonly answers: Record<string, Array<{ status: number; body?: unknown } | "drop">> = {};
  /** Holds the answers of one path until resolved. */
  hold: Partial<Record<string, Promise<void>>> = {};
  /** Changes a token answer before it is sent. */
  shape: (body: Record<string, unknown>) => Record<string, unknown> = (body) => body;
  /** Changes the ID token claims before signing. */
  claims: (claims: Record<string, unknown>) => Record<string, unknown> = (claims) => claims;
  signingKey: KeyObject = privateKey;
  lifetime = 3600;

  private readonly codes = new Map<string, Grant>();
  private readonly refreshTokens = new Map<string, Grant>();
  private readonly clients = new Map<string, { host: string }>();
  private server!: Server;
  endpoints!: AuthEndpoints;

  async start(): Promise<this> {
    this.server = createServer((request, response) => {
      let text = "";
      request.on("data", (chunk) => (text += chunk));
      request.on("end", () => void this.serve(request.url ?? "", request, text, response));
    });
    await new Promise<void>((resolve) => this.server.listen(0, "127.0.0.1", resolve));
    const origin = `http://127.0.0.1:${(this.server.address() as AddressInfo).port}`;
    this.endpoints = {
      issuer: "https://auth.openai.com",
      authorize: `${origin}/authorize`,
      token: `${origin}/token`,
      revoke: `${origin}/revoke`,
      keys: `${origin}/keys`,
    };
    return this;
  }

  stop(): Promise<void> {
    this.server.closeAllConnections();
    return new Promise((resolve) => this.server.close(() => resolve()));
  }

  paths(): string[] {
    return this.requests.map((request) => request.path);
  }

  /** The approval page. Returns the address the browser is sent to. Throws when the request is not as documented. */
  approve(address: string, choice: Choice = {}): string {
    const url = new URL(address);
    this.visits.push(url);
    const query = url.searchParams;
    const get = (name: string) => {
      const values = query.getAll(name);
      if (values.length !== 1) throw new Error(`authorize: ${name} must appear once`);
      return values[0];
    };
    const redirect = new URL(get("redirect_uri"));
    if (redirect.protocol !== "http:" || redirect.hostname !== "127.0.0.1" || redirect.pathname !== "/auth/callback")
      throw new Error("authorize: redirect_uri");
    if (get("response_type") !== "code" || get("code_challenge_method") !== "S256") throw new Error("authorize: flow");
    if (get("resource") !== "https://api.openai.com/v1") throw new Error("authorize: resource");
    if (get("scope").split(" ").sort().join(" ") !== ALL_SCOPES) throw new Error("authorize: scope");
    if (!/^[\w-]{43}$/.test(get("code_challenge"))) throw new Error("authorize: code_challenge");
    const host = get("ext_agent_host_id");
    if (!HOST.test(host)) throw new Error("authorize: host");
    const requested = get("client_id");
    const isNew = requested === "dynamic_agent_client";
    if (isNew !== query.has("agent_name_hint")) throw new Error("authorize: agent_name_hint");
    if (!isNew && this.clients.get(requested)?.host !== host) throw new Error("authorize: unknown client for this host");

    const back = new URL(redirect);
    back.searchParams.set("state", get("state"));
    if (choice.deny) back.searchParams.set("error", "access_denied");
    else {
      const clientId = isNew ? `oaiapp_${randomBytes(8).toString("hex")}` : requested;
      if (isNew) this.clients.set(clientId, { host });
      const code = this.secret("code");
      this.codes.set(code, {
        clientId,
        challenge: get("code_challenge"),
        redirectUri: redirect.toString(),
        nonce: get("nonce"),
        scopes: choice.scopes ?? ALL_SCOPES,
        subject: choice.subject ?? "user-1",
        email: choice.email ?? "person@example.com",
      });
      back.searchParams.set("code", code);
      if (isNew) back.searchParams.set("client_id", clientId);
    }
    this.secrets.push(get("state"), get("nonce"));
    choice.callback?.(back);
    return back.toString();
  }

  /** End every session, as "Disconnect" in ChatGPT Settings does. */
  disconnectEverywhere(): void {
    this.refreshTokens.clear();
  }

  private secret(kind: string): string {
    const value = `${kind}-${randomBytes(24).toString("hex")}`;
    this.secrets.push(value);
    return value;
  }

  private async serve(
    path: string,
    request: { method?: string; headers: Record<string, string | string[] | undefined> },
    text: string,
    response: ServerResponse,
  ): Promise<void> {
    const form = Object.fromEntries(new URLSearchParams(text));
    this.requests.push({ path, form });
    await this.hold[path];
    const send = (status: number, body?: unknown) => {
      response.writeHead(status, { "content-type": "application/json" });
      response.end(body === undefined ? "" : JSON.stringify(body));
    };
    const planned = this.answers[path]?.shift();
    if (planned === "drop") return void response.destroy();
    if (planned) return send(planned.status, planned.body);
    if (request.headers.cookie || request.headers.authorization || form.client_secret) return send(400, { error: "extra" });
    if (path === "/keys" && request.method === "GET") return send(200, { keys: [signingJwk] });
    if (request.method !== "POST" || request.headers["content-type"] !== "application/x-www-form-urlencoded")
      return send(400, { error: "invalid_request" });
    if (path === "/revoke") {
      if (form.token_type_hint !== "refresh_token" || !this.clients.has(form.client_id))
        return send(400, { error: "invalid_request" });
      this.refreshTokens.delete(form.token);
      this.revoked.push(form.token);
      return send(200);
    }
    if (path !== "/token" || form.resource !== "https://api.openai.com/v1") return send(400, { error: "invalid_request" });
    if (form.grant_type === "authorization_code") {
      const grant = this.codes.get(form.code);
      this.codes.delete(form.code);
      const challenge = createHash("sha256").update(form.code_verifier ?? "").digest("base64url");
      if (
        !grant ||
        grant.clientId !== form.client_id ||
        grant.redirectUri !== form.redirect_uri ||
        grant.challenge !== challenge
      )
        return send(400, { error: "invalid_grant" });
      return send(200, this.shape(this.tokens(grant, true)));
    }
    if (form.grant_type === "refresh_token" && !("scope" in form)) {
      const grant = this.refreshTokens.get(form.refresh_token);
      if (!grant || grant.clientId !== form.client_id)
        return send(400, { error: { code: "refresh_token_reused", message: "detail that must stay private" } });
      this.refreshTokens.delete(form.refresh_token);
      return send(200, this.shape(this.tokens(grant, false)));
    }
    return send(400, { error: "invalid_request" });
  }

  private tokens(grant: Grant, first: boolean): Record<string, unknown> {
    const refresh = this.secret("refresh");
    this.refreshTokens.set(refresh, grant);
    const now = Math.floor(Date.now() / 1000);
    const idToken = signToken(
      this.claims({
        iss: "https://auth.openai.com",
        aud: grant.clientId,
        sub: grant.subject,
        iat: now,
        exp: now + 3600,
        nonce: grant.nonce,
        email: grant.email,
        email_verified: true,
        name: "Sample Person",
      }),
      {},
      this.signingKey,
    );
    if (first) this.secrets.push(idToken);
    return {
      access_token: this.secret("access"),
      refresh_token: refresh,
      ...(first ? { id_token: idToken } : {}),
      token_type: "Bearer",
      expires_in: this.lifetime,
      scope: grant.scopes,
    };
  }
}

/** Real encryption with a random key, so that a test can prove what the file does not contain. */
export function fakeWindowsCrypto(): SecretCrypto & { available: boolean; broken: boolean } {
  const key = randomBytes(32);
  return {
    available: true,
    broken: false,
    isEncryptionAvailable() {
      return this.available;
    },
    encryptString(plain) {
      if (this.broken) throw new Error(`cannot encrypt ${plain}`);
      const iv = randomBytes(12);
      const cipher = createCipheriv("aes-256-gcm", key, iv);
      const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), body]);
    },
    decryptString(data) {
      const decipher = createDecipheriv("aes-256-gcm", key, data.subarray(0, 12));
      decipher.setAuthTag(data.subarray(12, 28));
      return Buffer.concat([decipher.update(data.subarray(28)), decipher.final()]).toString("utf8");
    },
  };
}

/** The credential file. Survives a "restart" because it is plain text, like the real one. */
export class FakeFile implements VaultPersistence {
  text: string | null = null;
  writes = 0;
  full = false;
  /** Another program holds the file. */
  busy = false;
  read(): unknown {
    if (this.busy) throw new Error("EBUSY");
    try {
      return JSON.parse(this.text ?? "null");
    } catch {
      return null; // electron-store treats a file that is not JSON as empty.
    }
  }
  write(file: VaultFile | null): void {
    if (this.full) throw new Error("ENOSPC");
    this.writes++;
    this.text = file && JSON.stringify(file);
  }
}

export interface Bench {
  account: ChatGptAccount;
  vault: CredentialVault;
  file: FakeFile;
  crypto: ReturnType<typeof fakeWindowsCrypto>;
  states: ChatGptState[];
  logs: string[];
  opened: string[];
  /** The next browser visits. The last one repeats. */
  choices: Array<Choice | "never">;
  /** Status of the page the browser ended on. */
  pages: Array<Promise<{ status: number; text: string }>>;
  /** Same computer, same files, new process. */
  restart(): Bench;
}

export function createBench(
  standIn: ChatGptStandIn,
  options: Partial<AccountOptions> & { fetchFn?: FetchFn } = {},
  file = new FakeFile(),
  crypto = fakeWindowsCrypto(),
): Bench {
  const { fetchFn = (url, init) => fetch(url, init), ...overrides } = options;
  const vault = new CredentialVault(crypto, file);
  const bench: Bench = {
    vault,
    file,
    crypto,
    states: [],
    logs: [],
    opened: [],
    choices: [{}],
    pages: [],
    restart: () => createBench(standIn, options, file, crypto),
    account: new ChatGptAccount({
      vault,
      oauth: new OAuthClient(fetchFn, standIn.endpoints, 2_000),
      revokeDelays: [1, 1],
      log: (event, problem) => bench.logs.push(JSON.stringify({ event, problem })),
      openBrowser: async (url) => {
        bench.opened.push(url);
        const choice = bench.choices.length > 1 ? bench.choices.shift()! : bench.choices[0];
        if (choice === "never") return;
        bench.pages.push(visit(standIn.approve(url, choice)));
      },
      ...overrides,
    }),
  };
  bench.account.onState((state) => bench.states.push(state));
  return bench;
}

/** What a browser sends when it shows a page. fetch() cannot do this: it always calls itself a script request. */
const PAGE_VISIT = { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" };

/** Status 0: nobody answered. */
export function visit(
  url: string,
  { method = "GET", headers = {} }: { method?: string; headers?: Record<string, string> } = {},
): Promise<{ status: number; text: string }> {
  return new Promise((resolve) => {
    const call = request(url, { method, agent: false, headers: { ...PAGE_VISIT, ...headers } }, (response) => {
      let text = "";
      response.on("data", (chunk) => (text += chunk));
      response.on("end", () => resolve({ status: response.statusCode!, text }));
    });
    call.on("error", () => resolve({ status: 0, text: "" }));
    call.end();
  });
}
