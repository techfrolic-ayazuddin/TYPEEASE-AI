import { AccountSettings, ChatGptSignIn } from "./ChatGptDevPanel";
import { usePlan } from "./usePlan";
import { Disclosure } from "../../../../../shared/ui/Disclosure";
import { useAIState } from "../../../voice/useAIState";
import { MenuPopover } from "../../../../../shared/ui/MenuPopover";
/**
 * TypeEase AI - Settings → AI (Stage 8 redesign of the Stage 7 multi-provider page).
 *
 * Four sections: (A) the default AI provider and its model, with Change provider / Change model;
 * (B) connected providers (only those with a saved key); (C) available providers grouped by API type;
 * (D) a right-side configuration drawer with only the fields the provider needs, key management, Test
 * connection and the model selector (search, Free/Paid/Unknown filters, refresh, manual model ID).
 *
 * Security is unchanged: keys go to main once (saveKey) and never come back — this screen only ever shows
 * a masked key. All provider traffic (tests, model lists, writing) happens in the main process.
 */
import { accessSummary } from "./ai/access";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  ArrowDownUp,
  Check,
  CheckCircle2,
  ChevronDown,
  ExternalLink,
  Info,
  KeyRound,
  Loader2,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { Card } from "../../../../../shared/ui/Card";
import { Drawer } from "../../../../../shared/ui/Drawer";
import { Input } from "../../../../../shared/ui/Input";
import { useToast } from "../../../../../shared/ui/Toast";
import { cn } from "../../../../../shared/ui/cn";
import type {
  ModelCatalog,
  ProviderDescriptor,
  ProviderField,
  ProviderStatus,
} from "../../../../../shared/ai/providers";
import { SectionIntro } from "../SettingsPrimitives";
import {
  countByPricing,
  viewFor,
  filterModels,
  formatRefreshed,
  organizeProviders,
  type ModelFilter,
  type ProviderView,
} from "./ai/model";
import {
  AvailableProviders,
  ConnectedProviders,
  ConnectionBadge,
  DefaultProviderCard,
  ModelFilters,
  ModelList,
  ProviderGlyph,
  SectionHeading,
} from "./ai/parts";

type DrawerTarget = { id: string; focus: "connection" | "model" };

export function AiSection() {
  const state = useAIState();
  const connection = usePlan();
  const accountRef = useRef<HTMLDivElement>(null);
  const [drawer, setDrawer] = useState<DrawerTarget | null>(null);
  const availableRef = useRef<HTMLElement>(null);
  const organized = useMemo(() => (state ? organizeProviders(state) : null), [state]);

  if (!state || !organized) {
    return (
      <div className="space-y-7">
        <SectionIntro title="AI" description="Choose the AI provider and model TypeEase AI writes with." />
        <div className="text-small text-fg-subtle">Loading…</div>
      </div>
    );
  }

  const open = (id: string, focus: DrawerTarget["focus"] = "connection") => setDrawer({ id, focus });
  const setDefault = (id: string) => void window.electronAPI.ai.setActive(id);
  const drawerView = drawer ? viewFor(state, drawer.id) : null;
  const account = connection.state;
  // Keep the browser wait, cancellation and first-connection dialog in one place.
  const showAccount = () => {
    setDrawer(null);
    requestAnimationFrame(() => {
      accountRef.current?.focus({ preventScroll: true });
      accountRef.current?.scrollIntoView({ block: "start" });
    });
  };

  return (
    <div className="space-y-5">
      <div ref={accountRef} tabIndex={-1} className="scroll-mt-4 outline-none">
        <AccountSettings provider={organized.defaultProvider.name} connection={connection} />
      </div>
      <Disclosure
        title="Advanced · API-key providers"
        description="Connect a key, choose a model or test a connection."
        className="space-y-6 divide-y-0 p-4"
      >
        <p className="flex gap-2 text-small text-fg-muted">
          <ShieldCheck className="size-4 shrink-0" aria-hidden="true" />
          These settings apply to API-key requests only. Alternatives, retries and new versions may cost
          extra.
        </p>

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

        {/* A: default provider */}
        <section aria-labelledby="ai-default-heading">
          <h3 id="ai-default-heading" className="sr-only">
            Default API-key provider
          </h3>
          <DefaultProviderCard
            view={organized.defaultProvider}
            changeProvider={
              <ChangeProviderMenu
                connected={organized.connected}
                activeId={state.activeProvider}
                onSelect={setDefault}
                onConnectAnother={() =>
                  availableRef.current?.scrollIntoView({ behavior: "smooth", block: "start" })
                }
              />
            }
            onChangeModel={() => open(organized.defaultProvider.provider.id, "model")}
            onSetUp={() => open(organized.defaultProvider.provider.id)}
          />
        </section>

        {/* B: connected providers */}
        <section aria-labelledby="ai-connected-heading">
          <SectionHeading
            title="Your providers"
            description={organized.connected.length > 0 ? "Providers with a saved API key." : undefined}
          />
          <span id="ai-connected-heading" className="sr-only">
            Your providers
          </span>
          <ConnectedProviders
            views={organized.connected}
            onConfigure={(id) => open(id)}
            onSetDefault={setDefault}
          />
        </section>

        {/* C: available providers */}
        <section ref={availableRef} aria-labelledby="ai-available-heading" className="scroll-mt-4">
          <SectionHeading
            title="Add a provider"
            description="Use your own API key. Each provider needs its own key and sets its own prices and limits."
          />
          <span id="ai-available-heading" className="sr-only">
            Add a provider
          </span>
          <AvailableProviders groups={organized.available} onConfigure={(id) => open(id)} />
        </section>
      </Disclosure>
      {/* D: configuration drawer */}
      {drawerView && (
        <ProviderDrawer
          key={drawerView.provider.id}
          view={drawerView}
          focus={drawer!.focus}
          planOption={
            drawerView.provider.id === "openai" &&
            account.available &&
            (account.account ||
            account.remembered ||
            account.problem === "credentials-unreadable" ||
            account.attempt ||
            account.status === "refreshing" ? (
              <Button variant="secondary" onClick={showAccount}>
                Manage ChatGPT connection
              </Button>
            ) : (
              <ChatGptSignIn
                busy={!!connection.pending}
                connect={() => {
                  showAccount();
                  void connection.auth("connect");
                }}
              />
            ))
          }
          encryptionAvailable={state.encryptionAvailable}
          onClose={() => setDrawer(null)}
        />
      )}
    </div>
  );
}

// ---- Change provider menu ------------------------------------------------------------------------------

function ChangeProviderMenu({
  connected,
  activeId,
  onSelect,
  onConnectAnother,
}: {
  connected: ProviderView[];
  activeId: string;
  onSelect: (id: string) => void;
  onConnectAnother: () => void;
}) {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const button = useRef<HTMLButtonElement>(null);

  const choose = (action: () => void) => {
    setOpen(false);
    action();
    button.current?.focus();
  };

  return (
    <div>
      <Button
        ref={button}
        variant="secondary"
        size="sm"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <ArrowDownUp aria-hidden="true" />
        Change provider
        <ChevronDown className={cn("transition-transform", open && "rotate-180")} aria-hidden="true" />
      </Button>
      {open && (
        <MenuPopover anchor={button} onClose={close} label="Default API-key provider">
          {connected.length === 0 ? (
            <p className="px-2.5 py-2 text-small text-fg-muted">No API key saved yet.</p>
          ) : (
            connected.map((view) => (
              <button
                key={view.provider.id}
                type="button"
                role="menuitemradio"
                aria-checked={view.provider.id === activeId}
                onClick={() => choose(() => onSelect(view.provider.id))}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-small",
                  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                  view.provider.id === activeId
                    ? "bg-accent-soft text-fg"
                    : "text-fg-muted hover:bg-overlay-strong hover:text-fg",
                )}
              >
                <ProviderGlyph name={view.name} size="sm" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{view.name}</span>
                  <span className="block truncate font-mono text-caption text-fg-subtle">
                    {view.status.selectedModel ?? "No model selected"}
                  </span>
                </span>
                {view.provider.id === activeId && (
                  <Check className="size-4 text-accent-fg" aria-hidden="true" />
                )}
              </button>
            ))
          )}
          <div className="my-1 border-t border-line-subtle" />
          <button
            type="button"
            role="menuitem"
            onClick={() => choose(onConnectAnother)}
            className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-small text-fg-muted hover:bg-overlay-strong hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="size-4" aria-hidden="true" />
            Add another provider
          </button>
        </MenuPopover>
      )}
    </div>
  );
}

// ---- D: configuration drawer ---------------------------------------------------------------------------

export function ProviderDrawer({
  view,
  planOption,
  focus,
  encryptionAvailable,
  onClose,
}: {
  view: ProviderView;
  planOption?: ReactNode;
  focus: DrawerTarget["focus"];
  encryptionAvailable: boolean;
  onClose: () => void;
}) {
  const { provider, status } = view;
  const modelSection = useRef<HTMLElement>(null);
  const modelSearch = useRef<HTMLInputElement>(null);
  const fields = provider.fields.filter((field) => field !== "modelId" && field !== "workspaceId");

  useEffect(() => {
    if (focus !== "model") return;
    const timer = window.setTimeout(() => modelSection.current?.scrollIntoView({ block: "start" }), 50);
    return () => window.clearTimeout(timer);
  }, [focus]);

  return (
    <Drawer
      open
      onClose={onClose}
      width={520}
      icon={<ProviderGlyph name={view.name} />}
      title={
        <span className="flex flex-wrap items-center gap-2">
          {view.name}
          <ConnectionBadge connection={status.connection} />
        </span>
      }
      description={planOption ? "Choose how to connect to OpenAI." : provider.description}
      initialFocus={focus === "model" ? modelSearch : undefined}
      headerAction={
        !planOption && (
          <a
            href={provider.docsUrl}
            target="_blank"
            rel="noreferrer"
            className="mt-1 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-label text-fg-muted hover:bg-overlay hover:text-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            {provider.id === "custom" ? "What is needed" : "Get a key"}{" "}
            <ExternalLink className="size-3" aria-hidden="true" />
          </a>
        )
      }
      footer={
        <>
          {view.isDefault ? (
            <span className="flex items-center gap-1.5 text-small text-fg-muted">
              <CheckCircle2 className="size-4 text-success" aria-hidden="true" />
              Default for API-key requests
            </span>
          ) : (
            <Button
              size="sm"
              disabled={!status.configured}
              title={status.configured ? undefined : "Save an API key first"}
              onClick={() => void window.electronAPI.ai.setActive(provider.id)}
            >
              {planOption ? "Set as default API provider" : "Use for writing"}
            </Button>
          )}
          <span className="flex-1" />
          <Button variant="secondary" size="sm" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      <div className="space-y-7">
        {planOption && (
          <section aria-label="ChatGPT plan" className="space-y-5">
            {planOption}
            <div className="flex items-center gap-3 text-caption font-medium tracking-wider text-fg-subtle">
              <span className="h-px flex-1 bg-line" />
              OR
              <span className="h-px flex-1 bg-line" />
            </div>
          </section>
        )}
        <section aria-labelledby="drawer-connection" className="space-y-4">
          <h3 id="drawer-connection" className="text-small font-semibold text-fg">
            {planOption ? "Use API Key" : "Connection"}
          </h3>
          {planOption && (
            <p className="text-small text-fg-muted">
              Connect using your OpenAI API key and API billing account.{" "}
              <a
                className="inline-flex items-center gap-1 rounded text-accent hover:underline focus-visible:ring-2 focus-visible:ring-accent"
                href={provider.docsUrl}
                target="_blank"
                rel="noreferrer"
              >
                Get a key <ExternalLink className="size-3" aria-hidden="true" />
              </a>
            </p>
          )}
          {fields.map((field) => (
            <ConfigField key={field} provider={provider} field={field} status={status} />
          ))}
          <p className="text-small text-fg-muted">
            Your key is saved on this PC. Test connection and Refresh models send the key to the provider, but
            none of your text. Writing requests may cost money.
          </p>
          <KeyManager
            provider={provider}
            status={status}
            name={view.name}
            encryptionAvailable={encryptionAvailable}
          />
        </section>

        <section ref={modelSection} aria-labelledby="drawer-model" className="scroll-mt-2 space-y-3">
          <h3 id="drawer-model" className="text-small font-semibold text-fg">
            {planOption ? "API model" : "Model"}
          </h3>
          <ModelPicker
            key={status.configurationVersion}
            provider={provider}
            status={status}
            name={view.name}
            searchRef={modelSearch}
          />
        </section>
      </div>
    </Drawer>
  );
}

const FIELD_META: Record<ProviderField, { label: string; placeholder: string; hint?: string }> = {
  baseURL: {
    label: "Server address",
    placeholder: "https://api.example.com/v1",
    hint: "Must start with https://. A server on this PC may use http://localhost.",
  },
  region: { label: "Region", placeholder: "" },
  workspaceId: { label: "Workspace ID", placeholder: "optional" },
  displayName: { label: "Display name", placeholder: "My provider", hint: "Shown in TypeEase AI." },
  modelId: { label: "Model name", placeholder: "provider/model-name" },
  headers: {
    label: "Extra request headers (optional)",
    placeholder: "X-Org-Id: my-team",
    hint: "One “Name: value” per line. These are not encrypted, so never enter a key here.",
  },
};

function ConfigField({
  provider,
  field,
  status,
}: {
  provider: ProviderDescriptor;
  field: ProviderField;
  status: ProviderStatus;
}) {
  const { toast } = useToast();
  const value = status.config[field] ?? "";
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState<string | null>(null);
  const meta = FIELD_META[field];
  const inputId = `field-${provider.id}-${field}`;

  useEffect(() => setDraft(value), [value]);

  const save = async (next = draft) => {
    if (next.trim() === value.trim()) return;
    const result = await window.electronAPI.ai.setConfig(provider.id, field, next.trim());
    if (!result.ok) {
      setError(result.error ?? "Couldn't save.");
      return;
    }
    setError(null);
    toast({ variant: "success", title: `${meta.label} saved` });
  };

  if (field === "region" && provider.regions) {
    // Nothing saved yet = the registry's default endpoint, which is the first region.
    const current =
      status.config.region ??
      provider.regions.find((r) => r.baseURL === status.config.baseURL)?.id ??
      (status.config.baseURL ? "" : provider.regions[0].id);
    return (
      <div>
        <span className="mb-1.5 block text-label font-medium text-fg-muted" id={inputId}>
          Region
        </span>
        <div role="radiogroup" aria-labelledby={inputId} className="flex flex-wrap gap-1.5">
          {provider.regions.map((region) => (
            <button
              key={region.id}
              type="button"
              role="radio"
              aria-checked={current === region.id}
              onClick={() => void save(region.id)}
              className={cn(
                "rounded-md border px-3 py-1.5 text-small transition-colors",
                "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent",
                current === region.id
                  ? "border-accent/50 bg-accent-soft text-fg"
                  : "border-line text-fg-muted hover:border-line-strong hover:text-fg",
              )}
            >
              {region.label}
            </button>
          ))}
        </div>
        <p className="mt-1.5 text-caption text-fg-subtle">
          A key only works in the region where it was created. Address:{" "}
          <span className="font-mono">{status.config.baseURL || "International"}</span>
        </p>
        {error && (
          <p role="alert" className="mt-1 text-small text-danger">
            {error}
          </p>
        )}
      </div>
    );
  }

  return (
    <div>
      <label htmlFor={inputId} className="mb-1.5 block text-label font-medium text-fg-muted">
        {meta.label}
      </label>
      {field === "headers" ? (
        <textarea
          id={inputId}
          value={draft}
          rows={3}
          spellCheck={false}
          placeholder={meta.placeholder}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={() => void save()}
          className="w-full resize-y rounded-md border border-line bg-surface-2 px-3 py-2 font-mono text-small text-fg placeholder:text-fg-subtle focus-visible:border-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
        />
      ) : (
        <Input
          id={inputId}
          value={draft}
          placeholder={meta.placeholder}
          spellCheck={false}
          onChange={(e) => {
            setDraft(e.target.value);
            setError(null);
          }}
          onBlur={() => void save()}
        />
      )}
      {error ? (
        <p role="alert" className="mt-1 text-small text-danger">
          {error}
        </p>
      ) : (
        meta.hint && <p className="mt-1 text-caption text-fg-subtle">{meta.hint}</p>
      )}
    </div>
  );
}

function KeyManager({
  provider,
  status,
  name,
  encryptionAvailable,
}: {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  name: string;
  encryptionAvailable: boolean;
}) {
  const { toast } = useToast();
  const [editing, setEditing] = useState(false);
  const [confirmRemove, setConfirmRemove] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"save" | "remove" | "test" | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const showInput = !status.configured || editing;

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
    setConfirmRemove(false);
    toast({ title: "API key removed" });
  };

  const test = async () => {
    setBusy("test");
    await window.electronAPI.ai.test(provider.id);
    setBusy(null);
  };

  return (
    <div className="rounded-lg border border-line-subtle bg-surface-2/40 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex items-center gap-2 text-small font-medium text-fg">
          <KeyRound className="size-4 text-fg-subtle" aria-hidden="true" />
          API key
        </span>
        {status.configured && !editing && (
          <span
            className="rounded-md bg-surface-3 px-2 py-0.5 font-mono text-label text-fg-muted"
            data-testid={`masked-${provider.id}`}
          >
            {status.maskedKey}
          </span>
        )}
      </div>

      {showInput ? (
        <form onSubmit={(e) => void save(e)} className="mt-3 space-y-2">
          <div className="flex flex-wrap gap-2">
            <Input
              ref={inputRef}
              type="password"
              autoComplete="off"
              spellCheck={false}
              aria-label={`${name} API key`}
              placeholder={provider.keyHint}
              icon={<Lock />}
              value={value}
              containerClassName="min-w-[14rem] flex-1"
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
              Save key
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
            <p className="text-caption text-fg-subtle">
              Windows encrypts your key. TypeEase AI only ever shows its last four characters.
            </p>
          )}
        </form>
      ) : confirmRemove ? (
        <div role="alertdialog" aria-label="Remove API key" className="mt-3 space-y-2">
          <p className="text-small text-fg-muted">
            Remove this key from TypeEase AI? Voice typing may use it too. The key itself stays valid until
            you delete it at {name}.
          </p>
          <div className="flex gap-2">
            <Button variant="danger" size="sm" onClick={() => void remove()} disabled={busy !== null}>
              {busy === "remove" ? (
                <Loader2 className="animate-spin" aria-hidden="true" />
              ) : (
                <Trash2 aria-hidden="true" />
              )}
              Remove key
            </Button>
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : (
        <>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              onClick={() => void test()}
              disabled={busy !== null || status.connection === "testing"}
            >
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
            <Button variant="ghost" size="sm" onClick={() => setConfirmRemove(true)} disabled={busy !== null}>
              <Trash2 aria-hidden="true" />
              Remove
            </Button>
          </div>
          {status.configured && (
            <p
              role="status"
              className={cn(
                "mt-2 text-small",
                status.connection === "connected" && !status.message
                  ? "text-success"
                  : status.message
                    ? "text-warning"
                    : "text-fg-subtle",
              )}
              data-testid={`message-${provider.id}`}
            >
              {accessSummary(status)}
              {status.checkedAt && (
                <span className="text-fg-subtle">
                  {" "}
                  · checked {new Date(status.checkedAt).toLocaleTimeString()}
                </span>
              )}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function ModelPicker({
  provider,
  status,
  name,
  searchRef,
}: {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  name: string;
  searchRef: React.RefObject<HTMLInputElement>;
}) {
  const [catalog, setCatalog] = useState<ModelCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<ModelFilter>("all");
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState("");
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(
    (force: boolean) => {
      setLoading(true);
      void window.electronAPI.ai
        .listModels(provider.id, force)
        .then(setCatalog)
        .finally(() => {
          setLoading(false);
          setNow(Date.now());
        });
    },
    [provider.id],
  );
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const models = catalog?.models ?? [];
  const counts = countByPricing(models);
  const visible = filterModels(models, { filter, query, selectedId: status.selectedModel });
  const refreshed = formatRefreshed(catalog?.refreshedAt ?? null, now);
  const select = (modelId: string) => void window.electronAPI.ai.setModel(provider.id, modelId);

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line-subtle bg-surface-2/40 px-3 py-2">
        <div className="min-w-0">
          <p className="text-caption font-medium uppercase tracking-wide text-fg-subtle">Model in use</p>
          <p className="truncate font-mono text-small text-fg" data-testid="selected-model">
            {status.selectedModel ?? "None yet"}
          </p>
        </div>
        <div className="flex items-center gap-2 text-caption text-fg-subtle">
          {refreshed && <span>{refreshed}</span>}
          <Button
            variant="ghost"
            size="sm"
            onClick={() => load(true)}
            disabled={loading || !status.configured}
          >
            {loading ? (
              <Loader2 className="animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw aria-hidden="true" />
            )}
            Refresh models
          </Button>
        </div>
      </div>

      {provider.freeNote && (
        <p className="flex items-start gap-1.5 text-caption text-fg-subtle">
          <Info className="mt-px size-3.5 shrink-0" aria-hidden="true" />
          <span>{provider.freeNote} Check the price in your account before you use a model.</span>
        </p>
      )}

      {models.length > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          <Input
            ref={searchRef}
            icon={<Search />}
            placeholder="Search models"
            aria-label="Search models"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            containerClassName="h-8 min-w-[12rem] flex-1"
          />
          <ModelFilters filter={filter} counts={counts} onChange={setFilter} />
        </div>
      )}

      {catalog?.error && (
        <p role="status" className="flex items-center gap-1.5 text-caption text-warning">
          <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true" />
          {catalog.error}
        </p>
      )}

      {models.length > 0 && (
        <p className="text-caption text-fg-muted">
          {catalog?.refreshedAt ? "Models from your provider." : "Suggested models."} Whether you can use one,
          and its price, depends on your account.
        </p>
      )}
      <div className="max-h-80 overflow-y-auto pr-1">
        <ModelList
          models={visible}
          selectedId={status.selectedModel}
          providerName={name}
          loading={loading}
          emptyMessage={
            !status.configured
              ? "Save an API key to see the models, or type a model name below."
              : !catalog
                ? "Choose Refresh models to see the list, or type a model name below."
                : query || filter !== "all"
                  ? "No model matches this search or filter."
                  : "This provider sent no models. Refresh, or type a model name below."
          }
          onSelect={select}
        />
      </div>

      <form
        className="flex flex-wrap items-center gap-2 border-t border-line-subtle pt-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (manual.trim()) {
            select(manual.trim());
            setManual("");
          }
        }}
      >
        <Input
          value={manual}
          placeholder="Or type a model name"
          aria-label="Model name"
          spellCheck={false}
          onChange={(e) => setManual(e.target.value)}
          containerClassName="h-8 min-w-[12rem] flex-1"
        />
        <Button type="submit" variant="secondary" size="sm" disabled={!manual.trim()}>
          Use this model
        </Button>
        {models.length > 0 && filter === "free" && (
          <Badge variant="neutral" size="sm">
            “Free” is what {name} reports
          </Badge>
        )}
      </form>
    </div>
  );
}
