/** Explicit Hindi script conversions; these identifiers also isolate generation caches. */
import { z } from "zod";
export const TransliterationDirectionSchema = z.enum(["hi-latin-to-deva", "hi-deva-to-latin"]);
export type TransliterationDirection = z.infer<typeof TransliterationDirectionSchema>;
export const TRANSLITERATION = {
  "hi-latin-to-deva": {
    label: "Roman Hindi → देवनागरी",
    language: "hi",
    sourceScript: "latin",
    targetScript: "devanagari",
  },
  "hi-deva-to-latin": {
    label: "देवनागरी → Roman Hindi",
    language: "hinglish",
    sourceScript: "devanagari",
    targetScript: "latin",
  },
} as const;
