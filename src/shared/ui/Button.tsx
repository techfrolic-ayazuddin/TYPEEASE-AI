/**
 * TypeEase AI - Button and IconButton.
 *
 * Variants: primary, secondary, ghost, danger, icon. Sizes: sm, md, lg, icon, icon-sm.
 */
import { forwardRef, type ButtonHTMLAttributes } from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { Loader2 } from "lucide-react";
import { cn } from "./cn";

const buttonVariants = cva(
  [
    "relative inline-flex shrink-0 select-none items-center justify-center gap-2 whitespace-nowrap font-medium",
    "transition-[background-color,border-color,color,box-shadow,transform] duration-150 ease-out",
    "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
    "disabled:pointer-events-none disabled:opacity-45 active:translate-y-px",
    "[&_svg]:size-4 [&_svg]:shrink-0",
  ],
  {
    variants: {
      variant: {
        primary: "bg-accent text-on-accent shadow-sm hover:bg-accent-hover active:bg-accent-pressed",
        secondary:
          "border border-line bg-surface-2 text-fg shadow-xs hover:border-line-strong hover:bg-surface-3",
        ghost: "text-fg-muted hover:bg-overlay-strong hover:text-fg",
        danger: "border border-danger/30 bg-danger/10 text-danger hover:border-danger/50 hover:bg-danger/16",
        icon: "text-fg-muted hover:bg-overlay-strong hover:text-fg",
      },
      size: {
        sm: "h-8 rounded-md px-3 text-small",
        md: "h-9 rounded-md px-3.5 text-body",
        lg: "h-10 rounded-lg px-5 text-body",
        icon: "size-9 rounded-md p-0",
        "icon-sm": "size-8 rounded-md p-0",
      },
      fullWidth: { true: "w-full" },
    },
    compoundVariants: [{ variant: "icon", size: ["sm", "md", "lg"], className: "aspect-square px-0" }],
    defaultVariants: { variant: "primary", size: "md" },
  },
);

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Render the child element instead of a <button> (Radix Slot). */
  asChild?: boolean;
  /** Shows a spinner, disables the button and sets aria-busy. */
  loading?: boolean;
}

const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  (
    {
      className,
      variant,
      size,
      fullWidth,
      asChild = false,
      loading = false,
      disabled,
      children,
      type,
      ...props
    },
    ref,
  ) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp
        ref={ref}
        type={asChild ? undefined : (type ?? "button")}
        className={cn(buttonVariants({ variant, size, fullWidth }), className)}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        {...props}
      >
        {loading ? <Loader2 className="animate-spin" aria-hidden="true" /> : null}
        {children}
      </Comp>
    );
  },
);
Button.displayName = "Button";

export interface IconButtonProps extends Omit<ButtonProps, "aria-label" | "variant"> {
  /** Accessible name; also shown as the native tooltip. */
  label: string;
  variant?: ButtonProps["variant"];
}

/** Square icon-only button. `label` is required for accessibility. */
const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, variant = "icon", size = "icon", title, ...props }, ref) => (
    <Button ref={ref} variant={variant} size={size} aria-label={label} title={title ?? label} {...props} />
  ),
);
IconButton.displayName = "IconButton";

export { Button, IconButton, buttonVariants };
