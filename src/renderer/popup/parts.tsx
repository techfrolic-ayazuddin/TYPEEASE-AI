/**
 * TypeEase AI - Small building blocks of the floating assistant popup.
 *
 * The popup opens without keyboard focus (so the selection in the other app stays intact), which is why the
 * language selector is a custom listbox instead of a native <select> (a native dropdown would need focus),
 * and tooltips are custom (a native title tooltip on a disabled button never shows).
 */
import {
  memo,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Check, ChevronDown, Info, RotateCcw, Settings2, TextSelect, TriangleAlert, Undo2, X } from "lucide-react";
import { cn } from "../../shared/ui/cn";
import { diffStats, diffWords } from "../../shared/popup/diff";
import { OUTPUT_LANGUAGES, type OutputLanguage } from "../../shared/ai/types";
import { arrowTarget, moveInGroup, useSingleTabStop } from "./keyboard";
import { primaryButton, secondaryButton } from "./styles";

/** Tooltip on hover and on keyboard focus; also works around disabled controls. */
export function Tooltip({
  label,
  children,
  align = "center",
}: {
  label: string;
  children: ReactNode;
  align?: "center" | "end";
}) {
  const [open, setOpen] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <span
      className="relative inline-flex"
      onMouseEnter={() => {
        window.clearTimeout(timer.current);
        timer.current = window.setTimeout(() => setOpen(true), 350);
      }}
      onMouseLeave={() => {
        window.clearTimeout(timer.current);
        setOpen(false);
      }}
      onFocus={() => document.documentElement.dataset.keyboard === "true" && setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span
          role="tooltip"
          className={cn(
            "pointer-events-none absolute bottom-full z-30 mb-1.5 animate-fade-in whitespace-nowrap rounded-md border border-line-strong",
            "bg-surface-3 px-2 py-1 text-caption font-medium text-fg shadow-md",
            align === "center" ? "left-1/2 -translate-x-1/2" : "right-0",
          )}
        >
          {label}
        </span>
      )}
    </span>
  );
}

/**
 * Output-language selector: a listbox that opens upwards from the footer and also works without keyboard focus.
 * Once the popup has the focus, the list takes it: arrows, Home, End, typing a name, Enter and Escape. Frequently used choices come first; every other
 * language follows alphabetically with its own name, in a compact scrollable list.
 */
export function LanguageSelect({
  value,
  disabled,
  onChange,
  onOpen,
  keyboard = false,
  maxListHeight = 168,
}: {
  value: OutputLanguage;
  disabled: boolean;
  /** The popup has keyboard focus. */
  keyboard?: boolean;
  /** Close any other open menu. Only one menu is open at a time. */
  onOpen: () => void;
  onChange: (value: OutputLanguage) => void;
  /** The list must fit inside the card above the footer. */
  maxListHeight?: number;
}) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const id = useId();
  const typed = useRef({ text: "", at: 0 });
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const current = OUTPUT_LANGUAGES.find((l) => l.id === value) ?? OUTPUT_LANGUAGES[0];

  const openList = () => {
    onOpen();
    typed.current.at = -Infinity; // A new list starts a new search.
    setActive(Math.max(0, OUTPUT_LANGUAGES.findIndex((l) => l.id === value)));
    setOpen(true);
  };
  const close = () => {
    if (list.current?.contains(document.activeElement)) button.current?.focus();
    setOpen(false);
  };
  const choose = (language: OutputLanguage) => {
    close();
    if (language !== value) onChange(language);
  };

  // Opening scrolls the selected language into view (it may be far down the alphabetical list).
  useLayoutEffect(() => {
    if (open && keyboard) list.current?.focus({ preventScroll: true });
  }, [open, keyboard]);
  useLayoutEffect(() => {
    if (open) list.current?.querySelectorAll('[role="option"]')[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onListKey = (event: ReactKeyboardEvent) => {
    const next = arrowTarget(event.key, active, OUTPUT_LANGUAGES.length);
    if (next !== null) setActive(next);
    else if (event.key === "Enter" || event.key === " ") choose(OUTPUT_LANGUAGES[active].id);
    else if (event.key === "Escape") close();
    else if (event.key === "Tab") return close(); // Tab goes on from the button.
    else if (event.key.length === 1 && !event.ctrlKey && !event.altKey && !event.metaKey) {
      const now = event.timeStamp;
      typed.current = { text: (now - typed.current.at < 700 ? typed.current.text : "") + event.key.toLowerCase(), at: now };
      const match = OUTPUT_LANGUAGES.findIndex((l) => l.label.toLowerCase().startsWith(typed.current.text));
      if (match >= 0) setActive(match);
    } else return;
    event.preventDefault();
  };

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [open]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Output language: ${current.label}`}
        title={value === "same" ? "Translate into another language" : `Translating into ${current.label}`}
        disabled={disabled}
        onClick={() => (open ? close() : openList())}
        onKeyDown={(event) => {
          if (open || !keyboard || !["ArrowDown", "ArrowUp"].includes(event.key)) return;
          event.preventDefault();
          openList();
        }}
        className={cn(
          "flex h-7 items-center gap-1 rounded-md border border-line px-2 text-label font-medium text-fg-muted",
          "transition-colors duration-150 hover:border-line-strong hover:bg-overlay hover:text-fg",
          "disabled:pointer-events-none disabled:opacity-50",
          open && "border-line-strong bg-overlay text-fg",
        )}
      >
        {value === "same" ? "Translate" : current.label}
        <ChevronDown
          className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul
          ref={list}
          role="listbox"
          aria-label="Output language"
          tabIndex={0}
          aria-activedescendant={`${id}-${active}`}
          onKeyDown={onListKey}
          data-no-outline
          style={{ maxHeight: Math.max(96, maxListHeight) }}
          className="absolute bottom-full left-0 z-20 mb-1.5 w-56 animate-fade-in overflow-y-auto rounded-lg border border-line-strong bg-surface-3 p-1 shadow-lg"
        >
          {OUTPUT_LANGUAGES.map((option, index) => {
            const selected = option.id === value;
            const firstOfGroup = index === 0 || OUTPUT_LANGUAGES[index - 1].group !== option.group;
            return (
              <li key={option.id} role="presentation">
                {firstOfGroup && (
                  <div
                    role="presentation"
                    className={cn(
                      "px-2 pb-0.5 pt-1 text-caption font-medium uppercase tracking-wide text-fg-subtle",
                      index > 0 && "mt-1 border-t border-line-subtle pt-1.5",
                    )}
                  >
                    {option.group === "frequent" ? "Frequently used" : "More languages"}
                  </div>
                )}
                <div
                  role="option"
                  id={`${id}-${index}`}
                  aria-selected={selected}
                  data-active={(keyboard && index === active) || undefined}
                  onClick={() => choose(option.id)}
                  className={cn(
                    "flex h-7 items-center gap-2 rounded-md px-2 text-label text-fg-muted",
                    "hover:bg-overlay-strong hover:text-fg",
                    selected && "bg-accent-soft text-accent-fg hover:bg-accent-soft hover:text-accent-fg",
                  )}
                >
                  <span className="flex-1 truncate">{option.label}</span>
                  {option.native && (
                    <span
                      lang={option.id}
                      dir="auto"
                      className={cn("shrink-0 text-caption", selected ? "text-accent-fg" : "text-fg-subtle")}
                    >
                      {option.native}
                    </span>
                  )}
                  <span className="flex size-3.5 shrink-0 items-center justify-center">
                    {selected && <Check className="size-3.5" aria-hidden="true" />}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/**
 * Word diff between the ORIGINAL selection and the shown result: added words on a subtle green background,
 * removed words red and struck through, unchanged words plain. Hindi/CJK/RTL aware (see shared/popup/diff).
 */
export const DiffView = memo(function DiffView({ original, output }: { original: string; output: string }) {
  const parts = useMemo(() => diffWords(original, output), [original, output]);
  const stats = useMemo(() => diffStats(parts), [parts]);
  return (
    <>
      <span className="sr-only">
        {stats.added === 0 && stats.removed === 0
          ? "No changes."
          : `${stats.removed} words removed, ${stats.added} words added.`}
      </span>
      {parts.map((part, index) => {
        if (part.type === "same") return <span key={index}>{part.text}</span>;
        // Highlight only the words; surrounding whitespace stays plain so boxes do not run into each other.
        const [, lead, core, trail] = /^(\s*)([\s\S]*?)(\s*)$/u.exec(part.text) ?? ["", "", part.text, ""];
        if (part.type === "added") {
          return (
            <span key={index}>
              {lead}
              <ins className="diff-added no-underline" aria-label={`added: ${core}`}>
                {core}
              </ins>
              {trail}
            </span>
          );
        }
        const previous = parts[index - 1]?.text ?? "";
        const touchesPrevious = previous !== "" && !/\s$/u.test(previous) && /^[\p{L}\p{N}]/u.test(core);
        return (
          <span key={index}>
            {touchesPrevious && " "}
            {lead}
            <del className="diff-removed" aria-label={`removed: ${core}`}>
              {core}
            </del>
            {trail}
            {/* A replacement follows: keep the struck words and the new words apart. */}
            {parts[index + 1]?.type === "added" && !trail && " "}
          </span>
        );
      })}
    </>
  );
});

/** Two-way switch between the result text and the comparison with the original. */
export function ViewToggle({
  showChanges,
  disabled,
  onToggle,
}: {
  showChanges: boolean;
  disabled: boolean;
  onToggle: () => void;
}) {
  const group = useRef<HTMLDivElement>(null);
  useSingleTabStop(group);
  const option = (active: boolean, label: string) => (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      disabled={disabled}
      onClick={() => !active && onToggle()}
      className={cn(
        "h-5 rounded px-1.5 text-caption font-medium transition-colors duration-150",
        "disabled:pointer-events-none disabled:opacity-45",
        active ? "bg-surface-3 text-fg shadow-sm" : "text-fg-muted hover:text-fg",
      )}
    >
      {label}
    </button>
  );
  return (
    <div
      ref={group}
      role="radiogroup"
      aria-label="Result view"
      onKeyDown={(event) => moveInGroup(event)?.click()}
      className="flex shrink-0 gap-0.5 rounded-md bg-surface-1 p-0.5"
    >
      {option(!showChanges, "Improved text")}
      {option(showChanges, "Show changes")}
    </div>
  );
}

/** A variation chip: accent-soft when selected, a subtle shimmer while its result is being generated. */
export function VariationChip({
  label,
  selected,
  loading,
  disabled,
  onClick,
  accessibleLabel,
  icon,
}: {
  label: string;
  selected: boolean;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  accessibleLabel: string;
  icon?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-busy={loading || undefined}
      aria-label={`${accessibleLabel}${selected ? ", selected" : ""}${loading ? ", generating" : ""}`}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "relative flex h-6 shrink-0 items-center gap-1 overflow-hidden whitespace-nowrap rounded-full border px-2 text-caption font-medium",
        "transition-colors duration-150 disabled:pointer-events-none disabled:opacity-50",
        selected
          ? "border-accent/50 bg-accent-soft text-accent-fg"
          : "border-line text-fg-muted hover:border-line-strong hover:text-fg",
        loading && "chip-loading",
      )}
    >
      {icon}
      {label}
    </button>
  );
}

/** Three shimmering lines while the first token is on its way. */
export function Skeleton({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-2.5 py-1" aria-busy="true">
      <span className="text-label text-fg-subtle">{label}</span>
      <div className="skeleton-line w-[92%]" />
      <div className="skeleton-line w-[78%]" />
      <div className="skeleton-line w-[55%]" />
    </div>
  );
}

export function Note({ children }: { children: ReactNode }) {
  return (
    <p className="flex items-start gap-1.5 text-caption text-fg-subtle">
      <Info className="mt-px size-3 shrink-0" aria-hidden="true" />
      <span>{children}</span>
    </p>
  );
}

/** Error / too short / too long: an icon, a message and the ways out. */
export function MessagePanel({
  kind,
  title,
  message,
  onRetry,
  retryAt = null,
  onOpenSettings,
  switchProvider,
  onOpenApp,
  onRestore,
  onDismiss,
}: {
  kind: "error" | "info";
  title: string;
  message: string;
  onRetry?: () => void;
  /** Rate limit: Retry stays disabled (with a countdown) until this time. */
  retryAt?: number | null;
  onOpenSettings?: () => void;
  switchProvider?: boolean;
  onOpenApp?: () => void;
  /** Show the last good result again. */
  onRestore?: () => void;
  onDismiss: () => void;
}) {
  const Icon = kind === "error" ? TriangleAlert : TextSelect;
  const waitSeconds = useCountdown(retryAt);
  return (
    <div
      data-rest
      tabIndex={-1}
      className="flex flex-1 flex-col items-start gap-3 px-4 pb-4 pt-3"
      role={kind === "error" ? "alert" : "status"}
    >
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "flex size-8 shrink-0 items-center justify-center rounded-lg",
            kind === "error" ? "bg-danger/12 text-danger" : "bg-accent-soft text-accent-fg",
          )}
        >
          <Icon className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-small font-semibold text-fg">{title}</p>
          <p className="mt-0.5 text-label text-fg-muted">{message}</p>
        </div>
      </div>
      <div className="mt-auto flex w-full items-center justify-end gap-1.5">
        {onRestore ? (
          <button type="button" onClick={onRestore} className={secondaryButton}>
            <Undo2 className="size-3.5" aria-hidden="true" />
            Previous result
          </button>
        ) : (
          <>
            {onOpenApp && (
              <button type="button" onClick={onOpenApp} className={secondaryButton}>
                Open TypeEase AI
              </button>
            )}
            <button type="button" onClick={onDismiss} className={secondaryButton}>
              <X className="size-3.5" aria-hidden="true" />
              Dismiss
            </button>
          </>
        )}
        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            className={switchProvider ? secondaryButton : primaryButton}
          >
            <Settings2 className="size-3.5" aria-hidden="true" />
            {switchProvider ? "Choose provider" : "Open Settings"}
          </button>
        )}
        {onRetry && (
          <button type="button" onClick={onRetry} disabled={waitSeconds > 0} className={primaryButton}>
            <RotateCcw className="size-3.5" aria-hidden="true" />
            {waitSeconds > 0 ? `Retry in ${waitSeconds}s` : "Retry"}
          </button>
        )}
      </div>
    </div>
  );
}

/** Whole seconds from now until `until` (epoch ms); 0 when none or past. */
function secondsUntil(until: number | null): number {
  return until === null ? 0 : Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/** Seconds left until `until`, updated every second. */
function useCountdown(until: number | null): number {
  const [seconds, setSeconds] = useState(() => secondsUntil(until));
  useEffect(() => {
    setSeconds(secondsUntil(until));
    if (until === null) return;
    const timer = window.setInterval(() => {
      const next = secondsUntil(until);
      setSeconds(next);
      if (next === 0) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [until]);
  return seconds;
}
