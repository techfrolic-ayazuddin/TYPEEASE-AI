/**
 * TypeEase AI - Local language detection (layer 1: fast, offline, free).
 *
 * 1. Count Unicode scripts. Non-Latin scripts decide directly (Devanagari ≥ 60 % → Hindi, Devanagari +
 *    Latin → mixed, Arabic → Urdu/Arabic, Bengali, Gurmukhi, Gujarati, Tamil, Cyrillic, CJK).
 * 2. Latin text: the Hinglish lexicon first, then tinyld for European languages.
 * 3. Short or ambiguous text returns "unknown" with low confidence: the AI model (layer 2) identifies the
 *    language and the popup badge is updated from its answer. No false confidence.
 */
import { detectAll } from "tinyld";
import type { Language, Script } from "../../shared/ai/types";
import { countScripts, dominantScript, ratio } from "./scripts";
import { latinWords, scoreHinglish } from "./hinglish-lexicon";

export interface LanguageDetection {
  language: Language;
  script: Script;
  /** 0..1 */
  confidence: number;
  /** True when the AI model should identify the language itself. */
  uncertain: boolean;
}

/** Latin-script languages tinyld may report that TypeEase names. */
const TINYLD_LANGUAGES: Partial<Record<string, Language>> = {
  en: "en",
  fr: "fr",
  de: "de",
  es: "es",
  pt: "pt",
  it: "it",
  nl: "nl",
};

/** Letters typical of Urdu (absent from Arabic). */
const URDU_LETTERS = /[ٹڈڑںھہےۓ]/;
const UKRAINIAN_LETTERS = /[іїєґІЇЄҐ]/;

const MIN_LATIN_LETTERS = 15;
const MIN_LATIN_WORDS = 3;

function result(language: Language, script: Script, confidence: number): LanguageDetection {
  const rounded = Math.round(confidence * 100) / 100;
  return { language, script, confidence: rounded, uncertain: language === "unknown" || rounded < 0.5 };
}

export function detectLanguage(text: string): LanguageDetection {
  const counts = countScripts(text);
  if (counts.total === 0) return result("unknown", "other", 0);
  const script = dominantScript(counts);

  switch (script) {
    case "devanagari":
      return result("hi", script, Math.max(0.6, ratio(counts.devanagari, counts)));
    case "mixed":
      return result("mixed", script, 0.8);
    case "arabic":
      return URDU_LETTERS.test(text) ? result("ur", script, 0.85) : result("ar", script, 0.7);
    case "bengali":
      return result("bn", script, 0.9);
    case "gurmukhi":
      return result("pa", script, 0.95);
    case "gujarati":
      return result("gu", script, 0.95);
    case "tamil":
      return result("ta", script, 0.95);
    case "cyrillic":
      return UKRAINIAN_LETTERS.test(text) ? result("uk", script, 0.8) : result("ru", script, 0.7);
    case "cjk":
      if (counts.hangul >= counts.han && counts.hangul > 0) return result("ko", script, 0.95);
      if (counts.kana > 0) return result("ja", script, 0.95);
      return result("zh", script, 0.85);
    case "latin":
      return detectLatin(text, counts.latin);
    default:
      return result("unknown", script, 0);
  }
}

function detectLatin(text: string, latinLetters: number): LanguageDetection {
  const words = latinWords(text);
  const hinglish = scoreHinglish(words);
  if (hinglish.isHinglish) return result("hinglish", "latin", hinglish.confidence);

  // Too little text for a statistical guess: let the AI model decide.
  if (latinLetters < MIN_LATIN_LETTERS || words.length < MIN_LATIN_WORDS)
    return result("unknown", "latin", 0);

  const [top, second] = detectAll(text);
  const language = top ? TINYLD_LANGUAGES[top.lang] : undefined;
  if (!top || !language) return result("unknown", "latin", 0);
  const margin = second ? top.accuracy / Math.max(second.accuracy, 1e-6) : Infinity;
  const confident = top.accuracy >= 0.25 && margin >= 3;
  // Some Hindi words but below the rule: do not claim English with confidence.
  if (hinglish.strong >= 1 && language === "en" && hinglish.ratio >= 0.15)
    return result("unknown", "latin", 0.3);
  return confident
    ? result(language, "latin", Math.min(0.99, 0.5 + top.accuracy / 2))
    : result("unknown", "latin", 0.3);
}

/** tinyld builds its tables on first use (~10 ms); call once at startup so the first popup is instant. */
export function warmUpDetector(): void {
  detectLanguage("TypeEase warms up the language detector before the first selection.");
}
