/**
 * TypeEase AI - Floating assistant popup: state (main → popup) and actions (popup → main, Zod-validated).
 * The popup renderer is a pure view of PopupState; main owns all state and logic.
 */
import { z } from "zod";
import type { AIErrorKind } from "../ai/errors";
import {
  type Language,
  type Script,
  OutputLanguageSchema,
  type OutputLanguage,
  VariationSchema,
  type Variation,
  WritingModeSchema,
  type WritingMode,
} from "../ai/types";

export type PopupPhase = "hidden" | "loading" | "streaming" | "result" | "error" | "too-short" | "too-long";

export interface PopupState {
  /** Increments for every new selection session; the renderer replays the open animation only on a new open. */
  sessionId: number;
  visible: boolean;
  /** True while the close animation plays. */
  closing: boolean;
  phase: PopupPhase;
  /** The captured selection (needed for Show Changes). Lives in memory only. */
  original: string;
  output: string;
  mode: WritingMode;
  variation: Variation | null;
  /** Input language: local detection first, then confirmed by the AI model ("ai"). */
  inputLanguage: Language;
  inputScript: Script;
  languageSource: "device" | "ai";
  languageUncertain: boolean;
  outputLanguage: OutputLanguage;
  showChanges: boolean;
  pinned: boolean;
  /** False once the target selection/window is no longer valid (only Copy remains). */
  selectionValid: boolean;
  /** Mock translation note when the output language differs and no curated translation exists. */
  note: string | null;
  error: string | null;
  /** Error category (copy in shared/ai/errors.ts). */
  errorKind: AIErrorKind | null;
  canRetry: boolean;
  /** Rate limit: Retry is disabled until this time (epoch ms). */
  retryAt: number | null;
  /** Shown with a result, e.g. "Language may have changed". */
  warning: string | null;
  /** Variation chips work only with the mock provider for now (real variations: a later stage). */
  variationsAvailable: boolean;
  copied: boolean;
  /** Stage 6: Apply progress. "blocked" = safety check failed (Copy offered); "failed" = auto-copied instead. */
  applyStatus: "idle" | "applying" | "applied" | "blocked" | "failed";
  /** Headline shown for a blocked/failed Apply. */
  applyMessage: string | null;
  appName: string | null;
  /** Placement relative to the selection; the renderer keeps the card edge next to the selection. */
  placement: "below" | "above";
  reduceMotion: boolean;
}

export const INITIAL_POPUP_STATE: PopupState = {
  sessionId: 0,
  visible: false,
  closing: false,
  phase: "hidden",
  original: "",
  output: "",
  mode: "improve",
  variation: null,
  inputLanguage: "unknown",
  inputScript: "other",
  languageSource: "device",
  languageUncertain: true,
  outputLanguage: "same",
  showChanges: false,
  pinned: false,
  selectionValid: true,
  note: null,
  error: null,
  errorKind: null,
  canRetry: false,
  retryAt: null,
  warning: null,
  variationsAvailable: true,
  copied: false,
  applyStatus: "idle",
  applyMessage: null,
  appName: null,
  placement: "below",
  reduceMotion: false,
};

/** Everything the popup renderer may ask for. Strict: unknown fields are rejected. */
export const PopupActionSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("set-mode"), mode: WritingModeSchema }).strict(),
  z.object({ type: z.literal("set-variation"), variation: VariationSchema.nullable() }).strict(),
  z.object({ type: z.literal("set-output-language"), language: OutputLanguageSchema }).strict(),
  z.object({ type: z.literal("toggle-changes") }).strict(),
  z.object({ type: z.literal("toggle-pin") }).strict(),
  z.object({ type: z.literal("copy") }).strict(),
  z.object({ type: z.literal("apply") }).strict(),
  z.object({ type: z.literal("retry") }).strict(),
  z.object({ type: z.literal("close") }).strict(),
  z.object({ type: z.literal("open-app") }).strict(),
  z.object({ type: z.literal("open-settings") }).strict(),
  z.object({ type: z.literal("resize"), height: z.number().finite().min(40).max(2000) }).strict(),
  z
    .object({
      type: z.literal("drag"),
      phase: z.enum(["start", "move", "end"]),
      screenX: z.number().finite(),
      screenY: z.number().finite(),
    })
    .strict(),
]);
export type PopupAction = z.infer<typeof PopupActionSchema>;

/** Popup card geometry (DIP). The window adds transparent insets around the card for its shadow. */
export const POPUP_CARD_WIDTH = 380;
export const POPUP_MIN_HEIGHT = 180;
export const POPUP_MAX_HEIGHT = 380;
export const POPUP_INSETS = { top: 8, right: 16, bottom: 24, left: 16 } as const;

/** Selection length rules for generation (product plan): ≥ 3 words and ≥ 12 characters; ≤ 4,000 characters. */
export const MIN_WORDS = 3;
export const MIN_CHARS = 12;
export const MAX_CHARS = 4_000;

export function validateLength(text: string): "ok" | "too-short" | "too-long" {
  const trimmed = text.trim();
  if (trimmed.length > MAX_CHARS) return "too-long";
  const words = trimmed.split(/\s+/).filter(Boolean).length;
  return words < MIN_WORDS || trimmed.length < MIN_CHARS ? "too-short" : "ok";
}

export type { Language, OutputLanguage, Script, Variation, WritingMode };
