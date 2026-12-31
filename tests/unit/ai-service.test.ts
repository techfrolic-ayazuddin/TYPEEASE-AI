import { afterEach, describe, expect, it, vi } from "vitest";
import { InternalServerError } from "openai";
import { AIService, REQUEST_TIMEOUT_MS, type AILogger } from "../../src/main/ai/ai-service";
import { LruCache } from "../../src/main/ai/cache";
import { DEFAULT_WRITING_STYLE } from "../../src/shared/settings/writing-style";
import { AIError } from "../../src/main/ai/errors";
import { LANGUAGE_WARNING } from "../../src/shared/ai/errors";
import {
  GenerationCancelledError,
  type AIProvider,
  type GenerateEvent,
  type GenerateRequest,
} from "../../src/main/ai/types";
import {
  maskApiKey,
  SecretStore,
  SecretStoreError,
  type SecretCrypto,
  type StoredSecret,
} from "../../src/main/storage/secret-store";
import {
  applySettingsUpdate,
  DEFAULT_SETTINGS,
  SettingsUpdateSchema,
} from "../../src/shared/settings/settings";

const SECRET_TEXT = "Mujhe kal office aane me thoda late ho sakta hai.";
const RESULT = "Mujhe kal office aane mein thodi der ho sakti hai.";

const request = (extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text: SECRET_TEXT,
  mode: "improve",
  variation: null,
  inputLanguage: "hinglish",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
  ...extra,
});

type Step = { text: string } | { error: unknown } | { hang: true };

/** A provider that plays one scripted step per call. */
class ScriptedProvider implements AIProvider {
  readonly id = "openai";
  readonly supportsVariations = false;
  calls: GenerateRequest[] = [];
  constructor(private readonly steps: Step[]) {}

  async *generate(req: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const step = this.steps[Math.min(this.calls.length, this.steps.length - 1)];
    this.calls.push(req);
    yield { type: "start", note: null };
    if ("error" in step) throw step.error;
    if ("hang" in step) {
      if (signal.aborted) throw new GenerationCancelledError();
      await new Promise<void>((_, reject) =>
        signal.addEventListener("abort", () => reject(new GenerationCancelledError())),
      );
      return;
    }
    yield { type: "language", language: "hinglish", script: "latin" };
    for (const word of step.text.split(/(?<= )/)) {
      if (signal.aborted) throw new GenerationCancelledError();
      await Promise.resolve();
      yield { type: "delta", text: word };
    }
    yield {
      type: "done",
      text: step.text,
      language: "hinglish",
      script: "latin",
      usage: { inputTokens: 50, outputTokens: 20 },
    };
  }
}

class MemoryLogger implements AILogger {
  lines: string[] = [];
  info(message: string, meta?: object) {
    this.lines.push(`${message} ${JSON.stringify(meta ?? {})}`);
  }
  warn(message: string, meta?: object) {
    this.lines.push(`${message} ${JSON.stringify(meta ?? {})}`);
  }
}

function service(provider: AIProvider, extra: Partial<ConstructorParameters<typeof AIService>[0]> = {}) {
  const logger = new MemoryLogger();
  const svc = new AIService({
    provider: () => provider,
    modelId: () => "gpt-6-luna",
    logger,
    backoffMs: 1,
    ...extra,
  });
  return { svc, logger };
}

async function collect(iterable: AsyncIterable<GenerateEvent>): Promise<GenerateEvent[]> {
  const out: GenerateEvent[] = [];
  for await (const event of iterable) out.push(event);
  return out;
}

afterEach(() => {
  vi.useRealTimers();
});

it("records only a bounded voice rejection reason and script metadata in diagnostics", async () => {
  vi.stubEnv("TYPEEASE_VOICE_DIAGNOSTICS", "1");
  try {
    const provider = new ScriptedProvider([{ text: "The private meeting is at 11 AM." }]);
    const { svc, logger } = service(provider);
    await collect(svc.generate(request({
      voiceTransform: "original", text: "कल सुबह 10 बजे मीटिंग है।",
      inputLanguage: "hi", inputScript: "devanagari", outputLanguage: "en",
    }), new AbortController().signal));
    expect(provider.calls).toHaveLength(1);
    expect(logger.lines.join(" ")).toContain('"guardReason":"source-changed"');
    expect(logger.lines.join(" ")).not.toMatch(/मीटिंग|private meeting/);
  } finally {
    vi.unstubAllEnvs();
  }
});

it("isolates custom instruction and preference cache entries without logging their values", async () => {
  const provider = new ScriptedProvider([{ text: RESULT }]);
  const { svc, logger } = service(provider);
  const first = request({
    mode: "custom-instructions",
    customInstruction: "private instruction fixture",
    writingStyle: {
      ...DEFAULT_WRITING_STYLE,
      enabled: true,
      instructions: "private preference fixture",
      dictionary: ["private dictionary fixture"],
    },
  });
  await collect(svc.generate(first, new AbortController().signal));
  await collect(svc.generate(first, new AbortController().signal));
  expect(provider.calls).toHaveLength(1);
  await collect(
    svc.generate(
      { ...first, customInstruction: "different private instruction" },
      new AbortController().signal,
    ),
  );
  await collect(
    svc.generate(
      { ...first, writingStyle: { ...first.writingStyle!, tone: "friendly" } },
      new AbortController().signal,
    ),
  );
  expect(provider.calls).toHaveLength(3);
  const log = logger.lines.join("\n");
  for (const secret of [
    SECRET_TEXT,
    RESULT,
    first.customInstruction!,
    first.writingStyle!.instructions,
    ...first.writingStyle!.dictionary,
  ])
    expect(log).not.toContain(secret);
});

describe("AIService", () => {
  it("streams the provider result and caches it (same text + mode + language → cache hit)", async () => {
    const provider = new ScriptedProvider([{ text: RESULT }]);
    const { svc, logger } = service(provider);
    const first = await collect(svc.generate(request(), new AbortController().signal));
    expect(first.at(-1)).toMatchObject({ type: "done", text: RESULT, warning: null });
    const second = await collect(svc.generate(request(), new AbortController().signal));
    expect(second.at(-1)).toMatchObject({ type: "done", text: RESULT });
    expect(provider.calls).toHaveLength(1);
    expect(logger.lines.some((l) => l.includes('"cache":"hit"'))).toBe(true);
    // A different mode or target language is a different request.
    await collect(svc.generate(request({ mode: "professional" }), new AbortController().signal));
    await collect(svc.generate(request({ outputLanguage: "hinglish" }), new AbortController().signal));
    expect(provider.calls).toHaveLength(3);
  });

  it("does not cache failures", async () => {
    const provider = new ScriptedProvider([{ error: new AIError("quota", "x") }, { text: RESULT }]);
    const { svc } = service(provider);
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "quota",
    });
    const ok = await collect(svc.generate(request(), new AbortController().signal));
    expect(ok.at(-1)).toMatchObject({ type: "done", text: RESULT });
    expect(provider.calls).toHaveLength(2);
  });

  it("cancels: the caller's abort stops the request without an error state", async () => {
    const provider = new ScriptedProvider([{ hang: true }]);
    const { svc } = service(provider);
    const controller = new AbortController();
    const pending = collect(svc.generate(request(), controller.signal));
    await Promise.resolve();
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(GenerationCancelledError);
  });

  it("times out after 20 seconds", async () => {
    vi.useFakeTimers();
    const provider = new ScriptedProvider([{ hang: true }]);
    const { svc } = service(provider);
    const pending = collect(svc.generate(request(), new AbortController().signal));
    const assertion = expect(pending).rejects.toMatchObject({ kind: "timeout" });
    // B19: reported after 20 s, not 41. The provider may bill a request it accepted, so nothing is resent.
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS + 50);
    await assertion;
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS * 2);
    expect(provider.calls).toHaveLength(1);
  });

  it("retries a temporary server error exactly once", async () => {
    const serverError = new InternalServerError(503, {}, "down", new Headers());
    const once = new ScriptedProvider([{ error: serverError }, { text: RESULT }]);
    const ok = await collect(service(once).svc.generate(request(), new AbortController().signal));
    expect(ok.at(-1)).toMatchObject({ type: "done", text: RESULT });
    expect(once.calls).toHaveLength(2);

    const always = new ScriptedProvider([{ error: serverError }]);
    await expect(
      collect(service(always).svc.generate(request(), new AbortController().signal)),
    ).rejects.toMatchObject({ kind: "server" });
    expect(always.calls).toHaveLength(2);
  });

  it("never retries auth errors and blocks further requests until the key changes", async () => {
    const provider = new ScriptedProvider([{ error: new AIError("auth", "bad key") }, { text: RESULT }]);
    const onAuthFailed = vi.fn();
    const { svc } = service(provider, { onAuthFailed });
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    expect(onAuthFailed).toHaveBeenCalledOnce();
    await expect(
      collect(svc.generate(request({ mode: "friendly" }), new AbortController().signal)),
    ).rejects.toMatchObject({ kind: "auth" });
    expect(provider.calls).toHaveLength(1); // Blocked: no request sent.
    svc.clearAuthBlock();
    const ok = await collect(svc.generate(request(), new AbortController().signal));
    expect(ok.at(-1)).toMatchObject({ type: "done" });
  });

  it("scopes the auth block to the active provider: a 401 on one never blocks another", async () => {
    // Regression: a 401 under OpenAI must not make an OpenRouter request fail with a stale auth block.
    const provider = new ScriptedProvider([{ error: new AIError("auth", "bad key") }, { text: RESULT }]);
    let active = "openai";
    const { svc } = service(provider, { activeProviderId: () => active });

    // OpenAI fails auth and is blocked: a second OpenAI request is refused without hitting the provider.
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    expect(provider.calls).toHaveLength(1);
    expect(svc.isAuthBlocked("openai")).toBe(true);
    expect(svc.isAuthBlocked("openrouter")).toBe(false);

    // Switch the active provider to OpenRouter: it is NOT blocked, so the request is actually sent.
    active = "openrouter";
    const ok = await collect(svc.generate(request(), new AbortController().signal));
    expect(ok.at(-1)).toMatchObject({ type: "done", text: RESULT });
    expect(provider.calls).toHaveLength(2);
  });

  it("clearAuthBlock(providerId) lifts only that provider's block", async () => {
    // Always 401s, so both providers end up blocked.
    const provider = new ScriptedProvider([{ error: new AIError("auth", "bad key") }]);
    let active = "openrouter";
    const { svc } = service(provider, { activeProviderId: () => active });
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    active = "openai";
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    // Two providers blocked; clearing one leaves the other blocked.
    svc.clearAuthBlock("openrouter");
    expect(svc.isAuthBlocked("openrouter")).toBe(false);
    expect(svc.isAuthBlocked("openai")).toBe(true);
  });

  it("resumes requests for a provider once its auth block is cleared (e.g. key re-saved)", async () => {
    // First call 401s, second call succeeds (e.g. after the user re-saved a valid key and manually retried).
    const provider = new ScriptedProvider([{ error: new AIError("auth", "bad key") }, { text: RESULT }]);
    const { svc } = service(provider, { activeProviderId: () => "openrouter" });
    await expect(collect(svc.generate(request(), new AbortController().signal))).rejects.toMatchObject({
      kind: "auth",
    });
    svc.clearAuthBlock("openrouter"); // simulate the key-changed hook after a re-save
    const ok = await collect(svc.generate(request(), new AbortController().signal));
    expect(ok.at(-1)).toMatchObject({ type: "done" });
    expect(svc.isAuthBlocked("openrouter")).toBe(false);
  });

  it("script guard: one retry with stronger instructions, then success", async () => {
    const provider = new ScriptedProvider([{ text: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।" }, { text: RESULT }]);
    const { svc } = service(provider);
    const events = await collect(svc.generate(request(), new AbortController().signal));
    expect(events.some((e) => e.type === "restart")).toBe(true);
    expect(provider.calls[0].strictLanguage).toBe(false);
    expect(provider.calls[1].strictLanguage).toBe(true);
    expect(events.at(-1)).toMatchObject({ type: "done", text: RESULT, warning: null });
  });

  it("script guard: shows the result with a warning after the single retry (no loop, not cached)", async () => {
    const provider = new ScriptedProvider([{ text: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।" }]);
    const { svc } = service(provider);
    const events = await collect(svc.generate(request(), new AbortController().signal));
    expect(provider.calls).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ type: "done", warning: LANGUAGE_WARNING });
    await collect(svc.generate(request(), new AbortController().signal));
    expect(provider.calls).toHaveLength(4); // Warned results are not cached.
  });

  it("never logs the selected or generated text", async () => {
    const provider = new ScriptedProvider([{ text: RESULT }]);
    const { svc, logger } = service(provider);
    await collect(svc.generate(request(), new AbortController().signal));
    const failing = new ScriptedProvider([{ error: new AIError("bad-request", "rejected") }]);
    const second = service(failing);
    await expect(collect(second.svc.generate(request(), new AbortController().signal))).rejects.toBeTruthy();
    const all = [...logger.lines, ...second.logger.lines].join("\n");
    expect(all).toContain('"length":49');
    expect(all).toContain('"model":"gpt-6-luna"');
    for (const word of ["Mujhe", "office", "thodi", "sakti"]) expect(all).not.toContain(word);
  });
});

describe("LRU cache", () => {
  it("evicts the least recently used entry beyond 100 and expires after 30 minutes", () => {
    let now = 0;
    const cache = new LruCache<number>(100, 30 * 60 * 1000, () => now);
    for (let i = 0; i < 100; i++) cache.set(`k${i}`, i);
    cache.get("k0"); // recently used
    cache.set("k100", 100);
    expect(cache.size).toBe(100);
    expect(cache.get("k0")).toBe(0);
    expect(cache.get("k1")).toBeUndefined();
    now += 30 * 60 * 1000;
    expect(cache.get("k0")).toBeUndefined();
  });
});

describe("API key storage", () => {
  const KEY = "sk-proj-" + "AbCdEfGh".repeat(5) + "abcd";

  /** Reversible fake standing in for Windows DPAPI. */
  const crypto = (available = true): SecretCrypto => ({
    isEncryptionAvailable: () => available,
    encryptString: (plain) => Buffer.from([...Buffer.from(plain, "utf8")].map((b) => b ^ 0x5a)),
    decryptString: (data) => Buffer.from([...data].map((b) => b ^ 0x5a)).toString("utf8"),
  });

  function memory() {
    const map = new Map<string, StoredSecret>();
    const writes: string[] = [];
    return {
      writes,
      persistence: {
        read: (id: string) => map.get(id) ?? null,
        write: (id: string, secret: StoredSecret | null) => {
          if (secret) map.set(id, secret);
          else map.delete(id);
          writes.push(JSON.stringify(secret));
        },
        list: () => [...map.keys()],
      },
    };
  }

  it("encrypts before persisting per provider; the stored file never contains the key", () => {
    const m = memory();
    const store = new SecretStore(crypto(), m.persistence);
    expect(store.save("openai", KEY)).toBe(maskApiKey("abcd"));
    expect(m.writes.join("")).not.toContain(KEY);
    expect(m.writes.join("")).not.toContain("AbCdEfGh");
    expect(store.read("openai")).toBe(KEY);
    expect(store.masked("openai")).toBe("••••••••••••abcd");
  });

  it("stores a separate key per provider", () => {
    const store = new SecretStore(crypto(), memory().persistence);
    store.save("openai", KEY);
    store.save("openrouter", "sk-or-v1-" + "0".repeat(22) + "wxyz");
    expect(store.read("openai")).toBe(KEY);
    expect(store.masked("openrouter")).toBe("••••••••••••wxyz");
    expect(store.configuredProviders().sort()).toEqual(["openai", "openrouter"]);
    store.remove("openai");
    expect(store.hasKey("openai")).toBe(false);
    expect(store.hasKey("openrouter")).toBe(true);
  });

  it("refuses to save without OS encryption (no plaintext fallback) and rejects malformed keys", () => {
    const m = memory();
    const store = new SecretStore(crypto(false), m.persistence);
    expect(() => store.save("openai", KEY)).toThrow(SecretStoreError);
    expect(m.writes).toHaveLength(0);
    const ok = new SecretStore(crypto(), memory().persistence);
    for (const bad of ["", "short", "has spaces here now", "x".repeat(600)]) {
      expect(() => ok.save("openai", bad), bad).toThrow(SecretStoreError);
    }
  });

  it("settings can never hold an API key", () => {
    expect(SettingsUpdateSchema.safeParse({ path: "ai.apiKey", value: KEY }).success).toBe(false);
    expect(JSON.stringify(DEFAULT_SETTINGS)).not.toMatch(/sk-|apiKey/);
    const next = applySettingsUpdate(DEFAULT_SETTINGS, { path: "ai.modelTier", value: "quality" });
    expect(next.ai.modelTier).toBe("quality");
    expect(JSON.stringify(next)).not.toContain(KEY);
  });
});

describe("AIService.generateAlternatives (Stage 8 More variations)", () => {
  const ALTS = [
    { id: "variation-1", label: "Alternative 1", text: "Mujhe kal office aane mein thodi der ho sakti hai." },
    {
      id: "variation-2",
      label: "Alternative 2",
      text: "Kal office aane mein mujhe thoda late ho sakta hai.",
    },
  ];
  const DEVANAGARI = [
    { id: "variation-1", label: "Alternative 1", text: "मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।" },
    { id: "variation-2", label: "Alternative 2", text: "कल ऑफिस आने में मुझे देर हो सकती है।" },
  ];

  /** A provider whose generateAlternatives plays one scripted step per call. */
  function altProvider(steps: Array<{ items: typeof ALTS } | { error: unknown } | { hang: true }>) {
    const calls: GenerateRequest[] = [];
    const provider: AIProvider = {
      id: "openai-compatible",
      supportsVariations: true,
      // eslint-disable-next-line require-yield
      async *generate() {
        throw new Error("not used");
      },
      async generateAlternatives(req, _count, signal) {
        const step = steps[Math.min(calls.length, steps.length - 1)];
        calls.push(req);
        if ("error" in step) throw step.error;
        if ("hang" in step) {
          await new Promise<void>((_, reject) =>
            signal.addEventListener("abort", () => reject(new GenerationCancelledError())),
          );
        }
        return "items" in step ? step.items : [];
      },
    };
    return { provider, calls };
  }

  it("returns validated alternatives from the active provider and logs no text", async () => {
    const { provider } = altProvider([{ items: ALTS }]);
    const { svc, logger } = service(provider, { activeProviderId: () => "openrouter" });
    const result = await svc.generateAlternatives(request(), 2, new AbortController().signal);
    expect(result.map((a) => a.warning)).toEqual([null, null]);
    const log = logger.lines.join("\n");
    expect(log).toContain('"provider":"openrouter"');
    expect(log).not.toContain(SECRET_TEXT);
    for (const alt of ALTS) expect(log).not.toContain(alt.text);
  });

  it("script guard: one strict retry, then a per-alternative warning", async () => {
    const { provider, calls } = altProvider([{ items: DEVANAGARI }]);
    const { svc } = service(provider);
    const result = await svc.generateAlternatives(request(), 2, new AbortController().signal);
    expect(calls).toHaveLength(2);
    expect(calls[1].strictLanguage).toBe(true);
    expect(result.every((a) => a.warning === LANGUAGE_WARNING)).toBe(true);
  });

  it("a 401 blocks only that provider's alternatives (per-provider auth block)", async () => {
    const { provider, calls } = altProvider([{ error: new AIError("auth", "bad") }, { items: ALTS }]);
    let active = "openrouter";
    const { svc } = service(provider, { activeProviderId: () => active });
    await expect(svc.generateAlternatives(request(), 2, new AbortController().signal)).rejects.toMatchObject({
      kind: "auth",
    });
    await expect(svc.generateAlternatives(request(), 2, new AbortController().signal)).rejects.toMatchObject({
      kind: "auth",
    });
    expect(calls).toHaveLength(1); // blocked without a request
    active = "google";
    expect(await svc.generateAlternatives(request(), 2, new AbortController().signal)).toHaveLength(2);
  });

  it("times out and honours cancellation", async () => {
    vi.useFakeTimers();
    const { provider } = altProvider([{ hang: true }]);
    const { svc } = service(provider, { timeoutMs: 1000 });
    const pending = svc.generateAlternatives(request(), 2, new AbortController().signal);
    const assertion = expect(pending).rejects.toMatchObject({ kind: "timeout" });
    await vi.advanceTimersByTimeAsync(1000 + 50); // B19: a timeout is not resent automatically
    await assertion;

    const controller = new AbortController();
    const cancelled = svc.generateAlternatives(request(), 2, controller.signal);
    controller.abort();
    await expect(cancelled).rejects.toBeInstanceOf(GenerationCancelledError);
  });

  it("refuses providers without alternatives support", async () => {
    const { svc } = service(new ScriptedProvider([{ text: RESULT }]));
    expect(svc.supportsAlternatives).toBe(false);
    await expect(svc.generateAlternatives(request(), 2, new AbortController().signal)).rejects.toMatchObject({
      kind: "bad-request",
    });
  });
});
