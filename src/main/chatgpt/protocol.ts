/**
 * TypeEase AI - Sign in with ChatGPT: the published protocol values and the authorization request.
 *
 * Written from OpenAI's public documentation (developers.openai.com/siwc, read on 24 December 2026) and the
 * discovery document at https://auth.openai.com/.well-known/openid-configuration. No code comes from OpenAI's DevKit,
 * which has a noncommercial licence.
 */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { ChatGptProblem } from "../../shared/chatgpt";

export interface AuthEndpoints {
  issuer: string;
  authorize: string;
  token: string;
  revoke: string;
  keys: string;
}

export const OPENAI_AUTH: Readonly<AuthEndpoints> = Object.freeze({
  issuer: "https://auth.openai.com",
  authorize: "https://auth.openai.com/api/accounts/authorize",
  token: "https://auth.openai.com/api/accounts/oauth/token",
  revoke: "https://auth.openai.com/api/accounts/oauth/revoke",
  keys: "https://auth.openai.com/.well-known/jwks.json",
});

/** The documented entry point for a first registration. It is not an ID that may be saved or exchanged. */
export const NEW_CLIENT = "dynamic_agent_client";
/** Shown by ChatGPT when the user approves the app. */
export const APP_NAME = "TypeEase AI";
export const RESOURCE = "https://api.openai.com/v1";
export const PLAN_SCOPE = "chatgpt.tokens.use.direct";
export const SCOPES = ["openid", "profile", "email", "offline_access", "resource.invoke", PLAN_SCOPE] as const;
export const CALLBACK_PATH = "/auth/callback";

/** Carries only a problem code. The message must stay free of anything a server or browser sent. */
export class ChatGptError extends Error {
  constructor(readonly problem: ChatGptProblem) {
    super(`ChatGPT sign-in: ${problem}`);
    this.name = "ChatGptError";
  }
}

const random = () => randomBytes(32).toString("base64url");

/** One-time values for one sign-in. They live in memory and are dropped with the attempt. */
export interface AttemptSecrets {
  state: string;
  nonce: string;
  verifier: string;
}

export const createAttemptSecrets = (): AttemptSecrets => ({ state: random(), nonce: random(), verifier: random() });

/** PKCE S256 (RFC 7636). */
export const codeChallenge = (verifier: string): string => createHash("sha256").update(verifier).digest("base64url");

export function sameSecret(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export interface AuthorizationRequest extends AttemptSecrets {
  redirectUri: string;
  hostId: string;
  /** Absent for a first registration. */
  clientId?: string;
  /** Preselects the account when signing in again. */
  email?: string;
  /** The user asked to allow plan usage after not allowing it before. */
  askConsent?: boolean;
}

export function authorizationUrl(request: AuthorizationRequest, endpoint: string = OPENAI_AUTH.authorize): string {
  const url = new URL(endpoint);
  const query: Record<string, string | undefined> = {
    client_id: request.clientId ?? NEW_CLIENT,
    agent_name_hint: request.clientId ? undefined : APP_NAME,
    ext_agent_host_id: request.hostId,
    login_hint: request.clientId ? request.email : undefined,
    response_type: "code",
    redirect_uri: request.redirectUri,
    scope: SCOPES.join(" "),
    resource: RESOURCE,
    state: request.state,
    nonce: request.nonce,
    code_challenge_method: "S256",
    code_challenge: codeChallenge(request.verifier),
    prompt: request.clientId && request.askConsent ? "consent" : undefined,
  };
  for (const [name, value] of Object.entries(query)) if (value !== undefined) url.searchParams.set(name, value);
  return url.toString();
}
