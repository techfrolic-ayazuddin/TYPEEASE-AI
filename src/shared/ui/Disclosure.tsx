/** An expandable section for options most people rarely need. Native <details>: keyboard and screen reader support. */
import { useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { cn } from "./cn";

export function Disclosure({
  title,
  description,
  open,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  /** Starts open; the user can still close it. */
  open?: boolean;
  className?: string;
  children: ReactNode;
}) {
  // Only the first value counts. A later change must not close a section somebody is working in.
  const [initiallyOpen] = useState(open);
  return (
    <details open={initiallyOpen} className="group/disclosure rounded-xl border border-line-subtle bg-surface-1 shadow-inset">
      <summary
        className={cn(
          "flex min-h-14 cursor-pointer list-none items-center gap-4 rounded-xl px-5 py-3 outline-none transition-colors hover:bg-overlay",
          "focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent [&::-webkit-details-marker]:hidden",
        )}
      >
        <span className="min-w-0 flex-1">
          <span className="block text-body font-medium text-fg">{title}</span>
          {description && <span className="mt-0.5 block text-small text-fg-subtle">{description}</span>}
        </span>
        <ChevronDown
          className="size-4 shrink-0 text-fg-subtle transition-transform duration-150 group-open/disclosure:rotate-180"
          aria-hidden="true"
        />
      </summary>
      <div className={cn("divide-y divide-line-subtle border-t border-line-subtle", className)}>{children}</div>
    </details>
  );
}
