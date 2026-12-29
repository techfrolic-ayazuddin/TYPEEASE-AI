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
import { Disclosure } from "../../../../../shared/ui/Disclosure";
import { Input } from "../../../../../shared/ui/Input";
import { MenuPopover } from "../../../../../shared/ui/MenuPopover";
import { SegmentedControl } from "../../../../../shared/ui/SegmentedControl";
import { useToast } from "../../../../../shared/ui/Toast";
import { cn } from "../../../../../shared/ui/cn";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";

const MODE_OPTIONS: Array<{ value: AppMode; label: string; hint: string }> = [
  {
    value: "uia-auto",
    label: "Auto",
    hint: "Shows the Improve button. Never uses the clipboard to read text.",
  },
  {
    value: "clipboard-auto",
    label: "Auto + clipboard",
    hint: "Shows the Improve button. If an app needs it, copies your selection for a moment and then restores your clipboard.",
  },
  { value: "hotkey-only", label: "Shortcut only", hint: "No Improve button. Use the capture shortcut." },
  { value: "disabled", label: "Off", hint: "TypeEase AI does nothing in this app." },
];

const MODE_LABEL = Object.fromEntries(MODE_OPTIONS.map((o) => [o.value, o.label])) as Record<AppMode, string>;

/** The program itself and the other programs of the same app. */
function programsOf(process: string, rows: AppRuleRow[] | null): string[] {
  return [process, ...(rows?.find((row) => row.process === process)?.also ?? [])];
}

export function AppsSection() {
  const [rows, setRows] = useState<AppRuleRow[] | null>(null);
  const [query, setQuery] = useState("");
  const [newApp, setNewApp] = useState("");
  const [selectedApp, setSelectedApp] = useState("");
  const [adding, setAdding] = useState(false);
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
      for (const program of programsOf(process, rows))
        setRows(await window.electronAPI.apps.setMode(program, mode));
    } catch {
      toast({
        variant: "danger",
        title: "This app could not be changed",
        description: "Try again.",
      });
    }
  };

  const addApp = async () => {
    const process = newApp.trim().toLowerCase();
    if (!/^[^\\/:*?"<>|]+\.exe$/.test(process)) {
      toast({ variant: "warning", title: "Enter the program name", description: "For example: slack.exe" });
      return;
    }
    await setMode(process, "uia-auto");
    setNewApp("");
    toast({
      variant: "success",
      title: `${process} added`,
      description: "You can now choose what TypeEase AI does there.",
    });
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (rows ?? []).filter((r) => !q || r.name.toLowerCase().includes(q) || r.process.includes(q));
  }, [rows, query]);
  const recent = filtered.filter((r) => !r.locked && r.lastSeen !== null);
  const others = filtered.filter((r) => !r.locked && r.lastSeen === null);
  const locked = filtered.filter((r) => r.locked);
  // One line per app, also when an app has several programs.
  const allowed = preferences.selectedApps
    .filter(
      (process) =>
        !(rows ?? []).some((r) => r.also.includes(process) && preferences.selectedApps.includes(r.process)),
    )
    .map((process) => ({
      process,
      name: (rows ?? []).find((r) => r.process === process || r.also.includes(process))?.name ?? process,
      programs: programsOf(process, rows).filter((p) => preferences.selectedApps.includes(p)),
    }));
  const candidate = selectedAppCandidate(
    selectedApp,
    preferences.selectedApps,
    rows ?? [],
    selection.appRules,
  );

  return (
    <div className="space-y-7">
      <SectionIntro title="Apps" description="Choose where TypeEase AI works. Changes apply at once." />

      <SettingsGroup title="Where TypeEase AI works">
        <SettingRow
          title="Only in apps I choose"
          description="TypeEase AI ignores every other app, for writing and for voice shortcuts. The Voice typing window still opens."
          control={
            <Toggle
              aria-label="Only in apps I choose"
              checked={preferences.restrictToSelected}
              onCheckedChange={(value) => update({ path: "apps.restrictToSelected", value })}
            />
          }
        />
        {(preferences.restrictToSelected || preferences.selectedApps.length > 0) && (
          <div className="space-y-3 p-5">
            <div className="flex flex-wrap gap-2">
              <AppPicker
                label="App to allow"
                rows={rows ?? []}
                value={selectedApp}
                onChange={setSelectedApp}
                unavailable={(process) =>
                  selectedAppCandidate(process, preferences.selectedApps, rows ?? [], selection.appRules)
                    .reason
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
                        value: [
                          ...new Set([...preferences.selectedApps, ...programsOf(candidate.process, rows)]),
                        ],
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
              <p role="status" className="text-small text-fg-muted">
                {candidate.reason}
              </p>
            )}
            {preferences.selectedApps.length === 0 && (
              <p className="text-small text-fg-muted">
                No apps chosen yet, so TypeEase AI does not work in any app right now.
              </p>
            )}
            {allowed.map(({ process, name, programs }) => (
              <div key={process} className="flex items-center justify-between gap-3 text-small">
                <span className="min-w-0 break-words text-fg">
                  {name} <span className="font-mono text-fg-subtle">{programs.join(", ")}</span>
                </span>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Remove ${name}`}
                  onClick={() =>
                    update({
                      path: "apps.selectedApps",
                      value: preferences.selectedApps.filter((item) => !programs.includes(item)),
                    })
                  }
                >
                  Remove
                </Button>
              </div>
            ))}
            {preferences.selectedApps.length > 1 && (
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant={confirmReset ? "danger" : "ghost"}
                  onClick={async () => {
                    if (!confirmReset) {
                      setConfirmReset(true);
                      return;
                    }
                    await update({ path: "apps.selectedApps", value: [] });
                    setConfirmReset(false);
                  }}
                >
                  {confirmReset ? "Yes, remove all" : "Remove all"}
                </Button>
                {confirmReset && (
                  <Button size="sm" variant="secondary" onClick={() => setConfirmReset(false)}>
                    Cancel
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </SettingsGroup>

      <section className="space-y-2.5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0 flex-1 basis-72">
            <h3 className="text-small font-semibold text-fg">How each app is handled</h3>
            <p className="mt-0.5 text-small text-fg-subtle">
              Auto shows the Improve button. Auto + clipboard also copies your selection for a moment where an app needs
              it, then restores your clipboard.
            </p>
          </div>
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search apps"
            aria-label="Search apps"
            icon={<Search />}
            containerClassName="w-56"
          />
        </div>
      </section>

      {recent.length > 0 && <RuleList title="Recently used" rows={recent} onChange={setMode} />}
      <RuleList title={recent.length > 0 ? "Other apps" : undefined} rows={others} onChange={setMode} />
      {filtered.length === 0 && rows && (
        <p role="status" className="text-small text-fg-muted">
          No app matches this search.
        </p>
      )}

      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void addApp();
        }}
      >
        <Input
          value={newApp}
          onChange={(e) => setNewApp(e.target.value)}
          placeholder="Program name, such as slack.exe"
          aria-label="Program name to add"
          containerClassName="w-72"
        />
        <Button type="submit" variant="secondary">
          <Plus />
          Add another app
        </Button>
      </form>
      <p className="text-small text-fg-subtle">
        Apps that are not listed use Auto. Some apps do not share their selected text with other programs, so
        TypeEase AI may not work everywhere.
      </p>

      <Disclosure title="Starting action" description="What TypeEase AI does first when its window opens.">
        <SettingRow
          title="In every app"
          control={
            <WritingModeMenu
              label="Starting action in every app"
              value={preferences.globalWritingMode}
              onChange={(value) =>
                update({ path: "apps.globalWritingMode", value: DefaultWritingModeSchema.parse(value) })
              }
            />
          }
        />
        <SettingRow
          title="In one app"
          description="Choose the app, then its action."
          control={
            <div className="flex flex-wrap justify-end gap-2">
              <AppPicker
                label="App with its own action"
                rows={rows ?? []}
                value={writingApp}
                onChange={setWritingApp}
              />
              <WritingModeMenu
                label="Starting action in this app"
                allowGlobal
                disabled={!/^[^\\/:*?"<>|]+\.exe$/i.test(executable)}
                value={preferences.defaultWritingModes[executable] ?? ""}
                onChange={async (value) => {
                  const mode = value === "" ? null : DefaultWritingModeSchema.parse(value);
                  for (const process of programsOf(executable, rows))
                    if (!(await update({ path: "apps.defaultWritingModes", value: { process, mode } })))
                      return false;
                  return true;
                }}
              />
            </div>
          }
        />
      </Disclosure>

      {locked.length > 0 && (
        <Disclosure
          title="Always off, for your safety"
          description={`TypeEase AI never reads text in command windows and password managers (${locked.length} apps).`}
        >
          <ul className="grid gap-x-4 gap-y-2 p-5 text-small text-fg-muted sm:grid-cols-2">
            {locked.map((row) => (
              <li key={row.process} className="flex items-center gap-2">
                <Lock className="size-3.5 shrink-0 text-fg-subtle" aria-hidden="true" />
                {row.name}
              </li>
            ))}
          </ul>
        </Disclosure>
      )}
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
              placeholder="Search apps"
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
            item(manual.data, "Use this program", unavailable?.(manual.data))}
          {!matches.length && !manual.success && (
            <p role="status" className="px-3 py-2 text-small text-fg-muted">
              No matches. You can type a program name, such as notepad.exe.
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
  const options = [...(allowGlobal ? [{ id: "", label: "Same as in every app" }] : []), ...ALL_ACTIONS];
  const choose = async (next: string) => {
    close();
    anchor.current?.focus();
    if (next === value) return;
    setSaving(true);
    try {
      if (!(await onChange(next))) throw new Error("Settings update failed");
    } catch {
      toast({
        variant: "danger",
        title: "The starting action could not be saved",
        description: "Please try again.",
      });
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
        {options.find((option) => option.id === value)?.label ?? "Choose an action"}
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
  title?: string;
  rows: AppRuleRow[];
  onChange: (process: string, mode: AppMode | null) => Promise<void>;
}) {
  if (rows.length === 0) return null;
  return (
    <section className="space-y-2.5">
      {title && <h4 className="text-label font-medium text-fg-muted">{title}</h4>}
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
    <div className="flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-3">
      <span
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-md border border-line-subtle text-small font-semibold",
          "bg-accent-soft text-accent-fg",
        )}
        aria-hidden="true"
      >
        {row.name.charAt(0).toUpperCase()}
      </span>
      <div className="min-w-0 flex-1">
        <p className="flex items-center gap-2 text-body font-medium text-fg">
          <span className="min-w-0 break-words">{row.name}</span>
          {row.source === "user" && (
            <Badge size="sm" variant="accent">
              Custom
            </Badge>
          )}
        </p>
        <p className="truncate text-small text-fg-subtle">
          <span className="font-mono">{row.process}</span>
          {row.lastSeen ? ` · used ${relativeTime(row.lastSeen)}` : ""}
        </p>
      </div>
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
      {/* The full note, never cut off: it says what was tested and when the clipboard is used. */}
      {row.note && <p className="basis-full pl-12 text-small text-fg-subtle">{row.note}</p>}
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
