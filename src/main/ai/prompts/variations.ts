/**
 * TypeEase AI - Variation instructions (Stage 8). A variation is a self-contained rewrite of the ORIGINAL
 * selection in a given style; it replaces the writing mode's style instruction. Every variation also fixes
 * grammar, spelling and punctuation, so each one is a finished, usable result. The language rules are added
 * separately by the prompt builder, so variations keep the input language and script like every other mode.
 */
import type { Variation } from "../../../shared/ai/types";

export const VARIATION_PROMPTS: Record<Variation, string> = {
  professional: `Variation: Professional.
Rewrite the text in a clear, polite, professional business tone suitable for work e-mail and chat. Fix grammar, spelling and punctuation. Do not add a greeting, subject line or signature.`,
  friendly: `Variation: Friendly.
Rewrite the text in warm, natural, friendly language, as a person would write to a colleague or friend. Fix grammar, spelling and punctuation. Do not add emojis unless the text already uses them.`,
  simple: `Variation: Simple.
Rewrite the text with simple, everyday words and short, clear sentences that anyone can understand. Fix grammar, spelling and punctuation. Keep every point the text makes.`,
  polite: `Variation: Polite.
Rewrite the text to be more polite and courteous: soften direct requests and demands and use considerate phrasing, without becoming overly formal or adding apologies that change the meaning. Fix grammar, spelling and punctuation.`,
  concise: `Variation: Concise.
Rewrite the text as briefly as possible: remove filler, repetition and unnecessary words while keeping every point, fact and request. Fix grammar, spelling and punctuation.`,
  natural: `Variation: Natural.
Rewrite the text so it sounds natural and fluent, the way a native speaker of the text's language would write it. Fix grammar, spelling, punctuation and awkward phrasing. Keep the user's tone and roughly the same length.`,
};
