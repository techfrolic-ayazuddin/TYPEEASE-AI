/**
 * TypeEase AI - Settings → Apps (Stage 3): per-application detection rules.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Lock, Plus, RotateCcw, Search } from "lucide-react";
import { ALL_ACTIONS, DefaultWritingModeSchema } from "../../../../../shared/ai/types";
import type { AppMode, AppRuleRow } from "../../../../../shared/types/helper";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { Input } from "../../../../../shared/ui/Input";
import { SegmentedControl } from "../../../../../shared/ui/SegmentedControl";
import { useToast } from "../../../../../shared/ui/Toast";
import { cn } from "../../../../../shared/ui/cn";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";

const MODE_OPTIONS: Array<{ value: AppMode; label: string; hint: string }> = [
  { value: "uia-auto", label: "Auto", hint: "Show the Improve button (UI Automation only)" },
  {
    value: "clipboard-auto",
    label: "Auto + clipboard",
    hint: "UI Automation first, then the protected clipboard copy for apps that need it",
  },
  { value: "hotkey-only", label: "Shortcut", hint: "No automatic button; use Ctrl+Alt+Space" },
  { value: "disabled", label: "Off", hint: "TypeEase AI does nothing in this app" },
];

const MODE_LABEL = Object.fromEntries(MODE_OPTIONS.map((o) => [o.value, o.label])) as Record<AppMode, string>;

export function AppsSection() {
  const [rows, setRows] = useState<AppRuleRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [newApp, setNewApp] = useState("");
  const preferences = useSettingsStore((s) => s.settings.apps);
  const [writingApp, setWritingApp] = useState("");
  const executable = writingApp.trim().toLowerCase();
  const selection = useSettingsStore((s) => s.settings.selection);
  const update = useSettingsStore((s) => s.update);
  const { toast } = useToast();

  const reload = useCallback(() => void window.electronAPI.apps.getRules().then(setRows), []);
  // Reload whenever main-process settings change (rules, recently detected apps).
  useEffect(reload, [reload, selection.appRules, selection.knownApps]);

  const setMode = async (process: string, mode: AppMode | null) => {
    try {
      setRows(await window.electronAPI.apps.setMode(process, mode));
    } catch {
      toast({
        variant: "danger",
        title: "Couldn't change the rule",
        description: `${process} can't be changed.`,
      });
    }
  };

  const addApp = async () => {
    const process = newApp.trim().toLowerCase();
    if (!/^[^\\/:*?"<>|]+\.exe$/.test(process)) {
      toast({ variant: "warning", title: "Enter an executable name", description: "For example: slack.exe" });
      return;
    }
    await setMode(process, "uia-auto");
    setNewApp("");
    toast({
      variant: "success",
      title: `${process} added`,
      description: "Choose how TypeEase AI should behave there.",
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q) || r.process.includes(q));
  }, [rows, query]);
  const recent = filtered.filter((r) => r.lastSeen !== null);
  const others = filtered.filter((r) => r.lastSeen === null);

  return (
    <div className="space-y-7">
      <SectionIntro
        title="Apps"
        description="Choose how TypeEase AI behaves in each application. Changes apply immediately."
      />

      <SettingsGroup title="Default writing mode">
        <SettingRow
          title="Global default"
          description="Used when an app has no writing preference."
          control={
            <select
              aria-label="Global default writing mode"
              value={preferences.globalWritingMode}
              onChange={(e) =>
                void update({
                  path: "apps.globalWritingMode",
                  value: DefaultWritingModeSchema.parse(e.target.value),
                })
              }
            >
              {ALL_ACTIONS.map(({ id, label }) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          }
        />
        <SettingRow
          title="Application override"
          description="Choose or enter the executable name."
          control={
            <div className="flex flex-wrap gap-2">
              <Input
                list="writing-apps"
                aria-label="Application executable for writing preference"
                placeholder="notepad.exe"
                value={writingApp}
                onChange={(e) => setWritingApp(e.target.value)}
              />
              <datalist id="writing-apps">
                {[
                  ...new Set([
                    ...(rows ?? []).map((r) => r.process),
                    ...Object.keys(preferences.defaultWritingModes),
                  ]),
                ].map((p) => (
                  <option key={p} value={p} />
                ))}
              </datalist>
              <select
                aria-label="Default writing mode for application"
                disabled={!/^[^\\/:*?"<>|]+\.exe$/i.test(executable)}
                value={preferences.defaultWritingModes[executable] ?? ""}
                onChange={(e) =>
                  void update({
                    path: "apps.defaultWritingModes",
                    value: {
                      process: executable,
                      mode: DefaultWritingModeSchema.parse(e.target.value) || null,
                    },
                  })
                }
              >
                <option value="">Use global default</option>
                {ALL_ACTIONS.map(({ id, label }) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          }
        />
      </SettingsGroup>
      <SettingsGroup title="Detection">
        <SettingRow
          title="Minimum selection length"
          description="Shorter selections never show the Improve button. Selections over 4,000 characters are ignored."
          control={
            <SegmentedControl<number>
              aria-label="Minimum selection length"
              value={selection.minLength}
              onChange={(value) => void update({ path: "selection.minLength", value })}
              options={[1, 2, 3, 5].map((n) => ({ value: n, label: `${n} char${n === 1 ? "" : "s"}` }))}
            />
          }
        />
        <SettingRow
          title="Apps without a rule"
          description="Use UI Automation only. TypeEase AI never copies to the clipboard automatically in an unknown app."
          control={<Badge variant="accent">Auto</Badge>}
        />
      </SettingsGroup>

      <div className="flex flex-wrap items-center gap-3">
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search apps"
          aria-label="Search apps"
          icon={<Search />}
          containerClassName="w-64"
        />
        <div className="flex-1" />
        <Input
          value={newApp}
          onChange={(e) => setNewApp(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && void addApp()}
          placeholder="app.exe"
          aria-label="Executable name to add"
          containerClassName="w-44"
        />
        <Button variant="secondary" onClick={() => void addApp()}>
          <Plus />
          Add app
        </Button>
      </div>

      {recent.length > 0 && <RuleList title="Recently detected" rows={recent} onChange={setMode} />}
      <RuleList title={recent.length > 0 ? "Other apps" : "Apps"} rows={others} onChange={setMode} />

      <p className="text-small text-fg-subtle">
        Terminals and password managers are always excluded for safety. Only apps listed as verified in the
        compatibility notes have been tested; others use the same rules but may not expose their selection.
      </p>
    </div>
  );
}

function RuleList({
  title,
  rows,
  onChange,
}: {
  title: string;
  rows: AppRuleRow[];
  onChange: (process: string, mode: AppMode | null) => Promise<void>;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2.5">
      <h3 className="text-small font-semibold text-fg">{title}</h3>
      <Card padding="none" className="divide-y divide-line-subtle">
        {rows.map((row) => (
          <RuleRow key={row.process} row={row} onChange={onChange} />
        ))}
      </Card>
    </section>
  );
}

function RuleRow({
  row,
  onChange,
}: {
  row: AppRuleRow;
  onChange: (process: string, mode: AppMode | null) => Promise<void>;
}) {
  return (
    <div className="flex min-h-16 items-center gap-4 px-5 py-3">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md border border-line-subtle text-small font-semibold",
          row.locked ? "bg-surface-2 text-fg-subtle" : "bg-accent-soft text-accent-fg",
        )}
        aria-hidden="true"
      >
        {row.name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-body font-medium text-fg">
          <span className="truncate">{row.name}</span>
          {row.source === "user" && (
            <Badge size="sm" variant="accent">
              Custom
            </Badge>
          )}
        </p>
        <p className="truncate text-small text-fg-subtle">
          <span className="font-mono">{row.process}</span>
          {row.lastSeen ? ` · seen ${relativeTime(row.lastSeen)}` : ""}
          {row.locked ? ` · ${row.lockReason}` : row.note ? ` · ${row.note}` : ""}
        </p>
      </div>
      {row.locked ? (
        <Badge variant="outline">
          <Lock className="size-3" aria-hidden="true" />
          Blocked for safety
        </Badge>
      ) : (
        <div className="flex shrink-0 items-center gap-1.5">
          {row.source === "user" && (
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={`Reset ${row.name} to the default (${MODE_LABEL[row.defaultMode]})`}
              title={`Reset to default (${MODE_LABEL[row.defaultMode]})`}
              onClick={() => void onChange(row.process, null)}
            >
              <RotateCcw />
            </Button>
          )}
          <SegmentedControl<AppMode>
            aria-label={`Mode for ${row.name}`}
            value={row.mode}
            onChange={(mode) => void onChange(row.process, mode)}
            options={MODE_OPTIONS.map((o) => ({ ...o, label: o.label }))}
            className="h-8 [&_button]:min-w-0 [&_button]:px-2.5 [&_button]:text-label"
          />
        </div>
      )}
    </div>
  );
}

function relativeTime(at: number): string {
  const minutes = Math.round((Date.now() - at) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(at).toLocaleDateString();
}
