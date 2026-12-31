import { usePlan } from "../settings/sections/usePlan";
import { useAIState } from "../../voice/useAIState";
import { SetupGuide } from "./SetupGuide";
import { VoiceCard } from "./VoiceCard";
import { languageName, modeName } from "../../../../shared/ai/labels";
/**
 * TypeEase AI - Dashboard (Stage 9).
 *
 * Real usage stats from UsageRepository, recent activity from history/usage events,
 * language breakdown SVG bar chart, quick actions.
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
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import type { AIState } from "../../../../shared/ai/providers";
import { Badge } from "../../../../shared/ui/Badge";
import { Button } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { cn } from "../../../../shared/ui/cn";
import { PageHeader, SectionTitle } from "../../components/PageHeader";
import { greetingFor, shortcutKeys } from "../../components/utils";
import { statusDetail, useAppStore } from "../../stores/appStore";
import type { AppStatus } from "../../../../shared/types/ipc";
import { useStore } from "../../stores/uiStore";
import { HELPER_STATE_LABEL, helperTone, useHelperStore } from "../../stores/helperStore";
import { useSettingsStore } from "../../stores/settingsStore";
import type { DashboardStats, RecentActivityItem } from "../../../../shared/types/history";

function formatDate(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const diff = now.getTime() - ms;
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: sameYear ? undefined : "numeric",
  });
}

export function DashboardScreen() {
  const openSettings = useStore((s) => s.openSettings);
  const setActiveScreen = useStore((s) => s.setActiveScreen);
  const status = useAppStore((s) => s.status);
  const { keepHistory, reviewRequired } = useSettingsStore((s) => s.settings.privacy);

  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [recentItems, setRecentItems] = useState<RecentActivityItem[]>([]);

  const [error, setError] = useState("");
  const requestId = useRef(0);
  const loadStats = useCallback(async () => {
    const id = ++requestId.current;
    setError("");
    setStats(null);
    setRecentItems([]);
    try {
      const [s, r] = await Promise.all([
        window.electronAPI.dashboard.getStats(),
        window.electronAPI.dashboard.getRecent(),
      ]);
      if (id !== requestId.current) return;
      setStats(s);
      setRecentItems(r.items);
    } catch (cause) {
      if (id === requestId.current) setError(String(cause).includes("DATABASE_UNAVAILABLE")
        ? "Your saved activity is not available" : "Your activity could not be loaded");
    }
  }, []);

  useEffect(() => {
    const generation = requestId;
    void loadStats();
    return () => { generation.current++; };
  }, [loadStats, keepHistory]);

  const activity = stats ? stats.totalImprovements > 0 || recentItems.length > 0 : error ? true : null;
  return (
    <SetupGuide activity={activity}>
    <div className="space-y-8">
      <PageHeader
        eyebrow={greetingFor(new Date())}
        title="Welcome to TypeEase AI"
        description="Speak or select text in the app you are writing in. Your speech and selected text go to the providers you choose in Settings."
        actions={
          <Button variant="secondary" onClick={() => openSettings("general")}>
            <Settings2 />
            Preferences
          </Button>
        }
      />

      {reviewRequired && (
        <Card padding="md">
          <div role="status" className="flex flex-wrap items-center justify-between gap-3 text-small">
            <span>
              Some history settings could not be recovered. Saving is {keepHistory ? "on" : "off"}.
              Automatic deletion is paused.
            </span>
            <Button variant="secondary" size="sm" onClick={() => openSettings("privacy")}>
              Review history choices
            </Button>
          </div>
        </Card>
      )}
      <VoiceCard />
      <StatusPanel status={status} />

      {error && <Card><div role="alert" className="flex items-center justify-between"><span>{error}</span>
        <Button onClick={() => void loadStats()}>Retry</Button></div></Card>}
      {activity && !error && <section aria-labelledby="overview-heading">
        <SectionTitle action={<span className="text-label text-fg-subtle">All time</span>}>
          <span id="overview-heading">Overview</span>
        </SectionTitle>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <MetricCard
            icon={WandSparkles}
            label="Improvements"
            value={stats ? String(stats.totalImprovements) : "—"}
            sub={stats ? `${stats.thisWeek} this week` : undefined}
          />
          <MetricCard
            icon={Type}
            label="Words refined"
            value={stats ? formatNumber(stats.wordsImproved) : "—"}
          />
          <MetricCard
            icon={Clock3}
            label="Top language"
            value={stats?.topLanguage ? languageName(stats.topLanguage) : "—"}
          />
          <MetricCard
            icon={Languages}
            label="Languages used"
            value={stats ? String(stats.languageBreakdown.length) : "—"}
          />
        </div>
      </section>}

      <div className={activity ? "grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]" : ""}>
        {activity && <section aria-labelledby="activity-heading">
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
            {error ? <p className="p-4 text-fg-muted">Recent activity unavailable.</p> : !stats ? <p role="status" className="p-4 text-fg-muted">Loading activity…</p> : recentItems.length === 0 ? (
              <EmptyState
                compact
                icon={<History />}
                title="No activity yet"
                description="TypeEase notes the app, time and action on this PC, even when writing history is off."
              />
            ) : (
              <ul role="list" aria-label="Recent activity">
                {recentItems.map((item) => (
                  <RecentRow
                    key={item.id}
                    item={item}
                    historyEnabled={keepHistory}
                  />
                ))}
              </ul>
            )}
          </Card>
        </section>}

        <div className="space-y-6">
          {stats && stats.languageBreakdown.length > 0 && (
            <section aria-labelledby="languages-heading">
              <SectionTitle>
                <span id="languages-heading">Languages</span>
              </SectionTitle>
              <Card padding="sm">
                <LanguageChart breakdown={stats.languageBreakdown} />
              </Card>
            </section>
          )}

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
      </div>

      <HowItWorks />
    </div>
    </SetupGuide>
  );
}

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function RecentRow({ item, historyEnabled }: { item: RecentActivityItem; historyEnabled: boolean }) {
  return (
    <li className="border-b border-line-subtle px-5 py-3.5 last:border-0">
      <div className="mb-1 flex items-center gap-2">
        <span className="text-label font-medium text-accent-fg">{modeName(item.mode)}</span>
        {item.input_language && (
          <span className="text-label text-fg-subtle">{languageName(item.input_language)}</span>
        )}
        <span className="ml-auto text-label text-fg-subtle">{formatDate(item.created_at)}</span>
      </div>
      {historyEnabled && item.result_preview ? (
        <p className="line-clamp-2 text-small text-fg-muted">{item.result_preview}</p>
      ) : (
        <p className="text-small text-fg-subtle italic">
          {historyEnabled ? item.app_name : "Text not saved, history is off"}
        </p>
      )}
    </li>
  );
}

function LanguageChart({
  breakdown,
}: {
  breakdown: Array<{ language: string; count: number }>;
}) {
  const max = Math.max(...breakdown.map((b) => b.count), 1);
  const display = breakdown.slice(0, 6);

  return (
    <div className="space-y-2" aria-label="Language breakdown">
      {display.map(({ language, count }) => {
        const pct = Math.round((count / max) * 100);
        return (
          <div key={language} className="space-y-1">
            <div className="flex items-center justify-between text-label">
              <span className="text-fg">{languageName(language)}</span>
              <span className="tabular-nums text-fg-muted">{count}</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-surface-3">
              <div
                className="h-full rounded-full bg-accent transition-all duration-500"
                style={{ width: `${pct}%` }}
                role="presentation"
              />
            </div>
          </div>
        );
      })}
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
              ? "Select text in an app. The Improve button appears next to it."
              : status.status === "paused"
                ? `${statusDetail(status)}. You can still use the capture shortcut.`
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
        <VoiceStatusItems />
        <AssistantStatusItem />
        <HelperStatusItem />
      </dl>
    </Card>
  );
}

function VoiceStatusItems() {
  const voice = useSettingsStore((s) => s.settings.voice);
  const speech = useAIState()?.statuses.find((s) => s.id === voice.provider);
  const provider = voice.provider === "groq" ? "Groq" : "OpenAI";
  const rejected = speech?.connection === "invalid";
  return (
    <>
      <StatusItem
        label="Voice typing"
        value={!voice.enabled ? "Off" : voice.shortcut ? shortcutKeys(voice.shortcut).join(" + ") : "On"}
        tone={voice.enabled ? "success" : "accent"}
      />
      <StatusItem
        label="Speech to text"
        value={!speech ? "…" : !speech.configured ? `Add ${provider} key` : rejected ? "Key rejected" : provider}
        tone={!speech ? "accent" : !speech.configured ? "warning" : rejected ? "danger" : "success"}
      />
    </>
  );
}

function HelperStatusItem() {
  const state = useHelperStore((s) => s.status?.state);
  const tone = helperTone(state);
  return (
    <StatusItem
      label="Text selection"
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

function AssistantStatusItem() {
  const { plan, state: account } = usePlan();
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
      ? status.verifiedModel ? ["Ready", "success"] : ["Key accepted", "accent"]
      : status.connection === "not-configured"
        ? ["Add API key", "warning"]
        : status.connection === "invalid"
          ? ["Key rejected", "danger"]
          : status.connection === "offline"
            ? ["Offline", "warning"]
            : ["Not tested yet", "accent"];
  if (plan.writing) {
    const ready = account.status === "connected" && !!plan.model && !plan.problem;
    return (
      <StatusItem
        label="Writing assistant"
        value={ready ? "ChatGPT" : "Check ChatGPT"}
        tone={ready ? "success" : "warning"}
      />
    );
  }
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
            "size-1.5 shrink-0 rounded-full",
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
  sub,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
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
      </p>
      <p className="mt-1 text-label text-fg-subtle">{sub ?? " "}</p>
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
    body: "Select a word, a sentence or a paragraph in the app you are writing in.",
  },
  {
    icon: PanelBottom,
    title: "Pick an action",
    body: "Improve, fix grammar, change the tone or translate in a small window.",
  },
  {
    icon: Replace,
    title: "Review and use",
    body: "Apply replaces your selected text. Where that is not possible, copy the result.",
  },
];

function HowItWorks() {
  return (
    <section aria-labelledby="how-heading">
      <SectionTitle>
        <span id="how-heading" className="flex items-center gap-2">
          <Sparkles className="size-4 text-accent-fg" aria-hidden="true" />
          Improve text you have already written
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
