/**
 * TypeEase AI - Keyboard key hint.
 */
import type { HTMLAttributes } from "react";
import { cn } from "./cn";

export function Kbd({ className, ...props }: HTMLAttributes<HTMLElement>) {
  return (
    <kbd
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-[5px] border border-line bg-surface-2 px-1.5",
        "font-sans text-caption font-medium text-fg-muted shadow-[0_1px_0_var(--color-line)]",
        className,
      )}
      {...props}
    />
  );
}

/** Renders a combination like ["Ctrl", "1"] as separate keys. */
export function KeyCombo({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((key) => (
        <Kbd key={key}>{key}</Kbd>
      ))}
    </span>
  );
}
