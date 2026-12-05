/**
 * TypeEase AI - Text input with optional leading icon and trailing slot.
 */
import { forwardRef, type InputHTMLAttributes, type ReactNode } from "react";
import { cn } from "./cn";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  icon?: ReactNode;
  trailing?: ReactNode;
  containerClassName?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(
  ({ className, containerClassName, icon, trailing, ...props }, ref) => (
    <div
      className={cn(
        "group flex h-9 items-center gap-2 rounded-lg border border-line bg-surface-1 px-3",
        "transition-[border-color,box-shadow,background-color] duration-150",
        "hover:border-line-strong focus-within:border-accent/60 focus-within:bg-surface-2 focus-within:ring-3 focus-within:ring-accent/15",
        "has-[input:disabled]:opacity-50",
        containerClassName,
      )}
    >
      {icon ? (
        <span className="text-fg-subtle group-focus-within:text-fg-muted [&_svg]:size-4" aria-hidden="true">
          {icon}
        </span>
      ) : null}
      <input
        ref={ref}
        className={cn(
          "h-full min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-fg-subtle",
          "[&::-webkit-search-cancel-button]:hidden",
          className,
        )}
        {...props}
      />
      {trailing}
    </div>
  ),
);
Input.displayName = "Input";

export { Input };
