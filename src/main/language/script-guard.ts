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
import { compareMorningClock } from "./voice-clock";
import { detectLanguage } from "./detector";
import { countScripts, scriptShare } from "./scripts";
import { latinWords, scoreHinglish } from "./hinglish-lexicon";
import { TRANSLITERATION, type TransliterationDirection } from "../../shared/ai/transliteration";

export type GuardFailure = "script-changed" | "language-changed" | "terms-translated" | "source-changed";

export interface GuardInput {
  voiceOutput?: boolean;
  transliterationDirection?: TransliterationDirection;
  protectedTerms?: string[];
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

// A copied URL can outweigh an entire Hindi sentence. Exclude only exact source
// occurrences from the prose ratio. New, changed and extra URLs still count.
function hasHindiProse(input: GuardInput): boolean {
  if (!input.explicitTarget || input.target !== "hi") return false;
  const url = /https?:\/\/[^\s<>"।]+/gi;
  const copies = new Map<string, number>();
  for (const token of input.input.match(url) ?? []) copies.set(token, (copies.get(token) ?? 0) + 1);
  if (!copies.size) return false;
  const prose = input.output.replace(url, (token) => {
    const count = copies.get(token);
    if (!count) return token;
    copies.set(token, count - 1);
    return " ";
  });
  const counts = countScripts(prose);
  return counts.devanagari >= 3 && scriptShare(counts, "devanagari") >= MIN_DEVANAGARI_FOR_HINDI;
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

  // Voice insertion must never accept a known wrong script, even in a short answer.
  // This is a conservative local check, not a semantic translation-quality proof.
  if (input.voiceOutput) {
    const expected = LANGUAGE_SCRIPT[input.target];
    const terms = [...TECHNICAL_TERMS, ...(input.protectedTerms ?? [])].flatMap((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return input.input.match(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu")) ?? [];
    });
    const clock = input.explicitTarget && input.target === "en"
      ? compareMorningClock(input.input, input.output) : undefined;
    if (clock === null) return fail("source-changed", expected);
    const tokens =
      (clock?.source ?? input.input).match(
        /```[\s\S]*?```|`[^`]+`|https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[a-z]+|\{\{[^}]+\}\}|\d+(?:[.,:/-]\d+)*/gi,
      ) ?? [];
    if (tokens.some((token) => !(clock?.output ?? input.output).includes(token))) return fail("source-changed", expected);
    if (terms.some((term) => !input.output.includes(term))) return fail("terms-translated", expected);
    if (!input.explicitTarget) return checkScript({ ...input, voiceOutput: false });
    let prose = input.output;
    for (const term of [...terms, ...tokens].sort((a, b) => b.length - a.length))
      prose = prose.split(term).join("");
    const remaining = countScripts(prose);
    if (!remaining.total) return pass(expected);
    const share = scriptShare(remaining, expected);
    if (expected === "latin") {
      if (share !== 1) return fail("script-changed", expected);
    } else {
      // Latin names/technical vocabulary may remain, but unrelated scripts may not.
      if (share === 0 || remaining.total - remaining.latin - share * remaining.total > 0.01)
        return fail("script-changed", expected);
      if (share < 0.5 && latinWords(prose).length >= 4) return fail("language-changed", expected);
    }
    const words = latinWords(prose);
    if (input.target === "hinglish" && words.length >= 4 && scoreHinglish(words).strong === 0)
      return fail("language-changed", expected);
    if (input.target === "en" && scoreHinglish(words).strong > 0) return fail("language-changed", expected);
    if (LATIN_EUROPEAN.has(input.target)) {
      for (const sentence of prose.split(/[.!?\n]+/)) {
        const detected = detectLanguage(sentence);
        if (
          !detected.uncertain &&
          detected.language !== input.target &&
          (LATIN_EUROPEAN.has(detected.language) || detected.language === "hinglish")
        )
          return fail("language-changed", expected);
      }
    }
    return pass(expected);
  }

  // Only an explicitly validated transliteration request authorizes this script change.
  if (input.transliterationDirection) {
    const direction = TRANSLITERATION[input.transliterationDirection];
    const protectedTerms = [...TECHNICAL_TERMS, ...(input.protectedTerms ?? [])].flatMap((term) => {
      const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      return input.input.match(new RegExp(`(?<![\\p{L}\\p{N}_])${escaped}(?![\\p{L}\\p{N}_])`, "giu")) ?? [];
    });
    const tokens = input.input.match(/https?:\/\/[^\s]+|[\w.+-]+@[\w.-]+\.[a-z]+|\d+(?:[.,:/-]\d+)*/gi) ?? [];
    if (tokens.some((token) => !input.output.includes(token)))
      return fail("source-changed", direction.targetScript);
    if (protectedTerms.some((term) => input.input.includes(term) && !input.output.includes(term)))
      return fail("terms-translated", direction.targetScript);
    let source = input.input;
    let output = input.output;
    for (const term of [...protectedTerms, ...tokens].sort((a, b) => b.length - a.length)) {
      source = source.split(term).join("");
      output = output.split(term).join("");
    }
    if (direction.targetScript === "latin") {
      if (/[\p{Script=Devanagari}\p{Script=Arabic}]/u.test(output)) return fail("script-changed", "latin");
    } else if (
      (/\p{Script=Devanagari}/u.test(source) || scoreHinglish(latinWords(source)).strong > 0) &&
      !/\p{Script=Devanagari}/u.test(output)
    ) {
      return fail("script-changed", "devanagari");
    }
    return pass(direction.targetScript);
  }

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
    if (scriptShare(counts, "devanagari") < MIN_DEVANAGARI_FOR_HINDI && !hasHindiProse(input))
      return fail("script-changed", expected);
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
