/**
 * TypeEase AI - Settings → AI presentational parts (Stage 8). Props in, markup out: no IPC, no global
 * state, so they render (and are tested) without Electron. The container lives in AiSection.tsx.
 *
 * Layout adapts to the Settings column width with container queries (the column is ~376 px wide at the
 * minimum window and ~810 px at most), not to the window width.
 */
import { accessSummary } from "./access";
import type { ReactNode } from "react";
import { Check, Cpu, Plug, Search, ServerCog, Sparkles } from "lucide-react";
import { Badge } from "../../../../../../shared/ui/Badge";
import { Button } from "../../../../../../shared/ui/Button";
import { Card } from "../../../../../../shared/ui/Card";
import { EmptyState } from "../../../../../../shared/ui/EmptyState";
import { Skeleton } from "../../../../../../shared/ui/Skeleton";
import { cn } from "../../../../../../shared/ui/cn";
import type { ConnectionState, ModelMeta } from "../../../../../../shared/ai/providers";
import {
  CONNECTION_BADGE,
  MODEL_FILTERS,
  PRICING_BADGE,
  PROTOCOL_LABEL,
  type ModelFilter,
  type ProviderGroup,
  type ProviderView,
  formatContext,
  formatPrice,
  modelVendor,
} from "./model";

/** A provider's initial on a neutral tile (no official logos are bundled or downloaded). */
export function ProviderGlyph({ name, size = "md" }: { name: string; size?: "sm" | "md" | "lg" }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        "flex shrink-0 items-center justify-center rounded-lg border border-line bg-surface-3 font-semibold text-fg-muted",
        size === "sm" && "size-7 text-label",
        size === "md" && "size-9 text-small",
        size === "lg" && "size-11 text-heading",
      )}
    >
      {name
        .replace(/[^\p{L}\p{N}]/gu, "")
        .slice(0, 1)
        .toUpperCase() || "?"}
    </span>
  );
}

export function ConnectionBadge({ connection }: { connection: ConnectionState }) {
  const badge = CONNECTION_BADGE[connection];
  return (
    <Badge variant={badge.variant} size="sm" dot className="shrink-0" data-connection={connection}>
      {badge.label}
    </Badge>
  );
}

/** Section heading used across the page (consistent hierarchy). */
export function SectionHeading({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-heading font-semibold text-fg">{title}</h3>
        {description && <p className="mt-0.5 text-small text-fg-muted">{description}</p>}
      </div>
      {action}
    </div>
  );
}

// ---- Section A: default provider ---------------------------------------------------------------------

export function DefaultProviderCard({
  view,
  changeProvider,
  onChangeModel,
  onSetUp,
}: {
  view: ProviderView;
  /** The "Change provider" control (a menu owned by the container). */
  changeProvider: ReactNode;
  onChangeModel: () => void;
  onSetUp: () => void;
}) {
  const { status } = view;
  return (
    <Card padding="none" className="overflow-hidden" data-testid="default-provider">
      <div className="flex flex-wrap items-start gap-4 p-5">
        <ProviderGlyph name={view.name} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-label font-medium text-fg-subtle">Default AI provider</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-2">
            <span className="text-title font-semibold text-fg" data-testid="default-provider-name">
              {view.name}
            </span>
            <ConnectionBadge connection={status.connection} />
          </div>
          <p className="mt-1 text-small text-fg-muted">{view.provider.description}</p>
          {status.configured && (
            <p role="status" className="mt-2 text-small text-fg">{accessSummary(status)}</p>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line-subtle bg-surface-2/40 px-5 py-3">
        <div className="min-w-0 flex-1">
          <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">Model</p>
          {status.selectedModel ? (
            <p
              className="truncate font-mono text-small text-fg"
              title={status.selectedModel}
              data-testid="default-model"
            >
              {status.selectedModel}
            </p>
          ) : (
            <p className="text-small text-fg-muted" data-testid="default-model">
              No model selected yet
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {status.configured ? (
            <>
              {changeProvider}
              <Button variant="secondary" size="sm" onClick={onChangeModel}>
                <Cpu aria-hidden="true" />
                Change model
              </Button>
            </>
          ) : (
            <>
              {changeProvider}
              <Button size="sm" onClick={onSetUp}>
                <Plug aria-hidden="true" />
                Set up {view.name}
              </Button>
            </>
          )}
        </div>
      </div>
    </Card>
  );
}

// ---- Section B: connected providers ------------------------------------------------------------------

export function ConnectedProviders({
  views,
  onConfigure,
  onSetDefault,
}: {
  views: ProviderView[];
  onConfigure: (id: string) => void;
  onSetDefault: (id: string) => void;
}) {
  if (views.length === 0) {
    return (
      <Card padding="none" className="flex items-center gap-3 px-4 py-3.5" data-testid="connected-empty">
        <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-fg-subtle">
          <Plug className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0">
          <p className="text-small font-medium text-fg">No provider keys saved yet</p>
          <p className="text-caption text-fg-subtle">
            Configure a provider below with your own API key. Keys are encrypted with Windows.
          </p>
        </div>
      </Card>
    );
  }
  return (
    <Card padding="none" className="divide-y divide-line-subtle" data-testid="connected-providers">
      {views.map((view) => (
        <div
          key={view.provider.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
          data-testid={`connected-${view.provider.id}`}
        >
          <ProviderGlyph name={view.name} size="sm" />
          <div className="min-w-[9rem] flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-small font-medium text-fg">{view.name}</span>
              {view.isDefault && (
                <Badge variant="accent" size="sm">
                  Default
                </Badge>
              )}
            </div>
            <p
              className="truncate font-mono text-caption text-fg-subtle"
              title={view.status.selectedModel ?? ""}
            >
              {view.status.selectedModel ?? "No model selected"}
            </p>
          </div>
          <ConnectionBadge connection={view.status.connection} />
          <div className="flex items-center gap-1.5">
            {!view.isDefault && (
              <Button variant="ghost" size="sm" onClick={() => onSetDefault(view.provider.id)}>
                Make default
              </Button>
            )}
            <Button variant="secondary" size="sm" onClick={() => onConfigure(view.provider.id)}>
              Configure
            </Button>
          </div>
        </div>
      ))}
    </Card>
  );
}

// ---- Section C: available providers ------------------------------------------------------------------

export function AvailableProviders({
  groups,
  onConfigure,
}: {
  groups: ProviderGroup[];
  onConfigure: (id: string) => void;
}) {
  if (groups.length === 0) {
    return (
      <p className="text-small text-fg-muted" data-testid="available-empty">
        Every provider has a saved key.
      </p>
    );
  }
  return (
    <div className="space-y-6" data-testid="available-providers">
      {groups.map((group) => (
        <div key={group.category} className="@container">
          <div className="mb-2.5 flex items-center gap-2">
            {group.category === "custom" ? (
              <ServerCog className="size-4 text-fg-subtle" aria-hidden="true" />
            ) : (
              <Sparkles className="size-4 text-fg-subtle" aria-hidden="true" />
            )}
            <h4 className="text-small font-semibold text-fg">{group.title}</h4>
            <span className="text-caption text-fg-subtle">· {group.description}</span>
          </div>
          <div className="grid grid-cols-1 gap-3 @lg:grid-cols-2">
            {group.providers.map((view) => (
              <AvailableProviderCard key={view.provider.id} view={view} onConfigure={onConfigure} />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export function AvailableProviderCard({
  view,
  onConfigure,
}: {
  view: ProviderView;
  onConfigure: (id: string) => void;
}) {
  const { provider } = view;
  return (
    <Card padding="none" className="flex h-full flex-col gap-3 p-4" data-testid={`available-${provider.id}`}>
      <div className="flex items-start gap-3">
        <ProviderGlyph name={view.name} />
        <div className="min-w-0 flex-1">
          <h5 className="text-small font-semibold text-fg">{view.name}</h5>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge variant="outline" size="sm">
              {PROTOCOL_LABEL[provider.protocol]}
            </Badge>
            {provider.hasFreeOption && (
              <Badge variant="success" size="sm">
                Check plan
              </Badge>
            )}
          </div>
        </div>
      </div>
      {/* Full description: never truncated. */}
      <p className="flex-1 text-small text-fg-muted">{provider.description}</p>
      <div>
        <Button variant="secondary" size="sm" onClick={() => onConfigure(provider.id)}>
          Configure
        </Button>
      </div>
    </Card>
  );
}

// ---- Model selector ---------------------------------------------------------------------------------

export function ModelFilters({
  filter,
  counts,
  onChange,
}: {
  filter: ModelFilter;
  counts: Record<ModelFilter, number>;
  onChange: (filter: ModelFilter) => void;
}) {
  return (
    <div
      role="radiogroup"
      aria-label="Filter models by price"
      className="flex gap-0.5 rounded-lg bg-surface-2 p-0.5"
    >
      {MODEL_FILTERS.map((option) => (
        <button
          key={option}
          type="button"
          role="radio"
          aria-checked={filter === option}
          onClick={() => onChange(option)}
          className={cn(
            "h-7 rounded-md px-2.5 text-label font-medium capitalize transition-colors duration-150",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
            filter === option ? "bg-surface-3 text-fg shadow-sm" : "text-fg-muted hover:text-fg",
          )}
        >
          {option} <span className="text-fg-subtle">{counts[option]}</span>
        </button>
      ))}
    </div>
  );
}

export function ModelList({
  models,
  selectedId,
  providerName,
  loading,
  emptyMessage,
  onSelect,
}: {
  models: ModelMeta[];
  selectedId: string | null;
  providerName: string;
  loading: boolean;
  emptyMessage: string;
  onSelect: (id: string) => void;
}) {
  if (loading && models.length === 0) {
    return (
      <div className="space-y-1.5 py-1" aria-busy="true" aria-label="Loading models">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12" />
        ))}
      </div>
    );
  }
  if (models.length === 0) {
    return <EmptyState compact icon={<Search />} title="No models to show" description={emptyMessage} />;
  }
  return (
    <ul role="listbox" aria-label="Models" className="space-y-0.5" data-testid="model-list">
      {models.map((model) => (
        <ModelRow
          key={model.id}
          model={model}
          providerName={providerName}
          selected={model.id === selectedId}
          onSelect={() => onSelect(model.id)}
        />
      ))}
    </ul>
  );
}

export function ModelRow({
  model,
  providerName,
  selected,
  onSelect,
}: {
  model: ModelMeta;
  providerName: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const price = PRICING_BADGE[model.pricing];
  const context = formatContext(model.contextLength);
  const priceLine = formatPrice(model);
  return (
    <li role="option" aria-selected={selected}>
      <button
        type="button"
        onClick={onSelect}
        className={cn(
          "flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors duration-150",
          "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
          selected ? "bg-accent-soft" : "hover:bg-overlay",
        )}
      >
        <span className="mt-0.5 flex size-4 shrink-0 items-center justify-center">
          {selected && <Check className="size-3.5 text-accent-fg" aria-hidden="true" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
            <span className={cn("text-small", selected ? "font-medium text-fg" : "text-fg")}>
              {model.name}
            </span>
            {selected && <span className="text-caption font-medium text-accent-fg">Selected</span>}
          </span>
          <span className="block truncate font-mono text-caption text-fg-subtle" title={model.id}>
            {model.id}
          </span>
          <span className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-fg-subtle">
            <span>{modelVendor(model, providerName)}</span>
            {context && <span>· {context} context</span>}
            {priceLine && <span>· {priceLine}</span>}
            <span>
              · {model.source === "discovery" ? "Listed by provider" : "Suggested (not verified)"}
            </span>
          </span>
        </span>
        <Badge variant={price.variant} size="sm" className="mt-0.5 shrink-0" data-pricing={model.pricing}>
          {price.label}
        </Badge>
      </button>
    </li>
  );
}
