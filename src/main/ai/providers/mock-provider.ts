/**
 * TypeEase AI - MockAIProvider (Stage 4).
 *
 * Simulates an AI writing assistant without any network access or API key:
 *   - deterministic output per (text, mode/variation, output language)
 *   - curated examples for demos (English, Hinglish, Hindi), rule-based transforms otherwise
 *   - realistic first-token latency and chunked streaming, cancellable via AbortSignal
 * Stage 5 replaces it with a real provider implementing the same AIProvider interface.
 */
import { resolveOutputLanguage, type Language, LANGUAGE_LABEL } from "../../../shared/ai/types";
import { parseAlternatives } from "../prompts";
import {
  type AIProvider,
  type Alternative,
  type GenerateEvent,
  type GenerateRequest,
  GenerationCancelledError,
} from "../types";
import {
  CURATED,
  curatedKey,
  EN_CONCISE,
  EN_FIXES,
  EN_FRIENDLY,
  EN_NATURAL,
  EN_PROFESSIONAL,
  EN_SIMPLE,
  HINGLISH_FIXES,
  type Rule,
} from "./mock-data";

export interface MockTiming {
  /** Delay before the first chunk, ms (min, max). */
  firstToken: [number, number];
  /** Delay between chunks, ms (min, max). */
  perChunk: [number, number];
}

export const DEFAULT_TIMING: MockTiming = { firstToken: [380, 650], perChunk: [26, 52] };

/** Development-only test hook: a selection containing this token makes the mock fail (error state). */
export const MOCK_ERROR_TOKEN = "#mockerror";

export interface MockResult {
  text: string;
  /** Shown in the popup when the output language differs and no curated translation exists. */
  note: string | null;
}

/** Deterministic 32-bit hash (FNV-1a). */
export function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const apply = (text: string, rules: Rule[]) =>
  rules.reduce((t, [pattern, value]) => t.replace(pattern, value), text);

function tidy(text: string, language: Language): string {
  let t = text
    .replace(/[ \t]+/g, " ")
    .replace(/\s+([,.!?।])/g, "$1")
    .trim();
  if (language !== "hi") {
    t = t.replace(/(^|[.!?]\s+)([a-z])/g, (_m, p: string, c: string) => p + c.toUpperCase());
  }
  if (t && !/[.!?।…:]$/.test(t)) t += language === "hi" ? "।" : ".";
  return t;
}

/** The improved text for a request, without streaming (pure, unit tested). */
export function mockImprove(request: GenerateRequest): MockResult {
  const target = resolveOutputLanguage(request.outputLanguage, request.inputLanguage);
  const style = request.variation ?? (request.mode === "change-tone" ? request.tone ?? "polite" : request.mode);
  const curated = CURATED[curatedKey(request.text)];

  if (curated) {
    if (target === curated.language) {
      return { text: curated.outputs[style] ?? curated.outputs.improve ?? request.text, note: null };
    }
    const translated = curated.translations[target];
    if (translated) return { text: translated, note: null };
  }

  const source = request.inputLanguage;
  let text = request.text;
  if (source === "en") {
    text = apply(text, EN_FIXES);
    const styleRules: Partial<Record<typeof style, Rule[]>> = {
      professional: EN_PROFESSIONAL,
      friendly: EN_FRIENDLY,
      simple: EN_SIMPLE,
      simplify: EN_SIMPLE,
      shorten: EN_CONCISE,
      rewrite: EN_NATURAL,
      concise: EN_CONCISE,
      natural: EN_NATURAL,
      polite: [],
    };
    text = apply(text, styleRules[style] ?? []);
    text = tidy(text, "en");
    if (style === "polite" && !/^(could|would|please|sorry)/i.test(text))
      text = `If possible, ${lowerFirst(text)}`;
    if (style === "friendly" && !/thank/i.test(text)) text = `${text} Thanks!`;
    if (style === "professional") text = text.replace(/!$/, ".");
  } else if (source === "hinglish") {
    text = tidy(apply(text, HINGLISH_FIXES), "hinglish");
    if (style === "polite") text = `Kripya, ${lowerFirst(text)}`;
    if (style === "friendly" && !/shukriya|thanks/i.test(text)) text = `${text} Shukriya!`;
  } else if (source === "hi") {
    text = tidy(text, "hi");
    if (style === "polite") text = `कृपया, ${text}`;
    if (style === "friendly" && !/धन्यवाद/.test(text)) text = `${text} धन्यवाद!`;
  } else {
    // Other languages: the mock only tidies spacing and punctuation.
    text = tidy(text, source);
  }

  const note =
    target !== source
      ? `Mock preview: translation to ${LANGUAGE_LABEL[target]} needs the OpenAI provider.`
      : null;
  return { text, note };
}

function lowerFirst(text: string): string {
  return /^I\b/.test(text) ? text : text.charAt(0).toLowerCase() + text.slice(1);
}

/** Split into small streaming chunks (1–3 words, whitespace preserved); joining them gives `text`. */
export function chunkText(text: string, seed: number): string[] {
  const tokens = text.match(/\S+\s*|\s+/g) ?? [];
  const chunks: string[] = [];
  let i = 0;
  let n = seed;
  while (i < tokens.length) {
    n = Math.imul(n ^ (n >>> 15), 0x2c1b3c6d) >>> 0;
    const size = 1 + (n % 3);
    chunks.push(tokens.slice(i, i + size).join(""));
    i += size;
  }
  return chunks;
}

const between = ([min, max]: [number, number], seed: number) => min + (seed % (max - min + 1));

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

export class MockAIProvider implements AIProvider {
  readonly id = "mock";
  readonly supportsVariations = true;

  constructor(
    private readonly timing: MockTiming = DEFAULT_TIMING,
    private readonly allowErrorToken = false,
  ) {}

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const result = mockImprove(request);
    const seed = hash(`${request.text}|${request.mode}|${request.tone ?? ""}|${request.variation}|${request.outputLanguage}`);
    yield { type: "start", note: result.note };

    await sleep(between(this.timing.firstToken, seed), signal);
    if (this.allowErrorToken && request.text.includes(MOCK_ERROR_TOKEN)) {
      throw new Error("The mock AI service is unavailable. Try again.");
    }

    let streamed = "";
    for (const [index, chunk] of chunkText(result.text, seed).entries()) {
      if (index > 0) await sleep(between(this.timing.perChunk, seed + index * 7919), signal);
      streamed += chunk;
      yield { type: "delta", text: chunk };
    }
    yield { type: "done", text: streamed };
  }

  /** Deterministic "More variations": two distinct rewrites, validated by the same parser as real providers. */
  async generateAlternatives(
    request: GenerateRequest,
    count: number,
    signal: AbortSignal,
  ): Promise<Alternative[]> {
    const seed = hash(`${request.text}|alternatives|${request.mode}|${request.outputLanguage}`);
    await sleep(between(this.timing.firstToken, seed), signal);
    if (this.allowErrorToken && request.text.includes(MOCK_ERROR_TOKEN)) {
      throw new Error("The mock AI service is unavailable. Try again.");
    }
    return parseAlternatives({ variations: mockAlternatives(request, count) }, request.text, count);
  }
}

/** `count` distinct mock rewrites (pure, unit tested): different variation styles, then numbered fallbacks. */
export function mockAlternatives(request: GenerateRequest, count: number): Array<{ text: string }> {
  const texts: string[] = [];
  for (const variation of ["natural", "simple", "polite", "concise", "friendly"] as const) {
    if (texts.length === count) break;
    const text = mockImprove({ ...request, variation }).text;
    if (!texts.includes(text)) texts.push(text);
  }
  const base = mockImprove(request).text;
  for (let i = texts.length; i < count; i++) texts.push(`${base} (${i + 1})`);
  return texts.map((text) => ({ text }));
}
