/**
 * TypeEase AI - History screen (Stage 9).
 *
 * Full-text search with debounce, language/mode/app filters, paginated rows,
 * expandable entry details, copy and delete per entry. History off = placeholder.
 */
import { HistoryConfirmation } from "./HistoryConfirmation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronUp,
  Copy,
  HardDrive,
  History as HistoryIcon,
  Search,
  SearchX,
  ShieldCheck,
  Trash2,
  X,
  type LucideIcon,
} from "lucide-react";
import { Button, IconButton } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { Input } from "../../../../shared/ui/Input";
import { Kbd } from "../../../../shared/ui/Kbd";
import { PageHeader } from "../../components/PageHeader";
import { useSettingsStore } from "../../stores/settingsStore";
import { useStore } from "../../stores/uiStore";
import { useToast } from "../../../../shared/ui/Toast";
import { cn } from "../../../../shared/ui/cn";
import type { HistoryEntry, HistoryListParams } from "../../../../shared/types/history";
import { actionName, languageName, modeName } from "../../../../shared/ai/labels";

const PAGE_SIZE = 50;

type Options = Awaited<ReturnType<typeof window.electronAPI.history.stats>>;

function formatDate(ms: number): string {
  const d = new Date(ms);
  const now = new Date();
  const diff = now.getTime() - ms;
  if (diff < 60_000) return "Just now";
  if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}m ago`;
  if (diff < 86_400_000) return `${Math.floor(diff / 3_600_000)}h ago`;
  const sameYear = d.getFullYear() === now.getFullYear();
  return d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: sameYear ? undefined : "numeric" });
}

export function HistoryScreen() {
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [filterMode, setFilterMode] = useState("");
  const [app, setApp] = useState("");
  const [language, setLanguage] = useState("");
  const [days, setDays] = useState("");
  const [options, setOptions] = useState<Options>();
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const focusRequest = useStore((s) => s.searchFocusRequest);
  const openSettings = useStore((s) => s.openSettings);
  const keepHistory = useSettingsStore((s) => s.settings.privacy.keepHistory);
  const { toast } = useToast();

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (focusRequest > 0) searchRef.current?.focus();
  }, [focusRequest]);

  const fetchEntries = useCallback(async (offset = 0) => {
    const id = ++requestId.current;
    setLoading(true);
    setError("");
    const params: HistoryListParams = {
      query: debouncedQuery.trim() || undefined, filterMode: filterMode || undefined,
      filterLanguage: language || undefined, filterAppId: app || undefined,
      filterDays: days ? Number(days) : undefined, limit: PAGE_SIZE, offset,
    };
    try {
      const [result, distinct] = await Promise.all([
        window.electronAPI.history.list(params),
        offset === 0 ? window.electronAPI.history.stats() : undefined,
      ]);
      if (id !== requestId.current) return;
      if (distinct) setOptions(distinct);
      setEntries((prev) => offset ? [...prev, ...result.entries] : result.entries);
      setTotal(result.total);
    } catch (cause) {
      if (id === requestId.current) setError(String(cause).includes("DATABASE_UNAVAILABLE")
        ? "Your saved history is not available" : "Your history could not be loaded");
    } finally {
      if (id === requestId.current) setLoading(false);
    }
  }, [app, days, debouncedQuery, filterMode, language]);

  useEffect(() => {
    const generation = requestId;
    setEntries([]);
    setExpandedId(null);
    setTotal(0);
    if (keepHistory) void fetchEntries();
    else setOptions(undefined);
    return () => { generation.current++; };
  }, [fetchEntries, keepHistory]);

  async function handleDelete(id: string) {
    try {
      if (!await window.electronAPI.history.delete(id)) throw new Error("Entry missing");
      await fetchEntries();
      searchRef.current?.focus();
      if (expandedId === id) setExpandedId(null);
      toast({ title: "Entry deleted.", variant: "success" });
    } catch {
      toast({ title: "Could not delete entry.", variant: "danger" });
    }
  }

  async function handleCopy(id: string, field: "original" | "result") {
    try {
      if (!await window.electronAPI.history.copy(id, field)) throw new Error("Not copied");
      toast({ title: "Copied to clipboard.", variant: "success" });
    } catch {
      toast({ title: "Could not copy.", description: "The clipboard may be busy. Try again.", variant: "danger" });
    }
  }

  const filtersActive = query.trim() !== "" || Boolean(filterMode || days || language || app);
  const clear = () => {
    setQuery("");
    setFilterMode("");
    setLanguage("");
    setApp("");
    setDays("");
    searchRef.current?.focus();
  };

  const hasMore = entries.length < total;

  return (
    <div className="space-y-6">
      <PageHeader
        title="History"
        description="Your edits, saved on this PC when you choose Copy or Apply."
      />

      {keepHistory && <div className="space-y-3">
        <Input
          ref={searchRef}
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === "Escape" && setQuery("")}
          placeholder="Search original or improved text"
          aria-label="Search history"
          icon={<Search />}
          containerClassName="h-10"
          trailing={
            query ? (
              <IconButton
                label="Clear search"
                size="icon-sm"
                className="-mr-2 size-7"
                onClick={() => setQuery("")}
              >
                <X />
              </IconButton>
            ) : (
              <span className="flex items-center gap-1" aria-hidden="true">
                <Kbd>Ctrl</Kbd>
                <Kbd>K</Kbd>
              </span>
            )
          }
        />

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="History filters">
          <select className="rounded-md border border-line bg-surface-1 px-2 py-1 text-small text-fg" aria-label="Action" value={filterMode} onChange={(e) => setFilterMode(e.target.value)}>
            <option value="">All actions</option>
            {options?.distinctModes.map((v) => <option key={v} value={v}>{modeName(v)}</option>)}
          </select>
          <select className="rounded-md border border-line bg-surface-1 px-2 py-1 text-small text-fg" aria-label="Language" value={language} onChange={(e) => setLanguage(e.target.value)}>
            <option value="">All languages</option>
            {options?.distinctLanguages.map((v) => <option key={v} value={v}>{languageName(v)}</option>)}
          </select>
          <select className="rounded-md border border-line bg-surface-1 px-2 py-1 text-small text-fg" aria-label="Application" value={app} onChange={(e) => setApp(e.target.value)}>
            <option value="">All apps</option>
            {options?.distinctApps.map((v) => <option key={v.app_id} value={v.app_id}>{v.app_name}</option>)}
          </select>
          <select className="rounded-md border border-line bg-surface-1 px-2 py-1 text-small text-fg" aria-label="Date" value={days} onChange={(e) => setDays(e.target.value)}>
            <option value="">Any time</option>
            {[1, 7, 30, 90].map((n) => <option key={n} value={n}>{n === 1 ? "Last 24 hours" : `Last ${n} days`}</option>)}
          </select>
          <div className="flex-1" />
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
      </div>}

      <Card padding="none">
        {keepHistory && <div className="flex items-center justify-between border-b border-line-subtle px-5 py-3">
          <p className="text-small text-fg-muted">
            <span className="font-medium tabular-nums text-fg">{!error && !loading ? total + (total === 1 ? " entry" : " entries") : ""}</span>
          </p>
          <p className="text-label text-fg-subtle">Newest first</p>
        </div>}

        {!keepHistory ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="History is turned off"
            description="New edits are not saved. Earlier entries are hidden until you turn history on again. You can delete them in Privacy."
            action={
              <Button variant="secondary" size="sm" onClick={() => openSettings("privacy")}>
                <ShieldCheck />
                History & privacy settings
              </Button>
            }
          />
        ) : error ? (
          <EmptyState icon={<HardDrive />} title={error} description="Try again. If it keeps happening, restart TypeEase AI."
            action={<Button onClick={() => void fetchEntries()}>Retry</Button>} />
        ) : loading && entries.length === 0 ? (
          <p role="status" className="p-5 text-fg-muted">Loading history…</p>
        ) : entries.length === 0 ? (
          filtersActive ? (
            <EmptyState
              icon={<SearchX />}
              title="No matching entries"
              description="Nothing in your history matches these filters. Try a different search or clear the filters."
              action={
                <Button variant="secondary" size="sm" onClick={clear}>
                  Clear filters
                </Button>
              }
            />
          ) : (
            <EmptyState
              icon={<HistoryIcon />}
              title="No writing history yet"
              description="When you copy or apply an edit, the original and the result appear here."
            />
          )
        ) : (
          <ul role="list" aria-label="History entries">
            {entries.map((entry) => (
              <HistoryRow
                key={entry.id}
                entry={entry}
                expanded={expandedId === entry.id}
                onToggle={() => setExpandedId(expandedId === entry.id ? null : entry.id)}
                onCopy={handleCopy}
                onDelete={handleDelete}
              />
            ))}
          </ul>
        )}

        {hasMore && keepHistory && !error && (
          <div className="border-t border-line-subtle px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => void fetchEntries(entries.length)} loading={loading}>
              Load more
            </Button>
          </div>
        )}
      </Card>

      <section aria-labelledby="history-how">
        <h2 id="history-how" className="mb-3 text-heading font-semibold text-fg">
          How writing history works
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <InfoCard
            icon={HardDrive}
            title="Stored on this PC"
            body="History is saved without encryption. When you improve text, it is also sent to your AI provider."
          />
          <InfoCard
            icon={Copy}
            title="Search and reuse"
            body="Copy puts text on the Windows clipboard, where clipboard history and other apps may keep it."
          />
          <InfoCard
            icon={ShieldCheck}
            title="You stay in control"
            body="Delete single entries here. In Privacy you choose how long history is kept, or clear all of it."
          />
        </div>
      </section>
    </div>
  );
}

interface HistoryRowProps {
  entry: HistoryEntry;
  expanded: boolean;
  onToggle: () => void;
  onCopy: (id: string, field: "original" | "result") => void;
  onDelete: (id: string) => void;
}

function HistoryRow({ entry, expanded, onToggle, onCopy, onDelete }: HistoryRowProps) {
  // "same" means that the language was kept, so there is no translation to report.
  const translatedTo = entry.output_language !== "same" && entry.output_language !== entry.input_language
    ? languageName(entry.output_language)
    : null;
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    await onDelete(entry.id);
    setDeleting(false);
  }

  return (
    <li className="border-b border-line-subtle last:border-0">
      <button
        type="button"
        className={cn(
          "flex w-full items-start gap-4 px-5 py-4 text-left transition-colors hover:bg-overlay",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent",
        )}
        onClick={onToggle}
        aria-expanded={expanded}
      >
        <div className="min-w-0 flex-1">
          <div className="mb-1 flex flex-wrap items-center gap-2">
            <span className="text-label font-medium text-accent-fg">{actionName(entry.mode, entry.variation_label)}</span>
            {entry.input_language && (
              <span className="text-label text-fg-subtle">{languageName(entry.input_language)}</span>
            )}
            <span className="text-label text-fg-subtle">{entry.app_name}</span>
            <span className="ml-auto text-label text-fg-subtle">{formatDate(entry.created_at)}</span>
          </div>
          <p className="line-clamp-2 text-small text-fg-muted">
            {entry.result_text || entry.original_text}
          </p>
        </div>
        {expanded ? (
          <ChevronUp className="mt-1 size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
        ) : (
          <ChevronDown className="mt-1 size-4 shrink-0 text-fg-subtle" aria-hidden="true" />
        )}
      </button>

      {expanded && (
        <div className="border-t border-line-subtle bg-surface-1 px-5 py-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <p className="mb-1.5 text-label font-medium text-fg-muted">Original</p>
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-small text-fg">
                {entry.original_text}
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onCopy(entry.id, "original")}
                >
                  <Copy />
                  Copy original
                </Button>
              </div>
            </div>
            <div>
              <p className="mb-1.5 text-label font-medium text-fg-muted">Improved</p>
              <p className="rounded-lg border border-line bg-surface-2 px-3 py-2.5 text-small text-fg">
                {entry.result_text}
              </p>
              <div className="mt-2 flex gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onCopy(entry.id, "result")}
                >
                  <Copy />
                  Copy improved
                </Button>
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-line-subtle pt-3">
            <div className="flex flex-wrap gap-3 text-label text-fg-subtle">
              <span>Used with: <span className="text-fg">{entry.action === "applied" ? "Apply" : "Copy"}</span></span>
              {translatedTo && <span>Translated to: <span className="text-fg">{translatedTo}</span></span>}
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={() => setConfirming(true)}
              loading={deleting}
            >
              <Trash2 />
              Delete
            </Button>
            {confirming && <HistoryConfirmation title="Delete this entry?" detail="This deletes the original and the result from this PC. You cannot undo this." confirm="Delete" close={ok => {setConfirming(false); if(ok) void handleDelete();}}/>}
          </div>
        </div>
      )}
    </li>
  );
}

function InfoCard({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <Card padding="sm" className="h-full">
      <Icon className="size-4 text-accent-fg" aria-hidden="true" />
      <h3 className="mt-3 text-body font-medium text-fg">{title}</h3>
      <p className="mt-1 text-small text-fg-muted">{body}</p>
    </Card>
  );
}
