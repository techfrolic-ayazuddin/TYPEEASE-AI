/**
 * TypeEase AI - Central error mapper: provider/network failures → AIError with a category.
 * The popup shows AI_ERROR_COPY[kind]; logs get the kind and status only (never text or keys).
 */
import {
  APIConnectionError,
  APIConnectionTimeoutError,
  APIError,
  APIUserAbortError,
  AuthenticationError,
  BadRequestError,
  NotFoundError,
  PermissionDeniedError,
  RateLimitError,
} from "openai";
import type { AIErrorKind } from "../../shared/ai/errors";
import { GenerationCancelledError } from "./types";

export class AIError extends Error {
  constructor(
    readonly kind: AIErrorKind,
    message: string,
    readonly options: { retryAfterMs?: number | null; status?: number | null; code?: string | null } = {},
  ) {
    super(message);
    this.name = "AIError";
  }

  /**
   * Temporary failures that may succeed on one automatic retry. A timeout is not one of them: the provider
   * accepted the request and may bill it, so sending it again is the user's decision.
   */
  get transient(): boolean {
    return this.kind === "server";
  }

  get retryAfterMs(): number | null {
    return this.options.retryAfterMs ?? null;
  }
}

/** Thrown by the AI service's own 20 s timer (distinct from a user cancel). */
export class RequestTimeoutError extends Error {
  constructor() {
    super("Request timed out");
    this.name = "RequestTimeoutError";
  }
}

const OFFLINE_CODES =
  /ENOTFOUND|EAI_AGAIN|ENETUNREACH|ENETDOWN|ERR_INTERNET_DISCONNECTED|ERR_NAME_NOT_RESOLVED|ERR_NETWORK_CHANGED|ERR_ADDRESS_UNREACHABLE/;

function causeText(error: unknown): string {
  const parts: string[] = [];
  let current: unknown = error;
  for (let depth = 0; current && depth < 4; depth++) {
    if (current instanceof Error) {
      parts.push(current.message, String((current as { code?: unknown }).code ?? ""));
      current = (current as { cause?: unknown }).cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.join(" ");
}

/** retry-after-ms / retry-after (seconds or HTTP date), capped at 5 minutes. */
export function retryAfterFromHeaders(headers: Headers | undefined | null, now = Date.now()): number | null {
  if (!headers) return null;
  const ms = Number(headers.get("retry-after-ms"));
  if (Number.isFinite(ms) && ms > 0) return Math.min(ms, 300_000);
  const value = headers.get("retry-after");
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.min(seconds * 1000, 300_000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, Math.min(date - now, 300_000)) : null;
}

/** 429 codes that mean "no money or budget left"; waiting does not help (OpenAI error guide, 2026-12). */
const QUOTA_CODES =
  /insufficient_quota|credit_balance_exhausted|spend_limit_(exceeded|reached)|usage_limit_exceeded|billing/;
/** Google has answered 400 for a bad key; everyone else uses 401. */
const INVALID_KEY = /api[_ ]key[_ ](not[_ ]valid|invalid|expired)|invalid_api_key/;

export function isCancellation(error: unknown): boolean {
  return error instanceof GenerationCancelledError || error instanceof APIUserAbortError;
}

/** Map anything thrown by a provider or the network to an AIError. Cancellations must be checked first. */
export function mapError(error: unknown, context: { online: boolean } = { online: true }): AIError {
  if (error instanceof AIError) return error;
  if (error instanceof RequestTimeoutError || error instanceof APIConnectionTimeoutError) {
    return new AIError("timeout", "Request timed out");
  }
  if (error instanceof APIConnectionError) {
    const offline = !context.online || OFFLINE_CODES.test(causeText(error));
    return offline
      ? new AIError("offline", "No internet connection")
      : new AIError("server", "Network error");
  }
  if (error instanceof APIError) {
    const status = error.status ?? null;
    const code = error.code ?? null;
    const meta = { status, code };
    if (error instanceof AuthenticationError) return new AIError("auth", "Invalid API key", meta);
    if (error instanceof RateLimitError) {
      if (QUOTA_CODES.test(`${code ?? ""} ${error.type ?? ""}`)) {
        return new AIError("quota", "Quota exhausted", meta);
      }
      return new AIError("rate-limit", "Rate limit reached", {
        ...meta,
        retryAfterMs: retryAfterFromHeaders(error.headers),
      });
    }
    // 403 is about permission, region or project. The key itself was accepted, so it must not lock writing.
    if (error instanceof PermissionDeniedError) return new AIError("permission", "Request refused", meta);
    if (error instanceof NotFoundError) {
      return new AIError("model-access", "Model not available for this key", meta);
    }
    if (status === 402) return new AIError("quota", "Insufficient credits", meta);
    if (error instanceof BadRequestError && INVALID_KEY.test(`${code ?? ""} ${error.message}`.toLowerCase()))
      return new AIError("auth", "Invalid API key", meta);
    if (error instanceof BadRequestError) return new AIError("bad-request", "Request rejected", meta);
    if (typeof status === "number" && status >= 500) return new AIError("server", "Server error", meta);
    return new AIError("unknown", "Unexpected API error", meta);
  }
  if (error instanceof TypeError && OFFLINE_CODES.test(causeText(error))) {
    return new AIError("offline", "No internet connection");
  }
  return new AIError("unknown", error instanceof Error ? error.name : "Unknown error");
}

/**
 * Map a raw HTTP status + response body to an AIError, for the fetch-based adapters (Gemini, Anthropic) and
 * generic model-list calls. The body text is only pattern-matched for quota/credit hints; it is not logged.
 */
export function aiErrorFromStatus(status: number, bodyText = "", online = true): AIError {
  if (!online) return new AIError("offline", "No internet connection");
  const lower = bodyText.toLowerCase();
  if (status === 401 || (status === 400 && INVALID_KEY.test(lower)))
    return new AIError("auth", "Invalid API key", { status });
  if (status === 403) return new AIError("permission", "Request refused", { status });
  if (status === 402) return new AIError("quota", "Insufficient credits", { status });
  if (status === 404) return new AIError("model-access", "Model not available", { status });
  if (status === 429) {
    if (/quota|insufficient|credit|exceeded your/.test(lower) || QUOTA_CODES.test(lower)) {
      return new AIError("quota", "Quota exhausted", { status });
    }
    return new AIError("rate-limit", "Rate limit reached", { status });
  }
  if (status === 400 || status === 422) return new AIError("bad-request", "Request rejected", { status });
  if (status >= 500) return new AIError("server", "Server error", { status });
  if (status >= 200 && status < 300)
    return new AIError("unknown", "Unexpected success treated as error", { status });
  return new AIError("unknown", `Unexpected status ${status}`, { status });
}
