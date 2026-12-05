/**
 * TypeEase AI - Empty state block for screens without data yet.
 */
import type { ReactNode } from "react";
import { cn } from "./cn";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: ReactNode;
  action?: ReactNode;
  className?: string;
  compact?: boolean;
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
  compact = false,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center text-center",
        compact ? "px-6 py-8" : "px-8 py-14",
        className,
      )}
    >
      <div className="relative mb-4">
        <div className="absolute inset-0 -m-3 rounded-2xl bg-accent-soft/40 blur-xl" aria-hidden="true" />
        <div
          className="relative flex size-12 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-muted shadow-sm [&_svg]:size-5"
          aria-hidden="true"
        >
          {icon}
        </div>
      </div>
      <h3 className="text-heading font-semibold text-fg">{title}</h3>
      <p className="mt-1.5 max-w-sm text-small text-fg-muted">{description}</p>
      {action ? <div className="mt-5 flex items-center gap-2">{action}</div> : null}
    </div>
  );
}
