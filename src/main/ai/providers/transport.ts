/**
 * TypeEase AI - Shared transport helpers for provider HTTP calls (auth headers, URL safety).
 */
import type { ProviderDef } from "./registry";

/** Auth + constant headers for a provider's REST calls. The key is never logged. */
export function authHeaders(def: ProviderDef, apiKey: string): Record<string, string> {
  const headers: Record<string, string> = { ...(def.extraHeaders ?? {}) };
  switch (def.authStyle) {
    case "bearer":
      headers["authorization"] = `Bearer ${apiKey}`;
      break;
    case "x-api-key":
      headers["x-api-key"] = apiKey;
      break;
    case "x-goog-api-key":
      headers["x-goog-api-key"] = apiKey;
      break;
  }
  return headers;
}

/**
 * Validate a base URL: https only, except http://localhost / 127.0.0.1 when explicitly allowed (dev/custom).
 * Returns the normalized origin+path (no trailing slash) or throws.
 */
export function validateBaseURL(raw: string, allowLocalHttp: boolean): string {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new Error("Enter a valid URL, e.g. https://api.example.com/v1");
  }
  const isLocal = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "::1";
  if (url.protocol === "http:" && !(allowLocalHttp && isLocal)) {
    throw new Error("Use https:// for remote endpoints. Plain http is only allowed for localhost.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("The base URL must use https://");
  }
  return `${url.origin}${url.pathname}`.replace(/\/+$/, "");
}

export const MAX_CUSTOM_HEADERS = 8;

/** Header names that must never be set from (unencrypted) provider config. */
const RESERVED_HEADERS = new Set([
  "host",
  "content-length",
  "content-type",
  "connection",
  "transfer-encoding",
  "accept-encoding",
  "user-agent",
]);
/** Anything that smells like a credential belongs in the encrypted API-key field, not in plain config. */
const SECRET_LIKE = /auth|key|token|secret|cookie|session|passw|credential|signature/i;

/**
 * Parse a custom endpoint's extra headers ("Name: value", one per line). Only non-secret headers are allowed
 * because provider config is stored unencrypted (settings.json); credential-like names are refused with a
 * message pointing to the API-key field. Throws Error with a user-facing message; returns {} for blank input.
 */
export function parseCustomHeaders(text: string): Record<string, string> {
  const headers: Record<string, string> = {};
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length > MAX_CUSTOM_HEADERS) throw new Error(`Add at most ${MAX_CUSTOM_HEADERS} headers.`);
  for (const line of lines) {
    const colon = line.indexOf(":");
    if (colon <= 0) throw new Error(`"${line.slice(0, 40)}" is not in the form Name: value.`);
    const name = line.slice(0, colon).trim();
    const value = line.slice(colon + 1).trim();
    if (!/^[A-Za-z0-9-]{1,64}$/.test(name))
      throw new Error(`"${name.slice(0, 40)}" is not a valid header name.`);
    if (RESERVED_HEADERS.has(name.toLowerCase()))
      throw new Error(`The ${name} header is set by TypeEase AI.`);
    if (SECRET_LIKE.test(name)) {
      throw new Error(
        `${name} looks like a secret. Put API keys in the API key field (encrypted); headers are stored unencrypted.`,
      );
    }
    if (!value || value.length > 512 || !/^[\x20-\x7e]+$/.test(value)) {
      throw new Error(`The value of ${name} must be 1–512 printable characters.`);
    }
    headers[name] = value;
  }
  return headers;
}
