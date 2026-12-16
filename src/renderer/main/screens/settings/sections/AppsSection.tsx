import { feedback } from "../../../../../shared/editor-capability";
/**
 * TypeEase AI - Settings → Apps (Stage 3): per-application detection rules.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Lock, Plus, RotateCcw, Search } from "lucide-react";
import { ALL_ACTIONS, DefaultWritingModeSchema } from "../../../../../shared/ai/types";
import { ProcessNameSchema } from "../../../../../shared/settings/settings";
import { selectedAppCandidate } from "../../../../../shared/selected-app-candidate";
import { Toggle } from "../../../../../shared/ui/Toggle";
import type { AppMode, AppRuleRow } from "../../../../../shared/types/helper";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { Input } from "../../../../../shared/ui/Input";
import { MenuPopover } from "../../../../../shared/ui/MenuPopover";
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
  { value: "hotkey-only", label: "Shortcut", hint: "Use the capture shortcut instead of the Improve button" },
  { value: "disabled", label: "Off", hint: "TypeEase AI does nothing in this app" },
];

const MODE_LABEL = Object.fromEntries(MODE_OPTIONS.map((o) => [o.value, o.label])) as Record<AppMode, string>;

export function AppsSection() {
  const [rows, setRows] = useState<AppRuleRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [newApp, setNewApp] = useState("");
  const [selectedApp, setSelectedApp] = useState("");
  const [adding, setAdding] = useState(false);
  const [selectedQuery, setSelectedQuery] = useState("");
  const [confirmReset, setConfirmReset] = useState(false);
  const preferences = useSettingsStore((s) => s.settings.apps);
  const [writingApp, setWritingApp] = useState("");
  const executable = writingApp.trim().toLowerCase();
  const selection = useSettingsStore((s) => s.settings.selection);
  const update = useSettingsStore((s) => s.update);
  const { toast } = useToast();

  const reload = useCallback(() => void window.electronAPI.apps.getRules().then(setRows), []);
  // Reload whenever main-process settings change (rules, recently detected apps).
  useEffect(reload, [
    reload,
    selection.appRules,
    selection.knownApps,
    preferences.restrictToSelected,
    preferences.selectedApps,
  ]);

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
  const candidate = selectedAppCandidate(
    selectedApp,
    preferences.selectedApps,
    rows ?? [],
    selection.appRules,
  );

  return (
    <div className="space-y-7">
      <SectionIntro
        title="Apps"
        description="Choose how TypeEase AI behaves in each application. Changes apply immediately."
      />

      <SettingsGroup title="Selected applications">
        <SettingRow
          title="Restrict to selected apps"
          description="Only listed apps can use selection capture and voice shortcuts when restricted. Each field must pass safety checks. Manual Voice typing opens separately."
          control={
            <Toggle
              aria-label="Restrict to selected apps"
              checked={preferences.restrictToSelected}
              onCheckedChange={(value) => update({ path: "apps.restrictToSelected", value })}
            />
          }
        />
        <div className="space-y-3 p-5">
          <div className="flex flex-wrap gap-2">
            <AppPicker
              label="Executable to allow"
              rows={rows ?? []}
              value={selectedApp}
              onChange={setSelectedApp}
              unavailable={(process) =>
                selectedAppCandidate(process, preferences.selectedApps, rows ?? [], selection.appRules).reason
              }
            />
            <Button
              variant="secondary"
              disabled={!rows || !candidate.allowed || adding}
              onClick={async () => {
                if (!candidate.allowed || adding) return;
                setAdding(true);
                try {
                  if (
                    await update({
                      path: "apps.selectedApps",
                      value: [...preferences.selectedApps, candidate.process],
                    })
                  ) {
                    setSelectedApp("");
                    setConfirmReset(false);
                  } else toast({ variant: "danger", title: "Couldn't add the app. Please try again." });
                } finally {
                  setAdding(false);
                }
              }}
            >
              Add app
            </Button>
          </div>
          {selectedApp && candidate.reason && (
            <p role="status" className="text-sm text-fg-muted">
              {candidate.reason}
            </p>
          )}
          <Input
            aria-label="Search selected applications"
            placeholder="Search selected apps"
            value={selectedQuery}
            onChange={(event) => setSelectedQuery(event.target.value)}
          />
          {preferences.selectedApps.length === 0 && (
            <p className="text-sm text-fg-muted">
              No selected apps. With restriction enabled, all external capture and Push-to-Talk are blocked.
            </p>
          )}
          {preferences.selectedApps
            .filter((process) => process.includes(selectedQuery.trim().toLowerCase()))
            .map((process) => (
              <div key={process} className="flex items-center justify-between gap-3 text-sm">
                <span className="break-all text-fg">{process}</span>
                <Button
                  variant="secondary"
                  aria-label={`Remove ${process}`}
                  onClick={() =>
                    update({
                      path: "apps.selectedApps",
                      value: preferences.selectedApps.filter((name) => name !== process),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
          <Button
            variant={confirmReset ? "danger" : "secondary"}
            disabled={!preferences.selectedApps.length}
            onClick={async () => {
              if (!confirmReset) {
                setConfirmReset(true);
                return;
              }
              await update({ path: "apps.selectedApps", value: [] });
              setConfirmReset(false);
            }}
          >
            {confirmReset ? "Confirm clear selected apps" : "Clear selected apps"}
          </Button>
          {confirmReset && (
            <Button variant="secondary" onClick={() => setConfirmReset(false)}>
              Cancel
            </Button>
          )}
        </div>
      </SettingsGroup>

      <SettingsGroup title="Default writing mode" description="Preferences choose the initial edit. They cannot allow a blocked app. Recording depends on the focused field. Apply and voice insertion require a fresh target check.">
        <SettingRow
          title="Global default"
          description="Used when an app has no writing preference."
          control={
            <WritingModeMenu
              label="Global default writing mode"
              value={preferences.globalWritingMode}
              onChange={(value) =>
                update({
                  path: "apps.globalWritingMode",
                  value: DefaultWritingModeSchema.parse(value),
                })
              }
            />
          }
        />
        <SettingRow
          title="Application override"
          description="Choose or enter the executable name."
          control={
            <div className="flex flex-wrap justify-end gap-2">
              <AppPicker
                label="Application executable for writing preference"
                rows={rows ?? []}
                value={writingApp}
                onChange={setWritingApp}
              />
              <WritingModeMenu
                label="Default writing mode for application"
                allowGlobal
                disabled={!/^[^\\/:*?"<>|]+\.exe$/i.test(executable)}
                value={preferences.defaultWritingModes[executable] ?? ""}
                onChange={(value) =>
                  update({
                    path: "apps.defaultWritingModes",
                    value: {
                      process: executable,
                      mode: value === "" ? null : DefaultWritingModeSchema.parse(value),
                    },
                  })
                }
              />
            </div>
          }
        />
      </SettingsGroup>
      <SettingsGroup title="Detection">
        <SettingRow
          title="Minimum selection length"
          description={`Controls button detection only. ${feedback("short").message} ${feedback("long").message}`}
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

function AppPicker({
  label,
  rows,
  value,
  onChange,
  unavailable,
}: {
  label: string;
  rows: AppRuleRow[];
  value: string;
  onChange: (value: string) => void;
  unavailable?: (process: string) => string;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const close = useCallback(() => setOpen(false), []);
  const query = search.trim().toLowerCase();
  const matches = rows.filter((row) => `${row.name} ${row.process}`.toLowerCase().includes(query));
  const manual = ProcessNameSchema.safeParse(search);
  const choose = (process: string) => {
    onChange(process);
    close();
    anchor.current?.focus();
  };
  const item = (process: string, name: string, blocked = "") => (
    <button
      key={process}
      type="button"
      role="menuitem"
      tabIndex={-1}
      disabled={!!blocked}
      className="flex w-full flex-col rounded-md px-3 py-2 text-left text-body text-fg outline-none hover:bg-overlay-strong focus-visible:bg-accent-muted disabled:cursor-not-allowed disabled:opacity-50"
      onClick={() => choose(process)}
    >
      <span>{name}</span>
      <span className="break-all text-small text-fg-muted">{process}</span>
      {blocked && <span className="text-small text-fg-muted">{blocked}</span>}
    </button>
  );
  return (
    <>
      <Button
        ref={anchor}
        variant="secondary"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        className="min-w-44 max-w-full justify-between"
        onClick={() => {
          setSearch("");
          setOpen(!open);
        }}
        onKeyDown={(event) => {
          if (["ArrowDown", "ArrowUp"].includes(event.key)) {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        <span className="truncate">
          {rows.find((row) => row.process === value)?.name || value || "Choose an app"}
        </span>
        <ChevronDown aria-hidden="true" />
      </Button>
      {open && (
        <MenuPopover anchor={anchor} onClose={close} label={label}>
          <div className="sticky top-0 bg-surface-3 p-2">
            <Input
              data-menu-search
              aria-label={`Search ${label.toLowerCase()}`}
              placeholder="Search names or executables"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          {matches.map((row) =>
            item(
              row.process,
              row.name,
              unavailable?.(row.process) || (row.locked ? "Blocked for safety." : ""),
            ),
          )}
          {manual.success &&
            !rows.some((row) => row.process === manual.data) &&
            item(manual.data, "Use this executable", unavailable?.(manual.data))}
          {!matches.length && !manual.success && (
            <p role="status" className="px-3 py-2 text-small text-fg-muted">
              No matches. Enter an executable such as notepad.exe.
            </p>
          )}
        </MenuPopover>
      )}
    </>
  );
}

function WritingModeMenu({
  label,
  value,
  onChange,
  disabled = false,
  allowGlobal = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => Promise<boolean>;
  disabled?: boolean;
  allowGlobal?: boolean;
}) {
  const anchor = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const { toast } = useToast();
  const options = [...(allowGlobal ? [{ id: "", label: "Use global default" }] : []), ...ALL_ACTIONS];
  const choose = async (next: string) => {
    close();
    anchor.current?.focus();
    if (next === value) return;
    setSaving(true);
    try {
      if (!(await onChange(next))) throw new Error("Settings update failed");
    } catch {
      toast({ variant: "danger", title: "Couldn't save the writing mode", description: "Please try again." });
    } finally {
      setSaving(false);
    }
  };
  return (
    <>
      <Button
        ref={anchor}
        variant="secondary"
        className="min-w-44 justify-between"
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled || saving}
        onClick={() => setOpen((current) => !current)}
        onKeyDown={(event) => {
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            setOpen(true);
          }
        }}
      >
        {options.find((option) => option.id === value)?.label ?? "Choose writing mode"}
        <ChevronDown aria-hidden="true" className={cn(open && "rotate-180")} />
      </Button>
      {open && !disabled && (
        <MenuPopover anchor={anchor} onClose={close} label={label}>
          {options.map((option) => (
            <button
              key={option.id}
              type="button"
              role="menuitemradio"
              aria-checked={value === option.id}
              tabIndex={-1}
              className="flex w-full items-center justify-between gap-3 rounded-md px-3 py-2 text-left text-body text-fg outline-none hover:bg-overlay-strong focus-visible:bg-accent-muted focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-accent"
              onClick={() => void choose(option.id)}
            >
              {option.label}
              {value === option.id && <Check aria-hidden="true" className="size-4 shrink-0 text-accent" />}
            </button>
          ))}
        </MenuPopover>
      )}
    </>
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
