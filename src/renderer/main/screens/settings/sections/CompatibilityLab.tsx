/**
 * TypeEase AI - Compatibility Lab (Settings → Advanced, Stage 3).
 *
 * The latest 20 detection attempts (automatic probes and captures): app, method, length, latency, result.
 * Text is never stored; development builds show a ≤ 40-character preview held in memory only.
 */
import { useEffect, useState } from "react";
import { Eraser, FlaskConical, RefreshCw } from "lucide-react";
import type { DetectionAttempt } from "../../../../../shared/types/helper";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { EmptyState } from "../../../../../shared/ui/EmptyState";
import { statusDetail, useAppStore } from "../../../stores/appStore";
import { HELPER_STATE_LABEL, helperTone, useHelperStore } from "../../../stores/helperStore";
import { REASON_LABEL } from "./reason-labels";

const RESULT_STYLE: Record<
  DetectionAttempt["result"],
  { label: string; variant: "success" | "danger" | "neutral" | "accent" }
> = {
  shown: { label: "Button shown", variant: "accent" },
  captured: { label: "Captured", variant: "success" },
  rejected: { label: "Not shown", variant: "neutral" },
  failed: { label: "Failed", variant: "danger" },
  duplicate: { label: "Repeated", variant: "neutral" },
};

const TRIGGER_LABEL: Record<string, string> = {
  drag: "Mouse",
  "double-click": "Double-click",
  "triple-click": "Triple-click",
  hotkey: "Shortcut",
  button: "Improve button",
  debug: "Test",
};

export function CompatibilityLab() {
  const [attempts, setAttempts] = useState<DetectionAttempt[]>([]);
  const helper = useHelperStore((s) => s.status);
  const status = useAppStore((s) => s.status);
  const isDev = useAppStore((s) => s.info?.devTools ?? false);

  const refresh = () => void window.electronAPI.diagnostics.getAttempts().then(setAttempts);
  useEffect(() => {
    refresh();
    return window.electronAPI.diagnostics.onChange(setAttempts);
  }, []);

  return (
    <section className="space-y-3 p-5" aria-label="Text detection log">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p className="text-small text-fg-subtle">
          Kept until you quit. Your selected text is never saved here
          {isDev ? "; previews (40 characters) appear in development builds only." : "."}
        </p>
        <div className="flex items-center gap-2">
          <Badge variant={helperTone(helper?.state)} dot>
            Text selection: {helper ? HELPER_STATE_LABEL[helper.state] : "Unknown"}
          </Badge>
          <Badge
            variant={
              status.status === "active" ? "success" : status.status === "paused" ? "warning" : "neutral"
            }
            dot
            title={statusDetail(status)}
          >
            Improve button: {status.status === "active" ? "Active" : status.status === "paused" ? "Paused" : "Off"}
          </Badge>
          <Button variant="ghost" size="sm" onClick={refresh}>
            <RefreshCw />
            Refresh
          </Button>
          <Button
            variant="ghost"
            size="sm"
            disabled={attempts.length === 0}
            onClick={() => void window.electronAPI.diagnostics.clear().then(refresh)}
          >
            <Eraser />
            Clear
          </Button>
        </div>
      </div>

      <Card padding="none" className="overflow-hidden">
        {attempts.length === 0 ? (
          <EmptyState
            compact
            icon={<FlaskConical />}
            title="Nothing here yet"
            description="Select text in an app or press the capture shortcut. Each try appears here with its result."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-small">
              <thead className="border-b border-line-subtle text-label text-fg-subtle">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Time</th>
                  <th className="px-3 py-2.5 font-medium">App</th>
                  <th className="px-3 py-2.5 font-medium">Read from</th>
                  <th className="px-3 py-2.5 text-right font-medium">Characters</th>
                  <th className="px-3 py-2.5 text-right font-medium">Time taken</th>
                  <th className="px-3 py-2.5 font-medium">Can be changed</th>
                  <th className="px-3 py-2.5 font-medium">Result</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line-subtle">
                {attempts.map((a) => {
                  const style = RESULT_STYLE[a.result];
                  return (
                    <tr key={a.id} className="align-top text-fg-muted">
                      <td className="whitespace-nowrap px-4 py-2.5 tabular-nums">
                        {new Date(a.at).toLocaleTimeString()}
                        <div className="text-caption text-fg-subtle">
                          {TRIGGER_LABEL[a.trigger ?? ""] ?? a.trigger}
                        </div>
                      </td>
                      <td className="max-w-[240px] px-3 py-2.5">
                        <div className="truncate text-fg">{a.appName ?? "—"}</div>
                        <div className="truncate font-mono text-caption text-fg-subtle">
                          {a.processName ?? ""}
                        </div>
                        {isDev && a.preview && (
                          <div
                            className="mt-1 truncate rounded bg-overlay px-1.5 py-0.5 font-mono text-caption text-fg-muted"
                            title="Development preview (max 40 characters, memory only)"
                            data-selectable
                          >
                            “{a.preview}”
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {a.method === "uia" ? "The app" : a.method === "clipboard" ? "Clipboard" : "—"}
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{a.textLength ?? "—"}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums">{a.latencyMs} ms</td>
                      <td className="px-3 py-2.5">
                        {a.isEditable === null ? "—" : a.isEditable ? "Yes" : "No"}
                      </td>
                      <td className="px-3 py-2.5">
                        <Badge size="sm" variant={style.variant}>
                          {style.label}
                        </Badge>
                        {a.reason && (
                          <div className="mt-1 text-caption text-fg-subtle" title={a.reason}>
                            {REASON_LABEL[a.reason] ?? a.reason}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
