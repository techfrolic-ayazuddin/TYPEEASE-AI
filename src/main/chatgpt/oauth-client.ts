/**
 * TypeEase AI - The four requests of Sign in with ChatGPT: exchange, refresh, revoke and signing keys.
 *
 * No request is repeated here, none follows a redirect and none sends cookies. Errors carry a problem code only,
 * never a response text, because a response may quote what was sent.
 */
import { z } from "zod";
import { SigningKeysSchema, type SigningKeys } from "./id-token";
import { ChatGptError, OPENAI_AUTH, PLAN_SCOPE, RESOURCE, type AuthEndpoints } from "./protocol";

export type FetchFn = (url: string, init: RequestInit) => Promise<Response>;

const MAX_BODY = 256_000;
const Token = z.string().min(1).max(32_768).regex(/^[\x21-\x7e]+$/);
const TokenResponseSchema = z.object({
  access_token: Token,
  refresh_token: Token.optional(),
  id_token: Token.optional(),
  token_type: z.string().regex(/^bearer$/i),
  expires_in: z.number().int().positive().max(31_536_000),
  scope: z.string().max(4096).optional(),
});

export interface TokenResponse {
  accessToken: string;
  refreshToken?: string;
  idToken?: string;
  /** Lifetime in milliseconds, counted from the moment the request was sent. */
  lifetime: number;
  /** Undefined when OpenAI did not say. Never assumed to be what was asked for. */
  scopes?: string[];
}

/** The documented codes that mean "this refresh token will never work again". */
const ENDED = new Set([
  "invalid_grant",
  "invalid_refresh_token",
  "token_expired",
  "refresh_token_expired",
  "refresh_token_invalidated",
  "refresh_token_reused",
]);

/** `{"error":"code"}` (OAuth) or `{"error":{"code":"code"}}` (OpenAI API). */
function errorCode(body: unknown): string | undefined {
  const parsed = z
    .object({ error: z.union([z.string(), z.object({ code: z.string() }).transform((e) => e.code)]) })
    .safeParse(body);
  return parsed.success ? parsed.data.error : undefined;
}

export const allowsPlan = (scopes: readonly string[] | undefined): boolean => !!scopes?.includes(PLAN_SCOPE);

export class OAuthClient {
  constructor(
    private readonly fetchFn: FetchFn,
    readonly endpoints: Readonly<AuthEndpoints> = OPENAI_AUTH,
    private readonly timeout = 15_000,
  ) {}

  async exchangeCode(
    grant: { clientId: string; code: string; verifier: string; redirectUri: string },
    signal: AbortSignal,
  ): Promise<TokenResponse> {
    return this.token(
      {
        grant_type: "authorization_code",
        client_id: grant.clientId,
        code: grant.code,
        code_verifier: grant.verifier,
        redirect_uri: grant.redirectUri,
        resource: RESOURCE,
      },
      (code) => (code === "invalid_grant" ? "code-rejected" : undefined),
      signal,
    );
  }

  async refresh(clientId: string, refreshToken: string): Promise<TokenResponse> {
    return this.token(
      { grant_type: "refresh_token", client_id: clientId, refresh_token: refreshToken, resource: RESOURCE },
      (code) => (code && ENDED.has(code) ? "session-ended" : undefined),
    );
  }

  /** True only when OpenAI confirmed that the session is over. */
  async revoke(clientId: string, refreshToken: string): Promise<boolean> {
    const { status } = await this.post(this.endpoints.revoke, {
      token: refreshToken,
      token_type_hint: "refresh_token",
      client_id: clientId,
    });
    if (status >= 500 || status === 429) throw new ChatGptError("service-unavailable");
    return status === 200;
  }

  async signingKeys(signal?: AbortSignal): Promise<SigningKeys> {
    const { status, body } = await this.send(this.endpoints.keys, { method: "GET" }, signal);
    const parsed = SigningKeysSchema.safeParse(body);
    if (status !== 200 || !parsed.success) throw new ChatGptError("service-unavailable");
    return parsed.data;
  }

  private async token(
    form: Record<string, string>,
    explain: (code: string | undefined) => ChatGptError["problem"] | undefined,
    signal?: AbortSignal,
  ): Promise<TokenResponse> {
    const sent = Date.now();
    const { status, body } = await this.post(this.endpoints.token, form, signal);
    if (status !== 200) {
      const code = errorCode(body);
      const problem = explain(code);
      if (problem) throw new ChatGptError(problem);
      if (code === "invalid_client" || code === "unauthorized_client") throw new ChatGptError("client-rejected");
      throw new ChatGptError(status >= 500 || status === 429 ? "service-unavailable" : "invalid-response");
    }
    const parsed = TokenResponseSchema.safeParse(body);
    if (!parsed.success) throw new ChatGptError("invalid-response");
    const { access_token, refresh_token, id_token, expires_in, scope } = parsed.data;
    return {
      accessToken: access_token,
      refreshToken: refresh_token,
      idToken: id_token,
      // Time spent waiting for the answer has already used up some of the lifetime.
      lifetime: Math.max(0, expires_in * 1000 - (Date.now() - sent)),
      scopes: scope?.split(" ").filter(Boolean),
    };
  }

  private post(url: string, form: Record<string, string>, signal?: AbortSignal) {
    return this.send(
      url,
      {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", accept: "application/json" },
        body: new URLSearchParams(form).toString(),
      },
      signal,
    );
  }

  private async send(
    url: string,
    init: RequestInit,
    signal?: AbortSignal,
  ): Promise<{ status: number; body: unknown }> {
    signal?.throwIfAborted();
    const limit = new AbortController();
    const timer = setTimeout(() => limit.abort(), this.timeout);
    const forward = () => limit.abort();
    signal?.addEventListener("abort", forward, { once: true });
    try {
      const response = await this.fetchFn(url, {
        ...init,
        redirect: "error",
        credentials: "omit",
        cache: "no-store",
        signal: limit.signal,
      });
      const text = await response.text();
      if (text.length > MAX_BODY) throw new ChatGptError("invalid-response");
      let body: unknown;
      try {
        body = JSON.parse(text);
      } catch {
        // An empty or non-JSON body is judged by its status.
      }
      return { status: response.status, body };
    } catch (error) {
      signal?.throwIfAborted();
      throw error instanceof ChatGptError ? error : new ChatGptError("network");
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", forward);
    }
  }
}
