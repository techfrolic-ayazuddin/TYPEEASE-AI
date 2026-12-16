import { Badge } from "../../../../../shared/ui/Badge";
import { useEffect, useState } from "react";
import type { UpdateAction, UpdateState } from "../../../../../shared/distribution";
import { Button } from "../../../../../shared/ui/Button";
import { BrandMark } from "../../../../../shared/ui/BrandMark";
import { Card } from "../../../../../shared/ui/Card";
import { Skeleton } from "../../../../../shared/ui/Skeleton";
import { useAppStore } from "../../../stores/appStore";
import { SettingsGroup } from "../SettingsPrimitives";

const STAGE_NAMES: Record<number, string> = {
  1: "Desktop foundation",
  2: "Selection capture",
  3: "Selection detection",
  4: "Floating assistant",
  5: "Real AI engine",
  6: "Apply (text replacement)",
  7: "Multi-provider AI",
  8: "Variations & comparison",
  9: "History & analytics",
  10: "Writing & voice",
  11: "Windows distribution",
};

export function AboutSection() {
  const info = useAppStore((s) => s.info);

  const rows: Array<[string, string | undefined]> = [
    ["Version", info?.version],
    ["Build", info ? (info.isPackaged ? "Release" : "Development") : undefined],
    ["Electron", info?.electronVersion],
    ["Chromium", info?.chromeVersion],
    ["Node.js", info?.nodeVersion],
    [
      "Platform",
      info ? `${info.platform === "win32" ? "Windows" : info.platform} · ${info.arch}` : undefined,
    ],
  ];

  return (
    <div className="space-y-7">
      <Card padding="lg" className="flex items-center gap-5">
        <BrandMark className="size-14" />
        <div className="min-w-0 flex-1">
          <h2 className="text-title font-semibold text-fg">TypeEase AI</h2>
          <p className="mt-0.5 text-body text-fg-muted">Writing and voice tools for Windows.</p>
        </div>
        <div className="flex flex-col items-end gap-1.5">
          {info ? (
            <Badge variant="accent">Version {info.version}</Badge>
          ) : (
            <Skeleton className="h-6 w-24 rounded-full" />
          )}
          <span className="text-label text-fg-subtle">
            Stage {info?.stage ?? 8} · {STAGE_NAMES[info?.stage ?? 8] ?? "In development"}
          </span>
        </div>
      </Card>

      <Updates />
      <SettingsGroup title="System information">
        <dl className="divide-y divide-line-subtle">
          {rows.map(([label, value]) => (
            <div key={label} className="flex items-center justify-between px-5 py-3">
              <dt className="text-small text-fg-muted">{label}</dt>
              <dd className="font-mono text-small text-fg" data-selectable>
                {value ?? <Skeleton className="h-3.5 w-20" />}
              </dd>
            </div>
          ))}
        </dl>
      </SettingsGroup>

      <p className="text-center text-label text-fg-subtle">
        © {new Date().getFullYear()} TypeEase AI. All rights reserved.
      </p>
    </div>
  );
}

function Updates() {
  const [state, setState] = useState<UpdateState | null>(null);
  useEffect(() => {
    let active = true;
    let changed = false;
    const unsubscribe = window.electronAPI.distribution.onUpdate((value) => { changed = true; setState(value); });
    void window.electronAPI.distribution.updateState().then((value) => {
      if (active && !changed) setState(value);
    }).catch(() => {
      if (active && !changed) setState({ phase: "disabled", message: "Update status is unavailable. Try reopening Settings." });
    });
    return () => { active = false; unsubscribe(); };
  }, []);
  const action = async (value: UpdateAction) => {
    try { setState(await window.electronAPI.distribution.updateAction(value)); }
    catch { setState({ phase: "error", message: "The update request failed. Try again." }); }
  };
  const busy = state?.phase === "checking" || state?.phase === "downloading";
  return (
    <SettingsGroup title="Updates">
      <div className="space-y-4 px-5 py-4">
        <p role="status" className="text-body text-fg-muted">{state?.message ?? "Loading update status…"}</p>
        {state?.phase === "downloading" && (
          <div className="space-y-1">
            <progress aria-label="Update download" className="h-2 w-full accent-accent" max={100} value={state.percent ?? 0} />
            <p className="text-small text-fg-muted">{Math.round(state.percent ?? 0)}%</p>
          </div>
        )}
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" disabled={!state || state.phase === "disabled" || busy || state.phase === "installing"} onClick={() => void action("check")}>
            Check for updates
          </Button>
          {state?.phase === "available" && <Button onClick={() => void action("download")}>Download update</Button>}
          {state?.phase === "downloaded" && <Button onClick={() => void action("install")}>Restart and install</Button>}
          {busy && <Button variant="ghost" onClick={() => void action("cancel")}>Cancel</Button>}
        </div>
      </div>
    </SettingsGroup>
  );
}
