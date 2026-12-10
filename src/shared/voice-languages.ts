/** Spoken hints and preferred output are separate, saved voice preferences. */
import { z } from "zod";

// ISO-639-1 hints supported by the existing multilingual transcription routes.
export const VoiceSpokenSchema = z.enum(["auto", "en", "hi", "mixed", "ur", "ar", "fr", "es", "de", "ta"]);
export const VoiceOutputSchema = z.enum([
  "preserve",
  "en",
  "hi",
  "hinglish",
  "ur",
  "gu",
  "bn",
  "pa",
  "ta",
  "ar",
  "fr",
  "es",
]);
export const VOICE_SPOKEN_LABELS: Record<z.infer<typeof VoiceSpokenSchema>, string> = {
  auto: "Auto detect",
  en: "English",
  hi: "Hindi",
  mixed: "Hindi + English (auto detect)",
  ur: "Urdu",
  ar: "Arabic",
  fr: "French",
  es: "Spanish",
  de: "German",
  ta: "Tamil",
};
export const VOICE_OUTPUT_LABELS: Record<z.infer<typeof VoiceOutputSchema>, string> = {
  preserve: "Keep original transcript",
  en: "English",
  hi: "Hindi (Devanagari)",
  hinglish: "Hinglish (Roman Hindi)",
  ur: "Urdu — Perso-Arabic (اردو)",
  gu: "Gujarati — ગુજરાતી",
  bn: "Bengali — বাংলা",
  pa: "Punjabi — ਗੁਰਮੁਖੀ",
  ta: "Tamil — தமிழ்",
  ar: "Arabic — العربية",
  fr: "French",
  es: "Spanish",
};
export const VOICE_LANGUAGE_DEFAULTS = { language: "auto", output: "preserve" } as const;
