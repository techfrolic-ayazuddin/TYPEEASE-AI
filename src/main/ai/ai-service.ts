import { TRANSLITERATION, TransliterationDirectionSchema } from "../../shared/ai/transliteration";
import { isContentAction, validContentSubtype } from "../../shared/ai/content-actions";
import { writingCap, fitsVoiceBudget } from "../voice/smart-format";
import { MAX_CHARS } from "../../shared/popup/types";
/**
 * TypeEase AI - AIService: the single AIProvider the popup uses.
 *
 * Wraps the configured provider (OpenAI, or the mock in tests/dev) with:
 *   - LRU cache (100 entries, 30 min; key = prompt version + provider + model + mode + target + text)
 *   - 20 s timeout per attempt, cancellation through the caller's AbortSignal
 *   - at most ONE automatic retry, with backoff, for temporary server/network failures
 *   - the script guard: one retry with stronger language instructions, then a warning
 *   - auth block: after a 401, no further requests until the key is changed, tested successfully, or the user
 *     explicitly retries (one request, after a growing cooldown)
 *   - privacy-safe logging: lengths, mode, languages, model, latency, tokens, error category. Never text.
 */
import { LANGUAGE_WARNING } from "../../shared/ai/errors";
import { resolveOutputLanguage } from "../../shared/ai/types";
import { checkScript } from "../language/script-guard";
import { cacheKey, LruCache, type CachedResult } from "./cache";
import { PROMPT_VERSION } from "./config/models";
import { AIError, isCancellation, mapError, RequestTimeoutError } from "./errors";
import {
  GenerationCancelledError,
  type AIProvider,
  type Alternative,
  type GenerateEvent,
  type GenerateRequest,
} from "./types";

export const REQUEST_TIMEOUT_MS = 20_000;
/** "More variations" returns several results in one (non-streamed) answer, so it gets a longer budget. */
export const ALTERNATIVES_TIMEOUT_MS = 30_000;
export const RETRY_BACKOFF_MS = 700;
export const MAX_TRANSIENT_RETRIES = 1;
/** Wait before an explicit retry may send a rejected key again. Doubles on every further rejection. */
export const AUTH_RETRY_MS = 5_000;
const AUTH_RETRY_MAX_MS = 5 * 60_000;

type LogMeta = Record<string, string | number | boolean | null>;
export interface AILogger {
  info(message: string, meta?: LogMeta): void;
  warn(message: string, meta?: LogMeta): void;
}

export interface AIServiceOptions {
  /** The provider to use right now (it can change when settings change). */
  provider: () => AIProvider;
  /**
   * The id of the active provider (e.g. "openrouter", "openai"), used to scope the auth block, the cache
   * key and diagnostics. Several providers share one adapter (OpenAICompatibleProvider.id is a constant),
   * so the adapter's own id is not enough to tell them apart. Defaults to the adapter id when omitted.
   */
  activeProviderId?: () => string;
  /** The model identifier for cache keys and logs ("mock" for the mock provider). */
  modelId: () => string;
  logger: AILogger;
  online?: () => boolean;
  now?: () => number;
  timeoutMs?: number;
  backoffMs?: number;
  /** Offline language evaluation only. Desktop voice requests always use single-pass processing. */
  voicePolicy?: "single-pass" | "offline-reusable";
  cache?: LruCache<CachedResult>;
  /** A request failed with 401: Settings shows "Invalid API key". */
  onAuthFailed?: () => void;
  /** A request succeeded: the connection works. */
  onSuccess?: () => void;
  beginWritingCheck?: () => (success: boolean) => void;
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
  /** Providers that returned 401: blocked until the key changes or a request succeeds. `until` gates retries. */
  private readonly authBlocked = new Map<string, { until: number; wait: number }>();
  private readonly cache: LruCache<CachedResult>;

  constructor(private readonly options: AIServiceOptions) {
    this.cache = options.cache ?? new LruCache<CachedResult>();
  }

  get routeIdentity() {
    return this.options.provider().routeIdentity;
  }

  get id(): string {
    return this.options.provider().id;
  }

  get supportsVariations(): boolean {
    return this.options.provider().supportsVariations;
  }

  /** True when the given provider (or any, if none given) is auth-blocked. */
  isAuthBlocked(providerId?: string): boolean {
    return providerId ? this.authBlocked.has(providerId) : this.authBlocked.size > 0;
  }

  /**
   * Lift the auth block. With a provider id, only that provider is unblocked (a 401 on one provider must
   * never keep another one blocked). With no id, every provider is unblocked.
   */
  clearAuthBlock(providerId?: string): void {
    if (providerId) this.authBlocked.delete(providerId);
    else this.authBlocked.clear();
  }

  /** Refuse while blocked, unless this is an explicit retry whose cooldown has passed. */
  private assertNotBlocked(id: string, reconnect: boolean | undefined, now: number): void {
    const block = this.authBlocked.get(id);
    if (!block || (reconnect && now >= block.until)) return;
    throw new AIError("auth", "API key invalid (blocked)", { retryAfterMs: Math.max(0, block.until - now) || null });
  }

  /** Record a 401 and return the error to show, with the time until an explicit retry is allowed. */
  private rejected(id: string, error: AIError, now: number): AIError {
    const wait = Math.min((this.authBlocked.get(id)?.wait ?? AUTH_RETRY_MS / 2) * 2, AUTH_RETRY_MAX_MS);
    this.authBlocked.set(id, { until: now + wait, wait });
    return new AIError("auth", error.message, { ...error.options, retryAfterMs: wait });
  }

  clearCache(): void {
    this.cache.clear();
  }

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    if (signal.aborted) throw new GenerationCancelledError();
    if (!request.text.trim() || (request.voiceTransform ? !fitsVoiceBudget(request.text, request.outputLanguage, writingCap(this.id)) : request.text.length > MAX_CHARS))
      throw new AIError(
        "bad-request",
        request.voiceTransform ? "Transcript exceeds the single-request writing limit." : "Selection must contain 1 to 4,000 characters. Select a shorter passage.",
      );
    if (
      isContentAction(request.mode) &&
      (!request.contentSubtype || !validContentSubtype(request.mode, request.contentSubtype))
    )
      throw new AIError("bad-request", "Invalid action subtype");
    if (
      request.mode === "transliterate" &&
      (!TransliterationDirectionSchema.safeParse(request.transliterationDirection).success ||
        request.variation !== null)
    )
      throw new AIError("bad-request", "Invalid transliteration direction or variation");
    const provider = this.options.provider();
    const report = this.options.beginWritingCheck?.();
    const activeId = this.options.activeProviderId?.() ?? provider.id;
    const now = this.options.now ?? Date.now;
    const started = now();
    const target =
      request.mode === "transliterate" && request.transliterationDirection
        ? TRANSLITERATION[request.transliterationDirection].language
        : resolveOutputLanguage(request.outputLanguage, request.inputLanguage);
    const meta: LogMeta = {
      // The active provider (e.g. "openrouter") plus the adapter that serves it (e.g. "openai-compatible").
      // Safe diagnostics only: no key, no authorization header, no selected or generated text.
      provider: activeId,
      adapter: provider.id,
      model: this.options.modelId(),
      mode: request.mode,
      variation: request.variation,
      tone: request.tone ?? null,
      inputLanguage: request.inputLanguage,
      languageConfident: request.languageConfident,
      target,
      length: request.text.length,
    };
    this.options.logger.info("AI request routing", {
      provider: activeId,
      adapter: provider.id,
      model: this.options.modelId(),
    });

    if (this.authBlocked.has(activeId) && provider.id !== "mock") {
      this.options.logger.info("AI request while the API key is rejected", { ...meta, explicit: !!request.reconnect });
      this.assertNotBlocked(activeId, request.reconnect, started);
    }

    const key = cacheKey({
      promptVersion: PROMPT_VERSION,
      provider: activeId,
      modelId: this.options.modelId(),
      mode: request.mode,
      variation: request.variation,
      tone: request.tone ?? null,
      outputLanguage: request.outputLanguage,
      text: request.text,
      contentSubtype: request.contentSubtype,
      transliterationDirection: request.transliterationDirection,
      customInstruction: request.customInstruction,
      writingStyle: request.writingStyle,
      voiceTransform: request.voiceTransform,
      spokenCommands: request.spokenCommands,
    });
    // Voice conversions are session-only. Each requires a deliberate request.
    const singlePass = provider.singlePass || (!!request.voiceTransform && this.options.voicePolicy !== "offline-reusable");
    const hit = singlePass ? undefined : this.cache.get(key);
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
        let mapped = mapError(error, { online: this.options.online?.() ?? true });
        if (!singlePass && mapped.transient && transientRetries < MAX_TRANSIENT_RETRIES) {
          transientRetries++;
          this.options.logger.warn("AI request retrying", { ...meta, error: mapped.kind, attempt: attempts });
          if (streamed) yield { type: "restart", reason: "transient" };
          await sleep((this.options.backoffMs ?? RETRY_BACKOFF_MS) * 2 ** (transientRetries - 1), signal);
          continue;
        }
        if (mapped.kind === "auth") {
          mapped = this.rejected(activeId, mapped, now());
          report?.(false);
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
        voiceOutput: !!request.voiceTransform,
        transliterationDirection:
          request.mode === "transliterate" ? request.transliterationDirection : undefined,
        protectedTerms: request.writingStyle?.enabled ? request.writingStyle.dictionary : [],
        input: request.text,
        inputLanguage: request.inputLanguage,
        inputScript: request.inputScript,
        target,
        explicitTarget: request.outputLanguage !== "same",
        output: result.text,
      });
      if (!singlePass && !guard.ok && !strict) {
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
      if (!singlePass && !warning) {
        this.cache.set(key, {
          text: result.text,
          language: result.language ?? request.inputLanguage,
          script: result.script ?? request.inputScript,
        });
      }
      this.authBlocked.delete(activeId); // A successful request lifts any stale block for this provider.
      report?.(true);
      this.options.onSuccess?.();
      this.options.logger.info("AI request", {
        ...meta,
        cache: "miss",
        result: warning ? "language-warning" : "ok",
        ...(request.voiceTransform && process.env.TYPEEASE_VOICE_DIAGNOSTICS === "1" && warning
          ? { guardReason: guard.reason, expectedScript: guard.expectedScript, outputScript: guard.outputScript }
          : {}),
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

  /** Whether the active provider can produce "More variations" in one request. */
  get supportsAlternatives(): boolean {
    return typeof this.options.provider().generateAlternatives === "function";
  }

  /**
   * Stage 8 "More variations": `count` alternatives from the ACTIVE provider in one request, with the same
   * safety net as generate(): per-provider auth block, timeout, cancellation, one retry for temporary
   * failures, and the script guard (one strict retry, then a per-alternative warning). Not cached here: the
   * popup keeps results in its per-session cache. Logs never contain text.
   */
  async generateAlternatives(
    request: GenerateRequest,
    count: number,
    signal: AbortSignal,
  ): Promise<Alternative[]> {
    if (signal.aborted) throw new GenerationCancelledError();
    if (request.mode === "transliterate")
      throw new AIError("bad-request", "Transliteration does not support rewrite variations");
    const provider = this.options.provider();
    const report = this.options.beginWritingCheck?.();
    const activeId = this.options.activeProviderId?.() ?? provider.id;
    const now = this.options.now ?? Date.now;
    const started = now();
    const target = resolveOutputLanguage(request.outputLanguage, request.inputLanguage);
    const meta: LogMeta = {
      provider: activeId,
      adapter: provider.id,
      model: this.options.modelId(),
      mode: request.mode,
      variation: request.variation,
      tone: request.tone ?? null,
      target,
      length: request.text.length,
      count,
    };
    const generateAlternatives = provider.generateAlternatives?.bind(provider);
    if (!generateAlternatives) throw new AIError("bad-request", "This provider cannot generate alternatives");
    if (this.authBlocked.has(activeId) && provider.id !== "mock") {
      this.options.logger.info("AI alternatives while the API key is rejected", { ...meta, explicit: !!request.reconnect });
      this.assertNotBlocked(activeId, request.reconnect, started);
    }

    let strict = false;
    let transientRetries = 0;
    for (let attempts = 1; ; attempts++) {
      let alternatives: Alternative[];
      try {
        alternatives = await this.withTimeout(
          (inner) => generateAlternatives({ ...request, strictLanguage: strict }, count, inner),
          signal,
          this.options.timeoutMs ?? ALTERNATIVES_TIMEOUT_MS,
        );
      } catch (error) {
        if (signal.aborted || (isCancellation(error) && !(error instanceof RequestTimeoutError))) {
          throw new GenerationCancelledError();
        }
        let mapped = mapError(error, { online: this.options.online?.() ?? true });
        if (!provider.singlePass && mapped.transient && transientRetries < MAX_TRANSIENT_RETRIES) {
          transientRetries++;
          this.options.logger.warn("AI alternatives retrying", {
            ...meta,
            error: mapped.kind,
            attempt: attempts,
          });
          await sleep((this.options.backoffMs ?? RETRY_BACKOFF_MS) * 2 ** (transientRetries - 1), signal);
          continue;
        }
        if (mapped.kind === "auth") {
          mapped = this.rejected(activeId, mapped, now());
          report?.(false);
          this.options.onAuthFailed?.();
        }
        this.options.logger.warn("AI alternatives failed", {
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

      const guards = alternatives.map((alternative) =>
        checkScript({
          transliterationDirection:
            request.mode === "transliterate" ? request.transliterationDirection : undefined,
          protectedTerms: request.writingStyle?.enabled ? request.writingStyle.dictionary : [],
          input: request.text,
          inputLanguage: request.inputLanguage,
          inputScript: request.inputScript,
          target,
          explicitTarget: request.outputLanguage !== "same",
          output: alternative.text,
        }),
      );
      if (!provider.singlePass && guards.some((guard) => !guard.ok) && !strict) {
        strict = true;
        this.options.logger.warn(
          "Script guard: retrying alternatives with stronger language instructions",
          meta,
        );
        continue;
      }

      this.authBlocked.delete(activeId);
      report?.(true);
      this.options.onSuccess?.();
      const warned = guards.filter((guard) => !guard.ok).length;
      this.options.logger.info("AI alternatives", {
        ...meta,
        result: warned ? "language-warning" : "ok",
        attempts,
        latencyMs: now() - started,
        outputLengths: alternatives.map((alternative) => alternative.text.length).join(","),
      });
      return alternatives.map((alternative, index) => ({
        ...alternative,
        warning: guards[index].ok ? null : LANGUAGE_WARNING,
      }));
    }
  }

  /** Run `task` with a timeout, linked to the caller's signal (timeouts surface as RequestTimeoutError). */
  private async withTimeout<T>(
    task: (signal: AbortSignal) => Promise<T>,
    outer: AbortSignal,
    timeoutMs: number,
  ): Promise<T> {
    const controller = new AbortController();
    const onAbort = () => controller.abort();
    outer.addEventListener("abort", onAbort, { once: true });
    if (outer.aborted) controller.abort();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, timeoutMs);
    try {
      const result = await task(controller.signal);
      if (timedOut) throw new RequestTimeoutError();
      return result;
    } catch (error) {
      if (timedOut && !outer.aborted) throw new RequestTimeoutError();
      throw error;
    } finally {
      clearTimeout(timer);
      outer.removeEventListener("abort", onAbort);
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
