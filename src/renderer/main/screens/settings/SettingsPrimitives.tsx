/**
 * TypeEase AI - Building blocks for settings sections.
 */
import { useId, type ReactNode } from "react";
import { Badge } from "../../../../shared/ui/Badge";
import { Card } from "../../../../shared/ui/Card";
import { Toggle } from "../../../../shared/ui/Toggle";
import { cn } from "../../../../shared/ui/cn";

export function SettingsGroup({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <div>
        <h3 className="text-small font-semibold text-fg">{title}</h3>
        {description ? <p className="mt-0.5 text-small text-fg-subtle">{description}</p> : null}
      </div>
      <Card padding="none" className="divide-y divide-line-subtle">
        {children}
      </Card>
    </section>
  );
}

interface SettingRowProps {
  title: ReactNode;
  description?: ReactNode;
  control?: ReactNode;
  icon?: ReactNode;
  upcoming?: boolean;
  className?: string;
  /** Ids exposed so controls can reference the row's label/description. */
  ids?: { title: string; description: string };
}

export function SettingRow({ title, description, control, icon, upcoming, className, ids }: SettingRowProps) {
  return (
    <div className={cn("flex min-h-16 items-center gap-4 px-5 py-3.5", className)}>
      {icon ? (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-md border border-line-subtle bg-surface-2 text-fg-muted [&_svg]:size-4">
          {icon}
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p
          id={ids?.title}
          className={cn(
            "flex items-center gap-2 text-body font-medium",
            upcoming ? "text-fg-muted" : "text-fg",
          )}
        >
          {title}
          {upcoming ? (
            <Badge size="sm" variant="neutral">
              Soon
            </Badge>
          ) : null}
        </p>
        {description ? (
          <p id={ids?.description} className="mt-0.5 text-small text-fg-subtle">
            {description}
          </p>
        ) : null}
      </div>
      {control ? <div className="flex shrink-0 items-center gap-2">{control}</div> : null}
    </div>
  );
}

export function ToggleRow({
  title,
  description,
  checked,
  onCheckedChange,
  disabled,
  upcoming,
}: {
  title: string;
  description?: ReactNode;
  checked: boolean;
  onCheckedChange?: (checked: boolean) => void;
  disabled?: boolean;
  upcoming?: boolean;
}) {
  const id = useId();
  const ids = { title: `${id}-title`, description: `${id}-desc` };
  return (
    <SettingRow
      ids={ids}
      title={title}
      description={description}
      upcoming={upcoming}
      control={
        <Toggle
          checked={checked}
          onCheckedChange={onCheckedChange}
          disabled={disabled || upcoming}
          aria-labelledby={ids.title}
          aria-describedby={description ? ids.description : undefined}
        />
      }
    />
  );
}

export function SectionIntro({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-6">
      <h2 className="text-title font-semibold text-fg">{title}</h2>
      <p className="mt-1 text-body text-fg-muted">{description}</p>
    </div>
  );
}
