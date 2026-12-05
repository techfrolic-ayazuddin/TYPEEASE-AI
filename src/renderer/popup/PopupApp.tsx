/**
 * TypeEase AI - Floating assistant popup (Stage 4, mock AI).
 *
 * A pure view of PopupState (owned by main). Every interaction is sent to main as a validated action.
 * The window never takes focus, so the user's selection and caret in the other app stay intact.
 *
 * Geometry: the window is the card plus transparent insets for the shadow (POPUP_INSETS). The card's
 * height follows its content (180–380 px) with a 160 ms ease: when it grows, main enlarges the window
 * first; when it shrinks, the card animates first and the window follows. When the popup sits above the
 * selection the card is pinned to the window's bottom, so the edge next to the selection never moves.
 */
import {
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import {
  Check,
  Copy,
  CornerDownLeft,
  Ellipsis,
  GitCompareArrows,
  Info,
  Loader2,
  Pin,
  PinOff,
  TriangleAlert,
  X,
} from "lucide-react";
import { BrandMark } from "../../shared/ui/BrandMark";
import { cn } from "../../shared/ui/cn";
import {
  INITIAL_POPUP_STATE,
  MAX_CHARS,
  MIN_CHARS,
  MIN_WORDS,
  POPUP_INSETS,
  POPUP_MAX_HEIGHT,
  POPUP_MIN_HEIGHT,
  type PopupAction,
  type PopupState,
} from "../../shared/popup/types";
import { LANGUAGE_LABEL, resolveOutputLanguage, VARIATIONS, WRITING_MODES } from "../../shared/ai/types";
import { AI_ERROR_COPY } from "../../shared/ai/errors";
import { DiffView, LanguageSelect, MessagePanel, Note, Skeleton, Tooltip } from "./parts";
import { primaryButton, secondaryButton } from "./styles";

const send = (action: PopupAction) => window.typeEasePopup.send(action);
const HEIGHT_MS = 160;

const BUSY_VERB: Record<string, string> = {
  improve: "Improving",
  grammar: "Fixing grammar",
  professional: "Making it professional",
  friendly: "Making it friendly",
  simple: "Simplifying",
  polite: "Making it polite",
  concise: "Tightening",
  natural: "Making it natural",
};

export function PopupApp() {
  const [state, setState] = useState<PopupState>(INITIAL_POPUP_STATE);
  const [appearKey, setAppearKey] = useState(0);
  const wasVisible = useRef(false);

  useEffect(
    () =>
      window.typeEasePopup.onState((next) => {
        // Replay the open animation only when the popup appears, not when it refreshes in place.
        if (next.visible && !wasVisible.current) setAppearKey((k) => k + 1);
        wasVisible.current = next.visible;
        setState(next);
      }),
    [],
  );

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = String(state.reduceMotion);
  }, [state.reduceMotion]);

  if (!state.visible) return null;
  return <Card key={appearKey} state={state} />;
}

function Card({ state }: { state: PopupState }) {
  const contentRef = useRef<HTMLDivElement>(null);
  const height = useCardHeight(contentRef, state.reduceMotion);
  const drag = useHeaderDrag();

  const busy = state.phase === "loading" || state.phase === "streaming";
  const isMessage = state.phase === "error" || state.phase === "too-short" || state.phase === "too-long";
  const editable = state.selectionValid && !isMessage;
  const target = resolveOutputLanguage(state.outputLanguage, state.inputLanguage);
  const verb = BUSY_VERB[state.variation ?? state.mode];
  const busyLabel = target === "unknown" ? `${verb}…` : `${verb} in ${LANGUAGE_LABEL[target]}…`;
  const badgeHint =
    state.languageSource === "ai"
      ? "Language confirmed by AI"
      : state.languageUncertain
        ? "Language: the AI will identify it"
        : "Language detected on your device";

  return (
    <div
      className="popup-card absolute flex flex-col overflow-hidden text-fg"
      data-state={state.closing ? "closing" : "open"}
      data-placement={state.placement}
      data-instant={height.instant}
      style={{
        left: POPUP_INSETS.left,
        right: POPUP_INSETS.right,
        height: height.value,
        ...(state.placement === "above" ? { bottom: POPUP_INSETS.bottom } : { top: POPUP_INSETS.top }),
      }}
    >
      <div ref={contentRef} className="flex shrink-0 flex-col" style={{ minHeight: POPUP_MIN_HEIGHT - 2 }}>
        {/* Header (32 px): drag handle, brand, language badge, pin, close. */}
        <header
          className="flex h-8 shrink-0 items-center gap-2 pl-3 pr-1.5"
          onPointerDown={drag.onPointerDown}
          onPointerMove={drag.onPointerMove}
          onPointerUp={drag.onPointerUp}
          onPointerCancel={drag.onPointerUp}
        >
          <BrandMark className="size-4" />
          <span className="text-label font-semibold tracking-tight">TypeEase AI</span>
          {state.original && !isMessage && (
            <Tooltip label={badgeHint}>
              <span
                className="rounded-full border border-line bg-overlay px-1.5 py-px text-caption font-medium text-fg-muted"
                data-testid="language-badge"
              >
                {LANGUAGE_LABEL[state.inputLanguage]}
              </span>
            </Tooltip>
          )}
          <span className="flex-1" />
          <Tooltip label={state.pinned ? "Unpin" : "Pin (stay open on outside clicks)"} align="end">
            <button
              type="button"
              aria-label={state.pinned ? "Unpin popup" : "Pin popup"}
              aria-pressed={state.pinned}
              onClick={() => send({ type: "toggle-pin" })}
              className={cn(
                "flex size-6 items-center justify-center rounded-md transition-colors duration-150",
                state.pinned
                  ? "bg-accent-soft text-accent-fg"
                  : "text-fg-subtle hover:bg-overlay-strong hover:text-fg",
              )}
            >
              {state.pinned ? (
                <PinOff className="size-3.5" aria-hidden="true" />
              ) : (
                <Pin className="size-3.5" aria-hidden="true" />
              )}
            </button>
          </Tooltip>
          <button
            type="button"
            aria-label="Close"
            onClick={() => send({ type: "close" })}
            className="flex size-6 items-center justify-center rounded-md text-fg-subtle transition-colors duration-150 hover:bg-overlay-strong hover:text-fg"
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        </header>

        {isMessage ? (
          <Message state={state} />
        ) : (
          <>
            {/* Mode tabs */}
            <div
              role="tablist"
              aria-label="Writing mode"
              className="mx-3 mb-1 flex shrink-0 gap-0.5 rounded-lg bg-surface-1 p-0.5"
            >
              {WRITING_MODES.map((mode) => {
                const active = state.mode === mode.id && state.variation === null;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    role="tab"
                    aria-selected={state.mode === mode.id}
                    disabled={!editable}
                    onClick={() => send({ type: "set-mode", mode: mode.id })}
                    className={cn(
                      "h-7 flex-1 whitespace-nowrap rounded-md px-1.5 text-label font-medium transition-colors duration-150",
                      "disabled:pointer-events-none disabled:opacity-50",
                      state.mode === mode.id
                        ? cn("bg-surface-3 text-fg shadow-sm", !active && "text-fg-muted")
                        : "text-fg-muted hover:text-fg",
                    )}
                  >
                    {mode.label}
                  </button>
                );
              })}
            </div>

            {!state.selectionValid && (
              <div className="mx-3 mt-1 flex items-center gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-caption text-warning">
                <Info className="size-3 shrink-0" aria-hidden="true" />
                Selection changed. You can still copy this result.
              </div>
            )}

            <ResultArea state={state} busyLabel={busyLabel} />

            {state.note && state.phase !== "loading" && (
              <div className="px-4 pb-1">
                <Note>{state.note}</Note>
              </div>
            )}

            {state.warning && state.phase === "result" && state.applyStatus === "idle" && (
              <div
                role="status"
                className="mx-3 mb-1 flex items-center gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-caption text-warning"
              >
                <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                {state.warning}
              </div>
            )}

            {state.applyStatus === "applied" && (
              <div
                role="status"
                className="mx-3 mb-1 flex items-center gap-1.5 rounded-md bg-success/10 px-2 py-1 text-caption text-success"
              >
                <Check className="size-3 shrink-0" aria-hidden="true" />
                Applied · press Ctrl+Z in the app to undo
              </div>
            )}

            {(state.applyStatus === "blocked" || state.applyStatus === "failed") && state.applyMessage && (
              <div
                role="alert"
                className="mx-3 mb-1 flex items-center gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-caption text-warning"
              >
                <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                {state.applyMessage}
                {state.applyStatus === "blocked" && <span className="text-fg-subtle">Use Copy instead.</span>}
              </div>
            )}

            {/* Variations + Show changes */}
            <div className="flex shrink-0 items-center gap-1 px-3 pb-2 pt-1">
              <Tooltip
                label={
                  state.variationsAvailable
                    ? "Writing variations (sample)"
                    : "Variations arrive in a later update"
                }
              >
                <span className="flex items-center gap-1">
                  {VARIATIONS.map((variation) => {
                    const active = state.variation === variation.id;
                    return (
                      <button
                        key={variation.id}
                        type="button"
                        aria-pressed={active}
                        disabled={!editable || !state.variationsAvailable}
                        onClick={() =>
                          send({ type: "set-variation", variation: active ? null : variation.id })
                        }
                        className={cn(
                          "h-6 shrink-0 whitespace-nowrap rounded-full border px-2 text-caption font-medium transition-colors duration-150",
                          "disabled:pointer-events-none disabled:opacity-50",
                          active
                            ? "border-accent/50 bg-accent-soft text-accent-fg"
                            : "border-line text-fg-muted hover:border-line-strong hover:text-fg",
                        )}
                      >
                        {variation.label}
                      </button>
                    );
                  })}
                </span>
              </Tooltip>
              <Tooltip label="More variations arrive in a later update">
                <button
                  type="button"
                  aria-label="More variations (not available yet)"
                  disabled
                  className="flex size-6 items-center justify-center rounded-full border border-line text-fg-subtle opacity-60"
                >
                  <Ellipsis className="size-3.5" aria-hidden="true" />
                </button>
              </Tooltip>
              <span className="flex-1" />
              <button
                type="button"
                aria-pressed={state.showChanges}
                disabled={state.phase !== "result"}
                onClick={() => send({ type: "toggle-changes" })}
                className={cn(
                  "flex h-6 shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-1.5 text-caption font-medium transition-colors duration-150",
                  "disabled:pointer-events-none disabled:opacity-45",
                  state.showChanges
                    ? "bg-accent-soft text-accent-fg"
                    : "text-fg-muted hover:bg-overlay hover:text-fg",
                )}
              >
                <GitCompareArrows className="size-3.5" aria-hidden="true" />
                Show changes
              </button>
            </div>

            {/* Footer (44 px): output language, Copy, Apply (Stage 6). */}
            <footer className="flex h-11 shrink-0 items-center gap-1.5 border-t border-line-subtle px-3">
              <LanguageSelect
                value={state.outputLanguage}
                disabled={!editable}
                onChange={(language) => send({ type: "set-output-language", language })}
              />
              <span className="flex-1" />
              <button
                type="button"
                disabled={state.phase !== "result" || !state.output}
                onClick={() => send({ type: "copy" })}
                className={cn(secondaryButton, state.copied && "border-success/40 text-success")}
              >
                {state.copied ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {state.copied ? "Copied" : "Copy"}
              </button>
              <button
                type="button"
                disabled={
                  state.phase !== "result" ||
                  !state.output ||
                  state.applyStatus === "applying" ||
                  state.applyStatus === "applied"
                }
                onClick={() => send({ type: "apply" })}
                aria-label="Apply the improved text in the app"
                className={cn(primaryButton, state.applyStatus === "applied" && "bg-success text-on-accent")}
              >
                {state.applyStatus === "applying" ? (
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                ) : state.applyStatus === "applied" ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <CornerDownLeft className="size-3.5" aria-hidden="true" />
                )}
                {state.applyStatus === "applying"
                  ? "Applying…"
                  : state.applyStatus === "applied"
                    ? "Applied"
                    : "Apply"}
              </button>
            </footer>
          </>
        )}
      </div>
      {busy && <span className="sr-only">Working</span>}
    </div>
  );
}

function ResultArea({ state, busyLabel }: { state: PopupState; busyLabel: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState(false);
  const stickToBottom = useRef(true);

  const updateFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setFade(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
  }, []);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (state.phase === "streaming" && stickToBottom.current) el.scrollTop = el.scrollHeight;
    if (state.phase === "loading") {
      el.scrollTop = 0;
      stickToBottom.current = true;
    }
    updateFade();
  }, [state.output, state.phase, state.showChanges, updateFade]);

  return (
    <div className="relative mx-1 flex min-h-[64px] flex-1 flex-col">
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          updateFade();
        }}
        className="max-h-[200px] overflow-y-auto px-3 py-2"
      >
        {state.phase === "loading" ? (
          <Skeleton label={busyLabel} />
        ) : (
          <p
            data-selectable
            dir="auto"
            lang={
              resolveOutputLanguage(state.outputLanguage, state.inputLanguage) === "hi" ? "hi" : undefined
            }
            className="whitespace-pre-wrap break-words text-body leading-[22px] text-fg"
            data-testid="popup-result"
          >
            {state.showChanges && state.phase === "result" ? (
              <DiffView original={state.original} output={state.output} />
            ) : (
              state.output
            )}
            {state.phase === "streaming" && <span className="stream-caret" aria-hidden="true" />}
          </p>
        )}
      </div>
      {fade && <div className="result-fade absolute inset-x-0 bottom-0 h-6" aria-hidden="true" />}
    </div>
  );
}

function Message({ state }: { state: PopupState }) {
  const dismiss = () => send({ type: "close" });
  if (state.phase === "too-short") {
    return (
      <MessagePanel
        kind="info"
        title="Select a little more text"
        message={`TypeEase AI needs at least ${MIN_WORDS} words (${MIN_CHARS} characters) to improve your writing.`}
        onDismiss={dismiss}
      />
    );
  }
  if (state.phase === "too-long") {
    return (
      <MessagePanel
        kind="info"
        title="This selection is too long"
        message={`Select up to ${MAX_CHARS.toLocaleString("en-US")} characters at a time (this one has ${state.original.trim().length.toLocaleString("en-US")}).`}
        onDismiss={dismiss}
      />
    );
  }
  const copy = AI_ERROR_COPY[state.errorKind ?? "unknown"];
  return (
    <MessagePanel
      kind="error"
      title={copy.title}
      message={state.error ?? copy.message}
      onRetry={state.canRetry ? () => send({ type: "retry" }) : undefined}
      retryAt={state.retryAt}
      onOpenSettings={copy.settings ? () => send({ type: "open-settings" }) : undefined}
      onOpenApp={copy.settings ? undefined : () => send({ type: "open-app" })}
      onDismiss={dismiss}
    />
  );
}

/** Card height = content height clamped to 180–380 px, kept in step with the window (see file header). */
function useCardHeight(contentRef: React.RefObject<HTMLDivElement | null>, reduceMotion: boolean) {
  const [value, setValue] = useState(POPUP_MIN_HEIGHT);
  const [instant, setInstant] = useState(true);
  const current = useRef(POPUP_MIN_HEIGHT);
  const first = useRef(true);
  const shrinkTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      const target = Math.round(Math.min(Math.max(el.offsetHeight + 2, POPUP_MIN_HEIGHT), POPUP_MAX_HEIGHT));
      if (target === current.current && !first.current) return;
      window.clearTimeout(shrinkTimer.current);
      const growing = target > current.current;
      current.current = target;
      if (first.current || growing || reduceMotion) {
        send({ type: "resize", height: target }); // Window first, then the card animates into it.
        setValue(target);
      } else {
        setValue(target); // Card animates first, then the window shrinks behind it.
        shrinkTimer.current = window.setTimeout(
          () => send({ type: "resize", height: target }),
          HEIGHT_MS + 10,
        );
      }
      if (first.current) {
        first.current = false;
        requestAnimationFrame(() => requestAnimationFrame(() => setInstant(false)));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => {
      observer.disconnect();
      window.clearTimeout(shrinkTimer.current);
    };
  }, [contentRef, reduceMotion]);

  return { value, instant };
}

/** Drag the popup by its header (pointer capture; screen coordinates are DIP). */
function useHeaderDrag() {
  const active = useRef(false);
  const frame = useRef(0);
  const last = useRef({ x: 0, y: 0 });

  const onPointerDown = (event: ReactPointerEvent<HTMLElement>) => {
    if (event.button !== 0 || (event.target as HTMLElement).closest("button")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    active.current = true;
    send({ type: "drag", phase: "start", screenX: event.screenX, screenY: event.screenY });
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
    if (!active.current) return;
    last.current = { x: event.screenX, y: event.screenY };
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      if (active.current)
        send({ type: "drag", phase: "move", screenX: last.current.x, screenY: last.current.y });
    });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
    if (!active.current) return;
    active.current = false;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (event.currentTarget.hasPointerCapture(event.pointerId))
      event.currentTarget.releasePointerCapture(event.pointerId);
    send({ type: "drag", phase: "end", screenX: event.screenX, screenY: event.screenY });
  };
  return { onPointerDown, onPointerMove, onPointerUp };
}
