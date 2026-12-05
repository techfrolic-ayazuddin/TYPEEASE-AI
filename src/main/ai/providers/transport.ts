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
