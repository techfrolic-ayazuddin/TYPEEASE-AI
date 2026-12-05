/**
 * TypeEase AI - Settings → AI (Stage 7): multi-provider. Pick a default provider and model, connect
 * providers with your own API keys (encrypted by the main process; the renderer only ever sees a masked
 * key), discover models with free/paid filters, and test each connection. All data comes over IPC.
 */
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { Input } from "../../../../../shared/ui/Input";
import { useToast } from "../../../../../shared/ui/Toast";
import { cn } from "../../../../../shared/ui/cn";
import type {
  AIState,
  ConnectionState,
  ModelCatalog,
  ModelMeta,
  PricingTier,
  ProviderDescriptor,
  ProviderStatus,
} from "../../../../../shared/ai/providers";
import { SectionIntro } from "../SettingsPrimitives";

const CONNECTION_BADGE: Record<
  ConnectionState,
  { label: string; variant: "neutral" | "accent" | "success" | "warning" | "danger" }
> = {
  "not-configured": { label: "Not configured", variant: "neutral" },
  untested: { label: "Connected key", variant: "accent" },
  testing: { label: "Testing…", variant: "accent" },
  connected: { label: "Connected", variant: "success" },
  invalid: { label: "Invalid key", variant: "danger" },
  failed: { label: "Failed", variant: "warning" },
  offline: { label: "Offline", variant: "warning" },
};

const PRICING_BADGE: Record<PricingTier, { label: string; variant: "success" | "warning" | "neutral" }> = {
  free: { label: "FREE", variant: "success" },
  paid: { label: "PAID", variant: "warning" },
  unknown: { label: "UNKNOWN", variant: "neutral" },
};

function useAIState(): [AIState | null, () => void] {
  const [state, setState] = useState<AIState | null>(null);
  const refresh = useCallback(() => {
    void window.electronAPI.ai.getState().then(setState);
  }, []);
  useEffect(() => {
    let active = true;
    void window.electronAPI.ai.getState().then((s) => active && setState(s));
    const unsubscribe = window.electronAPI.ai.onState(setState);
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);
  return [state, refresh];
}

export function AiSection() {
  const [state] = useAIState();
  const [selectedId, setSelectedId] = useState<string | null>(null);

  if (!state) {
    return (
      <div className="space-y-7">
        <SectionIntro title="AI" description="Connect AI providers and choose how TypeEase AI writes." />
        <div className="text-small text-fg-subtle">Loading…</div>
      </div>
    );
  }

  const byId = (id: string) => state.statuses.find((s) => s.id === id)!;
  const active = state.providers.find((p) => p.id === state.activeProvider) ?? state.providers[0];
  const activeStatus = byId(active.id);
  const selected = selectedId ? state.providers.find((p) => p.id === selectedId) : null;

  return (
    <div className="space-y-7">
      <SectionIntro title="AI" description="Connect AI providers and choose how TypeEase AI writes." />

      <Card padding="md" className="flex gap-4 border-accent/20 bg-accent-soft/40">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-fg">
          <ShieldCheck className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 space-y-1">
          <h3 className="text-heading font-semibold text-fg">Your keys and text stay private</h3>
          <p className="text-small text-fg-muted">
            API keys are encrypted with Windows and kept in the main process; this screen only ever shows a
            masked key. Your selected text is sent to the active provider only when you click{" "}
            <strong className="font-medium text-fg">Improve</strong>. Free models exist but are gated by each
            provider's rate limits and account — they can still fail with a limit error.
          </p>
        </div>
      </Card>

      {!state.encryptionAvailable && (
        <Card
          padding="md"
          className="flex items-start gap-2 border-warning/30 bg-warning/10 text-small text-warning"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          Windows encryption is unavailable for this account, so API keys cannot be saved. TypeEase AI never
          stores keys in plain text.
        </Card>
      )}

      {/* Section A: default provider summary */}
      <section className="space-y-2.5">
        <h3 className="text-small font-semibold text-fg">Default provider</h3>
        <Card padding="md" className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ProviderGlyph name={active.name} />
            <div>
              <div className="flex items-center gap-2 text-body font-medium text-fg">
                {active.name}
                <Badge variant={CONNECTION_BADGE[activeStatus.connection].variant} size="sm" dot>
                  {CONNECTION_BADGE[activeStatus.connection].label}
                </Badge>
              </div>
              <p className="text-small text-fg-subtle">
                {activeStatus.selectedModel
                  ? `Model: ${activeStatus.selectedModel}`
                  : "No model selected yet"}
              </p>
            </div>
          </div>
          <Button variant="secondary" size="sm" onClick={() => setSelectedId(active.id)}>
            Configure
          </Button>
        </Card>
      </section>

      {/* Section B: provider cards */}
      <section className="space-y-2.5">
        <h3 className="text-small font-semibold text-fg">Providers</h3>
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
          {state.providers.map((p) => (
            <ProviderCard
              key={p.id}
              provider={p}
              status={byId(p.id)}
              isActive={p.id === state.activeProvider}
              isSelected={p.id === selectedId}
              onConfigure={() => setSelectedId(p.id)}
              onSetActive={() => void window.electronAPI.ai.setActive(p.id)}
            />
          ))}
        </div>
      </section>

      {/* Section C: configuration panel */}
      {selected && (
        <ProviderConfigPanel
          key={selected.id}
          provider={selected}
          status={byId(selected.id)}
          encryptionAvailable={state.encryptionAvailable}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

function ProviderGlyph({ name }: { name: string }) {
  return (
    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-surface-3 text-small font-semibold text-fg-muted">
      {name.slice(0, 1)}
    </span>
  );
}

function ProviderCard({
  provider,
  status,
  isActive,
  isSelected,
  onConfigure,
  onSetActive,
}: {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  isActive: boolean;
  isSelected: boolean;
  onConfigure: () => void;
  onSetActive: () => void;
}) {
  const badge = CONNECTION_BADGE[status.connection];
  return (
    <Card
      padding="md"
      className={cn("flex flex-col gap-3", isSelected && "border-accent/50", isActive && "bg-accent-soft/20")}
    >
      <div className="flex items-start gap-3">
        <ProviderGlyph name={provider.name} />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-1.5">
            <h4 className="truncate text-small font-semibold text-fg">{provider.name}</h4>
            {isActive && (
              <Badge variant="accent" size="sm" className="shrink-0">
                Default
              </Badge>
            )}
          </div>
          <p className="mt-0.5 line-clamp-2 text-caption text-fg-subtle">
            {provider.description}
            {provider.hasFreeOption ? " · Free models available." : ""}
          </p>
        </div>
        <Badge
          variant={badge.variant}
          size="sm"
          dot
          className="shrink-0"
          data-testid={`status-${provider.id}`}
        >
          {badge.label}
        </Badge>
      </div>
      <div className="flex items-center gap-1.5">
        <Button variant="secondary" size="sm" onClick={onConfigure}>
          Configure
        </Button>
        {!isActive && status.configured && (
          <Button variant="ghost" size="sm" onClick={onSetActive}>
            Set as default
          </Button>
        )}
      </div>
    </Card>
  );
}

function ProviderConfigPanel({
  provider,
  status,
  encryptionAvailable,
  onClose,
}: {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  encryptionAvailable: boolean;
  onClose: () => void;
}) {
  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between">
        <h3 className="text-small font-semibold text-fg">Configure {provider.name}</h3>
        <div className="flex items-center gap-2">
          <a
            href={provider.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="flex items-center gap-1 text-caption text-fg-subtle hover:text-fg"
          >
            Get a key <ExternalLink className="size-3" aria-hidden="true" />
          </a>
          <Button variant="ghost" size="sm" onClick={onClose}>
            Close
          </Button>
        </div>
      </div>

      <Card padding="none" className="divide-y divide-line-subtle">
        {provider.fields.length > 0 && (
          <div className="space-y-3 p-5">
            {provider.fields.map((field) => (
              <ConfigField
                key={field}
                providerId={provider.id}
                field={field}
                value={status.config[field] ?? ""}
              />
            ))}
          </div>
        )}
        <KeyManager provider={provider} status={status} encryptionAvailable={encryptionAvailable} />
      </Card>

      {provider.discovery || provider.fields.includes("modelId") ? (
        <ModelPicker provider={provider} status={status} />
      ) : null}
    </section>
  );
}

const FIELD_LABEL: Record<string, { label: string; placeholder: string }> = {
  baseURL: { label: "Base URL", placeholder: "https://api.example.com/v1" },
  region: { label: "Region", placeholder: "e.g. singapore / beijing" },
  workspaceId: { label: "Workspace ID", placeholder: "optional" },
  displayName: { label: "Display name", placeholder: "My provider" },
  modelId: { label: "Model ID", placeholder: "provider/model-name" },
};

function ConfigField({ providerId, field, value }: { providerId: string; field: string; value: string }) {
  const { toast } = useToast();
  const [draft, setDraft] = useState(value);
  const meta = FIELD_LABEL[field] ?? { label: field, placeholder: "" };
  const save = async () => {
    if (draft === value) return;
    if (field === "modelId") {
      await window.electronAPI.ai.setModel(providerId, draft.trim());
      return;
    }
    const result = await window.electronAPI.ai.setConfig(providerId, field, draft.trim());
    if (!result.ok && result.error)
      toast({ variant: "danger", title: "Couldn't save", description: result.error });
  };
  return (
    <label className="block">
      <span className="mb-1 block text-label text-fg-muted">{meta.label}</span>
      <Input
        value={draft}
        placeholder={meta.placeholder}
        spellCheck={false}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => void save()}
      />
    </label>
  );
}

function KeyManager({
  provider,
  status,
  encryptionAvailable,
}: {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  encryptionAvailable: boolean;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | "test" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const showInput = !status.configured || editing;
  const badge = CONNECTION_BADGE[status.connection];

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy("save");
    setError(null);
    const result = await window.electronAPI.ai.saveKey(provider.id, value);
    setBusy(null);
    if (!result.ok) {
      setError(result.error);
      return;
    }
    setValue("");
    setEditing(false);
    toast({
      variant: "success",
      title: "API key saved",
      description: "Encrypted with Windows. Test the connection next.",
    });
  };

  const remove = async () => {
    setBusy("remove");
    await window.electronAPI.ai.removeKey(provider.id);
    setBusy(null);
    toast({ title: "API key removed" });
  };

  const test = async () => {
    setBusy("test");
    await window.electronAPI.ai.test(provider.id);
    setBusy(null);
  };

  return (
    <div className="space-y-3 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-small font-medium text-fg">
          <KeyRound className="size-4 text-fg-subtle" aria-hidden="true" />
          API key
          {status.configured && !editing && (
            <span className="font-mono text-label text-fg-subtle" data-testid={`masked-${provider.id}`}>
              {status.maskedKey}
            </span>
          )}
        </div>
        <Badge variant={badge.variant} size="sm" dot>
          {badge.label}
        </Badge>
      </div>

      {showInput ? (
        <form onSubmit={(e) => void save(e)} className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Input
              ref={inputRef}
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={`${provider.name} API key`}
              placeholder={provider.keyHint}
              icon={<Lock />}
              value={value}
              containerClassName="min-w-[16rem] flex-1"
              disabled={!encryptionAvailable || busy !== null}
              onChange={(e) => {
                setValue(e.target.value);
                setError(null);
              }}
            />
            <Button type="submit" disabled={!value.trim() || busy !== null || !encryptionAvailable}>
              {busy === "save" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <ShieldCheck aria-hidden="true" />
              )}
              Save securely
            </Button>
            {editing && (
              <Button
                type="button"
                variant="ghost"
                onClick={() => {
                  setEditing(false);
                  setValue("");
                  setError(null);
                }}
              >
                Cancel
              </Button>
            )}
          </div>
          {error ? (
            <p role="alert" className="text-small text-danger">
              {error}
            </p>
          ) : (
            <p className="text-small text-fg-subtle">
              Encrypted before it is stored. It is never shown again.
            </p>
          )}
        </form>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" size="sm" onClick={() => void test()} disabled={busy !== null}>
            {busy === "test" || status.connection === "testing" ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <CheckCircle2 aria-hidden="true" />
            )}
            Test connection
          </Button>
          <Button variant="secondary" size="sm" onClick={() => setEditing(true)} disabled={busy !== null}>
            <KeyRound aria-hidden="true" />
            Replace key
          </Button>
          <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy !== null}>
            <Trash2 aria-hidden="true" />
            Remove
          </Button>
          {status.message && (
            <span
              className={
                status.connection === "connected" ? "text-small text-success" : "text-small text-warning"
              }
              data-testid={`message-${provider.id}`}
            >
              {status.message}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

type ModelFilter = "all" | PricingTier;

function ModelPicker({ provider, status }: { provider: ProviderDescriptor; status: ProviderStatus }) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [filter, setFilter] = useState<ModelFilter>("all");
  const [query, setQuery] = useState("");

  const load = useCallback(
    (force: boolean) => {
      void window.electronAPI.ai.listModels(provider.id, force).then(setCatalog);
    },
    [provider.id],
  );
  useEffect(() => load(false), [load]);

  const models = catalog?.models ?? [];
  const filtered = models.filter((m) => {
    if (filter !== "all" && m.pricing !== filter) return false;
    const q = query.trim().toLowerCase();
    return !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q);
  });
  const freeCount = models.filter((m) => m.pricing === "free").length;

  return (
    <Card padding="md" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="text-small font-semibold text-fg">Model</h4>
        <div className="flex items-center gap-2 text-caption text-fg-subtle">
          {catalog?.refreshedAt && <span>Updated {new Date(catalog.refreshedAt).toLocaleTimeString()}</span>}
          <Button variant="ghost" size="sm" onClick={() => load(true)} disabled={catalog?.loading}>
            {catalog?.loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            Refresh
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Input
          icon={<Search />}
          placeholder="Search models"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          containerClassName="h-8 min-w-[12rem] flex-1"
        />
        <div className="flex gap-1">
          {(["all", "free", "paid", "unknown"] as ModelFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={cn(
                "h-7 rounded-md px-2 text-label font-medium capitalize transition-colors",
                filter === f
                  ? "bg-accent-soft text-accent-fg"
                  : "text-fg-muted hover:bg-overlay hover:text-fg",
              )}
            >
              {f === "all" ? `All (${models.length})` : f === "free" ? `Free (${freeCount})` : f}
            </button>
          ))}
        </div>
      </div>

      {catalog?.error && <p className="text-caption text-warning">{catalog.error}</p>}

      <div className="max-h-72 space-y-1 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="py-6 text-center text-small text-fg-subtle">
            {catalog?.loading
              ? "Loading models…"
              : "No models. Add a key, then Refresh, or enter a model ID above."}
          </p>
        ) : (
          filtered
            .slice(0, 200)
            .map((m) => (
              <ModelRow
                key={m.id}
                model={m}
                selected={status.selectedModel === m.id}
                onSelect={() => void window.electronAPI.ai.setModel(provider.id, m.id)}
              />
            ))
        )}
      </div>
    </Card>
  );
}

function ModelRow({
  model,
  selected,
  onSelect,
}: {
  model: ModelMeta;
  selected: boolean;
  onSelect: () => void;
}) {
  const price = PRICING_BADGE[model.pricing];
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors",
        selected ? "bg-accent-soft" : "hover:bg-overlay",
      )}
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {selected && <Check className="size-3.5 text-accent-fg" aria-hidden="true" />}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small text-fg">{model.name}</span>
        {model.name !== model.id && (
          <span className="block truncate text-caption text-fg-subtle">{model.id}</span>
        )}
      </span>
      {model.contextLength ? (
        <span className="shrink-0 text-caption text-fg-subtle">
          {Math.round(model.contextLength / 1000)}k
        </span>
      ) : null}
      <Badge variant={price.variant} size="sm">
        {price.label}
      </Badge>
    </button>
  );
}
