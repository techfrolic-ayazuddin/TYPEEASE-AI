/**
 * TypeEase AI - Post-generation language/script guard.
 *
 * Compares the input language/script (or the explicitly chosen output language) with the generated text:
 *   - Latin input (English, Hinglish, French…) must stay Latin; Hinglish must stay Romanized Hindi.
 *   - Devanagari Hindi must stay Devanagari.
 *   - Mixed Hindi + English keeps Devanagari and its English technical terms.
 *   - Other scripts (Arabic, Bengali, Tamil, Cyrillic, CJK…) must stay in that script.
 * A failure makes the AI service retry once with stronger instructions, then show a warning. Pure.
 */
import { LANGUAGE_SCRIPT, type Language, type Script } from "../../shared/ai/types";
import { detectLanguage } from "./detector";
import { countScripts, scriptShare } from "./scripts";
import { latinWords, scoreHinglish } from "./hinglish-lexicon";

export type GuardFailure = "script-changed" | "language-changed" | "terms-translated";

export interface GuardInput {
  input: string;
  inputLanguage: Language;
  inputScript: Script;
  /** The resolved output language ("same" → the input language). */
  target: Language;
  /** True when the user chose an output language other than "Same as input". */
  explicitTarget: boolean;
  output: string;
}

export interface GuardResult {
  ok: boolean;
  reason: GuardFailure | null;
  expectedScript: Script | null;
  outputScript: Script;
}

/** English technical terms that must not be translated or transliterated in mixed Hindi-English text. */
export const TECHNICAL_TERMS = [
  "frontend",
  "backend",
  "api",
  "database",
  "deployment",
  "integration",
  "website",
  "server",
  "dashboard",
  "login",
  "email",
] as const;

const LATIN_EUROPEAN = new Set<Language>(["en", "fr", "de", "es", "pt", "it", "nl"]);
const MAX_FOREIGN_IN_LATIN = 0.15;
const MIN_DEVANAGARI_FOR_HINDI = 0.5;
const MIN_DEVANAGARI_FOR_MIXED = 0.15;
const MIN_SHARE_OTHER_SCRIPT = 0.5;

function termsIn(text: string): string[] {
  const lower = text.toLowerCase();
  return TECHNICAL_TERMS.filter((term) => new RegExp(`(^|[^a-z])${term}([^a-z]|$)`).test(lower));
}

export function checkScript(input: GuardInput): GuardResult {
  const counts = countScripts(input.output);
  const outputDetection = detectLanguage(input.output);
  const outputScript = outputDetection.script;
  const fail = (reason: GuardFailure, expectedScript: Script | null): GuardResult => ({
    ok: false,
    reason,
    expectedScript,
    outputScript,
  });
  const pass = (expectedScript: Script | null): GuardResult => ({
    ok: true,
    reason: null,
    expectedScript,
    outputScript,
  });

  // Too little text to judge.
  if (counts.total < 3) return pass(null);

  const expected: Script | null = input.explicitTarget
    ? LANGUAGE_SCRIPT[input.target]
    : input.inputScript === "other"
      ? null
      : input.inputScript;
  if (expected === null) return pass(null);

  // ---- Script ----
  if (expected === "latin") {
    if (1 - scriptShare(counts, "latin") > MAX_FOREIGN_IN_LATIN) return fail("script-changed", expected);
  } else if (expected === "devanagari") {
    if (scriptShare(counts, "devanagari") < MIN_DEVANAGARI_FOR_HINDI) return fail("script-changed", expected);
  } else if (expected === "mixed") {
    if (scriptShare(counts, "devanagari") < MIN_DEVANAGARI_FOR_MIXED) return fail("script-changed", expected);
  } else if (scriptShare(counts, expected) < MIN_SHARE_OTHER_SCRIPT) {
    return fail("script-changed", expected);
  }

  // ---- English technical terms in Hindi / mixed text (same language only) ----
  if (!input.explicitTarget && (input.inputLanguage === "mixed" || input.inputLanguage === "hi")) {
    const outputLower = input.output.toLowerCase();
    if (termsIn(input.input).some((term) => !outputLower.includes(term)))
      return fail("terms-translated", expected);
  }

  // ---- Language within Latin script ----
  const target = input.target;
  const words = latinWords(input.output);
  if (target === "hinglish") {
    // Romanized Hindi must still contain Hindi words (not turned into English).
    if (words.length >= 4 && scoreHinglish(words).strong === 0) return fail("language-changed", expected);
  } else if (LATIN_EUROPEAN.has(target) && !outputDetection.uncertain) {
    const outLanguage = outputDetection.language;
    if (outLanguage !== target && (LATIN_EUROPEAN.has(outLanguage) || outLanguage === "hinglish")) {
      return fail("language-changed", expected);
    }
  }
  return pass(expected);
}
