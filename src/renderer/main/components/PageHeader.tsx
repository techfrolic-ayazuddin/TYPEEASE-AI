/**
 * TypeEase AI - Page heading used at the top of each screen.
 */
import type { ReactNode } from "react";
import { cn } from "../../../shared/ui/cn";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  eyebrow?: ReactNode;
  actions?: ReactNode;
  className?: string;
}

export function PageHeader({ title, description, eyebrow, actions, className }: PageHeaderProps) {
  return (
    <div className={cn("flex items-end justify-between gap-6", className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="mb-1.5 text-small font-medium text-accent-fg">{eyebrow}</p> : null}
        <h1 className="text-display font-semibold text-fg">{title}</h1>
        {description ? <p className="mt-1.5 max-w-xl text-body text-fg-muted">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 items-center gap-2">{actions}</div> : null}
    </div>
  );
}

export function SectionTitle({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="mb-3 flex min-h-8 items-center justify-between gap-4">
      <h2 className="text-heading font-semibold text-fg">{children}</h2>
      {action}
    </div>
  );
}
