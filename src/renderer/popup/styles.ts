/** TypeEase AI - Shared button styles of the popup. */
import { cn } from "../../shared/ui/cn";

export const secondaryButton = cn(
  "flex h-7 items-center gap-1.5 rounded-md border border-line px-2.5 text-label font-medium text-fg-muted",
  "transition-colors duration-150 hover:border-line-strong hover:bg-overlay hover:text-fg",
  "disabled:pointer-events-none disabled:opacity-45",
);

export const primaryButton = cn(
  "flex h-7 items-center gap-1.5 rounded-md bg-accent px-3 text-label font-semibold text-on-accent shadow-sm",
  "transition-colors duration-150 hover:bg-accent-hover active:bg-accent-pressed",
  "disabled:pointer-events-none disabled:bg-surface-3 disabled:text-fg-subtle disabled:shadow-none",
);
