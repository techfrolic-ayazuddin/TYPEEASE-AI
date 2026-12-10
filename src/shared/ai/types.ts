/**
 * TypeEase AI - Writing modes, variations, languages and scripts shared by main (providers, detection)
 * and the popup UI.
 */
import { z } from "zod";

export const WritingModeSchema = z.enum([
  "improve",
  "grammar",
  "professional",
  "friendly",
  "simplify",
  "shorten",
  "rewrite",
  "expand",
  "change-tone",
  "custom-instructions",
  "smart-reply",
  "summarize",
  "explain",
  "transliterate",
]);
export const DefaultWritingModeSchema = WritingModeSchema.exclude([
  "custom-instructions",
  "smart-reply",
  "summarize",
  "explain",
  "transliterate",
]);
export type WritingMode = z.infer<typeof WritingModeSchema>;

/**
 * Stage 8: AI variations of the result. A variation replaces the writing mode's style instruction (it is a
 * self-contained rewrite of the original), so "Professional" the chip and "Professional" the mode produce the
 * same kind of text; the chips live next to each other in one list for quick comparison.
 */
export const VariationSchema = z.enum(["professional", "friendly", "simple", "polite", "concise", "natural"]);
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

/**
 * Output language choice in the popup: "same" keeps the input language and script. Every language the
 * on-device detector identifies is also a valid target (all LANGUAGE_CODES except "unknown").
 */
export const OUTPUT_LANGUAGE_CODES = [
  "same",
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
] as const;
export const OutputLanguageSchema = z.enum(OUTPUT_LANGUAGE_CODES);
export type OutputLanguage = z.infer<typeof OutputLanguageSchema>;

/** The language's own name, shown next to the English label in the language list (clear for native readers). */
export const NATIVE_LANGUAGE_NAME: Partial<Record<Language, string>> = {
  hi: "हिन्दी",
  fr: "Français",
  de: "Deutsch",
  es: "Español",
  pt: "Português",
  it: "Italiano",
  nl: "Nederlands",
  ar: "العربية",
  ur: "اردو",
  bn: "বাংলা",
  pa: "ਪੰਜਾਬੀ",
  gu: "ગુજરાતી",
  ta: "தமிழ்",
  ru: "Русский",
  uk: "Українська",
  zh: "中文",
  ja: "日本語",
  ko: "한국어",
};

export const WRITING_MODES: Array<{ id: WritingMode; label: string }> = [
  { id: "improve", label: "Improve" },
  { id: "grammar", label: "Fix Grammar" },
  { id: "professional", label: "Professional" },
  { id: "friendly", label: "Friendly" },
];

export const MORE_ACTIONS: Array<{ id: WritingMode; label: string }> = [
  { id: "simplify", label: "Simplify" },
  { id: "shorten", label: "Shorten" },
  { id: "rewrite", label: "Rewrite" },
  { id: "expand", label: "Expand" },
  { id: "change-tone", label: "Change Tone" },
];
export const ToneSchema = z.enum(["polite", "confident", "apologetic", "persuasive", "concise"]);
export type Tone = z.infer<typeof ToneSchema>;
export const ALL_ACTIONS = [...WRITING_MODES, ...MORE_ACTIONS];

export const VARIATIONS: Array<{ id: Variation; label: string }> = [
  { id: "professional", label: "Professional" },
  { id: "friendly", label: "Friendly" },
  { id: "simple", label: "Simple" },
  { id: "polite", label: "Polite" },
  { id: "concise", label: "Concise" },
  { id: "natural", label: "Natural" },
];

export interface OutputLanguageOption {
  id: OutputLanguage;
  label: string;
  /** The language's own name, when it differs from the English label. */
  native: string | null;
  /** "frequent" options come first; "more" options follow, alphabetically, after a divider. */
  group: "frequent" | "more";
}

/** The four most used choices, in this order, before every other language. */
export const FREQUENT_OUTPUT_LANGUAGES: readonly OutputLanguage[] = ["same", "en", "hi", "hinglish"];

export const OUTPUT_LANGUAGES: OutputLanguageOption[] = [
  ...FREQUENT_OUTPUT_LANGUAGES.map((id) => languageOption(id, "frequent")),
  ...OUTPUT_LANGUAGE_CODES.filter((id) => !FREQUENT_OUTPUT_LANGUAGES.includes(id))
    .map((id) => languageOption(id, "more"))
    .sort((a, b) => a.label.localeCompare(b.label, "en")),
];

function languageOption(id: OutputLanguage, group: OutputLanguageOption["group"]): OutputLanguageOption {
  if (id === "same") return { id, label: "Same as input", native: null, group };
  return { id, label: LANGUAGE_LABEL[id], native: NATIVE_LANGUAGE_NAME[id] ?? null, group };
}

/** The language the result is written in. "same" keeps the input language (possibly "unknown"). */
export function resolveOutputLanguage(output: OutputLanguage, input: Language): Language {
  return output === "same" ? input : output;
}
