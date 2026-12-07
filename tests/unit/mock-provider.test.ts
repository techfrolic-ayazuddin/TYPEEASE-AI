import { afterEach, describe, expect, it, vi } from "vitest";
import {
  chunkText,
  DEFAULT_TIMING,
  MOCK_ERROR_TOKEN,
  MockAIProvider,
  mockImprove,
} from "../../src/main/ai/providers/mock-provider";
import { detectLanguage } from "../../src/main/language/detector";
import { GenerationCancelledError, type GenerateEvent, type GenerateRequest } from "../../src/main/ai/types";

const request = (text: string, extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text,
  mode: "improve",
  variation: null,
  inputLanguage: detectLanguage(text).language,
  inputScript: detectLanguage(text).script,
  languageConfident: !detectLanguage(text).uncertain,
  outputLanguage: "same",
  ...extra,
});

const EN = "I am not understand this task please explain me again.";
const HINGLISH = "Mujhe kal office aane me thoda late ho sakta hai.";
const HINDI = "मुझे कल ऑफिस आने में थोड़ा लेट हो सकता है";

async function collect(iterable: AsyncIterable<GenerateEvent>): Promise<GenerateEvent[]> {
  const events: GenerateEvent[] = [];
  for await (const event of iterable) events.push(event);
  return events;
}

afterEach(() => {
  vi.useRealTimers();
});

describe("language detection used by the mock", () => {
  it("recognises the three demo languages", () => {
    expect(detectLanguage(EN).language).toBe("en");
    expect(detectLanguage(HINGLISH).language).toBe("hinglish");
    expect(detectLanguage(HINDI).language).toBe("hi");
  });

  it("is unsure for text without letters and detects plain English", () => {
    expect(detectLanguage("12345 !!").language).toBe("unknown");
    expect(detectLanguage("Please send me the report today.").language).toBe("en");
  });
});

describe("mockImprove", () => {
  it("returns the curated improvement for the demo sentences", () => {
    expect(mockImprove(request(EN)).text).toBe(
      "I don't fully understand this task. Could you please explain it to me again?",
    );
    expect(mockImprove(request(HINGLISH)).text).toBe("Mujhe kal office aane mein thodi der ho sakti hai.");
    expect(mockImprove(request(HINDI)).text).toBe("मुझे कल ऑफिस आने में थोड़ी देर हो सकती है।");
  });

  it("is deterministic and differs per mode and variation", () => {
    const outputs = new Set<string>();
    for (const mode of ["improve", "grammar", "professional", "friendly"] as const) {
      const a = mockImprove(request(EN, { mode })).text;
      expect(mockImprove(request(EN, { mode })).text).toBe(a);
      outputs.add(a);
    }
    for (const variation of ["simple", "polite", "concise", "natural"] as const) {
      outputs.add(mockImprove(request(EN, { variation })).text);
    }
    expect(outputs.size).toBe(8);
  });

  it("uses curated translations when the output language differs", () => {
    const r = mockImprove(request(EN, { outputLanguage: "hi" }));
    expect(r.text).toMatch(/[ऀ-ॿ]/);
    expect(r.note).toBeNull();
    expect(mockImprove(request(HINGLISH, { outputLanguage: "en" })).text).toBe(
      "I might be a little late to the office tomorrow.",
    );
  });

  it("explains that other translations need real AI (no fake translation)", () => {
    const r = mockImprove(request("please send me the report by tomorrow morning", { outputLanguage: "hi" }));
    expect(r.note).toMatch(/OpenAI provider/);
    expect(r.text).not.toMatch(/[ऀ-ॿ]/);
  });

  it("applies rule-based fixes to other English text", () => {
    const r = mockImprove(request("i has send the file yesterday , please check"));
    expect(r.text.charAt(0)).toBe("I");
    expect(r.text).toMatch(/\.$/);
    expect(r.text).not.toContain(" ,");
  });

  it("styles differ for uncurated English text", () => {
    const text = "can you send me the report today";
    const friendly = mockImprove(request(text, { mode: "friendly" })).text;
    const polite = mockImprove(request(text, { variation: "polite" })).text;
    expect(friendly).not.toBe(polite);
  });
});

describe("chunkText", () => {
  it("rejoins to the exact text and uses 1–3 words per chunk", () => {
    const text = "Could you please explain it to me again? मुझे समझ नहीं आया।";
    const chunks = chunkText(text, 1234);
    expect(chunks.join("")).toBe(text);
    for (const chunk of chunks) expect(chunk.trim().split(/\s+/).length).toBeLessThanOrEqual(3);
  });

  it("is deterministic for a seed", () => {
    expect(chunkText("one two three four five six", 7)).toEqual(chunkText("one two three four five six", 7));
  });
});

describe("MockAIProvider streaming", () => {
  const fast = new MockAIProvider({ firstToken: [0, 0], perChunk: [0, 0] });

  it("streams start → deltas → done, and the deltas rebuild the final text", async () => {
    const events = await collect(fast.generate(request(EN), new AbortController().signal));
    expect(events[0]).toEqual({ type: "start", note: null });
    const deltas = events.filter((e) => e.type === "delta").map((e) => (e.type === "delta" ? e.text : ""));
    const done = events.at(-1);
    expect(done?.type).toBe("done");
    expect(deltas.length).toBeGreaterThan(3);
    expect(deltas.join("")).toBe(done?.type === "done" ? done.text : "");
    expect(deltas.join("")).toBe(mockImprove(request(EN)).text);
  });

  it("waits a realistic first-token latency (fake timers)", async () => {
    vi.useFakeTimers();
    const provider = new MockAIProvider(DEFAULT_TIMING);
    const iterator = provider.generate(request(EN), new AbortController().signal)[Symbol.asyncIterator]();
    expect((await iterator.next()).value).toEqual({ type: "start", note: null });
    let first: IteratorResult<GenerateEvent> | null = null;
    void iterator.next().then((r) => (first = r));
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMING.firstToken[0] - 1);
    expect(first).toBeNull();
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMING.firstToken[1]);
    expect(first).not.toBeNull();
  });

  it("stops with GenerationCancelledError when aborted", async () => {
    vi.useFakeTimers();
    const controller = new AbortController();
    const provider = new MockAIProvider(DEFAULT_TIMING);
    const iterator = provider.generate(request(EN), controller.signal)[Symbol.asyncIterator]();
    await iterator.next(); // start
    const pending = iterator.next();
    controller.abort();
    await expect(pending).rejects.toBeInstanceOf(GenerationCancelledError);
  });

  it("fails on the error token only when the development hook is enabled", async () => {
    const text = `Please check this sentence ${MOCK_ERROR_TOKEN} for me`;
    const withHook = new MockAIProvider({ firstToken: [0, 0], perChunk: [0, 0] }, true);
    await expect(collect(withHook.generate(request(text), new AbortController().signal))).rejects.toThrow(
      /unavailable/,
    );
    const events = await collect(fast.generate(request(text), new AbortController().signal));
    expect(events.at(-1)?.type).toBe("done");
  });
});

it.each([
  "I am not understand this task please explain me again.",
  "Mujhe kal office aane me thoda late ho sakta hai.",
  "मुझे कल ऑफिस आने में थोड़ा लेट हो सकता है",
])("gives each Stage 10 action and tone its own curated result for %s", (input) => {
  const modes = ["simplify", "shorten", "rewrite", "expand"] as const;
  const tones = ["polite", "confident", "apologetic", "persuasive", "concise"] as const;
  const results = [
    ...modes.map((mode) => mockImprove(request(input, { mode })).text),
    ...tones.map((tone) => mockImprove(request(input, { mode: "change-tone", tone })).text),
  ];
  expect(new Set(results).size).toBe(results.length);
});
