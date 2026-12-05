/**
 * TypeEase AI - The compact "Improve" pill shown next to a mouse selection.
 *
 * Collapsed it reads "Improve"; on hover it expands to "Improve with TypeEase AI".
 * Clicking confirms the capture (Stage 2: the text goes to the Selection Debug panel; no AI runs).
 * The window never takes focus, so the selection in the other app stays intact. The window is sized
 * to the pill: we report the pill's width whenever it changes.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Check, Loader2, TriangleAlert } from "lucide-react";
import { BrandMark } from "../../shared/ui/BrandMark";
import { cn } from "../../shared/ui/cn";
import type { SelectionButtonState } from "../../shared/types/ipc";

/** Horizontal room around the pill inside the window (left inset + right edge). */
const WINDOW_PADDING_X = 4;

export function SelectionButton() {
  const [state, setState] = useState<SelectionButtonState>({ kind: "idle" });
  const [hovered, setHovered] = useState(false);
  const [appearKey, setAppearKey] = useState(0);
  const pillRef = useRef<HTMLButtonElement>(null);

  useEffect(
    () =>
      window.typeEaseButton.onState((next) => {
        setState(next);
        if (next.kind === "idle") {
          setHovered(false); // Each new appearance starts collapsed and replays the entrance.
          setAppearKey((k) => k + 1);
        }
      }),
    [],
  );

  // Keep the window exactly as wide as the pill, including while the label animates open/closed.
  useLayoutEffect(() => {
    const pill = pillRef.current;
    if (!pill) return;
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() =>
        window.typeEaseButton.resize(Math.ceil(pill.offsetWidth) + WINDOW_PADDING_X),
      );
    };
    const observer = new ResizeObserver(report);
    observer.observe(pill);
    report();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [appearKey]);

  const expanded = hovered && state.kind === "idle";
  const setHover = (value: boolean) => {
    setHovered(value);
    window.typeEaseButton.setHover(value);
  };

  return (
    <div className="flex h-full w-max items-center pl-0.5">
      <button
        ref={pillRef}
        key={appearKey}
        type="button"
        aria-label="Improve with TypeEase AI"
        title="Improve with TypeEase AI"
        disabled={state.kind !== "idle"}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        onClick={() => state.kind === "idle" && window.typeEaseButton.activate()}
        className={cn(
          "flex h-9 shrink-0 animate-fade-in items-center gap-2 rounded-full border pl-1.5 pr-3.5",
          "bg-surface-2 text-small font-medium text-fg",
          "transition-[border-color,background-color] duration-200 ease-out",
          "outline-none focus-visible:ring-2 focus-visible:ring-accent active:bg-surface-3",
          state.kind === "error"
            ? "border-danger/50"
            : expanded
              ? "border-accent/60 bg-surface-3"
              : "border-line-strong",
        )}
      >
        <span className="flex size-6 shrink-0 items-center justify-center">
          {state.kind === "busy" ? (
            <Loader2 className="size-4 animate-spin text-accent-fg" aria-hidden="true" />
          ) : state.kind === "done" ? (
            <Check className="size-4 text-success" aria-hidden="true" />
          ) : state.kind === "error" ? (
            <TriangleAlert className="size-4 text-danger" aria-hidden="true" />
          ) : (
            <BrandMark className="size-[22px]" />
          )}
        </span>
        <span className="flex items-center whitespace-nowrap">
          {state.kind === "busy" ? (
            "Reading…"
          ) : state.kind === "done" ? (
            "Captured"
          ) : state.kind === "error" ? (
            <span className="max-w-[170px] truncate text-fg-muted">{state.message}</span>
          ) : (
            <>
              <span>Improve</span>
              <span
                className={cn(
                  "overflow-hidden text-fg-muted transition-[max-width,opacity] duration-200 ease-out",
                  expanded ? "max-w-[140px] opacity-100" : "max-w-0 opacity-0",
                )}
              >
                &nbsp;with TypeEase AI
              </span>
            </>
          )}
        </span>
      </button>
    </div>
  );
}
