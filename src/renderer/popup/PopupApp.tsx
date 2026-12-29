import { Button } from "../../shared/ui/Button";
import { feedback, writingFeedback } from "../../shared/editor-capability";
import { TRANSLITERATION, type TransliterationDirection } from "../../shared/ai/transliteration";
import {
  CONTENT_ACTIONS,
  isContentAction,
  contentLabel,
  type ContentAction,
} from "../../shared/ai/content-actions";
/**
 * TypeEase AI - Floating assistant popup (Stage 4; variations, comparison and language list since Stage 8).
 *
 * A pure view of PopupState (owned by main). Every interaction is sent to main as a validated action.
 * It opens without focus. Pressing the capture shortcut again, or writing instructions, gives it the focus.
 *
 * Geometry: the window is the card plus transparent insets for the shadow (POPUP_INSETS). The card's
 * height follows its content (180–420 px, and never more than the display's work area allows) with a
 * 160 ms ease: when it grows, main enlarges the window first; when it shrinks, the card animates first and
 * the window follows. When the popup sits above the selection the card is pinned to the window's bottom,
 * so the edge next to the selection never moves. The result area is the only part that shrinks (and
 * scrolls) when the content would exceed the maximum, so the variation list and footer always stay visible.
 * While a new result is generated the result area keeps its previous height, so switching chips does not
 * make the popup jump.
 */
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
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
  Info,
  Loader2,
  Pin,
  PinOff,
  Sparkles,
  TriangleAlert,
  X,
} from "lucide-react";
import { InstructionEditor } from "./InstructionEditor";
import { moveInGroup, usePopupKeyboard, useSingleTabStop } from "./keyboard";
import { BrandMark } from "../../shared/ui/BrandMark";
import { cn } from "../../shared/ui/cn";
import {
  INITIAL_POPUP_STATE,
  MAX_CHARS,
  POPUP_INSETS,
  POPUP_MAX_HEIGHT,
  POPUP_MIN_HEIGHT,
  type PopupAction,
  type PopupState,
} from "../../shared/popup/types";
import {
  LANGUAGE_LABEL,
  resolveOutputLanguage,
  MORE_ACTIONS,
  ToneSchema,
  VARIATIONS,
  WRITING_MODES,
} from "../../shared/ai/types";
import { resolveAiErrorCopy } from "../../shared/ai/errors";
import {
  DiffView,
  LanguageSelect,
  MessagePanel,
  Note,
  Skeleton,
  Tooltip,
  VariationChip,
  ViewToggle,
} from "./parts";
import { primaryButton, secondaryButton } from "./styles";

const send = (action: PopupAction) => window.typeEasePopup.send(action);
const HEIGHT_MS = 160;
/** Footer height + gap: the language list must fit inside the card above it. */
const FOOTER_SPACE = 52;

/** What the result area shows, in words ("Concise · English"). */
const RESULT_LABEL: Record<string, string> = {
  simplify: "Simplified",
  shorten: "Shortened",
  rewrite: "Rewritten",
  expand: "Expanded",
  "custom-instructions": "Custom result",
  improve: "Improved",
  grammar: "Grammar fixed",
  professional: "Professional",
  friendly: "Friendly",
  simple: "Simple",
  polite: "Polite",
  concise: "Concise",
  natural: "Natural",
};

function resultLabel(state: PopupState): string {
  if (state.phase === "choose-action") return "What would you like to do?";
  if (state.mode === "transliterate" && state.transliterationDirection)
    return TRANSLITERATION[state.transliterationDirection].label;
  if (isContentAction(state.mode)) return contentLabel(state.mode, state.contentSubtype);
  if (state.shortText && state.outputLanguage !== "same")
    return `Translated · ${LANGUAGE_LABEL[state.outputLanguage]}`;
  const alternative = state.alternatives.find((a) => a.id === state.selectedAlternative);
  const style = alternative
    ? alternative.label
    : state.mode === "change-tone" && !state.variation
      ? state.tone[0].toUpperCase() + state.tone.slice(1)
      : RESULT_LABEL[state.variation ?? state.mode];
  return state.outputLanguage === "same" ? style : `${style} · ${LANGUAGE_LABEL[state.outputLanguage]}`;
}

const BUSY_VERB: Record<string, string> = {
  transliterate: "Transliterating",
  "smart-reply": "Drafting reply",
  summarize: "Summarizing",
  explain: "Explaining",
  simplify: "Simplifying",
  shorten: "Shortening",
  rewrite: "Rewriting",
  expand: "Expanding",
  "change-tone": "Changing tone",
  "custom-instructions": "Rewriting",
  improve: "Improving",
  grammar: "Fixing grammar",
  professional: "Making it professional",
  friendly: "Making it friendly",
  simple: "Simplifying",
  polite: "Making it polite",
  concise: "Tightening",
  natural: "Making it natural",
};

/** One line for screen readers: what the popup is doing now. */
function announcement(state: PopupState, busyLabel: string): string {
  if (state.phase === "loading" || state.phase === "streaming") return state.slow ? SLOW_TEXT : busyLabel;
  if (state.copied) return "Copied";
  if (state.alternativesStatus === "loading") return state.alternativesSlow ? SLOW_TEXT : "Writing alternatives…";
  return state.phase === "result" && state.applyStatus === "idle" ? (state.note ?? "Result ready") : "";
}

const SLOW_TEXT = "Still working. This is taking longer than usual.";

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
  const maxHeight = Math.max(POPUP_MIN_HEIGHT, Math.min(POPUP_MAX_HEIGHT, state.maxCardHeight));
  const height = useCardHeight(contentRef, state.reduceMotion, maxHeight);
  const drag = useHeaderDrag();
  const [menu, setMenu] = useState<"actions" | "tones" | "transliterate" | ContentAction | null>(null);
  useEffect(() => setMenu(null), [state.sessionId, state.selectionValid]);

  const menuRef = useRef<HTMLDivElement>(null);
  const menuTrigger = useRef<HTMLElement | null>(null);
  const modes = useRef<HTMLDivElement>(null);
  const variations = useRef<HTMLDivElement>(null);
  useSingleTabStop(modes);
  useSingleTabStop(variations);
  const toggleMenu = (kind: "actions" | "tones" | "transliterate") => (event: ReactMouseEvent<HTMLElement>) => {
    menuTrigger.current = event.currentTarget;
    setMenu(menu === kind ? null : kind);
  };
  const leaveMenu = () => {
    menuTrigger.current?.focus();
    setMenu(null);
  };
  // With the keyboard in use, an opened menu starts on its current choice.
  useLayoutEffect(() => {
    if (!menu || !state.keyboard) return;
    const items = menuRef.current;
    (
      items?.querySelector<HTMLElement>('[aria-checked="true"]') ??
      items?.querySelector<HTMLElement>("button:not(:disabled)")
    )?.focus();
  }, [menu, state.keyboard]);
  const { sessionId, editingInstructions } = state;
  const goBack = useCallback(() => {
    if (editingInstructions) send({ type: "cancel-instructions", sessionId });
    else send({ type: "close" });
  }, [editingInstructions, sessionId]);
  usePopupKeyboard(contentRef, state.keyboard, goBack);

  const copyOnly = state.readOnly || isContentAction(state.mode);
  const busy = state.phase === "loading" || state.phase === "streaming";
  const isMessage = state.phase === "error" || state.phase === "too-short" || state.phase === "too-long";
  const editable = !isMessage;
  const target =
    state.mode === "transliterate" && state.transliterationDirection
      ? TRANSLITERATION[state.transliterationDirection].language
      : resolveOutputLanguage(state.outputLanguage, state.inputLanguage);
  const choosing = state.phase === "choose-action";
  const verb =
    state.shortText && state.outputLanguage !== "same"
      ? "Translating"
      : BUSY_VERB[state.variation ?? state.mode];
  const busyLabel = target === "unknown" ? `${verb}…` : `${verb} in ${LANGUAGE_LABEL[target]}…`;
  const badgeHint =
    state.languageSource === "ai"
      ? "Language of your text, confirmed by AI"
      : state.languageUncertain
        ? "The AI will find out which language this is"
        : "Language of your text, detected on this PC";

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
      <div
        ref={contentRef}
        className="flex shrink-0 flex-col overflow-hidden"
        style={{ minHeight: POPUP_MIN_HEIGHT - 2, maxHeight: maxHeight - 2 }}
      >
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
          {!isMessage && (
            <button
              type="button"
              aria-label="More actions"
              aria-haspopup="menu"
              aria-expanded={menu === "actions"}
              disabled={!editable}
              className="rounded-md px-2 py-1 text-label text-fg-muted hover:bg-overlay-strong hover:text-fg"
              onPointerDown={(event) => event.stopPropagation()}
              onClick={toggleMenu("actions")}
            >
              Actions ▾
            </button>
          )}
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

        {state.planUsage && (
          <div className="mx-3 mb-2 flex shrink-0 flex-wrap items-center justify-between gap-1 border-t border-line-subtle pt-1 text-small text-fg-muted">
            {state.planUsage === "disabled" ? (
              <>
                Writing paused
                <Button size="sm" variant="secondary" onClick={() => send({ type: "open-settings" })}>
                  Choose provider
                </Button>
              </>
            ) : (
              <>
                Using ChatGPT plan
                <Button
                  size="sm"
                  variant={state.errorKind === "plan-limit" ? "primary" : "ghost"}
                  onClick={() => send({ type: "manage-usage" })}
                >
                  Manage usage
                </Button>
              </>
            )}
          </div>
        )}
        {state.editingInstructions ? (
          <InstructionEditor key={state.sessionId} state={state} />
        ) : isMessage ? (
          <div className="flex min-h-0 flex-col gap-2 overflow-y-auto">
            <Message state={state} />
            {state.phase === "error" && (state.mode === "custom-instructions" || state.customReply) && (
              <button
                type="button"
                className="action-choice mx-3 mb-3"
                onClick={() => send({ type: "edit-instructions", sessionId: state.sessionId })}
              >
                Edit instructions
              </button>
            )}
          </div>
        ) : (
          <>
            {/* Primary edits and the two kinds of changes that need a choice. */}
            <div
              ref={modes}
              role="group"
              aria-label="Writing mode"
              onKeyDown={moveInGroup}
              className="mx-3 mb-1 flex shrink-0 gap-0.5 rounded-lg bg-surface-1 p-0.5"
            >
              {WRITING_MODES.filter(({ id }) => id === "improve" || id === "grammar").map((mode) => {
                const pressed = !choosing && state.mode === mode.id;
                return (
                  <button
                    key={mode.id}
                    type="button"
                    title={
                      mode.id === "improve"
                        ? "Polish this text. For different wording, choose Rewrite in Actions."
                        : "Correct grammar and spelling"
                    }
                    aria-pressed={pressed}
                    disabled={!editable || state.readOnly}
                    onClick={() => {
                      setMenu(null);
                      send({ type: "set-mode", mode: mode.id });
                    }}
                    className={cn(
                      "h-7 flex-1 whitespace-nowrap rounded-md px-1.5 text-label font-medium transition-colors duration-150",
                      "disabled:pointer-events-none disabled:opacity-50",
                      pressed
                        ? cn("bg-surface-3 text-fg shadow-sm", state.variation !== null && "text-fg-muted")
                        : "text-fg-muted hover:text-fg",
                    )}
                  >
                    {mode.label}
                  </button>
                );
              })}
              {(["tones", "transliterate"] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  disabled={!editable || state.readOnly}
                  aria-haspopup="menu"
                  aria-expanded={menu === kind}
                  title={
                    kind === "tones"
                      ? "Change how the text sounds"
                      : "Change Hindi script without translating"
                  }
                  className="h-7 flex-1 whitespace-nowrap rounded-md px-1 text-label font-medium text-fg-muted hover:bg-overlay hover:text-fg disabled:opacity-50 aria-expanded:bg-surface-3"
                  onClick={toggleMenu(kind)}
                >
                  {kind === "tones" ? "Tone" : "Hindi script"} ▾
                </button>
              ))}
            </div>

            {menu && editable && (
              <div
                ref={menuRef}
                role="menu"
                onKeyDown={(event: ReactKeyboardEvent<HTMLElement>) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    leaveMenu();
                  } else if (event.key === "Tab")
                    leaveMenu(); // Tab goes on from the button.
                  else moveInGroup(event);
                }}
                aria-label={
                  menu === "actions"
                    ? "More actions"
                    : isContentAction(menu)
                      ? contentLabel(menu, null)
                      : menu === "transliterate"
                        ? "Hindi script"
                        : "Change tone"
                }
                className="mx-3 mb-1 flex shrink-0 flex-wrap gap-1 rounded-lg border border-line bg-surface-2 p-1"
              >
                {menu === "transliterate" ? (
                  <>
                    <span className="w-full px-1 text-caption text-fg-muted">
                      Changes the script, not the language
                    </span>
                    {(
                      Object.entries(TRANSLITERATION) as [
                        TransliterationDirection,
                        (typeof TRANSLITERATION)[TransliterationDirection],
                      ][]
                    ).map(([direction, option]) => (
                      <button
                        key={direction}
                        type="button"
                        role="menuitemradio"
                        aria-checked={
                          state.mode === "transliterate" && state.transliterationDirection === direction
                        }
                        className="action-choice"
                        onClick={() => {
                          send({ type: "transliterate", sessionId: state.sessionId, direction });
                          setMenu(null);
                        }}
                      >
                        <span title={option.label}>
                          {direction === "hi-deva-to-latin"
                            ? "Hindi → Roman Hindi"
                            : "Roman Hindi → Devanagari"}
                        </span>
                      </button>
                    ))}
                  </>
                ) : isContentAction(menu) ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="action-choice"
                      onClick={() => setMenu("actions")}
                    >
                      Back
                    </button>
                    {CONTENT_ACTIONS[menu].map(([subtype, label]) => (
                      <button
                        key={subtype}
                        type="button"
                        role="menuitem"
                        className="action-choice"
                        onClick={() => {
                          send({ type: "content-action", sessionId: state.sessionId, mode: menu, subtype });
                          setMenu(null);
                        }}
                      >
                        {label}
                      </button>
                    ))}
                  </>
                ) : menu === "actions" ? (
                  MORE_ACTIONS.filter(({ id }) => !state.readOnly && id !== "change-tone")
                    .map(({ id, label }) => (
                      <button
                        key={id}
                        type="button"
                        role="menuitem"
                        className="action-choice"
                        onClick={() => {
                          send({ type: "set-mode", mode: id });
                          setMenu(null);
                        }}
                      >
                        {id === "rewrite" ? "Rewrite wording" : label}
                      </button>
                    ))
                    .concat(
                      ...(["smart-reply", "summarize", "explain"] as const).map((action) => (
                        <button
                          key={action}
                          type="button"
                          role="menuitem"
                          className="action-choice"
                          onClick={() => setMenu(action)}
                        >
                          {contentLabel(action, null)}
                        </button>
                      )),
                      <button
                        key="custom-instructions"
                        disabled={state.readOnly}
                        type="button"
                        role="menuitem"
                        className="action-choice"
                        onClick={() => {
                          send({ type: "edit-instructions", sessionId: state.sessionId, customReply: false });
                          setMenu(null);
                        }}
                      >
                        Custom Instructions
                      </button>,
                    )
                ) : (
                  <>
                    {WRITING_MODES.filter(({ id }) => id === "professional" || id === "friendly").map(
                      ({ id, label }) => (
                        <button
                          key={id}
                          type="button"
                          role="menuitemradio"
                          aria-checked={state.mode === id}
                          className="action-choice"
                          onClick={() => {
                            send({ type: "set-mode", mode: id });
                            setMenu(null);
                          }}
                        >
                          {label}
                        </button>
                      ),
                    )}
                    {ToneSchema.options.map((tone) => (
                      <button
                        key={tone}
                        type="button"
                        role="menuitemradio"
                        aria-checked={state.mode === "change-tone" && state.tone === tone}
                        className="action-choice capitalize"
                        onClick={() => {
                          send({ type: "set-mode", mode: "change-tone", tone });
                          setMenu(null);
                        }}
                      >
                        {tone}
                      </button>
                    ))}
                  </>
                )}
              </div>
            )}
            {state.applyStatus === "idle" && (state.phase === "result" || busy) && (
              <div
                className={cn(
                  "mx-4 mt-1 flex items-center gap-1.5 text-caption",
                  state.slow ? "text-fg" : "text-fg-muted",
                )}
              >
                <Info className="size-3 shrink-0" aria-hidden="true" />
                {state.slow
                  ? `${SLOW_TEXT} You can wait or cancel.`
                  : copyOnly
                    ? feedback("reading").message
                    : !state.selectionValid
                      ? feedback("lost").message
                      : busy
                        ? "Your text stays as it is until you choose Apply."
                        : feedback("review").message}
              </div>
            )}
            {state.copyFailed && (
              <div role="alert" className="mx-4 text-caption text-warning">
                Not copied. {feedback("clipboard").message}
              </div>
            )}

            {/* Result header: what is shown + Improved text / Show changes. */}
            <div className="flex h-7 shrink-0 items-center gap-2 pl-4 pr-3">
              <span
                className="min-w-0 truncate text-caption font-medium text-fg-subtle"
                data-testid="result-label"
              >
                {busy ? busyLabel : resultLabel(state)}
              </span>
              <span className="flex-1" />
              {busy ? (
                <button
                  type="button"
                  onClick={() => send({ type: "cancel" })}
                  className="flex h-6 shrink-0 items-center gap-1 rounded-md border border-line px-2 text-caption font-medium text-fg-muted transition-colors duration-150 hover:border-line-strong hover:bg-overlay hover:text-fg"
                >
                  <X className="size-3" aria-hidden="true" />
                  Cancel
                </button>
              ) : !copyOnly && !choosing && state.mode !== "transliterate" ? (
                <ViewToggle
                  showChanges={state.showChanges}
                  disabled={state.phase !== "result" || copyOnly}
                  onToggle={() => send({ type: "toggle-changes" })}
                />
              ) : null}
            </div>

            {state.phase === "choose-action" ? (
              <p
                role="status"
                data-rest
                tabIndex={-1}
                className="mx-1 overflow-y-auto rounded-md px-3 py-2 text-small text-fg-muted"
              >
                {state.shortText && !state.readOnly
                  ? "Choose Fix Grammar to check the spelling, or Translate to pick a language."
                  : `${state.readOnly ? "This text cannot be changed here, but you can use it. " : ""}Open Actions and choose Smart Reply, Summarize or Explain.`}{" "}
                Nothing is sent until you choose.
              </p>
            ) : (
              <ResultArea state={state} busyLabel={busyLabel} />
            )}

            {state.note && state.phase !== "loading" && (
              <div className="px-4 pb-1">
                <Note>{state.note}</Note>
              </div>
            )}

            {state.warning &&
              state.phase === "result" &&
              (state.applyStatus === "idle" || state.applyStatus === "applied") && (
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
                Applied · check the result in your editor
              </div>
            )}

            {(state.applyStatus === "blocked" || state.applyStatus === "failed") && state.applyMessage && (
              <div
                role="alert"
                className="mx-3 mb-1 flex items-center gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-caption text-warning"
              >
                <TriangleAlert className="size-3 shrink-0" aria-hidden="true" />
                {state.applyAdvice ?? state.applyMessage}
              </div>
            )}

            {!copyOnly && !state.shortText && state.mode !== "transliterate" && (
              <>
                {/* Variation list: six style chips, then "More variations" (or its two alternatives). */}
                <div
                  ref={variations}
                  role="group"
                  aria-label="Variations"
                  onKeyDown={moveInGroup}
                  className="flex shrink-0 flex-wrap items-center gap-1 px-3 pb-2 pt-1"
                  data-testid="variation-list"
                >
                  <span className="text-caption text-fg-muted">Try a variation</span>
                  {VARIATIONS.map((variation) => {
                    const selected = state.variation === variation.id && state.selectedAlternative === null;
                    return (
                      <VariationChip
                        key={variation.id}
                        label={variation.label}
                        accessibleLabel={`${variation.label} variation`}
                        selected={selected}
                        loading={selected && busy}
                        disabled={!editable || !state.variationsAvailable}
                        onClick={() =>
                          send({ type: "set-variation", variation: selected ? null : variation.id })
                        }
                      />
                    );
                  })}
                  {state.alternatives.map((alternative) => {
                    const selected = state.selectedAlternative === alternative.id;
                    return (
                      <VariationChip
                        key={alternative.id}
                        label={alternative.label}
                        accessibleLabel={alternative.label}
                        icon={<Sparkles className="size-3" aria-hidden="true" />}
                        selected={selected}
                        loading={false}
                        disabled={!editable}
                        onClick={() =>
                          send({ type: "select-alternative", id: selected ? null : alternative.id })
                        }
                      />
                    );
                  })}
                  {state.alternativesStatus !== "ready" && (
                    <Tooltip label="Two more versions. This is one more request to your AI provider.">
                      <VariationChip
                        label="Alternatives"
                        accessibleLabel="Alternatives. Sends one more request to your AI provider"
                        icon={<Sparkles className="size-3" aria-hidden="true" />}
                        selected={false}
                        loading={state.alternativesStatus === "loading"}
                        disabled={
                          !editable || !state.variationsAvailable || state.alternativesStatus === "loading"
                        }
                        onClick={() => send({ type: "more-variations" })}
                      />
                    </Tooltip>
                  )}
                  {state.alternativesStatus === "loading" && !busy && (
                    <>
                      <button
                        type="button"
                        aria-label="Cancel alternatives"
                        onClick={() => send({ type: "cancel" })}
                        className="flex h-6 items-center rounded-md px-1.5 text-caption font-medium text-fg-muted hover:bg-overlay-strong hover:text-fg"
                      >
                        Cancel
                      </button>
                      {state.alternativesSlow && (
                        <span className="text-caption text-fg-muted">Still working…</span>
                      )}
                    </>
                  )}
                </div>
                {state.alternativesError && (
                  <div
                    role="alert"
                    className="mx-3 mb-1.5 flex shrink-0 items-start gap-1.5 rounded-md bg-warning/10 px-2 py-1 text-caption text-warning"
                  >
                    <TriangleAlert className="mt-px size-3 shrink-0" aria-hidden="true" />
                    <span>No alternatives yet. {state.alternativesError}</span>
                  </div>
                )}
              </>
            )}
            {state.mode !== "transliterate" &&
              state.preferredLanguage !== "same" &&
              state.preferredLanguage !== state.outputLanguage && (
                <button
                  type="button"
                  className="action-choice mx-3 mb-1 text-caption"
                  onClick={() => send({ type: "set-output-language", language: state.preferredLanguage })}
                >
                  Translate to your saved language: {LANGUAGE_LABEL[state.preferredLanguage]}
                </button>
              )}
            {/* Footer (44 px): output language, Copy, Apply (Stage 6). */}
            <footer className="flex h-11 shrink-0 items-center gap-1.5 border-t border-line-subtle px-3">
              {state.mode === "transliterate" ? (
                <button
                  type="button"
                  aria-label="Change Hindi script"
                  aria-haspopup="menu"
                  aria-expanded={menu === "transliterate"}
                  title={
                    state.transliterationDirection
                      ? TRANSLITERATION[state.transliterationDirection].label
                      : "Choose a script"
                  }
                  disabled={!editable}
                  className="min-w-0 truncate rounded-md px-1.5 py-1 text-label text-fg-muted hover:bg-overlay-strong hover:text-fg"
                  onClick={toggleMenu("transliterate")}
                >
                  {state.transliterationDirection === "hi-latin-to-deva" ? "देवनागरी" : "Roman Hindi"} ▾
                </button>
              ) : (
                <LanguageSelect
                  value={state.outputLanguage}
                  disabled={!editable}
                  keyboard={state.keyboard}
                  maxListHeight={
                    height.value - (state.keyboard || state.keyboardHint ? FOOTER_SPACE + 22 : FOOTER_SPACE)
                  }
                  onOpen={() => setMenu(null)}
                  onChange={(language) => send({ type: "set-output-language", language })}
                />
              )}
              <span className="flex-1" />
              <button
                type="button"
                disabled={state.phase !== "result" || !state.output || state.applyStatus === "applying"}
                title="Copy to the Windows clipboard. Other apps can read what is there."
                onClick={() => send({ type: "copy" })}
                className={cn(secondaryButton, state.copied && "border-success/40 text-success")}
              >
                {state.copied ? (
                  <Check className="size-3.5" aria-hidden="true" />
                ) : (
                  <Copy className="size-3.5" aria-hidden="true" />
                )}
                {state.copied
                  ? "Copied"
                  : !state.selectionValid || ["failed", "blocked"].includes(state.applyStatus)
                    ? "Copy Instead"
                    : "Copy"}
              </button>
              <button
                type="button"
                disabled={
                  copyOnly ||
                  !state.selectionValid ||
                  state.phase !== "result" ||
                  !state.output ||
                  state.applyStatus === "applying" ||
                  state.applyStatus === "applied"
                }
                onClick={() => send({ type: "apply" })}
                aria-label={
                  copyOnly ? "Apply is not available for this action" : "Apply: replace the selected text"
                }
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
        {!state.editingInstructions && (state.keyboard || state.keyboardHint) && (
          <p
            className="-mt-1 shrink-0 px-3 pb-1.5 text-center text-caption text-fg-subtle"
            data-testid="keyboard-hint"
          >
            {state.keyboard
              ? "Tab moves · Enter selects · Esc closes"
              : `Press ${state.keyboardHint} again to use the keyboard`}
          </p>
        )}
      </div>
      <span role="status" className="sr-only">
        {announcement(state, busyLabel)}
      </span>
    </div>
  );
}

function ResultArea({ state, busyLabel }: { state: PopupState; busyLabel: string }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState(false);
  const stickToBottom = useRef(true);
  // Height of the last finished result; held while the next one loads so the popup does not jump.
  const settledHeight = useRef<number | null>(null);
  const [lockHeight, setLockHeight] = useState<number | null>(null);

  const updateFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setFade(el.scrollHeight - el.scrollTop - el.clientHeight > 2);
  }, []);

  // A new selection starts without a held height.
  useLayoutEffect(() => {
    settledHeight.current = null;
    setLockHeight(null);
  }, [state.sessionId]);

  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (state.phase === "result") {
      setLockHeight(null);
      settledHeight.current = el.offsetHeight;
    } else if ((state.phase === "loading" || state.phase === "streaming") && settledHeight.current) {
      setLockHeight(settledHeight.current);
    }
  }, [state.phase]);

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
    // The one part of the card that shrinks (and scrolls) when everything would not fit.
    <div className="relative mx-1 flex min-h-[64px] shrink flex-col">
      <div
        ref={scrollRef}
        onScroll={(event) => {
          const el = event.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 8;
          updateFade();
        }}
        style={
          lockHeight
            ? // Loading: exactly the previous height (the skeleton may be taller or shorter than the old text).
              // Streaming: at least that height, growing if the new text is longer.
              state.phase === "loading"
              ? { height: lockHeight, minHeight: lockHeight, overflow: "hidden" }
              : { minHeight: lockHeight }
            : undefined
        }
        role="region"
        aria-label="Result"
        tabIndex={0}
        data-rest
        className="max-h-[240px] min-h-0 shrink overflow-y-auto rounded-md px-3 py-1.5"
        data-testid="result-scroll"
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
        title="There is no text to improve"
        message={writingFeedback(state.original).message}
        onDismiss={dismiss}
      />
    );
  }
  if (state.phase === "too-long") {
    return (
      <MessagePanel
        kind="info"
        title="This text is too long"
        message={`Select up to ${MAX_CHARS.toLocaleString("en-US")} characters at a time. This text has ${state.original.trim().length.toLocaleString("en-US")}.`}
        onDismiss={dismiss}
      />
    );
  }
  const copy = resolveAiErrorCopy(state.errorKind ?? "unknown", state.providerName);
  return (
    <MessagePanel
      kind="error"
      title={copy.title}
      message={state.error ?? copy.message}
      onRetry={state.canRetry ? () => send({ type: "retry" }) : undefined}
      retryAt={state.retryAt}
      switchProvider={state.errorKind === "plan-limit"}
      onOpenSettings={copy.settings ? () => send({ type: "open-settings" }) : undefined}
      onOpenApp={copy.settings ? undefined : () => send({ type: "open-app" })}
      onRestore={state.canRestore ? () => send({ type: "restore-result" }) : undefined}
      onDismiss={dismiss}
    />
  );
}

/** Card height = content height clamped to 180–maxHeight px, kept in step with the window (see file header). */
function useCardHeight(
  contentRef: React.RefObject<HTMLDivElement | null>,
  reduceMotion: boolean,
  maxHeight: number,
) {
  const [value, setValue] = useState(POPUP_MIN_HEIGHT);
  const [instant, setInstant] = useState(true);
  const current = useRef(POPUP_MIN_HEIGHT);
  const first = useRef(true);
  const shrinkTimer = useRef<number | undefined>(undefined);

  useLayoutEffect(() => {
    const el = contentRef.current;
    if (!el) return;
    const measure = () => {
      const target = Math.round(Math.min(Math.max(el.offsetHeight + 2, POPUP_MIN_HEIGHT), maxHeight));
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
  }, [contentRef, reduceMotion, maxHeight]);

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
