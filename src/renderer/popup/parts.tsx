/**
 * TypeEase AI - Small building blocks of the floating assistant popup.
 *
 * The popup window never takes keyboard focus (so the selection in the other app stays intact), which
 * is why the language selector is a custom listbox instead of a native <select> (a native dropdown
 * would need focus), and tooltips are custom (a native title tooltip on a disabled button never shows).
 */
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Info, RotateCcw, Settings2, TextSelect, TriangleAlert, X } from "lucide-react";
import { cn } from "../../shared/ui/cn";
import { diffWords } from "../../shared/popup/diff";
import { OUTPUT_LANGUAGES, type OutputLanguage } from "../../shared/ai/types";
import { primaryButton, secondaryButton } from "./styles";

/** Hover tooltip that also works around disabled controls. */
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

/** Output-language selector: a non-focusing listbox that opens upwards from the footer. */
export function LanguageSelect({
  value,
  disabled,
  onChange,
}: {
  value: OutputLanguage;
  disabled: boolean;
  onChange: (value: OutputLanguage) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const current = OUTPUT_LANGUAGES.find((l) => l.id === value) ?? OUTPUT_LANGUAGES[0];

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
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Output language: ${current.label}`}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex h-7 items-center gap-1 rounded-md border border-line px-2 text-label font-medium text-fg-muted",
          "transition-colors duration-150 hover:border-line-strong hover:bg-overlay hover:text-fg",
          "disabled:pointer-events-none disabled:opacity-50",
          open && "border-line-strong bg-overlay text-fg",
        )}
      >
        <span className="text-fg-subtle">To:</span>
        {current.label}
        <ChevronDown
          className={cn("size-3.5 transition-transform duration-150", open && "rotate-180")}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul
          role="listbox"
          aria-label="Output language"
          className="absolute bottom-full left-0 z-20 mb-1.5 max-h-[128px] w-44 animate-fade-in overflow-y-auto rounded-lg border border-line-strong bg-surface-3 p-1 shadow-lg"
        >
          {OUTPUT_LANGUAGES.map((option, index) => (
            <li
              key={option.id}
              role="option"
              aria-selected={option.id === value}
              onClick={() => {
                setOpen(false);
                if (option.id !== value) onChange(option.id);
              }}
              className={cn(
                "flex h-7 shrink-0 items-center justify-between rounded-md px-2 text-label text-fg-muted",
                index === 4 && "mt-1 border-t border-line-subtle pt-1",
                "hover:bg-overlay-strong hover:text-fg",
                option.id === value && "text-fg",
              )}
            >
              {option.label}
              {option.id === value && <Check className="size-3.5 text-accent-fg" aria-hidden="true" />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Word diff between the selection and the result: added words green, removed words red + struck through. */
export function DiffView({ original, output }: { original: string; output: string }) {
  const parts = useMemo(() => diffWords(original, output), [original, output]);
  return (
    <>
      {parts.map((part, index) =>
        part.type === "same" ? (
          <span key={index}>{part.text}</span>
        ) : part.type === "added" ? (
          <ins key={index} className="diff-added no-underline" aria-label={`added: ${part.text}`}>
            {part.text}
          </ins>
        ) : (
          <del key={index} className="diff-removed" aria-label={`removed: ${part.text}`}>
            {part.text}
          </del>
        ),
      )}
    </>
  );
}

/** Three shimmering lines while the first token is on its way. */
export function Skeleton({ label }: { label: string }) {
  return (
    <div className="flex flex-col gap-2.5 py-1" aria-busy="true" aria-live="polite">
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
  onOpenApp,
  onDismiss,
}: {
  kind: "error" | "info";
  title: string;
  message: string;
  onRetry?: () => void;
  /** Rate limit: Retry stays disabled (with a countdown) until this time. */
  retryAt?: number | null;
  onOpenSettings?: () => void;
  onOpenApp?: () => void;
  onDismiss: () => void;
}) {
  const Icon = kind === "error" ? TriangleAlert : TextSelect;
  const waitSeconds = useCountdown(retryAt);
  return (
    <div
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
        {onOpenApp && (
          <button type="button" onClick={onOpenApp} className={secondaryButton}>
            Open TypeEase AI
          </button>
        )}
        <button type="button" onClick={onDismiss} className={secondaryButton}>
          <X className="size-3.5" aria-hidden="true" />
          Dismiss
        </button>
        {onOpenSettings && (
          <button type="button" onClick={onOpenSettings} className={primaryButton}>
            <Settings2 className="size-3.5" aria-hidden="true" />
            Open Settings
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
