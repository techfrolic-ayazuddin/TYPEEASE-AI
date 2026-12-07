/**
 * TypeEase AI - The ONLY place that names OpenAI models.
 *
 * Chosen from OpenAI's official model pages (developers.openai.com/api/docs/models, checked 2026-12-04):
 *   - gpt-6-luna: "most efficient model for focused, high-volume tasks"; Responses API, streaming,
 *     Structured Outputs; reasoning.effort supports "none". $0.10 / $0.50 per 1M input/output tokens.
 *   - gpt-6.1-terra: "fast, efficient model" for "clear, natural writing"; Responses API, streaming,
 *     Structured Outputs; reasoning.effort supports "none". $1 / $5 per 1M tokens.
 * Older IDs in the SDK's type list (gpt-5.4-nano, gpt-5-mini, gpt-4.1-mini) are marked deprecated there.
 * gpt-6.2-sol / gpt-6.2-astra reject reasoning effort "none" and cost more; not needed for rewriting.
 *
 * Rewriting needs no reasoning, so effort "none" keeps latency low and reasoning tokens out of the
 * output budget. To change a model, edit this file only (Settings → AI and the popup read it).
 */
import type { ModelTier } from "../../../shared/settings/settings";

export interface ModelConfig {
  tier: ModelTier;
  id: string;
  label: string;
  description: string;
  reasoningEffort: "none" | "low" | "medium" | null;
  /** Hard cap for max_output_tokens (cost control). */
  maxOutputTokensCap: number;
}

export const MODELS: Record<ModelTier, ModelConfig> = {
  fast: {
    tier: "fast",
    id: "gpt-6-luna",
    label: "Fast",
    description: "Quick, low-cost edits (recommended)",
    reasoningEffort: "none",
    maxOutputTokensCap: 8192,
  },
  quality: {
    tier: "quality",
    id: "gpt-6.1-terra",
    label: "Quality",
    description: "More natural rewriting, about 10× the cost",
    reasoningEffort: "none",
    maxOutputTokensCap: 8192,
  },
};

export const DEFAULT_MODEL_TIER: ModelTier = "fast";

/** Changing prompts invalidates cached results. 2 = Stage 8 variation instructions. */
export const PROMPT_VERSION = 4;

/** Rough token estimate: ~4 Latin characters per token; other scripts ~1.5 characters per token. */
export function estimateTokens(text: string): number {
  let latin = 0;
  let other = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0)!;
    if (cp < 0x250) latin++;
    else other++;
  }
  return Math.ceil(latin / 4 + other / 1.5);
}

/**
 * Output budget ≈ input tokens × 2 + 200 (× 3 when translating into a non-Latin script, which needs more
 * tokens), at least 256, at most the model cap.
 */
export function maxOutputTokens(text: string, cap: number, translatingToNonLatin = false): number {
  const factor = translatingToNonLatin ? 3 : 2;
  return Math.min(cap, Math.max(256, estimateTokens(text) * factor + 200));
}

/** Output budget for `count` alternatives in one JSON answer: one result's budget × count, same cap. */
export function alternativesOutputTokens(
  text: string,
  cap: number,
  count: number,
  translatingToNonLatin = false,
): number {
  return Math.min(cap, maxOutputTokens(text, cap, translatingToNonLatin) * count + 64);
}
