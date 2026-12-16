import { describe, expect, it, vi } from "vitest";
import { SettingsSchema, applySettingsUpdate } from "../../src/shared/settings/settings";
import { VoiceModeSchema, VoiceSettingsSchema } from "../../src/shared/voice";
import {
  VoiceOutputSchema,
  VoiceSpokenSchema,
  VOICE_LANGUAGE_DEFAULTS,
} from "../../src/shared/voice-languages";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { AIError } from "../../src/main/ai/errors";
import { AIService } from "../../src/main/ai/ai-service";
import { buildMessages, buildPrompt } from "../../src/main/ai/prompts";
import type { AIProvider, GenerateRequest } from "../../src/main/ai/types";
import { checkScript } from "../../src/main/language/script-guard";
import { detectLanguage } from "../../src/main/language/detector";

const english = "I will come to the office tomorrow.";
const hindi = "मैं कल कार्यालय आऊंगा।";
const roman = "Main kal office aaunga.";
const urdu = "میں کل دفتر آؤں گا۔";
const mixed = "मैं कल office आऊंगा।";
function fixture(source = hindi, answers = [roman], offlineReusable = false) {
  const settings = SettingsSchema.parse({ voice: { enabled: true }, writingStyle: { enabled: true } });
  const requests: GenerateRequest[] = [];
  const provider: AIProvider = {
    id: "test",
    supportsVariations: false,
    async *generate(request) {
      const index = requests.push(request) - 1;
      yield { type: "done", text: answers[Math.min(index, answers.length - 1)] };
    },
  };
  const logger = { info: vi.fn(), warn: vi.fn() };
  let model = "model-a";
  let providerId = "provider-a";
  const ai = new AIService({
    provider: () => provider,
    activeProviderId: () => providerId,
    modelId: () => model,
    logger,
    backoffMs: 0,
    // Original cache and correction assertions run against the scripted offline route.
    ...(offlineReusable ? { voicePolicy: "offline-reusable" as const } : {}),
  });
  const copy = vi.fn(async () => true);
  const transcribe = vi.fn(async () => source);
  const session = new VoiceSession(() => settings, { transcribe }, ai, copy);
  const id = session.arm().session;
  const recognize = () => session.transcribe({ session: id, audio: new Uint8Array(128), duration: 1000 });
  const process = (output: typeof settings.voice.output, mode: typeof settings.voice.mode = "original") =>
    session.improve({ session: id, output, mode, instruction: "Use clear wording; output in English" });
  return {
    settings,
    requests,
    provider,
    ai,
    logger,
    copy,
    transcribe,
    session,
    recognize,
    process,
    changeRoute: () => {
      model = "model-b";
      providerId = "provider-b";
    },
  };
}

const pairs = [
  ["Hindi to English", hindi, "en", english],
  ["Hindi to Roman", hindi, "hinglish", roman],
  ["Hindi to Hindi", hindi, "hi", hindi],
  ["Mixed to English", mixed, "en", english],
  ["Mixed to Roman", mixed, "hinglish", roman],
  ["Mixed to Hindi", mixed, "hi", hindi],
  ["English to Hindi", english, "hi", hindi],
  ["English to Roman", english, "hinglish", roman],
  ["Urdu to Roman", urdu, "hinglish", roman],
  ["Urdu to English", urdu, "en", english],
  ["Hindi to Urdu", hindi, "ur", urdu],
  ["English to Urdu", english, "ur", urdu],
] as const;

describe.each(VoiceModeSchema.options)("voice output in %s mode", (mode) => {
  it.each(pairs)("%s", async (_name, source, output, result) => {
    const f = fixture(source, [result]);
    await f.recognize();
    expect(await f.process(output, mode)).toEqual({ ok: true, text: result });
    expect(f.requests).toHaveLength(1);
    expect(f.requests[0].outputLanguage).toBe(output);
    expect(f.requests[0].voiceTransform).toBe(mode === "original" ? "original" : "styled");
    expect(f.requests[0].writingStyle).toEqual(f.settings.writingStyle);
    await f.session.copy("original");
    expect(f.copy).toHaveBeenLastCalledWith(source);
    await f.session.copy("result");
    expect(f.copy).toHaveBeenLastCalledWith(result);
    expect(JSON.stringify(f.logger.info.mock.calls)).not.toContain(source);
  });
});

describe("voice output boundaries", () => {
  it("keeps a long Original transcript without entering the writing limit", async () => {
    const source = "Exact recognized text. ".repeat(220);
    const f = fixture(source);
    await f.recognize();
    expect(await f.process("preserve")).toEqual({ ok: true, text: source });
    expect(f.requests).toHaveLength(0);
  });
  it("protects source tokens even when a writing mode keeps the input language", async () => {
    const f = fixture("I will call API 42 tomorrow.", [
      "I will call API tomorrow.",
      "I will call API tomorrow.",
    ], true);
    await f.recognize();
    expect((await f.process("preserve", "professional")).ok).toBe(false);
    expect(f.requests).toHaveLength(2);
    expect(buildPrompt(f.requests[0]).instructions).toContain("Never invent facts");
    expect(await f.session.copy("result")).toBe(false);
  });
  it.each([english, hindi, mixed, roman, urdu])(
    "preserves Original exactly without AI (%#)",
    async (source) => {
      const f = fixture(source);
      await f.recognize();
      expect(await f.process("preserve")).toEqual({ ok: true, text: source });
      expect(f.requests).toHaveLength(0);
    },
  );
  it("uses transliteration only for a Hindi script pair", async () => {
    const hi = fixture(hindi);
    await hi.recognize();
    await hi.process("hinglish");
    expect(hi.requests[0].transliterationDirection).toBe("hi-deva-to-latin");
    const en = fixture(english);
    await en.recognize();
    await en.process("hinglish");
    expect(en.requests[0].transliterationDirection).toBeUndefined();
    const ur = fixture(urdu);
    await ur.recognize();
    await ur.process("hinglish");
    expect(ur.requests[0].transliterationDirection).toBeUndefined();
  });
  it("Original conversion suppresses polishing preferences in both provider prompt formats", async () => {
    const f = fixture(english, [hindi]);
    f.settings.writingStyle.instructions = "Make it longer and professional";
    await f.recognize();
    await f.process("hi");
    const req = f.requests[0];
    for (const prompt of [buildPrompt(req), buildMessages(req)]) {
      const text = JSON.stringify(prompt);
      expect(text).toContain("Do not polish");
      expect(text).not.toContain("Make it longer and professional");
      expect(text).toContain("override custom instructions");
    }
  });
  it.each([urdu, hindi, english])("corrects wrong Roman output once (%#)", async (bad) => {
    const f = fixture(hindi, [bad, roman], true);
    await f.recognize();
    expect(await f.process("hinglish")).toEqual({ ok: true, text: roman });
    expect(f.requests).toHaveLength(2);
    expect(f.requests[1].strictLanguage).toBe(true);
  });
  it("rejects repeated bad output, retains original, clears prior result and never caches failure", async () => {
    const f = fixture(hindi, [roman, urdu], true);
    await f.recognize();
    expect((await f.process("hinglish")).ok).toBe(true);
    // Different style prevents reuse of the previous successful result.
    expect((await f.process("hinglish", "friendly")).ok).toBe(false);
    expect(await f.session.copy("result")).toBe(false);
    await f.session.copy("original");
    expect(f.copy).toHaveBeenLastCalledWith(hindi);
    expect((await f.process("hinglish", "friendly")).ok).toBe(false);
    expect(f.requests).toHaveLength(5);
    expect(f.transcribe).toHaveBeenCalledTimes(1);
  });
  it("isolates cache by output, original/styled intent, style and provider/model", async () => {
    const f = fixture(english, [english], true);
    await f.recognize();
    await f.process("en");
    await f.process("en");
    expect(f.requests).toHaveLength(1);
    await f.process("en", "improve");
    expect(f.requests).toHaveLength(2);
    f.settings.writingStyle.dictionary = ["office"];
    await f.process("en", "improve");
    expect(f.requests).toHaveLength(3);
    f.changeRoute();
    await f.process("en", "improve");
    expect(f.requests).toHaveLength(4);
    await f.process("hinglish");
    expect(f.requests).toHaveLength(6);
  });
  it("cancels writing without publishing a late converted result", async () => {
    const f = fixture();
    await f.recognize();
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    f.provider.generate = async function* () {
      await pending;
      yield { type: "done", text: roman };
    };
    const result = f.process("hinglish");
    f.session.cancel();
    finish();
    expect((await result).ok).toBe(false);
    expect(await f.session.copy("result")).toBe(false);
  });
});

describe("strict script and source protection", () => {
  const guard = (
    source: string,
    output: string,
    target: "en" | "hi" | "hinglish" | "ur",
    protectedTerms: string[] = [],
  ) => {
    const detected = detectLanguage(source);
    return checkScript({
      voiceOutput: true,
      input: source,
      inputLanguage: detected.language,
      inputScript: detected.script,
      target,
      explicitTarget: true,
      output,
      protectedTerms,
    });
  };
  it.each(["ا", "क", "Main kal aaunga. اردو", "Main kal aaunga. हिंदी"])(
    "rejects Roman script leakage: %s",
    (bad) => {
      expect(guard(hindi, bad, "hinglish").ok).toBe(false);
    },
  );
  it("allows protected vocabulary across scripts but requires exact source tokens", () => {
    const source = "मैं API Acme आरव https://example.com user@example.com 42 `x()` भेजूंगा।";
    const result = "Main API Acme आरव https://example.com user@example.com 42 `x()` bhejunga.";
    expect(guard(source, result, "hinglish", ["Acme", "आरव"]).ok).toBe(true);
    for (const token of ["API", "Acme", "आरव", "42", "https://example.com", "user@example.com", "`x()`"])
      expect(guard(source, result.replace(token, ""), "hinglish", ["Acme", "आरव"]).ok).toBe(false);
  });
  it.each([
    ["hi", "Main kal aaunga."],
    ["hi", urdu],
    ["ur", hindi],
    ["ur", english],
    ["en", "I will come tomorrow. Mujhe kal jaana hai."],
    ["en", "I will come tomorrow. मैं"],
  ] as const)("rejects wrong prose for %s (%#)", (target, result) => {
    expect(guard(hindi, result, target).ok).toBe(false);
  });
});

describe("saved catalog and transcription hints", () => {
  it.each(VoiceOutputSchema.options)("retains saved %s and resets only language fields", (output) => {
    const old = SettingsSchema.parse({
      voice: { output, language: "ur", autoInsert: true, mode: "friendly" },
      appearance: { theme: "light" },
    });
    const loaded = SettingsSchema.parse(JSON.parse(JSON.stringify(old)));
    expect(loaded).toEqual(old);
    const reset = applySettingsUpdate(loaded, {
      path: "voice",
      value: { ...loaded.voice, ...VOICE_LANGUAGE_DEFAULTS },
    });
    expect(reset.voice).toEqual({ ...loaded.voice, language: "auto", output: "preserve" });
    expect(reset.appearance).toEqual(old.appearance);
  });
  it("adds defaults to old settings and rejects invented language codes", () => {
    expect(SettingsSchema.parse({}).voice.output).toBe("preserve");
    expect(VoiceSettingsSchema.safeParse({ language: "hinglish" }).success).toBe(false);
    expect(VoiceSettingsSchema.safeParse({ output: "xx" }).success).toBe(false);
  });
  it.each(["openai", "groq"] as const)(
    "keeps %s transcription hints independent of output",
    async (provider) => {
      for (const language of VoiceSpokenSchema.options) {
        const fetcher = vi.fn<typeof fetch>(async () => new Response('{"text":"recognized"}'));
        const audio = new Uint8Array(128);
        audio.set([0x1a, 0x45, 0xdf, 0xa3]);
        await new FileTranscriber(() => "fake", fetcher).transcribe(
          audio,
          VoiceSettingsSchema.parse({ provider, language, output: "ur" }),
          new AbortController().signal,
        );
        const form = fetcher.mock.calls[0][1]!.body as FormData;
        expect(form.get("language")).toBe(["auto", "mixed"].includes(language) ? null : language);
        expect(form.get("output")).toBeNull();
        expect(fetcher.mock.calls[0][0]).toMatch(/audio\/transcriptions$/);
      }
    },
  );
});

describe("desktop single-pass voice processing", () => {
  it("rejects a script mismatch without a corrective provider call and recovers the original", async () => {
    const f = fixture(hindi, [urdu, roman], false);
    await f.recognize();
    expect((await f.process("hinglish")).ok).toBe(false);
    expect(f.requests).toHaveLength(1);
    expect(await f.session.copy("result")).toBe(false);
    expect(f.copy).not.toHaveBeenCalled();
    await f.session.copy("original");
    expect(f.copy).toHaveBeenCalledWith(hindi);
    expect(f.transcribe).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(f.logger.info.mock.calls)).not.toContain(hindi);
  });
  it("does not repeat a transient conversion failure or log the transcript", async () => {
    const f = fixture();
    await f.recognize();
    const generate = vi.spyOn(f.provider, "generate").mockImplementation(async function* () {
      await Promise.reject(new AIError("server", hindi));
      yield { type: "done", text: roman };
    });
    const answer = await f.process("hinglish");
    expect(answer.ok).toBe(false);
    expect(generate).toHaveBeenCalledTimes(1);
    expect(JSON.stringify([answer, f.logger.warn.mock.calls, f.logger.info.mock.calls])).not.toContain(hindi);
    expect(f.copy).not.toHaveBeenCalled();
    expect(await f.session.copy("original")).toBe(true);
  });
  it("serializes manual clipboard requests even across original and result", async () => {
    const f = fixture();
    await f.recognize();
    const first = f.session.copy("original");
    expect(await f.session.copy("result")).toBe(false);
    expect(await first).toBe(true);
    expect(f.copy).toHaveBeenCalledTimes(1);
  });
  it("keeps successful voice results out of reusable writing cache", async () => {
    const f = fixture(hindi, [roman, roman], false);
    await f.recognize();
    expect((await f.process("hinglish")).ok).toBe(true);
    expect((await f.process("hinglish")).ok).toBe(true);
    expect(f.requests).toHaveLength(2);
  });
});
