import { describe, expect, it, vi } from "vitest";
import { menuPosition } from "../../src/shared/ui/menu-position";
import { TRANSLITERATION, type TransliterationDirection } from "../../src/shared/ai/transliteration";
import { DefaultWritingModeSchema } from "../../src/shared/ai/types";
import { PopupActionSchema, MAX_CHARS } from "../../src/shared/popup/types";
import { buildPrompt, buildMessages } from "../../src/main/ai/prompts";
import { preferenceData } from "../../src/main/ai/prompts/personalization";
import { DEFAULT_WRITING_STYLE } from "../../src/shared/settings/writing-style";
import { checkScript, type GuardInput } from "../../src/main/language/script-guard";
import { cacheKey } from "../../src/main/ai/cache";
import { AIService } from "../../src/main/ai/ai-service";
import type { GenerateRequest, GenerateEvent } from "../../src/main/ai/types";

const req = (extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text: "Mujhe aaj jana hai.",
  mode: "transliterate",
  transliterationDirection: "hi-latin-to-deva",
  variation: null,
  inputLanguage: "en",
  inputScript: "latin",
  languageConfident: false,
  outputLanguage: "fr",
  ...extra,
});
const guard = (extra: Partial<GuardInput> = {}) =>
  checkScript({
    input: "Mujhe aaj jana hai.",
    output: "मुझे आज जाना है।",
    inputLanguage: "en",
    inputScript: "latin",
    target: "hi",
    explicitTarget: false,
    transliterationDirection: "hi-latin-to-deva",
    ...extra,
  });
const collect = async (events: AsyncIterable<GenerateEvent>) => {
  const result = [];
  for await (const e of events) result.push(e);
  return result;
};

describe("Stage 10.5C menu geometry", () => {
  it.each([600, 720, 1000])("flips and scrolls long lists within a %i high viewport", (height) => {
    const p = menuPosition({ left: 600, right: 770, top: height - 70, bottom: height - 40 }, 256, 800, {
      width: 900,
      height,
    });
    expect(p.top).toBeGreaterThanOrEqual(8);
    expect(p.top + p.maxHeight).toBeLessThanOrEqual(height - 8);
    expect(p.top).toBeLessThan(height - 70);
    expect(p.maxHeight).toBeLessThanOrEqual(360);
  });
  it.each([0, 90, 1000])("clamps horizontal placement for anchor %i", (right) => {
    const p = menuPosition({ left: right - 80, right, top: 50, bottom: 80 }, 256, 300, {
      width: 200,
      height: 600,
    });
    expect(p.left).toBeGreaterThanOrEqual(8);
    expect(p.left + p.width).toBeLessThanOrEqual(192);
    expect(p.top).toBe(86);
  });
  it("clamps placement when scrolling carries the anchor offscreen", () => {
    for (const top of [-1000, 2000]) {
      const p = menuPosition({ left: 400, right: 500, top, bottom: top + 30 }, 256, 800, {
        width: 900,
        height: 600,
      });
      expect(p.top).toBeGreaterThanOrEqual(8);
      expect(p.top + p.maxHeight).toBeLessThanOrEqual(592);
    }
  });
});

describe("Stage 10.5C explicit transliteration", () => {
  it.each(Object.keys(TRANSLITERATION) as TransliterationDirection[])(
    "validates %s and gives it priority over detection and translation",
    (direction) => {
      const r = req({ transliterationDirection: direction });
      expect(PopupActionSchema.safeParse({ type: "transliterate", sessionId: 1, direction }).success).toBe(
        true,
      );
      for (const built of [buildPrompt(r), buildMessages(r)])
        expect(built.target).toBe(TRANSLITERATION[direction].language);
      for (const prompt of [buildPrompt(r).instructions, buildMessages(r).messages[0].content]) {
        expect(prompt).toContain("never translation");
        expect(prompt).toContain("Do not rewrite");
        expect(prompt).toContain(TRANSLITERATION[direction].targetScript);
      }
    },
  );
  it("rejects forged payloads and prevents automatic default activation", () => {
    for (const invalid of [{ direction: "other" }, { sessionId: 0 }, { send: true }])
      expect(
        PopupActionSchema.safeParse({
          type: "transliterate",
          sessionId: 1,
          direction: "hi-latin-to-deva",
          ...invalid,
        }).success,
      ).toBe(false);
    expect(DefaultWritingModeSchema.safeParse("transliterate").success).toBe(false);
  });
  it("applies only enabled dictionary preferences", () => {
    const r = req({
      writingStyle: {
        ...DEFAULT_WRITING_STYLE,
        enabled: true,
        tone: "casual",
        length: "detailed",
        instructions: "Expand everything",
        dictionary: ["React"],
      },
    });
    expect(JSON.parse(preferenceData(r)).writingPreferences).toEqual({ dictionary: ["React"] });
    expect(buildPrompt(r).instructions).not.toContain("Expand everything");
    expect(preferenceData({ ...r, writingStyle: { ...r.writingStyle!, enabled: false } })).toBe("");
  });
  it.each([
    ["Mujhe aaj jana hai.", "मुझे आज जाना है।", "hi-latin-to-deva"],
    ["मुझे आज जाना है।", "Mujhe aaj jana hai.", "hi-deva-to-latin"],
    [
      "Mujhe आज React frontend 42 https://example.test/a chahiye",
      "मुझे आज React frontend 42 https://example.test/a चाहिए",
      "hi-latin-to-deva",
    ],
    ["मुझे React frontend 42 चाहिए", "Mujhe React frontend 42 chahiye", "hi-deva-to-latin"],
  ] as const)("authorizes only the requested conversion: %s", (input, output, transliterationDirection) => {
    expect(guard({ input, output, transliterationDirection, protectedTerms: ["React"] }).ok).toBe(true);
  });
  it.each([
    ["42", "43", "source-changed"],
    ["https://example.test", "https://elsewhere.test", "source-changed"],
    ["React", "रिएक्ट", "terms-translated"],
    ["frontend", "फ्रंटएंड", "terms-translated"],
  ])("rejects changed protected source %s", (source, result, reason) => {
    expect(
      guard({ input: `Mujhe ${source} chahiye`, output: `मुझे ${result} चाहिए`, protectedTerms: ["React"] }),
    ).toMatchObject({ ok: false, reason });
  });
  it("keeps ordinary ScriptGuard enforcement and rejects unconverted Hindi", () => {
    expect(guard({ transliterationDirection: undefined }).ok).toBe(false);
    expect(guard({ output: "I need to go today." }).ok).toBe(false);
    expect(
      guard({ input: "मुझे आज जाना है।", output: "मुझे आज जाना है।", transliterationDirection: "hi-deva-to-latin" })
        .ok,
    ).toBe(false);
  });
  it("separates direction, provider, model, source, language and vocabulary cache identities", () => {
    const base = { ...req(), provider: "xai", modelId: "grok-fixture", promptVersion: 5 };
    for (const extra of [
      { transliterationDirection: "hi-deva-to-latin" },
      { provider: "openrouter" },
      { modelId: "other" },
      { text: "other" },
      { outputLanguage: "same" as const },
      { writingStyle: { ...DEFAULT_WRITING_STYLE, enabled: true, dictionary: ["React"] } },
    ])
      expect(cacheKey({ ...base, ...extra })).not.toBe(cacheKey(base));
  });
  it("validates before provider invocation and rejects rewrite alternatives", async () => {
    const generate = vi.fn(async function* () {
      yield { type: "done" as const, text: "मुझे आज जाना है।" };
    });
    const service = new AIService({
      provider: () => ({ id: "fixture", supportsVariations: true, generate }),
      modelId: () => "grok-fixture",
      logger: { info: vi.fn(), warn: vi.fn() },
    });
    for (const r of [
      req({ transliterationDirection: undefined }),
      req({ variation: "concise" }),
      req({ text: "x".repeat(MAX_CHARS + 1) }),
    ])
      await expect(collect(service.generate(r, new AbortController().signal))).rejects.toMatchObject({
        kind: "bad-request",
      });
    await expect(service.generateAlternatives(req(), 3, new AbortController().signal)).rejects.toMatchObject({
      kind: "bad-request",
    });
    expect(generate).not.toHaveBeenCalled();
  });
  it("streams and caches each direction independently through the selected provider", async () => {
    const generate = vi.fn(async function* (r: GenerateRequest) {
      const text =
        r.transliterationDirection === "hi-latin-to-deva" ? "मुझे आज जाना है।" : "Mujhe aaj jana hai.";
      yield { type: "delta" as const, text };
      yield { type: "done" as const, text };
    });
    let model = "grok-fixture";
    const service = new AIService({
      provider: () => ({ id: "openai-compatible", supportsVariations: true, generate }),
      activeProviderId: () => "xai",
      modelId: () => model,
      logger: { info: vi.fn(), warn: vi.fn() },
    });
    const run = (r: GenerateRequest) => collect(service.generate(r, new AbortController().signal));
    const first = await run(req());
    expect(first.at(-1)).toMatchObject({ type: "done", warning: null });
    await run(req());
    expect(generate).toHaveBeenCalledTimes(1);
    await run(req({ text: "मुझे आज जाना है।", transliterationDirection: "hi-deva-to-latin" }));
    expect(generate).toHaveBeenCalledTimes(2);
    model = "grok-another";
    await run(req());
    expect(generate).toHaveBeenCalledTimes(3);
    const signal = new AbortController();
    signal.abort();
    await expect(collect(service.generate(req(), signal.signal))).rejects.toThrow();
    expect(generate).toHaveBeenCalledTimes(3);
  });
});
