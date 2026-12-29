import { generateKeyPairSync, createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { listenForCallback, readCallback } from "../../src/main/chatgpt/callback-listener";
import { verifyIdToken } from "../../src/main/chatgpt/id-token";
import {
  authorizationUrl,
  ChatGptError,
  codeChallenge,
  createAttemptSecrets,
  OPENAI_AUTH,
} from "../../src/main/chatgpt/protocol";
import { redactSecrets } from "../../src/main/utils/redact";
import { KEY_ID, signingJwk, signToken, visit } from "../support/chatgpt-standin";

const ISSUER = "https://auth.openai.com";
const STATE = "s".repeat(43);

describe("published protocol values", () => {
  it("uses the documented endpoints, all on OpenAI's own sign-in host", () => {
    expect(OPENAI_AUTH).toEqual({
      issuer: ISSUER,
      authorize: `${ISSUER}/api/accounts/authorize`,
      token: `${ISSUER}/api/accounts/oauth/token`,
      revoke: `${ISSUER}/api/accounts/oauth/revoke`,
      keys: `${ISSUER}/.well-known/jwks.json`,
    });
    expect(Object.isFrozen(OPENAI_AUTH)).toBe(true);
  });

  it("computes the PKCE challenge of RFC 7636, appendix B", () => {
    expect(codeChallenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")).toBe(
      "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
    );
  });

  it("creates new, long and unrelated values for every sign-in", () => {
    const values = Array.from({ length: 50 }, createAttemptSecrets).flatMap(({ state, nonce, verifier }) => [
      state,
      nonce,
      verifier,
    ]);
    expect(new Set(values).size).toBe(150);
    for (const value of values) expect(value).toMatch(/^[\w-]{43}$/);
  });

  const base = { ...createAttemptSecrets(), hostId: "urn:uuid:host", redirectUri: "http://127.0.0.1:5000/auth/callback" };
  const query = (url: string) => Object.fromEntries(new URL(url).searchParams);

  it("asks for a first registration exactly as documented", () => {
    const url = authorizationUrl({ ...base, email: "person@example.com", askConsent: true });
    expect(url.startsWith(`${OPENAI_AUTH.authorize}?`)).toBe(true);
    expect(query(url)).toEqual({
      client_id: "dynamic_agent_client",
      agent_name_hint: "TypeEase AI",
      ext_agent_host_id: "urn:uuid:host",
      response_type: "code",
      redirect_uri: "http://127.0.0.1:5000/auth/callback",
      scope: "openid profile email offline_access resource.invoke chatgpt.tokens.use.direct",
      resource: "https://api.openai.com/v1",
      state: base.state,
      nonce: base.nonce,
      code_challenge_method: "S256",
      code_challenge: codeChallenge(base.verifier),
    });
    expect(url).not.toContain(base.verifier);
    // Windows cuts longer addresses.
    expect(url.length).toBeLessThan(2000);
  });

  it("signs in again with the issued ID and asks for consent only when told to", () => {
    const again = query(authorizationUrl({ ...base, clientId: "oaiapp_1", email: "person@example.com" }));
    expect(again).toMatchObject({ client_id: "oaiapp_1", login_hint: "person@example.com" });
    expect(again).not.toHaveProperty("agent_name_hint");
    expect(again).not.toHaveProperty("prompt");
    expect(again).not.toHaveProperty("id_token_hint");
    expect(query(authorizationUrl({ ...base, clientId: "oaiapp_1", askConsent: true })).prompt).toBe("consent");
  });
});

describe("callback parameters", () => {
  const read = (query: string) => readCallback(new URLSearchParams(query), STATE, ISSUER);

  it("accepts a documented answer", () => {
    expect(read(`code=abc&state=${STATE}&client_id=oaiapp_1&scope=openid+email`)).toEqual({ code: "abc", clientId: "oaiapp_1" });
    expect(read(`code=abc&state=${STATE}&iss=${encodeURIComponent(ISSUER)}`)).toEqual({ code: "abc" });
    expect(read(`error=access_denied&state=${STATE}`)).toEqual({ error: "access_denied" });
  });

  it.each([
    ["no state", "code=abc"],
    ["wrong state", `code=abc&state=${"x".repeat(43)}`],
    ["shorter state", `code=abc&state=${STATE.slice(1)}`],
    ["an error without the state", "error=access_denied"],
    ["no code", `state=${STATE}`],
    ["empty code", `code=&state=${STATE}`],
    ["two codes", `code=abc&code=def&state=${STATE}`],
    ["two states", `code=abc&state=${STATE}&state=x`],
    ["code and error together", `code=abc&error=access_denied&state=${STATE}`],
    ["another issuer", `code=abc&state=${STATE}&iss=https%3A%2F%2Fexample.com`],
    ["the registration placeholder as issued ID", `code=abc&state=${STATE}&client_id=dynamic_agent_client`],
    ["control characters in the code", `code=a%0Ab&state=${STATE}`],
    ["an oversized code", `code=${"a".repeat(4097)}&state=${STATE}`],
  ])("refuses %s", (_name, query) => expect(read(query)).toBeUndefined());
});

describe("loopback listener", () => {
  const listen = async () => {
    const control = new AbortController();
    const listener = await listenForCallback(STATE, ISSUER, control.signal);
    return { control, listener, url: listener.redirectUri, good: `${listener.redirectUri}?code=abc&state=${STATE}` };
  };
  const raw = async (url: string, headers: Record<string, string>) => (await visit(url, { headers })).status;

  it("listens on 127.0.0.1 only, on a port chosen by Windows", async () => {
    const { listener, control, url } = await listen();
    expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d{4,5}\/auth\/callback$/);
    expect((await visit(url.replace("127.0.0.1", "[::1]"))).status).toBe(0);
    control.abort(new Error("done"));
    await expect(listener.result).rejects.toThrow("done");
  });

  it("answers once, then closes and says nothing about the request in its page", async () => {
    const { listener, good, url } = await listen();
    const page = await visit(good);
    expect(page.status).toBe(200);
    expect(page.text).toContain("Go back to TypeEase AI");
    expect(page.text).not.toContain("abc");
    expect(page.text).not.toContain(STATE);
    expect(await listener.result).toEqual({ code: "abc" });
    expect((await visit(good)).status).toBe(0);
    expect((await visit(url)).status).toBe(0);
  });

  it("ignores everything that is not the browser's answer and keeps waiting", async () => {
    const { listener, url, good } = await listen();
    const origin = new URL(url).origin;
    expect((await visit(`${origin}/callback?code=abc&state=${STATE}`)).status).toBe(404);
    expect((await visit(`${origin}/auth/callback/?code=abc&state=${STATE}`)).status).toBe(404);
    expect((await visit(`${origin}/`)).status).toBe(404);
    expect((await visit(good, { method: "POST" })).status).toBe(405);
    expect((await visit(`${url}?code=abc&state=wrong`)).status).toBe(400);
    expect(await raw(good, { host: "attacker.example" })).toBe(400);
    expect(await raw(good, { host: new URL(url).host.replace("127.0.0.1", "localhost") })).toBe(400);
    expect(await raw(good, { "sec-fetch-mode": "no-cors", "sec-fetch-dest": "image" })).toBe(400);
    expect(await raw(good, { "sec-fetch-dest": "iframe" })).toBe(400);
    expect((await fetch(good)).status).toBe(400);
    expect((await visit(good)).status).toBe(200);
    expect(await listener.result).toEqual({ code: "abc" });
  });

  it("sends headers that keep the address out of caches, frames and referrers", async () => {
    const { url, control } = await listen();
    const response = await fetch(`${url}?state=wrong`);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
    expect(response.headers.get("content-security-policy")).toContain("default-src 'none'");
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    control.abort();
  });

  it("closes at once when the sign-in ends, and does not start for one that has already ended", async () => {
    const { control, listener, good } = await listen();
    control.abort(new ChatGptError("cancelled"));
    await expect(listener.result).rejects.toMatchObject({ problem: "cancelled" });
    expect((await visit(good)).status).toBe(0);
    await expect(listenForCallback(STATE, ISSUER, control.signal)).rejects.toMatchObject({ problem: "cancelled" });
  });
});

describe("ID token", () => {
  const now = Date.now();
  const seconds = Math.floor(now / 1000);
  const claims = {
    iss: ISSUER,
    aud: "oaiapp_1",
    sub: "user-1",
    iat: seconds,
    exp: seconds + 3600,
    nonce: "nonce-1",
    email: "person@example.com",
    email_verified: true,
    name: "Sample Person",
  };
  const check = (token: string, keys: Record<string, unknown>[] = [signingJwk]) =>
    verifyIdToken(token, { keys }, { issuer: ISSUER, clientId: "oaiapp_1", nonce: "nonce-1", now });
  const problem = (token: string, keys?: Record<string, unknown>[]) => {
    try {
      check(token, keys);
    } catch (error) {
      return (error as ChatGptError).problem;
    }
  };

  it("accepts a correctly signed token and returns only what is shown", () => {
    expect(check(signToken(claims))).toEqual({ subject: "user-1", email: "person@example.com", name: "Sample Person" });
    expect(check(signToken({ ...claims, aud: ["oaiapp_1"] })).subject).toBe("user-1");
  });

  it("does not show an address that OpenAI has not verified", () => {
    expect(check(signToken({ ...claims, email_verified: false })).email).toBeUndefined();
    expect(check(signToken({ ...claims, email_verified: undefined })).email).toBeUndefined();
  });

  it.each([
    ["another issuer", { iss: "https://example.com" }],
    ["another app", { aud: "oaiapp_2" }],
    ["several apps without a named one", { aud: ["oaiapp_1", "oaiapp_2"] }],
    ["another authorized app", { azp: "oaiapp_2" }],
    ["another sign-in", { nonce: "nonce-2" }],
    ["no nonce", { nonce: undefined }],
    ["no subject", { sub: undefined }],
    ["an empty subject", { sub: "" }],
    ["no expiry", { exp: undefined }],
  ])("refuses a token for %s", (_name, change) => {
    expect(problem(signToken({ ...claims, ...change }))).toBe("identity-failed");
  });

  it("refuses expired tokens and tokens from the future, and names the clock as a likely cause", () => {
    expect(problem(signToken({ ...claims, iat: seconds - 7200, exp: seconds - 3600 }))).toBe("clock-wrong");
    expect(problem(signToken({ ...claims, iat: seconds + 600 }))).toBe("clock-wrong");
    expect(problem(signToken({ ...claims, iat: seconds + 30 }))).toBeUndefined();
  });

  it("lets neither the token nor a damaged key set choose how it is checked", () => {
    const good = signToken(claims);
    const [header, body, signature] = good.split(".");
    const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
    expect(problem(`${encode({ alg: "none", kid: KEY_ID })}.${body}.`)).toBe("identity-failed");
    const hs = `${encode({ alg: "HS256", kid: KEY_ID })}.${body}`;
    const mac = createHmac("sha256", String(signingJwk.n)).update(hs).digest("base64url");
    expect(problem(`${hs}.${mac}`)).toBe("identity-failed");
    expect(problem(`${header}.${encode({ ...claims, sub: "user-2" })}.${signature}`)).toBe("identity-failed");
    expect(problem(signToken(claims, { kid: "other" }))).toBe("identity-failed");
    expect(problem(signToken(claims, { crit: ["b64"] }))).toBe("identity-failed");
    expect(problem(good, [])).toBe("identity-failed");
    expect(problem(good, [{ ...signingJwk, use: "enc" }])).toBe("identity-failed");
    expect(problem(good, [{ kid: KEY_ID, kty: "RSA", n: "x" }])).toBe("identity-failed");
    const stranger = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;
    expect(problem(signToken(claims, {}, stranger))).toBe("identity-failed");
    const weak = generateKeyPairSync("rsa", { modulusLength: 1024 });
    const weakKey = { ...weak.publicKey.export({ format: "jwk" }), kid: KEY_ID };
    expect(problem(signToken(claims, {}, weak.privateKey), [weakKey])).toBe("identity-failed");
    for (const text of ["", "a.b", "a.b.c", `${good}.x`, "💥.💥.💥"]) expect(problem(text)).toBe("identity-failed");
  });
});

describe("log redaction", () => {
  const token = "eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiJ1c2VyLTEifQ.c2lnbmF0dXJl";
  it.each([
    ["a JSON Web Token", `failed for ${token}`, token],
    ["an authorization header", "Authorization: Bearer abc.def-123", "abc.def-123"],
    ["a sign-in address", "open https://auth.openai.com/x?state=S3CRET&code_challenge=S3CRET&client_id=S3CRET", "S3CRET"],
    ["a callback address", "GET /auth/callback?code=S3CRET&state=S3CRET", "S3CRET"],
    ["a form body", "grant_type=refresh_token&refresh_token=S3CRET&client_id=S3CRET", "S3CRET"],
    ["a token answer", '{"access_token":"S3CRET","refresh_token": "S3CRET"}', "S3CRET"],
    ["a token answer inside another text", JSON.stringify({ error: '{"access_token":"S3CRET"}' }), "S3CRET"],
  ])("masks %s", (_name, text, secret) => {
    expect(redactSecrets(text)).not.toContain(secret);
    expect(redactSecrets(text)).toContain("[hidden]");
  });

  it("leaves ordinary log lines alone", () => {
    for (const line of [
      'IPC handler failed {"channel":"ai:test"}',
      'Database init failed {"error":"Error: ENOENT","code":"ENOENT"}',
      'Detection status {"status":"active","pauseMode":"none"}',
      "state=paused code=12",
    ])
      expect(redactSecrets(line)).toBe(line);
  });
});
