/**
 * TypeEase AI - Toggle switch (Radix Switch).
 */
import { forwardRef, type ComponentPropsWithoutRef, type ElementRef } from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cn } from "./cn";

export interface ToggleProps extends ComponentPropsWithoutRef<typeof SwitchPrimitive.Root> {
  size?: "sm" | "md";
}

const Toggle = forwardRef<ElementRef<typeof SwitchPrimitive.Root>, ToggleProps>(
  ({ className, size = "md", ...props }, ref) => (
    <SwitchPrimitive.Root
      ref={ref}
      className={cn(
        "group relative inline-flex shrink-0 items-center rounded-full border border-line-strong bg-surface-3",
        "transition-[background-color,border-color] duration-200 ease-out",
        "hover:border-fg-subtle data-[state=checked]:border-accent data-[state=checked]:bg-accent",
        "data-[state=checked]:hover:bg-accent-hover",
        "outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg",
        "disabled:pointer-events-none disabled:opacity-40",
        size === "md" ? "h-[22px] w-[38px]" : "h-[18px] w-[30px]",
        className,
      )}
      {...props}
    >
      <SwitchPrimitive.Thumb
        className={cn(
          "pointer-events-none block rounded-full bg-fg-muted shadow-sm transition-[transform,background-color] duration-200 ease-out",
          "data-[state=checked]:bg-white",
          size === "md"
            ? "size-4 translate-x-[2px] data-[state=checked]:translate-x-[18px]"
            : "size-3 translate-x-[2px] data-[state=checked]:translate-x-[14px]",
        )}
      />
    </SwitchPrimitive.Root>
  ),
);
Toggle.displayName = "Toggle";

export { Toggle };
