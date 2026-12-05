/**
 * TypeEase AI - Chip: selectable filter / tag pill.
 *
 * Interactive chips are toggle buttons (aria-pressed reflects `selected`).
 */
import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { X } from "lucide-react";
import { cn } from "./cn";

const chipVariants = cva(
  [
    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-medium",
    "transition-[background-color,border-color,color] duration-150",
    "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
    "disabled:pointer-events-none disabled:opacity-45 [&_svg]:size-3.5",
  ],
  {
    variants: {
      selected: {
        false:
          "border-line bg-transparent text-fg-muted hover:border-line-strong hover:bg-overlay hover:text-fg",
        true: "border-accent/40 bg-accent-soft text-accent-fg",
      },
      size: {
        sm: "h-7 px-2.5 text-label",
        md: "h-8 px-3 text-small",
      },
    },
    defaultVariants: { selected: false, size: "md" },
  },
);

export interface ChipProps
  extends
    Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children">,
    Omit<VariantProps<typeof chipVariants>, "selected"> {
  children: ReactNode;
  selected?: boolean;
  icon?: ReactNode;
  /** Optional count shown after the label. */
  count?: number;
  /** When provided, renders a remove affordance. */
  onRemove?: () => void;
}

const Chip = forwardRef<HTMLButtonElement, ChipProps>(
  ({ className, selected = false, size, icon, count, onRemove, children, type, ...props }, ref) => (
    <button
      ref={ref}
      type={type ?? "button"}
      aria-pressed={selected}
      className={cn(chipVariants({ selected, size }), className)}
      {...props}
    >
      {icon ? <span aria-hidden="true">{icon}</span> : null}
      <span>{children}</span>
      {count !== undefined ? (
        <span className={cn("tabular-nums", selected ? "text-accent-fg/70" : "text-fg-subtle")}>{count}</span>
      ) : null}
      {onRemove ? (
        <span
          role="button"
          tabIndex={-1}
          aria-label="Remove"
          className="-mr-1 rounded-full p-0.5 hover:bg-overlay-strong"
          onClick={(event) => {
            event.stopPropagation();
            onRemove();
          }}
        >
          <X aria-hidden="true" />
        </span>
      ) : null}
    </button>
  ),
);
Chip.displayName = "Chip";

export { Chip, chipVariants };
