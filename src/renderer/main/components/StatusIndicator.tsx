/**
 * TypeEase AI - Active / Paused / Off indicator at the bottom of the sidebar (with a quick Resume / Turn on).
 */
import { Play, Power } from "lucide-react";
import { IconButton } from "../../../shared/ui/Button";
import { cn } from "../../../shared/ui/cn";
import { statusDetail, useAppStore } from "../stores/appStore";
import { useSettingsStore } from "../stores/settingsStore";

export function StatusIndicator({ compact = false }: { compact?: boolean }) {
  const status = useAppStore((s) => s.status);
  const pause = useAppStore((s) => s.pause);
  const update = useSettingsStore((s) => s.update);
  const label = status.status === "active" ? "Active" : status.status === "paused" ? "Paused" : "Off";
  const detail = statusDetail(status);
  const dot = (
    <span
      className={cn(
        "size-2 shrink-0 rounded-full",
        status.status === "active" && "animate-pulse-dot bg-success text-success",
        status.status === "paused" && "bg-warning",
        status.status === "disabled" && "bg-fg-subtle",
      )}
      aria-hidden="true"
    />
  );

  if (compact) {
    return (
      <div
        role="status"
        aria-label={`TypeEase AI: ${label}. ${detail}`}
        title={`${label} · ${detail}`}
        className="flex size-10 items-center justify-center rounded-lg border border-line-subtle bg-surface-2/60"
      >
        {dot}
      </div>
    );
  }

  return (
    <div
      role="status"
      aria-label={`TypeEase AI: ${label}. ${detail}`}
      className="flex items-center gap-3 rounded-lg border border-line-subtle bg-surface-2/60 py-2.5 pl-3 pr-2"
    >
      {dot}
      <div className="min-w-0 flex-1">
        <p className="text-small font-medium text-fg">{label}</p>
        <p className="truncate text-caption text-fg-subtle">{detail}</p>
      </div>
      {status.status === "paused" ? (
        <IconButton label="Resume detection" size="icon-sm" onClick={() => void pause("resume")}>
          <Play />
        </IconButton>
      ) : status.status === "disabled" ? (
        <IconButton
          label="Turn on TypeEase AI"
          size="icon-sm"
          onClick={() => void update({ path: "selection.enabled", value: true })}
        >
          <Power />
        </IconButton>
      ) : null}
    </div>
  );
}
