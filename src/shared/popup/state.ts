import type { TransliterationDirection } from "../ai/transliteration";
import { isContentAction } from "../ai/content-actions";
import type { ContentSubtype } from "../ai/content-actions";
/**
 * TypeEase AI - Popup state transitions (pure reducer, unit tested). Main applies events and pushes the
 * resulting state to the popup renderer.
 */
import type { AIErrorKind } from "../ai/errors";
import type { Language, OutputLanguage, Script, Tone, Variation, WritingMode } from "../ai/types";
import { resolveAiErrorCopy } from "../ai/errors";
import {
  type AlternativeChip,
  INITIAL_POPUP_STATE,
  isShortText,
  POPUP_MAX_HEIGHT,
  type PopupState,
  validateLength,
} from "./types";

/** Everything that identifies a result on screen, so it can be shown again exactly as it was. */
export type ShownResult = Pick<
  PopupState,
  | "output" | "warning" | "mode" | "tone" | "variation" | "outputLanguage" | "selectedAlternative"
  | "transliterationDirection" | "contentSubtype" | "customReply" | "customInstruction"
>;

export type PopupEvent =
  | { type: "transliterate"; direction: TransliterationDirection }
  | { type: "content-action"; mode: "smart-reply" | "summarize" | "explain"; subtype: ContentSubtype }
  | { type: "read-only" }
  | { type: "await-action" }
  | { type: "instruction-editor"; editing: boolean; customReply?: boolean }
  | { type: "custom-instructions"; instruction: string }
  | { type: "preferred-language"; language: OutputLanguage }
  | {
      type: "open";
      sessionId: number;
      original: string;
      defaultMode?: WritingMode;
      inputLanguage: Language;
      inputScript: Script;
      languageUncertain: boolean;
      variationsAvailable: boolean;
      appName: string | null;
      placement: "below" | "above";
      reduceMotion: boolean;
      /** Tallest card that fits the display (DIP); defaults to POPUP_MAX_HEIGHT. */
      maxCardHeight?: number;
      keyboardHint?: string | null;
    }
  | {
      type: "open-error";
      sessionId: number;
      message: string;
      canRetry: boolean;
      placement: "below" | "above";
      reduceMotion: boolean;
      maxCardHeight?: number;
      keyboardHint?: string | null;
    }
  /** The popup window gained or lost keyboard focus. */
  | { type: "keyboard"; active: boolean }
  /** The request is still running after SLOW_REQUEST_MS. */
  | { type: "slow"; request: "result" | "alternatives" }
  /** The user cancelled a running request. The last good result comes back when there is one. */
  | { type: "cancelled"; result: ShownResult | null; providerName: string }
  /** Stage 8: a result already generated in this session is shown at once (no request, no loading flash). */
  | { type: "cached-result"; text: string; warning: string | null }
  | { type: "alternatives-started" }
  | { type: "alternatives-ready"; alternatives: AlternativeChip[] }
  | { type: "alternatives-failed"; message: string }
  /** Mode or output language changed: the alternatives belonged to the previous combination. */
  | { type: "alternatives-reset" }
  /** Show a "More variations" result (its text comes from main's session store). */
  | { type: "select-alternative"; id: string; text: string; warning: string | null }
  | { type: "generation-started"; note: string | null }
  /** The AI model identified the input language. */
  | { type: "language"; language: Language; script: Script }
  /** A retry replaces the streamed text (keeps the note). */
  | { type: "restart" }
  | { type: "delta"; text: string }
  | { type: "done"; text: string; warning?: string | null }
  | {
      type: "failed";
      kind: AIErrorKind;
      message: string;
      providerName?: string | null;
      canRetry: boolean;
      canRestore?: boolean;
      retryAt?: number | null;
    }
  /** Back to the last good result after a failure, with the choices that produced it. */
  | { type: "restore-result"; result: ShownResult }
  | { type: "set-mode"; mode: WritingMode; tone?: Tone }
  | { type: "set-variation"; variation: Variation | null }
  | { type: "set-output-language"; language: OutputLanguage }
  | { type: "toggle-changes" }
  | { type: "toggle-pin" }
  | { type: "selection-invalid" }
  | { type: "placement"; placement: "below" | "above" }
  | { type: "copied" | "copy-failed" }
  | { type: "apply-started" }
  | { type: "applied"; warning?: string }
  /** The key that chose Apply was still down, so nothing was tried and Apply stays available. */
  | { type: "apply-held" }
  | { type: "apply-blocked"; message: string; advice?: string }
  | { type: "apply-failed"; message: string; advice?: string }
  | { type: "closing" }
  | { type: "hidden" };

function clampMaxHeight(value: number | undefined): number {
  return value && Number.isFinite(value) && value > 0
    ? Math.min(POPUP_MAX_HEIGHT, Math.floor(value))
    : POPUP_MAX_HEIGHT;
}

/** Phases in which a new generation may be requested (mode/variation/language changes, retry). */
export function canRegenerate(state: PopupState): boolean {
  return (
    state.visible &&
    (state.phase === "choose-action" ||
      state.phase === "result" ||
      state.phase === "error" ||
      state.phase === "streaming" ||
      state.phase === "loading")
  );
}

/** Put an earlier result back. selectionValid stays as it is: a result can come back, a stale selection cannot. */
function withResult(state: PopupState, result: ShownResult): PopupState {
  return {
    ...state,
    ...result,
    selectedAlternative: state.alternatives.some((a) => a.id === result.selectedAlternative)
      ? result.selectedAlternative
      : null,
    phase: "result",
    error: null,
    errorKind: null,
    canRestore: false,
    retryAt: null,
    note: null,
    slow: false,
    copied: false,
    copyFailed: false,
    applyStatus: "idle",
    applyMessage: null,
  };
}

export function popupReducer(state: PopupState, event: PopupEvent): PopupState {
  switch (event.type) {
    case "keyboard":
      return state.visible ? { ...state, keyboard: event.active } : state;
    case "slow":
      if (!state.visible) return state;
      if (event.request === "alternatives")
        return state.alternativesStatus === "loading" ? { ...state, alternativesSlow: true } : state;
      return state.phase === "loading" || state.phase === "streaming" ? { ...state, slow: true } : state;
    case "cancelled": {
      if (!state.visible || (state.phase !== "loading" && state.phase !== "streaming")) return state;
      if (event.result)
        return { ...withResult(state, event.result), note: "Cancelled. This is your previous result." };
      const copy = resolveAiErrorCopy("cancelled", event.providerName);
      return {
        ...state,
        phase: "error",
        output: "",
        slow: false,
        error: copy.message,
        errorKind: "cancelled",
        providerName: event.providerName,
        canRetry: copy.retry,
        canRestore: false,
        retryAt: null,
      };
    }
    case "transliterate":
      return {
        ...state,
        mode: "transliterate",
        transliterationDirection: event.direction,
        contentSubtype: null,
        customReply: false,
        customInstruction: "",
        phase: "loading",
        output: "",
        variation: null,
        selectedAlternative: null,
        showChanges: false,
        outputLanguage: "same",
      };
    case "await-action":
      return { ...state, phase: "choose-action", output: "", editingInstructions: false };
    case "read-only":
      return {
        ...state,
        readOnly: true,
        selectionValid: false,
        phase: ["too-short", "too-long"].includes(state.phase) ? state.phase : "choose-action",
      };
    case "content-action":
      return {
        ...state,
        transliterationDirection: null,
        mode: event.mode,
        phase: "loading",
        contentSubtype: event.subtype,
        customReply: event.mode === "smart-reply" && event.subtype === "custom",
        customInstruction: "",
        output: "",
        variation: null,
        selectedAlternative: null,
        showChanges: false,
      };
    case "preferred-language":
      return { ...state, preferredLanguage: event.language };
    case "instruction-editor":
      return {
        ...state,
        editingInstructions: event.editing,
        customReply: event.customReply ?? state.customReply,
        selectionValid: false,
      };
    case "custom-instructions":
      return {
        ...state,
        mode: state.customReply ? "smart-reply" : "custom-instructions",
        customInstruction: event.instruction,
        variation: null,
        selectedAlternative: null,
        editingInstructions: false,
      };
    case "open": {
      const length = validateLength(event.original);
      const short = length === "ok" && isShortText(event.original);
      // A refresh of an already visible popup keeps pin and view options (no close/reopen, no flicker).
      const keep = state.visible && !state.closing;
      return {
        ...INITIAL_POPUP_STATE,
        sessionId: event.sessionId,
        visible: true,
        phase: length !== "ok" ? length : short ? "choose-action" : "loading",
        shortText: short,
        keyboard: keep && state.keyboard,
        keyboardHint: event.keyboardHint ?? null,
        original: event.original,
        inputLanguage: event.inputLanguage,
        inputScript: event.inputScript,
        languageUncertain: event.languageUncertain,
        variationsAvailable: event.variationsAvailable,
        appName: event.appName,
        placement: event.placement,
        reduceMotion: event.reduceMotion,
        maxCardHeight: clampMaxHeight(event.maxCardHeight),
        // Correcting is the only default that suits one or two words. Nothing is sent until the user chooses.
        mode: short
          ? "grammar"
          : (event.defaultMode ??
            (keep &&
            state.mode !== "custom-instructions" &&
            state.mode !== "transliterate" &&
            !isContentAction(state.mode)
              ? state.mode
              : "improve")),
        tone: keep && !event.defaultMode ? state.tone : "polite",
        showChanges: keep ? state.showChanges : false,
        pinned: keep ? state.pinned : false,
        outputLanguage: keep && !short ? state.outputLanguage : "same",
      };
    }
    case "open-error":
      return {
        ...INITIAL_POPUP_STATE,
        sessionId: event.sessionId,
        visible: true,
        phase: "error",
        error: event.message,
        errorKind: "capture",
        canRetry: event.canRetry,
        placement: event.placement,
        reduceMotion: event.reduceMotion,
        maxCardHeight: clampMaxHeight(event.maxCardHeight),
        keyboard: state.visible && !state.closing && state.keyboard,
        keyboardHint: event.keyboardHint ?? null,
        pinned: state.visible && !state.closing ? state.pinned : false,
      };
    case "cached-result":
      if (!state.visible || state.phase === "too-short" || state.phase === "too-long") return state;
      return {
        ...state,
        phase: "result",
        output: event.text,
        warning: event.warning,
        error: null,
        errorKind: null,
        retryAt: null,
        note: null,
        slow: false,
        copied: false,
        copyFailed: false,
        applyStatus: "idle",
        applyMessage: null,
      };
    case "alternatives-started":
      return state.visible
        ? { ...state, alternativesStatus: "loading", alternativesSlow: false, alternativesError: null, alternatives: [] }
        : state;
    case "alternatives-ready":
      return state.visible
        ? { ...state, alternativesStatus: "ready", alternativesError: null, alternatives: event.alternatives }
        : state;
    case "alternatives-failed":
      return state.visible
        ? { ...state, alternativesStatus: "error", alternativesError: event.message, alternatives: [] }
        : state;
    case "alternatives-reset":
      return {
        ...state,
        alternatives: [],
        alternativesStatus: "idle",
        alternativesError: null,
        selectedAlternative: null,
      };
    case "select-alternative":
      if (!state.visible || !state.alternatives.some((a) => a.id === event.id)) return state;
      return {
        ...state,
        selectedAlternative: event.id,
        variation: null,
        phase: "result",
        output: event.text,
        warning: event.warning,
        error: null,
        errorKind: null,
        retryAt: null,
        note: null,
        slow: false,
        copied: false,
        copyFailed: false,
        applyStatus: "idle",
        applyMessage: null,
      };
    case "generation-started":
      if (!state.visible || state.phase === "too-short" || state.phase === "too-long") return state;
      return {
        ...state,
        phase: "loading",
        output: "",
        slow: false,
        error: null,
        errorKind: null,
        canRestore: false,
        retryAt: null,
        warning: null,
        copied: false,
        copyFailed: false,
        applyStatus: "idle",
        applyMessage: null,
        note: event.note,
      };
    case "language":
      if (state.phase !== "loading" && state.phase !== "streaming") return state;
      return {
        ...state,
        inputLanguage: event.language,
        inputScript: event.script,
        languageSource: "ai",
        languageUncertain: false,
      };
    case "restart":
      if (state.phase !== "loading" && state.phase !== "streaming") return state;
      return {
        ...state,
        phase: "loading",
        output: "",
        warning: null,
        applyStatus: "idle",
        applyMessage: null,
      };
    case "delta":
      if (state.phase !== "loading" && state.phase !== "streaming") return state;
      return { ...state, phase: "streaming", output: state.output + event.text };
    case "done":
      if (state.phase !== "loading" && state.phase !== "streaming") return state;
      return { ...state, phase: "result", output: event.text, warning: event.warning ?? null, slow: false };
    case "failed":
      if (!state.visible) return state;
      return {
        ...state,
        phase: "error",
        output: "",
        slow: false,
        error: event.message,
        errorKind: event.kind,
        providerName: event.providerName ?? null,
        canRetry: event.canRetry,
        canRestore: event.canRestore ?? false,
        retryAt: event.retryAt ?? null,
      };
    case "restore-result":
      if (!state.visible || state.phase !== "error" || !state.canRestore) return state;
      return withResult(state, event.result);
    case "set-mode":
      return {
        ...state,
        mode: event.mode,
        customReply: false,
        contentSubtype: null,
        transliterationDirection: null,
        tone: event.tone ?? state.tone,
        variation: null,
        selectedAlternative: null,
      };
    case "set-variation":
      return { ...state, variation: event.variation, selectedAlternative: null };
    case "set-output-language":
      return { ...state, outputLanguage: event.language };
    case "toggle-changes":
      return { ...state, showChanges: !state.showChanges };
    case "toggle-pin":
      return { ...state, pinned: !state.pinned };
    case "selection-invalid":
      return state.visible ? { ...state, selectionValid: false } : state;
    case "placement":
      return { ...state, placement: event.placement };
    case "copy-failed":
      return state.phase === "result" ? { ...state, copyFailed: true } : state;
    case "copied":
      return state.phase === "result" ? { ...state, copied: true, copyFailed: false } : state;
    case "apply-started":
      return state.phase === "result" ? { ...state, applyStatus: "applying", applyMessage: null, note: null } : state;
    case "applied":
      return state.applyStatus === "applying"
        ? { ...state, applyStatus: "applied", warning: event.warning ?? state.warning }
        : state;
    case "apply-held":
      return state.applyStatus === "applying"
        ? { ...state, applyStatus: "idle", note: "Let go of the key, then choose Apply again. Your text was not changed." }
        : state;
    case "apply-blocked":
      return state.applyStatus === "applying"
        ? { ...state, applyStatus: "blocked", selectionValid: false, applyMessage: event.message, applyAdvice: event.advice }
        : state;
    case "apply-failed":
      return state.applyStatus === "applying"
        ? { ...state, applyStatus: "failed", selectionValid: false, applyMessage: event.message, applyAdvice: event.advice, copied: false }
        : state;
    case "closing":
      return state.visible ? { ...state, closing: true } : state;
    case "hidden":
      return { ...INITIAL_POPUP_STATE, sessionId: state.sessionId, reduceMotion: state.reduceMotion };
  }
}
