/**
 * TypeEase AI - History screen (Stage 9).
 *
 * Full-text search with debounce, language/mode/app filters, paginated rows,
 * expandable entry details, copy and delete per entry. History off = placeholder.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Copy,
  Download,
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
import { Chip } from "../../../../shared/ui/Chip";
import { EmptyState } from "../../../../shared/ui/EmptyState";
import { Input } from "../../../../shared/ui/Input";
import { Kbd } from "../../../../shared/ui/Kbd";
import { PageHeader } from "../../components/PageHeader";
import { useSettingsStore } from "../../stores/settingsStore";
import { useStore } from "../../stores/uiStore";
import { useToast } from "../../../../shared/ui/Toast";
import { cn } from "../../../../shared/ui/cn";
import type { HistoryEntry, HistoryListParams } from "../../../../shared/types/history";

const PAGE_SIZE = 50;

const FILTER_MODES = ["All", "Improve", "Grammar", "Translate", "Concise", "Formal", "Casual"] as const;
type FilterMode = (typeof FILTER_MODES)[number];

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
  const [filterMode, setFilterMode] = useState<FilterMode>("All");
  const [entries, setEntries] = useState<HistoryEntry[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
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

  // Reset pagination when filters change
  useEffect(() => {
    setOffset(0);
  }, [debouncedQuery, filterMode]);

  useEffect(() => {
    if (focusRequest > 0) searchRef.current?.focus();
  }, [focusRequest]);

  const fetchEntries = useCallback(async (params: HistoryListParams, replace: boolean) => {
    setLoading(true);
    try {
      const result = await window.electronAPI.history.list(params);
      setEntries((prev) => (replace ? result.entries : [...prev, ...result.entries]));
      setTotal(result.total);
    } catch {
      // Keep previous entries on error
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!keepHistory) return;
    const params: HistoryListParams = {
      query: debouncedQuery.trim() || undefined,
      filterMode: filterMode !== "All" ? filterMode.toLowerCase() : undefined,
      limit: PAGE_SIZE,
      offset: 0,
    };
    void fetchEntries(params, true);
  }, [debouncedQuery, filterMode, keepHistory, fetchEntries]);

  async function loadMore() {
    const nextOffset = offset + PAGE_SIZE;
    setOffset(nextOffset);
    const params: HistoryListParams = {
      query: debouncedQuery.trim() || undefined,
      filterMode: filterMode !== "All" ? filterMode.toLowerCase() : undefined,
      limit: PAGE_SIZE,
      offset: nextOffset,
    };
    await fetchEntries(params, false);
  }

  async function handleDelete(id: string) {
    try {
      await window.electronAPI.history.delete(id);
      setEntries((prev) => prev.filter((e) => e.id !== id));
      setTotal((t) => t - 1);
      if (expandedId === id) setExpandedId(null);
      toast({ title: "Entry deleted.", variant: "success" });
    } catch {
      toast({ title: "Could not delete entry.", variant: "danger" });
    }
  }

  async function handleCopy(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast({ title: "Copied to clipboard." });
    } catch {
      toast({ title: "Could not copy.", variant: "danger" });
    }
  }

  const filtersActive = query.trim() !== "" || filterMode !== "All";
  const clear = () => {
    setQuery("");
    setFilterMode("All");
    searchRef.current?.focus();
  };

  const hasMore = entries.length < total;

  return (
    <div className="space-y-6">
      <PageHeader
        title="History"
        description="Every improvement you make with TypeEase AI, searchable and ready to reuse."
        actions={
          <Button variant="secondary" disabled title="Export coming soon">
            <Download />
            Export
          </Button>
        }
      />

      <div className="space-y-3">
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

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by mode">
          {FILTER_MODES.map((name) => (
            <Chip key={name} size="sm" selected={filterMode === name} onClick={() => setFilterMode(name)}>
              {name}
            </Chip>
          ))}
          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
          <Button variant="ghost" size="sm" disabled title="Date filtering coming soon">
            <CalendarDays />
            Any time
            <ChevronDown className="opacity-60" />
          </Button>
          <div className="flex-1" />
          {filtersActive && (
            <Button variant="ghost" size="sm" onClick={clear}>
              Clear filters
            </Button>
          )}
        </div>
      </div>

      <Card padding="none">
        <div className="flex items-center justify-between border-b border-line-subtle px-5 py-3">
          <p className="text-small text-fg-muted">
            <span className="font-medium tabular-nums text-fg">{keepHistory ? total : 0}</span> entries
          </p>
          <p className="text-label text-fg-subtle">Newest first</p>
        </div>

        {!keepHistory ? (
          <EmptyState
            icon={<ShieldCheck />}
            title="History is turned off"
            description="Turn on writing history in Privacy settings to keep a record of your improvements on this device."
            action={
              <Button variant="secondary" size="sm" onClick={() => openSettings("privacy")}>
                <ShieldCheck />
                History & privacy settings
              </Button>
            }
          />
        ) : entries.length === 0 && !loading ? (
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
              description="Each text you improve will be saved here on this device."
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

        {hasMore && keepHistory && (
          <div className="border-t border-line-subtle px-5 py-3">
            <Button variant="secondary" size="sm" onClick={() => void loadMore()} loading={loading}>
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
            title="Stored on this device"
            body="Entries stay on your PC. Nothing is uploaded."
          />
          <InfoCard
            icon={Copy}
            title="Search and reuse"
            body="Find a past edit by its words or action and copy the original or improved version."
          />
          <InfoCard
            icon={ShieldCheck}
            title="You stay in control"
            body="Turn history off at any time, delete single entries, or clear everything."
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
  onCopy: (text: string) => void;
  onDelete: (id: string) => void;
}

function HistoryRow({ entry, expanded, onToggle, onCopy, onDelete }: HistoryRowProps) {
  const [deleting, setDeleting] = useState(false);

  async function handleDelete() {
    setDeleting(true);
    await onDelete(entry.id);
    setDeleting(false);
  }

  const modeLabel = entry.variation_label
    ? `${entry.mode} · ${entry.variation_label}`
    : entry.mode;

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
            <span className="text-label font-medium capitalize text-accent-fg">{modeLabel}</span>
            {entry.input_language && (
              <span className="text-label text-fg-subtle">{entry.input_language}</span>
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
                  onClick={() => onCopy(entry.original_text)}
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
                  onClick={() => onCopy(entry.result_text)}
                >
                  <Copy />
                  Copy improved
                </Button>
              </div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-line-subtle pt-3">
            <div className="flex flex-wrap gap-3 text-label text-fg-subtle">
              <span>Action: <span className="text-fg capitalize">{entry.action}</span></span>
              {entry.output_language && entry.output_language !== entry.input_language && (
                <span>Translated to: <span className="text-fg">{entry.output_language}</span></span>
              )}
            </div>
            <Button
              variant="danger"
              size="sm"
              onClick={() => void handleDelete()}
              loading={deleting}
            >
              <Trash2 />
              Delete
            </Button>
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
