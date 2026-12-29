import { TransliterationDirectionSchema, type TransliterationDirection } from "../ai/transliteration";
import { ContentSubtypeSchema, validContentSubtype, type ContentSubtype } from "../ai/content-actions";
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
  ToneSchema,
  type Tone,
  WritingModeSchema,
  type WritingMode,
} from "../ai/types";

export type PopupPhase =
  "hidden" | "loading" | "streaming" | "result" | "error" | "too-short" | "too-long" | "choose-action";

/** A "More variations" result as the renderer sees it (no text until selected). */
export interface AlternativeChip {
  id: string;
  label: string;
}

/** Alternative ids are "variation-1", "variation-2", … (bounded so the action schema stays strict). */
export const AlternativeIdSchema = z.string().regex(/^variation-\d{1,2}$/);

import { CustomInstructionSchema } from "../settings/writing-style";

export interface PopupState {
  transliterationDirection: TransliterationDirection | null;
  contentSubtype: ContentSubtype | null;
  customReply: boolean;
  readOnly: boolean;
  /** One or two words: the user picks the action, so no request is sent for them automatically. */
  shortText: boolean;
  /** The popup window has keyboard focus. */
  keyboard: boolean;
  /** The capture shortcut that opened this popup. Pressing it again gives the popup keyboard focus. */
  keyboardHint: string | null;
  /** The current request is taking longer than usual. */
  slow: boolean;
  alternativesSlow: boolean;
  editingInstructions: boolean;
  customInstruction: string;
  preferredLanguage: OutputLanguage;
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
  tone: Tone;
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
  /** Display name of the provider the failed request used, for provider-specific error copy. */
  planUsage?: "active" | "disabled";
  providerName: string | null;
  canRetry: boolean;
  /** A result from this session was on screen before the failure, and can be shown again. */
  canRestore: boolean;
  /** Rate limit or rejected key: Retry is disabled until this time (epoch ms). */
  retryAt: number | null;
  /** Shown with a result, e.g. "Language may have changed". */
  warning: string | null;
  /** Whether the active provider backs the variation chips (every real provider since Stage 8). */
  variationsAvailable: boolean;
  /**
   * Stage 8 "More variations" for the current mode + output language. Only ids and labels reach the
   * renderer; the texts stay in main until one is selected (then it becomes `output`).
   */
  alternatives: AlternativeChip[];
  alternativesStatus: "idle" | "loading" | "ready" | "error";
  /** Inline message when More variations failed; the current result stays usable. */
  alternativesError: string | null;
  /** The selected alternative's id ("variation-1"), or null when a mode/variation result is shown. */
  selectedAlternative: string | null;
  /** The tallest card (DIP) that fits the current display's work area; the card never grows beyond it. */
  maxCardHeight: number;
  copied: boolean;
  /** Apply progress. A blocked or failed replacement leaves Copy Instead available. */
  applyStatus: "idle" | "applying" | "applied" | "blocked" | "failed";
  /** Headline shown for a blocked/failed Apply. */
  applyMessage: string | null;
  applyAdvice?: string;
  copyFailed?: boolean;
  appName: string | null;
  /** Placement relative to the selection; the renderer keeps the card edge next to the selection. */
  placement: "below" | "above";
  reduceMotion: boolean;
}

export const INITIAL_POPUP_STATE: PopupState = {
  transliterationDirection: null,
  contentSubtype: null,
  customReply: false,
  readOnly: false,
  shortText: false,
  keyboard: false,
  keyboardHint: null,
  slow: false,
  alternativesSlow: false,
  editingInstructions: false,
  customInstruction: "",
  preferredLanguage: "same",
  sessionId: 0,
  visible: false,
  closing: false,
  phase: "hidden",
  original: "",
  output: "",
  mode: "improve",
  tone: "polite",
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
  providerName: null,
  canRetry: false,
  canRestore: false,
  retryAt: null,
  warning: null,
  variationsAvailable: true,
  alternatives: [],
  alternativesStatus: "idle",
  alternativesError: null,
  selectedAlternative: null,
  maxCardHeight: 420,
  copied: false,
  applyStatus: "idle",
  applyMessage: null,
  appName: null,
  placement: "below",
  reduceMotion: false,
};

/** Everything the popup renderer may ask for. Strict: unknown fields are rejected. */
export const PopupActionSchema = z
  .discriminatedUnion("type", [
    z
      .object({
        type: z.literal("transliterate"),
        sessionId: z.number().int().positive(),
        direction: TransliterationDirectionSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("content-action"),
        sessionId: z.number().int().positive(),
        mode: z.enum(["smart-reply", "summarize", "explain"]),
        subtype: ContentSubtypeSchema,
      })
      .strict(),
    z
      .object({
        type: z.literal("edit-instructions"),
        customReply: z.boolean().optional(),
        sessionId: z.number().int().positive(),
      })
      .strict(),
    z.object({ type: z.literal("cancel-instructions"), sessionId: z.number().int().positive() }).strict(),
    z
      .object({
        type: z.literal("custom-instructions"),
        sessionId: z.number().int().positive(),
        instruction: CustomInstructionSchema,
        language: OutputLanguageSchema,
      })
      .strict(),
    z.object({ type: z.literal("set-mode"), mode: WritingModeSchema, tone: ToneSchema.optional() }).strict(),
    z.object({ type: z.literal("set-variation"), variation: VariationSchema.nullable() }).strict(),
    z.object({ type: z.literal("set-output-language"), language: OutputLanguageSchema }).strict(),
    z.object({ type: z.literal("more-variations") }).strict(),
    z.object({ type: z.literal("select-alternative"), id: AlternativeIdSchema.nullable() }).strict(),
    z.object({ type: z.literal("toggle-changes") }).strict(),
    z.object({ type: z.literal("toggle-pin") }).strict(),
    z.object({ type: z.literal("copy") }).strict(),
    z.object({ type: z.literal("apply") }).strict(),
    z.object({ type: z.literal("retry") }).strict(),
    z.object({ type: z.literal("cancel") }).strict(),
    z.object({ type: z.literal("restore-result") }).strict(),
    z.object({ type: z.literal("close") }).strict(),
    z.object({ type: z.literal("open-app") }).strict(),
    z.object({ type: z.literal("manage-usage") }).strict(),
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
  ])
  .superRefine((action, ctx) => {
    if (action.type === "content-action" && !validContentSubtype(action.mode, action.subtype))
      ctx.addIssue({ code: "custom", message: "Subtype does not belong to this action", path: ["subtype"] });
  });
export type PopupAction = z.infer<typeof PopupActionSchema>;

/**
 * Popup card geometry (DIP). The window adds transparent insets around the card for its shadow. Width never
 * exceeds 380. Stage 8 raised the max height to 420 for the variation list; it is further capped by the
 * display's work area (PopupState.maxCardHeight).
 */
export const POPUP_CARD_WIDTH = 380;
export const POPUP_MIN_HEIGHT = 180;
export const POPUP_MAX_HEIGHT = 420;
export const POPUP_INSETS = { top: 8, right: 16, bottom: 24, left: 16 } as const;

/**
 * The one length rule for writing: at least one word and at most 4,000 characters. Detection, the popup, its
 * messages and the native helper all follow it. Settings only choose when the Improve button appears by itself.
 */
export const MAX_CHARS = 4_000;
/** Below either limit there is too little context to rewrite, so the user chooses what to do with the text. */
export const SHORT_TEXT_WORDS = 3;
export const SHORT_TEXT_CHARS = 12;
const wordSegmenter = new Intl.Segmenter(undefined, { granularity: "word" });

export function validateLength(text: string): "ok" | "too-short" | "too-long" {
  const trimmed = text.trim();
  if (trimmed.length > MAX_CHARS) return "too-long";
  return /\p{L}/u.test(trimmed) ? "ok" : "too-short"; // Numbers or symbols alone leave nothing to write.
}

/** A single word or a very short phrase: spelling and translation make sense, rewriting does not. */
export function isShortText(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < SHORT_TEXT_CHARS) return true;
  let words = 0; // Counted by the segmenter: Chinese, Japanese and Thai have no spaces between words.
  for (const part of wordSegmenter.segment(trimmed)) if (part.isWordLike && ++words >= SHORT_TEXT_WORDS) return false;
  return true;
}

export type { Language, OutputLanguage, Script, Variation, WritingMode };
