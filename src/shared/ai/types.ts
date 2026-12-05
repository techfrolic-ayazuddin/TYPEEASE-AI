/**
 * TypeEase AI - Writing modes, variations, languages and scripts shared by main (providers, detection)
 * and the popup UI.
 */
import { z } from "zod";

export const WritingModeSchema = z.enum(["improve", "grammar", "professional", "friendly"]);
export type WritingMode = z.infer<typeof WritingModeSchema>;

export const VariationSchema = z.enum(["simple", "polite", "concise", "natural"]);
export type Variation = z.infer<typeof VariationSchema>;

/**
 * Languages TypeEase AI detects and writes. "mixed" = Hindi (Devanagari) mixed with English (Latin);
 * "hinglish" = Hindi written in Latin letters (often with English words); "unknown" = not sure (the AI
 * model identifies it).
 */
export const LANGUAGE_CODES = [
  "en",
  "hi",
  "hinglish",
  "mixed",
  "fr",
  "de",
  "es",
  "pt",
  "it",
  "nl",
  "ar",
  "ur",
  "bn",
  "pa",
  "gu",
  "ta",
  "ru",
  "uk",
  "zh",
  "ja",
  "ko",
  "unknown",
] as const;
export const LanguageSchema = z.enum(LANGUAGE_CODES);
export type Language = z.infer<typeof LanguageSchema>;

/** Writing systems. "cjk" covers Han, Kana and Hangul; "mixed" = Devanagari + Latin. */
export const SCRIPTS = [
  "latin",
  "devanagari",
  "arabic",
  "bengali",
  "gurmukhi",
  "gujarati",
  "tamil",
  "cyrillic",
  "cjk",
  "mixed",
  "other",
] as const;
export const ScriptSchema = z.enum(SCRIPTS);
export type Script = z.infer<typeof ScriptSchema>;

export const LANGUAGE_LABEL: Record<Language, string> = {
  en: "English",
  hi: "Hindi",
  hinglish: "Hinglish",
  mixed: "Hindi + English",
  fr: "French",
  de: "German",
  es: "Spanish",
  pt: "Portuguese",
  it: "Italian",
  nl: "Dutch",
  ar: "Arabic",
  ur: "Urdu",
  bn: "Bengali",
  pa: "Punjabi",
  gu: "Gujarati",
  ta: "Tamil",
  ru: "Russian",
  uk: "Ukrainian",
  zh: "Chinese",
  ja: "Japanese",
  ko: "Korean",
  unknown: "Auto",
};

/** The script a language is normally written in (TypeEase output rules). */
export const LANGUAGE_SCRIPT: Record<Language, Script> = {
  en: "latin",
  hi: "devanagari",
  hinglish: "latin",
  mixed: "mixed",
  fr: "latin",
  de: "latin",
  es: "latin",
  pt: "latin",
  it: "latin",
  nl: "latin",
  ar: "arabic",
  ur: "arabic",
  bn: "bengali",
  pa: "gurmukhi",
  gu: "gujarati",
  ta: "tamil",
  ru: "cyrillic",
  uk: "cyrillic",
  zh: "cjk",
  ja: "cjk",
  ko: "cjk",
  unknown: "other",
};

export const SCRIPT_LABEL: Record<Script, string> = {
  latin: "Latin",
  devanagari: "Devanagari",
  arabic: "Arabic",
  bengali: "Bengali",
  gurmukhi: "Gurmukhi",
  gujarati: "Gujarati",
  tamil: "Tamil",
  cyrillic: "Cyrillic",
  cjk: "CJK",
  mixed: "Devanagari + Latin",
  other: "Other",
};

/** Output language choice in the popup: "same" keeps the input language and script. */
export const OUTPUT_LANGUAGE_CODES = [
  "same",
  "en",
  "hi",
  "hinglish",
  "fr",
  "de",
  "es",
  "pt",
  "it",
  "ar",
  "ur",
  "bn",
  "pa",
  "gu",
  "ta",
  "ru",
  "zh",
  "ja",
  "ko",
] as const;
export const OutputLanguageSchema = z.enum(OUTPUT_LANGUAGE_CODES);
export type OutputLanguage = z.infer<typeof OutputLanguageSchema>;

export const WRITING_MODES: Array<{ id: WritingMode; label: string }> = [
  { id: "improve", label: "Improve" },
  { id: "grammar", label: "Fix Grammar" },
  { id: "professional", label: "Professional" },
  { id: "friendly", label: "Friendly" },
];

export const VARIATIONS: Array<{ id: Variation; label: string }> = [
  { id: "simple", label: "Simple" },
  { id: "polite", label: "Polite" },
  { id: "concise", label: "Concise" },
  { id: "natural", label: "Natural" },
];

/** The first four are the primary choices; the rest are listed after a divider. */
export const OUTPUT_LANGUAGES: Array<{ id: OutputLanguage; label: string; primary: boolean }> =
  OUTPUT_LANGUAGE_CODES.map((id, index) => ({
    id,
    label: id === "same" ? "Same as input" : LANGUAGE_LABEL[id],
    primary: index < 4,
  }));

/** The language the result is written in. "same" keeps the input language (possibly "unknown"). */
export function resolveOutputLanguage(output: OutputLanguage, input: Language): Language {
  return output === "same" ? input : output;
}
