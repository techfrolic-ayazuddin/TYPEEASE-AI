/**
 * TypeEase AI - AIService: the single AIProvider the popup uses.
 *
 * Wraps the configured provider (OpenAI, or the mock in tests/dev) with:
 *   - LRU cache (100 entries, 30 min; key = prompt version + provider + model + mode + target + text)
 *   - 20 s timeout per attempt, cancellation through the caller's AbortSignal
 *   - at most ONE automatic retry, with backoff, for temporary server/network failures
 *   - the script guard: one retry with stronger language instructions, then a warning
 *   - auth block: after a 401, no further requests until the key is changed or tested successfully
 *   - privacy-safe logging: lengths, mode, languages, model, latency, tokens, error category. Never text.
 */
import { LANGUAGE_WARNING } from "../../shared/ai/errors";
import { resolveOutputLanguage } from "../../shared/ai/types";
import { checkScript } from "../language/script-guard";
import { cacheKey, LruCache, type CachedResult } from "./cache";
import { PROMPT_VERSION } from "./config/models";
import { AIError, isCancellation, mapError, RequestTimeoutError } from "./errors";
import { GenerationCancelledError, type AIProvider, type GenerateEvent, type GenerateRequest } from "./types";

export const REQUEST_TIMEOUT_MS = 20_000;
export const RETRY_BACKOFF_MS = 700;
export const MAX_TRANSIENT_RETRIES = 1;

type LogMeta = Record<string, string | number | boolean | null>;
export interface AILogger {
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
}

export interface AIServiceOptions {
  /** The provider to use right now (it can change when settings change). */
  provider: () => AIProvider;
  /** The model identifier for cache keys and logs ("mock" for the mock provider). */
  modelId: () => string;
  logger: AILogger;
  online?: () => boolean;
  now?: () => number;
  timeoutMs?: number;
  backoffMs?: number;
  cache?: LruCache<CachedResult>;
  /** A request failed with 401: Settings shows "Invalid API key". */
  onAuthFailed?: () => void;
  /** A request succeeded: the connection works. */
  onSuccess?: () => void;
}

type DoneEvent = Extract<GenerateEvent, { type: "done" }>;

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new GenerationCancelledError());
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new GenerationCancelledError());
    };
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

export class AIService implements AIProvider {
  private authBlocked = false;
  private readonly cache: LruCache<CachedResult>;

  constructor(private readonly options: AIServiceOptions) {
    this.cache = options.cache ?? new LruCache<CachedResult>();
  }

  get id(): string {
    return this.options.provider().id;
  }

  get supportsVariations(): boolean {
    return this.options.provider().supportsVariations;
  }

  get isAuthBlocked(): boolean {
    return this.authBlocked;
  }

  /** The API key changed or a connection test succeeded: allow requests again. */
  clearAuthBlock(): void {
    this.authBlocked = false;
  }

  clearCache(): void {
    this.cache.clear();
  }

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    if (signal.aborted) throw new GenerationCancelledError();
    const provider = this.options.provider();
    const now = this.options.now ?? Date.now;
    const started = now();
    const target = resolveOutputLanguage(request.outputLanguage, request.inputLanguage);
    const meta: LogMeta = {
      provider: provider.id,
      model: this.options.modelId(),
      mode: request.mode,
      variation: request.variation,
      inputLanguage: request.inputLanguage,
      languageConfident: request.languageConfident,
      target,
      length: request.text.length,
    };

    if (this.authBlocked && provider.id !== "mock") {
      this.options.logger.warn("AI request blocked until the API key is fixed", meta);
      throw new AIError("auth", "API key invalid (blocked)");
    }

    const key = cacheKey({
      promptVersion: PROMPT_VERSION,
      provider: provider.id,
      modelId: this.options.modelId(),
      mode: request.mode,
      variation: request.variation,
      outputLanguage: request.outputLanguage,
      text: request.text,
    });
    const hit = this.cache.get(key);
    if (hit) {
      yield { type: "start", note: null };
      yield { type: "language", language: hit.language, script: hit.script };
      yield { type: "delta", text: hit.text };
      yield { type: "done", text: hit.text, language: hit.language, script: hit.script, warning: null };
      this.options.logger.info("AI request", {
        ...meta,
        cache: "hit",
        latencyMs: now() - started,
        result: "ok",
      });
      return;
    }

    let strict = false;
    let transientRetries = 0;
    let attempts = 0;
    let firstTokenMs: number | null = null;

    for (;;) {
      attempts++;
      let result: DoneEvent | null = null;
      let streamed = false;
      try {
        for await (const event of this.attempt(provider, { ...request, strictLanguage: strict }, signal)) {
          if (event.type === "start") {
            if (attempts === 1) yield event;
          } else if (event.type === "done") {
            result = event;
          } else {
            if (event.type === "delta") {
              streamed = true;
              firstTokenMs ??= now() - started;
            }
            yield event;
          }
        }
      } catch (error) {
        if (signal.aborted || (isCancellation(error) && !(error instanceof RequestTimeoutError))) {
          throw new GenerationCancelledError();
        }
        const mapped = mapError(error, { online: this.options.online?.() ?? true });
        if (mapped.transient && transientRetries < MAX_TRANSIENT_RETRIES) {
          transientRetries++;
          this.options.logger.warn("AI request retrying", { ...meta, error: mapped.kind, attempt: attempts });
          if (streamed) yield { type: "restart", reason: "transient" };
          await sleep((this.options.backoffMs ?? RETRY_BACKOFF_MS) * 2 ** (transientRetries - 1), signal);
          continue;
        }
        if (mapped.kind === "auth") {
          this.authBlocked = true;
          this.options.onAuthFailed?.();
        }
        this.options.logger.warn("AI request failed", {
          ...meta,
          result: "error",
          error: mapped.kind,
          status: mapped.options.status ?? null,
          code: mapped.options.code ?? null,
          attempts,
          latencyMs: now() - started,
        });
        throw mapped;
      }

      if (!result) throw new AIError("bad-response", "No result");

      const guard = checkScript({
        input: request.text,
        inputLanguage: request.inputLanguage,
        inputScript: request.inputScript,
        target,
        explicitTarget: request.outputLanguage !== "same",
        output: result.text,
      });
      if (!guard.ok && !strict) {
        strict = true;
        this.options.logger.warn("Script guard: retrying with stronger language instructions", {
          ...meta,
          reason: guard.reason,
          expectedScript: guard.expectedScript,
          outputScript: guard.outputScript,
        });
        yield { type: "restart", reason: "language" };
        continue;
      }

      const warning = guard.ok ? null : LANGUAGE_WARNING;
      if (!warning) {
        this.cache.set(key, {
          text: result.text,
          language: result.language ?? request.inputLanguage,
          script: result.script ?? request.inputScript,
        });
      }
      this.options.onSuccess?.();
      this.options.logger.info("AI request", {
        ...meta,
        cache: "miss",
        result: warning ? "language-warning" : "ok",
        modelLanguage: result.language ?? null,
        outputLength: result.text.length,
        attempts,
        firstTokenMs,
        latencyMs: now() - started,
        inputTokens: result.usage?.inputTokens ?? null,
        outputTokens: result.usage?.outputTokens ?? null,
      });
      yield { ...result, warning };
      return;
    }
  }

  /** One provider call with the 20 s timeout, linked to the caller's signal. */
  private async *attempt(
    provider: AIProvider,
    request: GenerateRequest,
    outer: AbortSignal,
  ): AsyncIterable<GenerateEvent> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    outer.addEventListener("abort", onAbort, { once: true });
    // Already cancelled before we subscribed: "abort" will not fire again.
    if (outer.aborted) controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.options.timeoutMs ?? REQUEST_TIMEOUT_MS);
    try {
      for await (const event of provider.generate(request, controller.signal)) {
        if (timedOut) throw new RequestTimeoutError();
        yield event;
      }
      if (timedOut) throw new RequestTimeoutError();
    } catch (error) {
      if (timedOut && !outer.aborted) throw new RequestTimeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
      outer.removeEventListener("abort", onAbort);
    }
  }
}
