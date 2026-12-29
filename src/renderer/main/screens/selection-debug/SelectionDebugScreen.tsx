/**
 * TypeEase AI - Selection Debug (development builds only).
 *
 * Shows the latest capture from the floating Improve button or capture shortcut, plus helper,
 * hotkey and auto-detect status. The captured text lives in memory only (main process + this view);
 * it is never logged, saved or sent anywhere.
 */
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  Copy,
  Eraser,
  Keyboard,
  MousePointerClick,
  RotateCw,
  ScanText,
  ShieldAlert,
  TriangleAlert,
} from "lucide-react";
import type {
  CaptureStrategy,
  HelperStatus,
  SelectionCaptureSummary,
  SelectionDebugState,
  SelectionDetected,
} from "../../../../shared/types/helper";
import { Badge } from "../../../../shared/ui/Badge";
import { Button } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { SegmentedControl } from "../../../../shared/ui/SegmentedControl";
import { useToast } from "../../../../shared/ui/Toast";
import { cn } from "../../../../shared/ui/cn";
import { PageHeader, SectionTitle } from "../../components/PageHeader";
import { HELPER_STATE_LABEL, helperTone, useHelperStore } from "../../stores/helperStore";
import { useSettingsStore } from "../../stores/settingsStore";
import { REASON_LABEL } from "../settings/sections/reason-labels";

type Capture = SelectionDetected & { receivedAt: number };

/** Short titles for failure codes (full messages come from the helper). */
const FAILURE_TITLE: Record<string, string> = {
  "no-selection": "No selected text",
  "password-field": "Password field detected",
  "read-only": "Text is not editable",
  "unsupported-application": "Unsupported application",
  "uia-timeout": "UI Automation timeout",
  "uia-error": "UI Automation error",
  "clipboard-not-allowed": "Clipboard fallback not enabled",
  "clipboard-no-change": "Clipboard capture failed",
  "clipboard-no-text": "Clipboard capture failed",
  "clipboard-busy": "Clipboard capture failed",
  "clipboard-timeout": "Clipboard capture failed",
  "clipboard-too-large": "Clipboard too large to preserve",
  "clipboard-restore-failed": "Clipboard restore failed",
  "elevated-target": "Administrator app",
  "modifiers-held": "Keys still held",
  "focus-changed": "Focus changed",
  "input-blocked": "Copy blocked",
  "selection-too-long": "Selection too long",
  busy: "Capture already running",
  "no-foreground-window": "No foreground window",
};

const TRIGGER_LABEL: Record<SelectionDetected["trigger"], string> = {
  hotkey: "Capture shortcut",
  button: "Improve button",
  debug: "Debug",
};

export function SelectionDebugScreen() {
  const status = useHelperStore((s) => s.status);
  const [debug, setDebug] = useState<SelectionDebugState | null>(null);
  const [restarting, setRestarting] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    void window.electronAPI.selection.getDebug().then(setDebug);
    return window.electronAPI.selection.onDetected((capture) => {
      setDebug((current) => {
        const { text: _text, ...summary } = capture;
        const recent: SelectionCaptureSummary[] = [summary, ...(current?.recent ?? [])].slice(0, 20);
        return { strategy: current?.strategy ?? "auto", latest: capture, recent };
      });
    });
  }, []);

  const clear = async () => {
    await window.electronAPI.selection.clear();
    setDebug((current) => (current ? { ...current, latest: null, recent: [] } : current));
  };

  const restart = async () => {
    setRestarting(true);
    try {
      await window.electronAPI.helper.restart();
    } finally {
      setRestarting(false);
    }
  };

  const setStrategy = async (strategy: CaptureStrategy) => {
    setDebug((current) => (current ? { ...current, strategy } : current));
    await window.electronAPI.selection.setStrategy(strategy);
  };

  const latest = debug?.latest ?? null;

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow="Development only"
        title="Selection Debug"
        description="Select text in another app, then click the floating Improve button or use the capture shortcut. Captured text stays in memory only."
        actions={
          <>
            <Button variant="ghost" onClick={() => void clear()} disabled={!latest && !debug?.recent.length}>
              <Eraser />
              Clear
            </Button>
            <Button variant="secondary" loading={restarting} onClick={() => void restart()}>
              {!restarting && <RotateCw />}
              Restart helper
            </Button>
          </>
        }
      />

      <div className="grid gap-3 md:grid-cols-3">
        <HelperCard status={status} />
        <HotkeyCard status={status} />
        <AutoDetectCard status={status} />
      </div>

      <Card padding="none" className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div>
          <p className="text-body font-medium text-fg">Capture method</p>
          <p className="text-small text-fg-subtle">
            Auto uses UI Automation first and falls back to a protected clipboard copy for supported apps.
          </p>
        </div>
        <SegmentedControl<CaptureStrategy>
          aria-label="Capture method"
          value={debug?.strategy ?? "auto"}
          onChange={(value) => void setStrategy(value)}
          options={[
            { value: "auto", label: "Auto" },
            { value: "uia-only", label: "UIA only" },
            { value: "clipboard-only", label: "Clipboard only" },
          ]}
        />
      </Card>

      <section aria-labelledby="latest-heading">
        <SectionTitle>
          <span id="latest-heading">Latest capture</span>
        </SectionTitle>
        {latest ? (
          <LatestCapture
            capture={latest}
            onCopy={() => {
              if (latest.text) {
                void window.electronAPI.selection.copy().then(
                  (copied) => toast(copied ? { variant: "success", title: "Copied to clipboard" } : { variant: "danger", title: "Copy failed" }),
                  () => toast({ variant: "danger", title: "Copy failed" }),
                );
              }
            }}
          />
        ) : (
          <Card padding="none">
            <EmptyState
              icon={<ScanText />}
              title="No capture yet"
              description={
                <>
                  Select text in Notepad, Chrome or Word. Click <strong className="text-fg">Improve</strong>{" "}
                  next to the selection, or press{" "}
                  <KeyCombo keys={["Ctrl", "Alt", "Space"]} className="align-middle" />.
                </>
              }
            />
          </Card>
        )}
      </section>

      {debug && debug.recent.length > 0 && <RecentCaptures recent={debug.recent} />}
    </div>
  );
}

function StatusCard({
  icon,
  title,
  badge,
  children,
}: {
  icon: ReactNode;
  title: string;
  badge: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card padding="sm" className="h-full">
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-small font-medium text-fg-muted [&_svg]:size-4">
          {icon}
          {title}
        </span>
        {badge}
      </div>
      <div className="mt-3 space-y-1 text-small text-fg-subtle">{children}</div>
    </Card>
  );
}

function HelperCard({ status }: { status: HelperStatus | null }) {
  const state = status?.state;
  return (
    <StatusCard
      icon={<Activity />}
      title="Native helper"
      badge={
        <Badge variant={helperTone(state)} dot>
          {state ? HELPER_STATE_LABEL[state] : "Unknown"}
        </Badge>
      }
    >
      <p>
        {status?.pid ? `PID ${status.pid}` : "No process"}
        {status?.version ? ` · v${status.version}` : ""}
        {status && status.restarts > 0
          ? ` · ${status.restarts} restart${status.restarts === 1 ? "" : "s"}`
          : ""}
      </p>
      {status?.nextRestartInMs ? (
        <p className="text-warning">Restarting in {Math.round(status.nextRestartInMs / 100) / 10}s</p>
      ) : null}
      {status?.lastError && state !== "connected" ? <p className="text-danger">{status.lastError}</p> : null}
    </StatusCard>
  );
}

function HotkeyCard({ status }: { status: HelperStatus | null }) {
  const hotkey = status?.hotkey;
  const tone = !hotkey ? "neutral" : !hotkey.enabled ? "neutral" : hotkey.registered ? "success" : "danger";
  const label = !hotkey ? "Unknown" : !hotkey.enabled ? "Off" : hotkey.registered ? "Registered" : "Failed";
  return (
    <StatusCard
      icon={<Keyboard />}
      title="Hotkey"
      badge={
        <Badge variant={tone} dot>
          {label}
        </Badge>
      }
    >
      <CaptureHotkeyKeys accelerator={hotkey?.accelerator} />
      {hotkey?.error ? <p className="text-danger">{hotkey.error}</p> : null}
    </StatusCard>
  );
}

function CaptureHotkeyKeys({ accelerator }: { accelerator?: string }) {
  const saved = useSettingsStore((s) => s.settings.selection.captureShortcut);
  return <KeyCombo keys={(accelerator ?? saved).split("+")} />;
}

function AutoDetectCard({ status }: { status: HelperStatus | null }) {
  const auto = status?.autoDetect;
  const tone = !auto ? "neutral" : !auto.enabled ? "neutral" : auto.active ? "success" : "danger";
  const label = !auto ? "Unknown" : !auto.enabled ? "Off" : auto.active ? "Watching" : "Failed";
  return (
    <StatusCard
      icon={<MousePointerClick />}
      title="Improve button"
      badge={
        <Badge variant={tone} dot>
          {label}
        </Badge>
      }
    >
      <p>
        {auto?.enabled === false
          ? "Turned off in Settings → General."
          : "Appears after selecting text with the mouse."}
      </p>
      {auto?.error ? <p className="text-danger">{auto.error}</p> : null}
    </StatusCard>
  );
}

function LatestCapture({ capture, onCopy }: { capture: Capture; onCopy: () => void }) {
  const ok = capture.status === "ok";
  const failureTitle = capture.failure
    ? (FAILURE_TITLE[capture.failure.code] ?? REASON_LABEL[capture.failure.code] ?? capture.failure.code)
    : null;
  const rect = capture.rect
    ? `${capture.rect.width} × ${capture.rect.height} at ${capture.rect.x}, ${capture.rect.y}`
    : null;

  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex items-center justify-between gap-3 border-b border-line-subtle px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <Badge variant={ok ? "success" : "danger"} dot>
            {ok ? "Captured" : failureTitle}
          </Badge>
          <span className="text-small text-fg-muted">via {TRIGGER_LABEL[capture.trigger]}</span>
        </div>
        <span className="text-label text-fg-subtle">{new Date(capture.receivedAt).toLocaleTimeString()}</span>
      </div>

      <div className="px-5 py-4">
        {ok && capture.text ? (
          <>
            <div className="mb-2 flex items-center justify-between">
              <span className="text-label text-fg-subtle">
                {capture.textLength ?? capture.text.length} characters
              </span>
              <Button variant="ghost" size="sm" onClick={onCopy}>
                <Copy />
                Copy
              </Button>
            </div>
            <pre
              data-selectable
              className="max-h-56 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-line-subtle bg-bg px-4 py-3 font-sans text-body text-fg"
            >
              {capture.text}
            </pre>
          </>
        ) : (
          <div className="flex items-start gap-3 rounded-lg border border-danger/20 bg-danger/5 px-4 py-3">
            {capture.failure?.code === "password-field" ? (
              <ShieldAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
            ) : (
              <TriangleAlert className="mt-0.5 size-4 shrink-0 text-danger" aria-hidden="true" />
            )}
            <div>
              <p className="text-small font-medium text-fg">{failureTitle}</p>
              <p className="text-small text-fg-muted">{capture.failure?.message}</p>
            </div>
          </div>
        )}
        {ok && capture.failure ? (
          <p className="mt-3 flex items-center gap-2 text-small text-warning">
            <TriangleAlert className="size-4" aria-hidden="true" />
            {capture.failure.message}
          </p>
        ) : null}
      </div>

      <dl className="grid grid-cols-2 gap-x-8 border-t border-line-subtle px-5 py-4 lg:grid-cols-3">
        <Meta label="Application" value={capture.app?.processName} />
        <Meta
          label="Method"
          value={capture.method ? (capture.method === "uia" ? "UI Automation" : "Clipboard") : undefined}
        />
        <Meta label="Latency" value={`${capture.latencyMs} ms`} />
        <Meta label="Process ID" value={capture.app?.processId?.toString()} mono />
        <Meta label="Window handle" value={capture.app?.windowHandle} mono />
        <Meta label="Window class" value={capture.app?.windowClass} mono />
        <Meta label="Selection rectangle" value={rect ?? "Not available"} />
        <Meta
          label="Editable"
          value={capture.isEditable === undefined ? undefined : capture.isEditable ? "Yes" : "No"}
        />
        <Meta
          label="Clipboard"
          value={
            capture.clipboard
              ? `${capture.clipboard.restoreStatus.replace(/-/g, " ")} · ${capture.clipboard.preservedFormats} formats`
              : "Not used"
          }
        />
        <Meta label="Executable" value={capture.app?.executablePath} mono wide />
      </dl>
    </Card>
  );
}

function Meta({
  label,
  value,
  mono,
  wide,
}: {
  label: string;
  value?: string;
  mono?: boolean;
  wide?: boolean;
}) {
  return (
    <div className={cn("py-1.5", wide && "col-span-2 lg:col-span-3")}>
      <dt className="text-label text-fg-subtle">{label}</dt>
      <dd
        className={cn("mt-0.5 truncate text-small text-fg", mono && "font-mono")}
        title={value}
        data-selectable
      >
        {value ?? "—"}
      </dd>
    </div>
  );
}

function RecentCaptures({ recent }: { recent: SelectionCaptureSummary[] }) {
  return (
    <section aria-labelledby="recent-heading">
      <SectionTitle action={<span className="text-label text-fg-subtle">Metadata only, no text</span>}>
        <span id="recent-heading">Recent captures</span>
      </SectionTitle>
      <Card padding="none" className="overflow-hidden">
        <table className="w-full text-left text-small">
          <thead className="border-b border-line-subtle text-label text-fg-subtle">
            <tr>
              <th className="px-5 py-2.5 font-medium">Time</th>
              <th className="px-3 py-2.5 font-medium">Trigger</th>
              <th className="px-3 py-2.5 font-medium">Result</th>
              <th className="px-3 py-2.5 font-medium">Application</th>
              <th className="px-3 py-2.5 font-medium">Method</th>
              <th className="px-5 py-2.5 text-right font-medium">Latency</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line-subtle">
            {recent.map((item) => (
              <tr key={`${item.captureId}-${item.receivedAt}`} className="text-fg-muted">
                <td className="px-5 py-2.5 tabular-nums">{new Date(item.receivedAt).toLocaleTimeString()}</td>
                <td className="px-3 py-2.5">{TRIGGER_LABEL[item.trigger]}</td>
                <td className="px-3 py-2.5">
                  {item.status === "ok" ? (
                    <span className="text-success">Captured · {item.textLength} chars</span>
                  ) : (
                    <span className="text-danger">
                      {FAILURE_TITLE[item.failure?.code ?? ""] ??
                        REASON_LABEL[item.failure?.code ?? ""] ??
                        item.failure?.code}
                    </span>
                  )}
                </td>
                <td className="px-3 py-2.5 text-fg">{item.app?.processName ?? "—"}</td>
                <td className="px-3 py-2.5">
                  {item.method === "uia" ? "UIA" : item.method === "clipboard" ? "Clipboard" : "—"}
                </td>
                <td className="px-5 py-2.5 text-right tabular-nums">{item.latencyMs} ms</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </section>
  );
}
