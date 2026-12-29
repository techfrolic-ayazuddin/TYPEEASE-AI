import { refusalFeedback } from "../../shared/editor-capability";
import { validateLength } from "../../shared/popup/types";
import { TRANSLITERATION, TransliterationDirectionSchema } from "../../shared/ai/transliteration";
import { isContentAction, validContentSubtype, contentLabel } from "../../shared/ai/content-actions";
/**
 * TypeEase AI - Floating assistant controller (Stage 4; variations and session cache since Stage 8).
 *
 * Owns the popup state (pure reducer in shared/popup/state.ts), runs the AI provider with cancellation,
 * places and sizes the popup, and handles dismiss/pin/drag/copy/apply. Electron-specific work is injected
 * through PopupView and PopupEnvironment, so this class is unit tested without Electron.
 *
 * Stage 8: every result (mode, variation chip, "More variations") is kept in a per-session cache keyed by
 * original-text hash + prompt version + provider + model + style + output language. Re-selecting a chip shows
 * the cached text at once and sends no request; a new selection or closing the popup drops the cache. Only
 * the newest request may update the view (every request has its own AbortController and is checked with
 * `stillCurrent` before each dispatch), so rapid chip switching never lets an old answer overwrite a new one.
 */
import { createHash } from "node:crypto";
import type { WritingStyle } from "../../shared/settings/writing-style";
import { instructionLanguage } from "../ai/prompts/personalization";
import { type AIProvider, type Alternative, GenerationCancelledError } from "../ai/types";
import { AIError, mapError } from "../ai/errors";
import { PROMPT_VERSION } from "../ai/config/models";
import { ALTERNATIVES_COUNT } from "../ai/prompts";
import { detectLanguage } from "../language/detector";
import { resolveAiErrorCopy } from "../../shared/ai/errors";
import type { SelectionDetected } from "../../shared/types/helper";
import type { TextReplaceResult as ApplyResult } from "../helper/protocol";
import { canRegenerate, popupReducer, type PopupEvent, type ShownResult } from "../../shared/popup/state";
import {
  INITIAL_POPUP_STATE,
  POPUP_CARD_WIDTH,
  POPUP_INSETS,
  POPUP_MAX_HEIGHT,
  POPUP_MIN_HEIGHT,
  type PopupAction,
  type PopupState,
} from "../../shared/popup/types";
import { onForegroundChange, shouldDismissOnPointerDown } from "./dismiss-policy";
import {
  type DisplayInfo,
  type Placement,
  type Point,
  type Rect,
  displayIndexFor,
  maxCardHeightDip,
  positionPopup,
  resizeCard,
} from "../windows/positioning";

export const CLOSE_ANIMATION_MS = 110;
export const CLOSE_AFTER_COPY_MS = 650;
/** Keep the Applying spinner up at least this long so a fast Apply does not flicker. */
export const APPLY_MIN_VISIBLE_MS = 160;
/** Show "Applied · Ctrl+Z to undo" this long before the popup closes. */
export const CLOSE_AFTER_APPLY_MS = 1100;
/**
 * Mode/variation/language switches wait this long before the request is sent (the loading state shows at
 * once). Rapid chip clicks therefore send only the last request instead of one per click (cost control).
 */
export const SWITCH_START_DELAY_MS = 150;
/** After this long the popup says that it is still working. The request itself is left alone. */
export const SLOW_REQUEST_MS = 8_000;
/** Closing waits this many times for held keys, so a held Enter never reaches the editor. */
const FOCUS_RETURN_TRIES = 3;

const chipsOf = (items: Alternative[]) => items.map(({ id, label }) => ({ id, label }));

/** Headlines for a blocked or failed Apply (copy in the popup renderer uses these too). */
const APPLY_MESSAGE: Record<string, string> = {
  "selection-changed": "Selection changed in the app.",
  "target-changed": "Target app is no longer active.",
  "elevated-target": "This app runs as administrator; TypeEase can't edit it.",
  cancelled: "Apply was interrupted. Try again.",
  failed: "Couldn't apply here.",
};

/** The popup BrowserWindow, seen by the controller. */
export interface PopupView {
  setInstructionFocus?(enabled: boolean): void;
  ownsWindow?(handle: string): boolean;
  /** Allow the popup to have keyboard focus. Does not take it. */
  setKeyboardFocus?(enabled: boolean): void;
  /** The popup window has focus: put it inside the page as well. */
  focusContent?(): void;
  hasFocus?(): boolean;
  /** Native window handle ("0x1A2B"), or null while there is no window. */
  handle?(): string | null;
  send(state: PopupState): void;
  /** Apply a placement (physical pixels) and make sure the window is shown without activation. */
  show(placement: Placement): void;
  /** Move/resize while visible (physical pixels). */
  setPlacement(placement: Placement): void;
  hide(): void;
  /** True when a physical point is over the popup window. */
  containsPhysical(point: Point): boolean;
  /** Window position in DIP (for dragging). */
  getPositionDip(): Point;
  setPositionDip(point: Point): void;
  /** Resize while keeping the top-left corner (after the user moved the popup). */
  setHeightDip(windowHeight: number): void;
}

export interface PopupEnvironment {
  writingStyle?(): WritingStyle;
  defaultMode?(process: string): PopupState["mode"];
  now(): number;
  displays(): DisplayInfo[];
  cursorPhysical(): Point;
  reduceMotion(): boolean;
  /**
   * Where a request goes right now (provider id + display name + model id). Keys the session cache so a
   * result is never reused across providers or models, and names the provider in error copy. No secrets.
   */
  activeRoute(): ActiveRoute;
  copyText(text: string): Promise<boolean>;
  /** Stage 6: replace the captured selection with the result, safely, via the native helper. */
  applyText(capture: SelectionDetected, replacement: string): Promise<ApplyResult>;
  /**
   * Move keyboard focus from one window to another through the helper, which refuses unless `from` has it now.
   * `toPid` is the captured app's process, or null when `to` is the popup.
   */
  moveFocus?(
    from: string,
    to: string,
    toPid: number | null,
  ): Promise<{ moved: boolean; reason?: string | null }>;
  openMainApp(): void;
  /** Open the main window at Settings → AI (API key, model). */
  openUsage?(): void;
  planUsage?(): PopupState["planUsage"];
  openSettings(): void;
  setTimer(callback: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  /**
   * Stage 9: record a user action (copy or apply) for history and analytics.
   * Called only on explicit, successful user actions. Never called on errors or cancellations.
   * The recorder checks the current history setting before saving eligible text.
   */
  recordAction?: (params: {
    storeText?: boolean;
    action: "applied" | "copied";
    original: string;
    result: string;
    mode: string;
    variationLabel: string | null;
    inputLanguage: string;
    outputLanguage: string;
    appId: string;
    appName: string;
    wordCount: number;
  }) => void;
  /** Stage 9: record a "shown" usage event (popup opened for a selection). No text ever passed. */
  recordShown?: (params: { appId: string; mode: string; inputLanguage: string; wordCount: number }) => void;
}

export interface ActiveRoute {
  providerId: string;
  providerName: string;
  modelId: string;
}

/** One cached result of this session: a mode/variation answer, or a "More variations" set. */
type SessionEntry =
  { kind: "result"; text: string; warning: string | null } | { kind: "alternatives"; items: Alternative[] };

interface Session {
  id: number;
  targetWindow: string | null;
  targetPid: number | null;
  /** The user moved into the popup with the keyboard, so it stays focusable until it closes. */
  keyboard: boolean;
  movingFocus: boolean;
  shownAt: number;
  placement: Placement | null;
  userMoved: boolean;
  dragging: { startPointer: Point; startWindow: Point } | null;
  cardHeight: number;
  /** Tallest card that fits the display's work area (DIP). */
  maxCardHeight: number;
  retryCapture: (() => void) | null;
  /** The successful capture (Stage 6: Apply replaces this exact selection). Null for the error state. */
  capture: SelectionDetected | null;
  applying: boolean;
  copying?: boolean;
  /** Stage 8: results generated in this session (memory only; dropped with the session). */
  cache: Map<string, SessionEntry>;
  /** The result last shown for this selection, so a failed request never costs the user a good one. */
  shown?: ShownResult;
}

export class PopupController {
  private state: PopupState = INITIAL_POPUP_STATE;
  private session: Session | null = null;
  private nextSessionId = 1;
  private generation: AbortController | null = null;
  /** The in-flight "More variations" request (independent of the main generation). */
  private alternativesRequest: AbortController | null = null;
  /** A switch-triggered generation waiting for SWITCH_START_DELAY_MS before it is sent. */
  private startTimer: unknown = null;
  private closeTimer: unknown = null;
  private slowTimer: unknown = null;
  private alternativesTimer: unknown = null;
  /** Changes when a pending close is replaced or withdrawn, so a late focus return cannot hide a new popup. */
  private closeId = 0;

  constructor(
    private readonly view: PopupView,
    private readonly provider: AIProvider,
    private readonly env: PopupEnvironment,
  ) {}

  get current(): PopupState {
    const planUsage = this.env.planUsage?.();
    return planUsage ? { ...this.state, planUsage } : this.state;
  }

  get isVisible(): boolean {
    return this.state.visible;
  }

  /** Open (or refresh in place) for a successful capture. */
  open(capture: SelectionDetected, anchor: Point | null, keyboardHint: string | null = null): void {
    const text = capture.text ?? "";
    const refresh = this.state.visible && !this.state.closing;
    this.cancelClose();
    const process = capture.app?.processName.toLowerCase() ?? "";
    const sameApp = refresh && process && process === this.session?.capture?.app?.processName.toLowerCase();
    const session = this.newSession(capture.app?.windowHandle ?? null, refresh);
    session.capture = capture;
    session.targetPid = capture.app?.processId ?? null;
    const placement = this.placeSession(session, capture.rect ?? null, anchor);
    // Layer 1 (local, < 5 ms): the badge shows immediately; the AI model may confirm or correct it.
    const detection = detectLanguage(text);
    this.dispatch({
      type: "open",
      sessionId: session.id,
      original: text,
      defaultMode: sameApp ? undefined : (this.env.defaultMode?.(process) ?? "improve"),
      inputLanguage: detection.language,
      inputScript: detection.script,
      languageUncertain: detection.uncertain,
      variationsAvailable: this.provider.supportsVariations,
      appName: capture.app?.appName ?? capture.app?.processName ?? null,
      placement,
      reduceMotion: this.env.reduceMotion(),
      maxCardHeight: session.maxCardHeight,
      keyboardHint,
    });
    if (capture.isEditable === false) this.dispatch({ type: "read-only" });
    this.refreshPreferredLanguage();
    if (this.state.phase === "loading") this.generate();
    // Stage 9: record "shown" usage event (no text, just metadata).
    if (this.env.recordShown) {
      const app = capture.app;
      this.env.recordShown({
        appId: app?.processName ?? "",
        mode: this.state.mode,
        inputLanguage: detection.language,
        wordCount: roughWordCount(text),
      });
    }
  }

  /** Open in the error state (e.g. the selection could not be read). */
  openError(
    message: string,
    anchor: Point | null,
    targetWindow: string | null,
    retryCapture: (() => void) | null,
    target: { pid: number | null; keyboardHint: string | null } = { pid: null, keyboardHint: null },
  ): void {
    const refresh = this.state.visible && !this.state.closing;
    this.cancelClose();
    this.cancelGeneration();
    const session = this.newSession(targetWindow, refresh);
    session.retryCapture = retryCapture;
    session.targetPid = target.pid;
    const placement = this.placeSession(session, null, anchor);
    this.dispatch({
      type: "open-error",
      sessionId: session.id,
      message,
      canRetry: retryCapture !== null,
      placement,
      reduceMotion: this.env.reduceMotion(),
      maxCardHeight: session.maxCardHeight,
      keyboardHint: target.keyboardHint,
    });
  }

  /**
   * True when the capture shortcut was pressed again for the selection that is already on screen. The popup then
   * takes the keyboard instead of starting over, so pressing twice never sends (or bills) a second request.
   */
  continues(capture: SelectionDetected): boolean {
    const current = this.session?.capture;
    if (!current || !this.state.visible || this.state.closing || !(this.state.selectionValid || this.state.readOnly))
      return false;
    return (
      capture.text === current.text &&
      capture.app?.windowHandle === current.app?.windowHandle &&
      capture.app?.processId === current.app?.processId &&
      (capture.runtimeId ?? null) === (current.runtimeId ?? null) &&
      capture.rect?.x === current.rect?.x &&
      capture.rect?.y === current.rect?.y
    );
  }

  /** Give the popup keyboard focus. The editor keeps its selection and gets the focus back before Apply and on close. */
  async enterKeyboard(): Promise<void> {
    const session = this.session;
    const popup = this.view.handle?.() ?? null;
    if (!session?.targetWindow || !popup || !this.env.moveFocus || session.movingFocus || session.applying) return;
    if (this.state.closing || this.view.hasFocus?.()) return;
    session.movingFocus = true;
    this.view.setKeyboardFocus?.(true);
    const { moved } = await this.env.moveFocus(session.targetWindow, popup, null).catch(() => ({ moved: false }));
    session.movingFocus = false;
    if (this.session !== session || this.state.closing) return; // hide() takes the focus away again.
    if (!moved) {
      if (!session.keyboard) this.view.setKeyboardFocus?.(false);
      return;
    }
    session.keyboard = true;
    this.view.focusContent?.();
  }

  /** The popup window gained or lost keyboard focus (reported by Windows, whatever caused it). */
  handleFocus(active: boolean): void {
    if (this.state.visible && this.state.keyboard !== active) this.dispatch({ type: "keyboard", active });
  }

  /** Put the focus back into the captured editor. "returned" also when the editor never lost it. */
  private async returnFocus(session: Session, tries = 1): Promise<"returned" | "held" | "refused"> {
    if (!this.view.hasFocus?.()) return "returned";
    const popup = this.view.handle?.() ?? null;
    if (!popup || !session.targetWindow || !session.targetPid || !this.env.moveFocus) return "refused";
    for (let attempt = 1; ; attempt++) {
      const result = await this.env
        .moveFocus(popup, session.targetWindow, session.targetPid)
        .catch(() => ({ moved: false, reason: null }));
      if (result.moved) return "returned";
      if (result.reason !== "modifiers-held") return "refused";
      if (attempt >= tries) return "held";
    }
  }

  handleAction(action: PopupAction): void {
    if (!this.state.visible) return;
    // One user action = one state push: e.g. a language switch must not paint "Hindi" over the old English
    // text for a frame before the loading state arrives.
    this.batch(() => this.handle(action));
  }

  private handle(action: PopupAction): void {
    if ((this.session?.applying || this.session?.copying || ["too-short", "too-long"].includes(this.state.phase)) &&
        !["close", "resize", "drag", "toggle-pin"].includes(action.type)) return;
    if (
      this.state.editingInstructions &&
      ![
        "edit-instructions",
        "cancel-instructions",
        "custom-instructions",
        "close",
        "resize",
        "drag",
      ].includes(action.type)
    )
      return;
    switch (action.type) {
      case "transliterate":
        if (!TransliterationDirectionSchema.safeParse(action.direction).success) return;
        if (
          action.sessionId !== this.state.sessionId ||
          !this.session?.capture ||
          this.session.applying ||
          ["too-short", "too-long"].includes(this.state.phase)
        )
          return;
        this.cancelGeneration();
        this.resetAlternatives();
        this.dispatch({ type: "transliterate", direction: action.direction });
        return this.generate();
      case "content-action":
        if (
          action.sessionId !== this.state.sessionId ||
          !this.session?.capture ||
          this.session.applying ||
          !validContentSubtype(action.mode, action.subtype) ||
          ["too-short", "too-long"].includes(this.state.phase)
        )
          return;
        this.cancelGeneration();
        this.resetAlternatives();
        this.dispatch({ type: "content-action", mode: action.mode, subtype: action.subtype });
        if (action.mode === "smart-reply" && action.subtype === "custom")
          return this.handle({ type: "edit-instructions", sessionId: action.sessionId });
        return this.generate();
      case "edit-instructions":
        if (action.sessionId !== this.state.sessionId || !this.session?.capture || this.session.applying)
          return;
        if (this.state.readOnly && !(action.customReply ?? this.state.customReply)) return;
        this.cancelGeneration();
        this.resetAlternatives();
        this.dispatch({ type: "instruction-editor", editing: true, customReply: action.customReply });
        this.view.setInstructionFocus?.(true);
        return;
      case "cancel-instructions":
        if (action.sessionId !== this.state.sessionId || !this.state.editingInstructions) return;
        this.leaveInstructions();
        this.dispatch({ type: "instruction-editor", editing: false });
        if (this.state.customReply) return this.dispatch({ type: "await-action" });
        return this.showCancelled(); // Does nothing unless a request was running.
      case "custom-instructions":
        if (action.sessionId !== this.state.sessionId || !this.state.editingInstructions) return;
        this.leaveInstructions();
        this.resetAlternatives();
        this.dispatch({ type: "custom-instructions", instruction: action.instruction });
        this.dispatch({
          type: "set-output-language",
          language: instructionLanguage(action.instruction, action.language),
        });
        return this.generate();
      case "set-mode":
        if (this.state.readOnly || action.mode === "transliterate" || isContentAction(action.mode)) return;
        if (action.mode === "custom-instructions")
          return this.handle({
            type: "edit-instructions",
            sessionId: this.state.sessionId,
            customReply: false,
          });
        if (
          action.mode === this.state.mode &&
          (!action.tone || action.tone === this.state.tone) &&
          this.state.variation === null &&
          this.state.selectedAlternative === null &&
          this.state.phase !== "choose-action"
        )
          return;
        if (action.mode !== this.state.mode || (action.tone && action.tone !== this.state.tone))
          this.resetAlternatives(); // They belonged to the previous mode.
        this.dispatch({ type: "set-mode", mode: action.mode, tone: action.tone });
        return this.regenerate();
      case "set-variation":
        if (this.state.mode === "transliterate" || isContentAction(this.state.mode) || this.state.readOnly)
          return;
        if (!this.state.variationsAvailable) return;
        if (action.variation === this.state.variation && this.state.selectedAlternative === null) return;
        this.dispatch({ type: "set-variation", variation: action.variation });
        return this.regenerate();
      case "set-output-language":
        if (this.state.mode === "transliterate") return;
        if (action.language === this.state.outputLanguage) return;
        this.resetAlternatives(); // They were written in the previous language.
        this.dispatch({ type: "set-output-language", language: action.language });
        return this.regenerate();
      case "more-variations":
        if (this.state.mode === "transliterate" || isContentAction(this.state.mode) || this.state.readOnly)
          return;
        return this.moreVariations();
      case "select-alternative":
        if (this.state.mode === "transliterate" || isContentAction(this.state.mode) || this.state.readOnly)
          return;
        return this.selectAlternative(action.id);
      case "toggle-changes":
        if (this.state.mode === "transliterate" || isContentAction(this.state.mode) || this.state.readOnly)
          return;
        return this.dispatch({ type: "toggle-changes" });
      case "toggle-pin":
        return this.dispatch({ type: "toggle-pin" });
      case "copy":
        return void this.copy();
      case "apply":
        return void this.apply();
      case "retry":
        if (this.state.retryAt !== null && this.env.now() < this.state.retryAt) return; // Respect retry-after.
        if (this.session?.retryCapture) return this.retryCapture(this.session, this.session.retryCapture);
        // Only this explicit click may try a rejected key again.
        return this.regenerate(this.state.errorKind === "auth");
      case "cancel":
        return this.cancelRequest();
      case "restore-result":
        if (this.session?.shown) this.dispatch({ type: "restore-result", result: this.session.shown });
        return;
      case "close":
        return this.close();
      case "open-app":
        this.close(false);
        return this.env.openMainApp();
      case "manage-usage":
        if (this.state.visible && this.current.planUsage === "active") this.env.openUsage?.();
        return;
      case "open-settings":
        this.close(false);
        return this.env.openSettings();
      case "resize":
        return this.resize(action.height);
      case "drag":
        return this.drag(action.phase, { x: action.screenX, y: action.screenY });
    }
  }

  handlePointerDown(point: Point): void {
    const session = this.session;
    if (!session) return;
    const dismiss = shouldDismissOnPointerDown(
      {
        visible: this.state.visible,
        closing: this.state.closing,
        pinned: this.state.pinned,
        dragging: session.dragging !== null,
        shownAt: session.shownAt,
        now: this.env.now(),
      },
      this.view.containsPhysical(point),
    );
    if (dismiss) this.close();
  }

  handleForegroundChange(windowHandle: string): void {
    if (this.view.ownsWindow?.(windowHandle)) return; // The user moved into the popup itself.
    const decision = onForegroundChange(this.state, this.session?.targetWindow ?? null, windowHandle);
    if (decision === "close" && this.state.phase === "result" &&
        ["applying", "failed", "blocked"].includes(this.state.applyStatus)) {
      this.dispatch({ type: "selection-invalid" });
      return;
    }
    if (decision === "close") this.close();
    else if (decision === "invalidate") this.dispatch({ type: "selection-invalid" });
  }

  /** A new mouse selection appeared somewhere while a pinned popup is open: its selection is stale. */
  handleNewSelection(): void {
    if (this.state.visible && this.state.pinned) this.dispatch({ type: "selection-invalid" });
  }

  /** `returnFocus` is false when another TypeEase window takes over. */
  close(returnFocus = true): void {
    const session = this.session;
    if (!this.state.visible || this.state.closing || !session) return;
    this.cancelGeneration();
    this.cancelAlternatives();
    const back = returnFocus && !!this.env.moveFocus && !!this.view.hasFocus?.();
    // The popup stays focusable until it is hidden: changing that while it is visible moves the focus elsewhere.
    this.dispatch({ type: "closing" });
    this.cancelClose();
    const id = this.closeId;
    const hide = () => {
      if (this.closeId !== id) return;
      this.view.hide();
      this.session = null;
      this.dispatch({ type: "hidden" });
    };
    this.closeTimer = this.env.setTimer(
      () => {
        this.closeTimer = null;
        if (back) void this.returnFocus(session, FOCUS_RETURN_TRIES).then(hide);
        else hide();
      },
      this.state.reduceMotion ? 0 : CLOSE_ANIMATION_MS,
    );
  }

  /** Mouse users get their editor back. Keyboard users stay in the popup. */
  private leaveInstructions(): void {
    const session = this.session;
    if (!session || session.keyboard) return;
    if (!this.env.moveFocus || !this.view.hasFocus?.()) return this.view.setInstructionFocus?.(false);
    void this.returnFocus(session, FOCUS_RETURN_TRIES).then((focus) => {
      if (focus === "returned" && this.session === session && !session.keyboard && !this.state.editingInstructions)
        this.view.setInstructionFocus?.(false);
    });
  }

  /** Capture again. The editor must have the focus for that, not the popup. */
  private retryCapture(session: Session, retry: () => void): void {
    if (!this.view.hasFocus?.()) return retry();
    void this.returnFocus(session).then((focus) => {
      if (focus === "returned" && this.session === session && !this.state.closing) retry();
    });
  }

  /** Stop the running request. Nothing is sent again; the last good result comes back when there is one. */
  private cancelRequest(): void {
    if (this.state.phase === "loading" || this.state.phase === "streaming") {
      this.cancelGeneration();
      this.showCancelled();
    } else if (this.state.alternativesStatus === "loading") {
      this.cancelAlternatives();
      this.dispatch({ type: "alternatives-reset" });
    }
  }

  // ---------------------------------------------------------------------------

  private showCancelled(): void {
    this.dispatch({
      type: "cancelled",
      result: this.session?.shown ?? null,
      providerName: this.env.activeRoute().providerName,
    });
  }

  private newSession(targetWindow: string | null, refresh: boolean): Session {
    this.view.setInstructionFocus?.(false);
    this.cancelGeneration();
    this.cancelAlternatives();
    const previous = this.session;
    this.session = {
      id: this.nextSessionId++,
      targetWindow,
      targetPid: null,
      keyboard: false,
      movingFocus: false,
      // A refresh keeps the grace period from the original appearance and the user's position.
      shownAt: refresh && previous ? previous.shownAt : this.env.now(),
      placement: refresh && previous?.userMoved ? previous.placement : null,
      userMoved: refresh && previous ? previous.userMoved : false,
      dragging: null,
      cardHeight: refresh && previous ? previous.cardHeight : POPUP_MIN_HEIGHT,
      maxCardHeight: refresh && previous ? previous.maxCardHeight : POPUP_MAX_HEIGHT,
      retryCapture: null,
      capture: null,
      applying: false,
      cache: new Map(), // A new selection never sees the previous selection's results.
    };
    return this.session;
  }

  /**
   * Position a (new or refreshed) session and show the window. A refresh keeps a position the user
   * dragged the popup to (e.g. a pinned popup parked aside while selecting more text); otherwise the
   * popup follows the new selection.
   */
  private placeSession(session: Session, selection: Rect | null, anchor: Point | null): "below" | "above" {
    if (session.userMoved && session.placement) return "below"; // Stays where the user put it (top-anchored).
    const placement = this.place(selection, anchor, session.cardHeight);
    session.placement = placement;
    const display = this.env.displays()[placement.displayIndex];
    if (display) session.maxCardHeight = Math.min(POPUP_MAX_HEIGHT, maxCardHeightDip(display, POPUP_INSETS));
    this.view.show(placement);
    return placement.placement;
  }

  private place(selection: Rect | null, anchor: Point | null, cardHeight: number): Placement {
    return positionPopup({
      selection,
      anchor: anchor ?? this.env.cursorPhysical(),
      displays: this.env.displays(),
      card: { width: POPUP_CARD_WIDTH, height: cardHeight },
      insets: POPUP_INSETS,
    });
  }

  private resize(requestedHeight: number): void {
    const session = this.session;
    if (!session?.placement) return;
    const max = Math.max(POPUP_MIN_HEIGHT, Math.min(POPUP_MAX_HEIGHT, session.maxCardHeight));
    const height = Math.round(Math.min(Math.max(requestedHeight, POPUP_MIN_HEIGHT), max));
    if (height === session.cardHeight) return;
    session.cardHeight = height;
    if (session.userMoved) {
      this.view.setHeightDip(height + POPUP_INSETS.top + POPUP_INSETS.bottom);
      return;
    }
    const displays = this.env.displays();
    const display =
      displays[displayIndexFor(displays, { x: session.placement.card.x, y: session.placement.card.y })];
    session.placement = resizeCard(session.placement, display, height, POPUP_INSETS);
    this.view.setPlacement(session.placement);
  }

  private drag(phase: "start" | "move" | "end", pointer: Point): void {
    const session = this.session;
    if (!session) return;
    if (phase === "start") {
      session.dragging = { startPointer: pointer, startWindow: this.view.getPositionDip() };
      return;
    }
    if (!session.dragging) return;
    const { startPointer, startWindow } = session.dragging;
    this.view.setPositionDip({
      x: Math.round(startWindow.x + pointer.x - startPointer.x),
      y: Math.round(startWindow.y + pointer.y - startPointer.y),
    });
    if (phase === "end") {
      session.dragging = null;
      session.userMoved = true; // Stays where the user put it until the popup closes (also across refreshes).
      // From now on the window keeps its top edge when the content height changes.
      if (this.state.placement !== "below") this.dispatch({ type: "placement", placement: "below" });
    }
  }

  private async copy(): Promise<void> {
    if (this.state.phase !== "result" || !this.state.output || this.state.copied) return;
    const copiedState = this.state;
    const session = this.session;
    if (!session || session.copying || session.applying) return;
    session.copying = true;
    let ok = false;
    try {
      ok = await this.env.copyText(copiedState.output);
    } catch {
      // The clipboard can be busy or the helper may have disconnected.
    } finally {
      session.copying = false;
    }
    if (this.session !== session || this.state.output !== copiedState.output || this.state.closing) return;
    if (!ok) return this.dispatch({ type: "copy-failed" });
    // Stage 9: record history/usage event (lengths/metadata only logged; text goes to recorder only).
    this.emitAction("copied");
    const sessionId = this.state.sessionId;
    this.dispatch({ type: "copied" });
    this.cancelClose();
    this.closeTimer = this.env.setTimer(() => {
      this.closeTimer = null;
      // A new result can replace the copied one within the same capture session.
      if (this.state.sessionId === sessionId && this.state.copied && !this.state.editingInstructions) {
        this.close();
      }
    }, CLOSE_AFTER_COPY_MS);
  }

  /**
   * Apply: replace the captured selection with the result through the native helper (all safety checks run
   * there). The popup never calls Windows APIs. Duplicate clicks while applying are ignored. On a safety
   * block (selection/target changed, elevated) the result stays with a Copy option; on an outright failure
   * Copy remains a deliberate user action. A successful Apply shows the undo hint and closes.
   */
  private async apply(): Promise<void> {
    const session = this.session;
    if (
      !session?.capture ||
      !this.state.selectionValid ||
      this.state.readOnly ||
      isContentAction(this.state.mode) ||
      this.state.phase !== "result" ||
      !this.state.output
    )
      return;
    if (session.applying || session.copying || this.state.copied || ["applying", "failed", "blocked", "applied"].includes(this.state.applyStatus)) return;
    session.applying = true;
    const sessionId = this.state.sessionId;
    this.dispatch({ type: "apply-started" });

    // Keep the Applying indicator visible briefly so a fast result does not flicker.
    const minVisible = new Promise<void>((resolve) => this.env.setTimer(resolve, APPLY_MIN_VISIBLE_MS));
    const output = this.state.output;
    let result: ApplyResult;
    try {
      // With keyboard use the editor gets its focus back first. The helper then checks everything as usual.
      const focus = await this.returnFocus(session);
      if (this.session !== session || this.state.applyStatus !== "applying") {
        session.applying = false;
        return; // Closed or replaced while the focus moved: nothing is written.
      }
      if (focus === "held") {
        session.applying = false;
        return this.dispatch({ type: "apply-held" });
      }
      result = focus === "returned"
        ? await this.env.applyText(session.capture, output)
        : { outcome: "target-changed", reason: "focus-changed" };
    } catch {
      result = { outcome: "failed", reason: "helper-error" };
    }
    await minVisible;
    session.applying = false;
    if (this.state.sessionId !== sessionId || this.state.applyStatus !== "applying") return; // Superseded.
    // A refused Apply leaves Copy as the way out, so keyboard users need the popup again.
    if (result.outcome !== "applied" && session.keyboard) void this.enterKeyboard();

    if (result.outcome === "applied") {
      // Stage 9: record history/usage event before dispatching the state change.
      this.emitAction("applied");
      const warning =
        result.clipboardRestore === "failed"
          ? "Text applied. Your previous clipboard could not be restored."
          : undefined;
      this.dispatch({ type: "applied", warning });
      this.cancelClose();
      if (warning) return;
      this.closeTimer = this.env.setTimer(() => {
        this.closeTimer = null;
        if (this.state.sessionId === sessionId) this.close();
      }, CLOSE_AFTER_APPLY_MS);
      return;
    }

    const restoreNote =
      result.clipboardRestore === "failed" ? " Your previous clipboard could not be restored." : "";
    if (result.outcome === "failed" || result.outcome === "unsupported") {
      const reason = result.outcome === "unsupported" ? "unsupported" : result.reason;
      this.dispatch({ type: "apply-failed", message: APPLY_MESSAGE.failed + restoreNote,
        advice: refusalFeedback(reason ?? undefined).message + restoreNote });
      return;
    }

    // Safety block: leave the result on screen with a Copy option.
    this.dispatch({
      type: "apply-blocked",
      advice: refusalFeedback(result.outcome).message + restoreNote,
      message: (APPLY_MESSAGE[result.outcome] ?? APPLY_MESSAGE.cancelled) + restoreNote,
    });
  }

  private regenerate(reconnect = false): void {
    if (!canRegenerate(this.state) || !this.state.original) return;
    this.generate(SWITCH_START_DELAY_MS, reconnect);
  }

  private refreshPreferredLanguage(): void {
    const style = this.env.writingStyle?.();
    this.dispatch({ type: "preferred-language", language: style?.enabled ? style.language : "same" });
  }

  writingStyleChanged(): void {
    this.cancelGeneration();
    this.resetAlternatives();
    this.session?.cache.clear();
    this.refreshPreferredLanguage();
    if (this.state.phase === "loading" || this.state.phase === "streaming")
      this.dispatch({
        type: "failed",
        kind: "unknown",
        message: "Writing preferences changed. Retry to use them.",
        canRetry: true,
      });
  }

  /** The request for the current mode/variation/language (the original text is never modified). */
  private currentRequest(variation = this.state.variationsAvailable ? this.state.variation : null) {
    const style = this.env.writingStyle?.();
    return {
      transliterationDirection:
        this.state.mode === "transliterate" ? (this.state.transliterationDirection ?? undefined) : undefined,
      contentSubtype: isContentAction(this.state.mode) ? (this.state.contentSubtype ?? undefined) : undefined,
      customInstruction:
        this.state.mode === "custom-instructions" || this.state.customReply
          ? this.state.customInstruction
          : undefined,
      writingStyle: style?.enabled ? style : undefined,
      text: this.state.original,
      mode: this.state.mode,
      variation,
      tone: this.state.mode === "change-tone" ? this.state.tone : undefined,
      // After the model confirmed the language, later requests (mode/language changes) use its answer.
      inputLanguage: this.state.inputLanguage,
      inputScript: this.state.inputScript,
      languageConfident: !this.state.languageUncertain,
      outputLanguage: this.state.outputLanguage,
    };
  }

  /**
   * Session-cache key: original-text hash + prompt version + provider + model + style + output language.
   * Provider and model come from the active route at request time, so a result is never reused after the
   * user switches provider or model.
   */
  private sessionKey(route: ActiveRoute, style: string): string {
    const textHash = createHash("sha256")
      .update(
        JSON.stringify([
          this.state.original,
          this.state.mode === "custom-instructions" || this.state.customReply
            ? this.state.customInstruction
            : null,
          this.state.contentSubtype,
          this.state.transliterationDirection,
          this.currentRequest().writingStyle ?? null,
          this.currentRequest().writingStyle ? this.state.mode : null,
        ]),
      )
      .digest("hex")
      .slice(0, 32);
    return [textHash, PROMPT_VERSION, route.providerId, route.modelId, style, this.state.outputLanguage].join(
      "\u0000",
    );
  }

  private styleKey(): string {
    if (this.state.mode === "transliterate") return `transliterate:${this.state.transliterationDirection}`;
    if (isContentAction(this.state.mode)) return `content:${this.state.mode}:${this.state.contentSubtype}`;
    const variation = this.state.variationsAvailable ? this.state.variation : null;
    return variation
      ? `variation:${variation}`
      : `mode:${this.state.mode}:${this.state.mode === "change-tone" ? this.state.tone : ""}`;
  }

  private generate(delayMs = 0, reconnect = false): void {
    if (validateLength(this.state.original) !== "ok") return;
    if (this.state.readOnly && this.state.mode !== "transliterate" && !isContentAction(this.state.mode)) return;
    if (this.state.customReply && !this.state.customInstruction.trim()) return;
    this.cancelGeneration();
    const session = this.session;
    const route = this.env.activeRoute();
    const key = session ? this.sessionKey(route, this.styleKey()) : null;
    const cached = key ? session?.cache.get(key) : undefined;
    if (cached?.kind === "result") {
      // Already generated in this session with this provider/model: show it at once, no request.
      this.dispatch({ type: "cached-result", text: cached.text, warning: cached.warning });
      return;
    }

    const controller = new AbortController();
    this.generation = controller;
    const sessionId = this.state.sessionId;
    const request = { ...this.currentRequest(), ...(reconnect && { reconnect }) };
    const stillCurrent = () => this.generation === controller && this.state.sessionId === sessionId;
    // Show the loading state at once (no stale text from a cancelled generation).
    this.dispatch({ type: "generation-started", note: null });
    this.slowTimer = this.env.setTimer(() => {
      this.slowTimer = null;
      if (stillCurrent()) this.dispatch({ type: "slow", request: "result" });
    }, SLOW_REQUEST_MS);

    if (delayMs > 0) {
      // A switch superseded within the delay (rapid chip clicks) never reaches the provider at all.
      this.startTimer = this.env.setTimer(() => {
        this.startTimer = null;
        if (stillCurrent()) this.run(request, controller, stillCurrent, key, session, route);
      }, delayMs);
      return;
    }
    this.run(request, controller, stillCurrent, key, session, route);
  }

  private run(
    request: ReturnType<PopupController["currentRequest"]>,
    controller: AbortController,
    stillCurrent: () => boolean,
    key: string | null,
    session: Session | null,
    route: ActiveRoute,
  ): void {
    void (async () => {
      try {
        for await (const event of this.provider.generate(request, controller.signal)) {
          if (!stillCurrent()) return;
          if (event.type === "start") this.dispatch({ type: "generation-started", note: event.note });
          else if (event.type === "language")
            this.dispatch({ type: "language", language: event.language, script: event.script });
          else if (event.type === "restart") this.dispatch({ type: "restart" });
          else if (event.type === "delta") this.dispatch({ type: "delta", text: event.text });
          else {
            const warning = event.warning ?? null;
            if (key && session) session.cache.set(key, { kind: "result", text: event.text, warning });
            this.dispatch({ type: "done", text: event.text, warning });
          }
        }
      } catch (error) {
        if (error instanceof GenerationCancelledError || !stillCurrent()) return;
        const failure = error instanceof AIError ? error : mapError(error);
        const copy = resolveAiErrorCopy(failure.kind, route.providerName);
        this.dispatch({
          type: "failed",
          kind: failure.kind,
          message: copy.message,
          providerName: route.providerName,
          canRetry: copy.retry,
          canRestore: !!session?.shown,
          retryAt: failure.retryAfterMs ? this.env.now() + failure.retryAfterMs : null,
        });
      } finally {
        if (this.generation === controller) this.cancelGeneration(); // Finished: drops its timer.
      }
    })();
  }

  /**
   * "More variations": ALTERNATIVES_COUNT alternatives for the current mode + output language in ONE
   * request, shown as extra chips. Cached per session; asking again for the same combination is free.
   */
  private moreVariations(): void {
    if (validateLength(this.state.original) !== "ok") return;
    const session = this.session;
    const generateAlternatives = this.provider.generateAlternatives?.bind(this.provider);
    if (!session || !generateAlternatives || !this.state.original) return;
    if (this.state.phase === "too-short" || this.state.phase === "too-long") return;
    if (this.state.alternativesStatus === "loading" || this.state.alternativesStatus === "ready") return;

    const route = this.env.activeRoute();
    const key = this.sessionKey(
      route,
      `alternatives:${this.state.mode}:${this.state.mode === "change-tone" ? this.state.tone : ""}`,
    );
    const cached = session.cache.get(key);
    if (cached?.kind === "alternatives") {
      this.dispatch({ type: "alternatives-ready", alternatives: chipsOf(cached.items) });
      return;
    }

    this.cancelAlternatives();
    const controller = new AbortController();
    this.alternativesRequest = controller;
    const sessionId = this.state.sessionId;
    const request = { ...this.currentRequest(null), ...(this.state.alternativesStatus === "error" && { reconnect: true }) };
    const stillCurrent = () => this.alternativesRequest === controller && this.state.sessionId === sessionId;
    this.dispatch({ type: "alternatives-started" });
    this.alternativesTimer = this.env.setTimer(() => {
      this.alternativesTimer = null;
      if (stillCurrent()) this.dispatch({ type: "slow", request: "alternatives" });
    }, SLOW_REQUEST_MS);

    void (async () => {
      try {
        const items = await generateAlternatives(request, ALTERNATIVES_COUNT, controller.signal);
        if (!stillCurrent()) return;
        session.cache.set(key, { kind: "alternatives", items });
        this.dispatch({ type: "alternatives-ready", alternatives: chipsOf(items) });
      } catch (error) {
        if (error instanceof GenerationCancelledError || !stillCurrent()) return;
        const failure = error instanceof AIError ? error : mapError(error);
        this.dispatch({
          type: "alternatives-failed",
          message: resolveAiErrorCopy(failure.kind, route.providerName).message,
        });
      } finally {
        if (this.alternativesRequest === controller) this.cancelAlternatives();
      }
    })();
  }

  /** Show one "More variations" result (or, with null, go back to the mode/variation result). */
  private selectAlternative(id: string | null): void {
    const session = this.session;
    if (!session || this.state.alternativesStatus !== "ready") return;
    if (id === null || id === this.state.selectedAlternative) {
      if (this.state.selectedAlternative === null) return;
      this.dispatch({ type: "set-variation", variation: this.state.variation });
      return this.regenerate(); // Usually a session-cache hit: instant, no request.
    }
    const cached = session.cache.get(
      this.sessionKey(
        this.env.activeRoute(),
        `alternatives:${this.state.mode}:${this.state.mode === "change-tone" ? this.state.tone : ""}`,
      ),
    );
    const item = cached?.kind === "alternatives" ? cached.items.find((a) => a.id === id) : undefined;
    if (!item) return;
    this.cancelGeneration(); // An in-flight chip request must not overwrite the chosen alternative.
    this.dispatch({ type: "select-alternative", id, text: item.text, warning: item.warning ?? null });
  }

  private resetAlternatives(): void {
    this.cancelAlternatives();
    if (this.state.alternativesStatus !== "idle" || this.state.selectedAlternative !== null) {
      this.dispatch({ type: "alternatives-reset" });
    }
  }

  private cancelGeneration(): void {
    this.generation?.abort();
    this.generation = null;
    if (this.startTimer !== null) {
      this.env.clearTimer(this.startTimer);
      this.startTimer = null;
    }
    if (this.slowTimer !== null) this.env.clearTimer(this.slowTimer);
    this.slowTimer = null;
  }

  private cancelAlternatives(): void {
    this.alternativesRequest?.abort();
    this.alternativesRequest = null;
    if (this.alternativesTimer !== null) this.env.clearTimer(this.alternativesTimer);
    this.alternativesTimer = null;
  }

  private cancelClose(): void {
    if (this.closeTimer !== null) this.env.clearTimer(this.closeTimer);
    this.closeTimer = null;
    this.closeId++;
  }

  private batchDepth = 0;
  private batchDirty = false;

  /** Apply several events, then push the final state once. */
  private batch(fn: () => void): void {
    this.batchDepth++;
    try {
      fn();
    } finally {
      this.batchDepth--;
      if (this.batchDepth === 0 && this.batchDirty) {
        this.batchDirty = false;
        this.view.send(this.current);
      }
    }
  }

  private dispatch(event: PopupEvent): void {
    this.state = popupReducer(this.state, event);
    if (["done", "cached-result", "select-alternative"].includes(event.type) && this.state.phase === "result" && this.session) {
      const { output, warning, mode, tone, variation, outputLanguage, selectedAlternative, transliterationDirection,
        contentSubtype, customReply, customInstruction } = this.state;
      this.session.shown = { output, warning, mode, tone, variation, outputLanguage, selectedAlternative,
        transliterationDirection, contentSubtype, customReply, customInstruction };
    }
    if (this.batchDepth > 0) this.batchDirty = true;
    else this.view.send(this.current);
  }

  /** Stage 9: emit a completed-action event to the history/usage recorder. */
  private emitAction(action: "applied" | "copied"): void {
    if (!this.env.recordAction) return;
    const { original, output, mode, variation, inputLanguage, outputLanguage } = this.state;
    if (!original || !output) return;
    const capture = this.session?.capture;
    const storeText = !isContentAction(mode) && !this.state.readOnly;
    const variationLabel =
      mode === "transliterate" && this.state.transliterationDirection
        ? TRANSLITERATION[this.state.transliterationDirection].label
        : isContentAction(mode)
          ? contentLabel(mode, this.state.contentSubtype)
          : variation
            ? variation.charAt(0).toUpperCase() + variation.slice(1)
            : null;
    this.env.recordAction({
      action,
      storeText,
      original: storeText ? original : "",
      result: storeText ? output : "",
      mode,
      variationLabel,
      inputLanguage,
      outputLanguage,
      appId: capture?.app?.processName ?? "",
      appName: capture?.app?.appName ?? capture?.app?.processName ?? "",
      wordCount: roughWordCount(original),
    });
  }
}

/** Approximate word count using whitespace splitting (privacy-safe numeric metric). */
function roughWordCount(text: string): number {
  return text
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 0).length;
}
