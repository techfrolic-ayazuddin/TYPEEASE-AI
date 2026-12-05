/**
 * TypeEase AI - Dashboard.
 *
 * Stage 1 shows real application status and honest zero values. Usage numbers start
 * counting once the writing assistant ships in a later stage.
 */
import {
  ArrowRight,
  CheckCircle2,
  Clock3,
  EyeOff,
  History,
  Keyboard,
  Languages,
  MousePointerClick,
  Pause,
  PauseCircle,
  Play,
  PanelBottom,
  Replace,
  Settings2,
  Sparkles,
  Type,
  WandSparkles,
  type LucideIcon,
} from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import type { AIState } from "../../../../shared/ai/providers";
import { Badge } from "../../../../shared/ui/Badge";
import { Button } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { cn } from "../../../../shared/ui/cn";
import { PageHeader, SectionTitle } from "../../components/PageHeader";
import { greetingFor } from "../../components/utils";
import { statusDetail, useAppStore } from "../../stores/appStore";
import type { AppStatus } from "../../../../shared/types/ipc";
import { useStore } from "../../stores/uiStore";
import { HELPER_STATE_LABEL, helperTone, useHelperStore } from "../../stores/helperStore";

export function DashboardScreen() {
  const openSettings = useStore((s) => s.openSettings);
  const setActiveScreen = useStore((s) => s.setActiveScreen);
  const status = useAppStore((s) => s.status);

  return (
    <div className="space-y-8">
      <PageHeader
        eyebrow={greetingFor(new Date())}
        title="Welcome to TypeEase AI"
        description="A calm writing assistant for every Windows app. Select text and click Improve: TypeEase AI rewrites it with your chosen AI provider in the same language and script. Connect a provider with your own API key in Settings → AI to start."
        actions={
          <Button variant="secondary" onClick={() => openSettings("general")}>
            <Settings2 />
            Preferences
          </Button>
        }
      />

      <StatusPanel status={status} />

      <section aria-labelledby="overview-heading">
        <SectionTitle action={<span className="text-label text-fg-subtle">All time</span>}>
          <span id="overview-heading">Overview</span>
        </SectionTitle>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard icon={WandSparkles} label="Improvements" value="0" />
          <MetricCard icon={Type} label="Words refined" value="0" />
          <MetricCard icon={Clock3} label="Time saved" value="0" unit="min" />
          <MetricCard icon={Languages} label="Languages used" value="0" />
        </div>
      </section>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
        <section aria-labelledby="activity-heading">
          <SectionTitle
            action={
              <Button variant="ghost" size="sm" onClick={() => setActiveScreen("history")}>
                View history
                <ArrowRight />
              </Button>
            }
          >
            <span id="activity-heading">Recent activity</span>
          </SectionTitle>
          <Card padding="none">
            <EmptyState
              compact
              icon={<History />}
              title="No activity yet"
              description="When you improve text with TypeEase AI, your latest edits will appear here so you can review or reuse them."
            />
          </Card>
        </section>

        <section aria-labelledby="actions-heading">
          <SectionTitle>
            <span id="actions-heading">Quick actions</span>
          </SectionTitle>
          <Card padding="none" className="divide-y divide-line-subtle overflow-hidden">
            <QuickAction
              icon={Settings2}
              title="Open settings"
              hint={<KeyCombo keys={["Ctrl", ","]} />}
              onClick={() => openSettings("general")}
            />
            <QuickAction
              icon={Keyboard}
              title="Keyboard shortcuts"
              onClick={() => openSettings("shortcuts")}
            />
            <QuickAction
              icon={History}
              title="Browse history"
              hint={<KeyCombo keys={["Ctrl", "2"]} />}
              onClick={() => setActiveScreen("history")}
            />
            <QuickAction
              icon={EyeOff}
              title="Hide to tray"
              onClick={() => void window.electronAPI.app.hideToTray()}
            />
          </Card>
        </section>
      </div>

      <HowItWorks />
    </div>
  );
}

function StatusPanel({ status }: { status: AppStatus }) {
  const pause = useAppStore((s) => s.pause);
  const active = status.status === "active";
  const tone = active ? "success" : status.status === "paused" ? "warning" : "neutral";
  return (
    <Card padding="none" className="overflow-hidden">
      <div className="flex items-center gap-4 border-b border-line-subtle px-5 py-4">
        <div
          className={cn(
            "flex size-10 items-center justify-center rounded-lg",
            active
              ? "bg-success/10 text-success"
              : status.status === "paused"
                ? "bg-warning/10 text-warning"
                : "bg-overlay-strong text-fg-subtle",
          )}
        >
          {active ? (
            <CheckCircle2 className="size-5" aria-hidden="true" />
          ) : (
            <PauseCircle className="size-5" aria-hidden="true" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="text-heading font-semibold text-fg">
            {active
              ? "TypeEase AI is running"
              : status.status === "paused"
                ? "Automatic detection is paused"
                : "TypeEase AI is turned off"}
          </h2>
          <p className="text-small text-fg-muted">
            {active
              ? "Select text in any supported app and an Improve button appears next to it."
              : status.status === "paused"
                ? `${statusDetail(status)}. Ctrl+Alt+Space still works.`
                : "Turn it back on from the tray or Settings → General."}
          </p>
        </div>
        {status.status === "paused" ? (
          <Button variant="secondary" size="sm" onClick={() => void pause("resume")}>
            <Play />
            Resume
          </Button>
        ) : active ? (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => void pause("15m")}
            title="Pause automatic detection for 15 minutes"
          >
            <Pause />
            Pause 15 min
          </Button>
        ) : null}
        <Badge variant={tone} dot>
          {active ? "Active" : status.status === "paused" ? "Paused" : "Off"}
        </Badge>
      </div>
      <dl className="grid grid-cols-4 divide-x divide-line-subtle">
        <StatusItem label="Desktop app" value="Running" tone="success" />
        <StatusItem label="System tray" value="Ready" tone="success" />
        <HelperStatusItem />
        <AssistantStatusItem />
      </dl>
    </Card>
  );
}

function HelperStatusItem() {
  const state = useHelperStore((s) => s.status?.state);
  const tone = helperTone(state);
  return (
    <StatusItem
      label="Selection helper"
      value={state ? HELPER_STATE_LABEL[state] : "Checking"}
      tone={
        tone === "success"
          ? "success"
          : tone === "danger"
            ? "danger"
            : tone === "warning"
              ? "warning"
              : "accent"
      }
    />
  );
}

/** Writing assistant readiness from the active provider's status (Stage 7, multi-provider). */
function AssistantStatusItem() {
  const [state, setState] = useState<AIState | null>(null);
  useEffect(() => {
    let active = true;
    void window.electronAPI.ai.getState().then((s) => active && setState(s));
    const unsubscribe = window.electronAPI.ai.onState(setState);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  const status = state?.statuses.find((s) => s.id === state.activeProvider) ?? null;
  const [value, tone]: [string, "success" | "accent" | "warning" | "danger"] = !status
    ? ["…", "accent"]
    : status.connection === "connected"
      ? ["Ready", "success"]
      : status.connection === "not-configured"
        ? ["Add API key", "warning"]
        : status.connection === "invalid"
          ? ["Key invalid", "danger"]
          : status.connection === "offline"
            ? ["Offline", "warning"]
            : ["Key saved", "accent"];
  return <StatusItem label="Writing assistant" value={value} tone={tone} />;
}

function StatusItem({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: "success" | "accent" | "warning" | "danger";
}) {
  return (
    <div className="px-5 py-3.5">
      <dt className="text-label text-fg-subtle">{label}</dt>
      <dd className="mt-1 flex items-center gap-2 text-small font-medium text-fg">
        <span
          className={cn(
            "size-1.5 rounded-full",
            { success: "bg-success", accent: "bg-accent", warning: "bg-warning", danger: "bg-danger" }[tone],
          )}
          aria-hidden="true"
        />
        {value}
      </dd>
    </div>
  );
}

function MetricCard({
  icon: Icon,
  label,
  value,
  unit,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <Card padding="sm" className="group">
      <div className="flex items-center justify-between">
        <span className="text-small text-fg-muted">{label}</span>
        <Icon
          className="size-4 text-fg-subtle transition-colors group-hover:text-accent-fg"
          aria-hidden="true"
        />
      </div>
      <p className="mt-3 flex items-baseline gap-1">
        <span className="text-metric font-semibold tabular-nums text-fg">{value}</span>
        {unit ? <span className="text-small text-fg-subtle">{unit}</span> : null}
      </p>
      <p className="mt-1 text-label text-fg-subtle">No activity yet</p>
    </Card>
  );
}

function QuickAction({
  icon: Icon,
  title,
  hint,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  hint?: ReactNode;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex w-full items-center gap-3 px-4 py-3 text-left outline-none transition-colors hover:bg-overlay focus-visible:bg-overlay focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
    >
      <span className="flex size-8 items-center justify-center rounded-md border border-line-subtle bg-surface-2 text-fg-muted transition-colors group-hover:text-accent-fg">
        <Icon className="size-4" aria-hidden="true" />
      </span>
      <span className="flex-1 text-small font-medium text-fg">{title}</span>
      {hint ?? (
        <ArrowRight
          className="size-4 text-fg-subtle opacity-0 transition-[opacity,transform] group-hover:translate-x-0.5 group-hover:opacity-100"
          aria-hidden="true"
        />
      )}
    </button>
  );
}

const STEPS: Array<{ icon: LucideIcon; title: string; body: string }> = [
  {
    icon: MousePointerClick,
    title: "Select text",
    body: "Highlight a sentence in any app: email, chat, docs or the browser.",
  },
  {
    icon: PanelBottom,
    title: "Pick an action",
    body: "Improve, fix grammar, change tone or translate in a small panel.",
  },
  {
    icon: Replace,
    title: "Replace in place",
    body: "Click Apply and TypeEase AI swaps the suggestion into the app. Ctrl+Z there undoes it.",
  },
];

function HowItWorks() {
  return (
    <section aria-labelledby="how-heading">
      <SectionTitle action={<Badge variant="accent">How it works</Badge>}>
        <span id="how-heading" className="flex items-center gap-2">
          <Sparkles className="size-4 text-accent-fg" aria-hidden="true" />
          How TypeEase AI will work
        </span>
      </SectionTitle>
      <ol className="grid gap-3 md:grid-cols-3">
        {STEPS.map((step, index) => (
          <li key={step.title}>
            <Card padding="sm" className="h-full">
              <div className="flex items-center gap-2.5">
                <span className="flex size-6 items-center justify-center rounded-full bg-accent-soft text-label font-semibold text-accent-fg">
                  {index + 1}
                </span>
                <step.icon className="size-4 text-fg-subtle" aria-hidden="true" />
              </div>
              <h3 className="mt-3 text-body font-medium text-fg">{step.title}</h3>
              <p className="mt-1 text-small text-fg-muted">{step.body}</p>
            </Card>
          </li>
        ))}
      </ol>
    </section>
  );
}
