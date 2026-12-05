/**
 * TypeEase AI - History.
 *
 * Stage 1 provides the search and filter interface with an honest empty state.
 * Storage and real entries arrive in a later stage; nothing is recorded yet.
 */
import { useEffect, useRef, useState } from "react";
import {
  CalendarDays,
  ChevronDown,
  Copy,
  Download,
  HardDrive,
  History as HistoryIcon,
  Search,
  SearchX,
  ShieldCheck,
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

const FILTERS = ["All", "Improve", "Grammar", "Tone", "Translate", "Shorten"] as const;
type Filter = (typeof FILTERS)[number];

export function HistoryScreen() {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<Filter>("All");
  const searchRef = useRef<HTMLInputElement>(null);
  const focusRequest = useStore((s) => s.searchFocusRequest);
  const openSettings = useStore((s) => s.openSettings);
  const keepHistory = useSettingsStore((s) => s.settings.privacy.keepHistory);

  useEffect(() => {
    if (focusRequest > 0) searchRef.current?.focus();
  }, [focusRequest]);

  const filtersActive = query.trim() !== "" || filter !== "All";
  const clear = () => {
    setQuery("");
    setFilter("All");
    searchRef.current?.focus();
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="History"
        description="Every improvement you make with TypeEase AI, searchable and ready to reuse."
        actions={
          <Button variant="secondary" disabled title="Available once history is recorded">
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

        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by action">
          {FILTERS.map((name) => (
            <Chip key={name} size="sm" selected={filter === name} onClick={() => setFilter(name)}>
              {name}
            </Chip>
          ))}
          <span className="mx-1 h-4 w-px bg-line" aria-hidden="true" />
          <Button variant="ghost" size="sm" disabled title="Date filtering arrives with history">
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
            <span className="font-medium tabular-nums text-fg">0</span> entries
          </p>
          <p className="text-label text-fg-subtle">Newest first</p>
        </div>
        {filtersActive ? (
          <EmptyState
            icon={<SearchX />}
            title="No matching entries"
            description="Nothing in your history matches these filters yet. Try a different search or clear the filters."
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
            description={
              keepHistory
                ? "Once the writing assistant is available, each text you improve will be saved here on this device."
                : "History is turned off. Turn it on in Privacy settings to keep a record of your improvements."
            }
            action={
              <Button variant="secondary" size="sm" onClick={() => openSettings("privacy")}>
                <ShieldCheck />
                History & privacy settings
              </Button>
            }
          />
        )}
      </Card>

      <section aria-labelledby="history-how">
        <h2 id="history-how" className="mb-3 text-heading font-semibold text-fg">
          How writing history will work
        </h2>
        <div className="grid gap-3 md:grid-cols-3">
          <InfoCard
            icon={HardDrive}
            title="Stored on this device"
            body="Entries stay on your PC. Nothing is uploaded to build your history."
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

function InfoCard({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  return (
    <Card padding="sm" className="h-full">
      <Icon className="size-4 text-accent-fg" aria-hidden="true" />
      <h3 className="mt-3 text-body font-medium text-fg">{title}</h3>
      <p className="mt-1 text-small text-fg-muted">{body}</p>
    </Card>
  );
}
