/**
 * TypeEase AI - Settings → AI view model (Stage 8). Pure functions that turn the AIState from main into what
 * the redesigned page shows: the default provider, connected providers, available providers grouped by API
 * type, and the model list (filters, search, prices, context). Unit tested; no DOM, no IPC.
 *
 * Honesty rules (same as Stage 7): pricing is shown only when the provider reported it, "unknown" is never
 * shown as free, and a provider counts as connected only when it really has a saved key.
 */
import type {
  AIState,
  ConnectionState,
  ModelMeta,
  PricingTier,
  ProviderDescriptor,
  ProviderProtocol,
  ProviderStatus,
} from "../../../../../../shared/ai/providers";

export type ProviderCategory = "compatible" | "native" | "custom";

export interface ProviderView {
  provider: ProviderDescriptor;
  status: ProviderStatus;
  /** The name to show (a custom endpoint's own display name when the user set one). */
  name: string;
  isDefault: boolean;
  category: ProviderCategory;
}

export interface ProviderGroup {
  category: ProviderCategory;
  title: string;
  description: string;
  providers: ProviderView[];
}

export interface OrganizedProviders {
  /** The provider TypeEase AI writes with (shown even when it is not configured yet). */
  defaultProvider: ProviderView;
  /** Providers with a saved key; the default first, then registry order. */
  connected: ProviderView[];
  /** Providers without a key, grouped; empty groups are omitted. */
  available: ProviderGroup[];
}

export const CATEGORY_META: Record<ProviderCategory, { title: string; description: string }> = {
  compatible: {
    title: "OpenAI-compatible providers",
    description: "One key per provider, speaking the OpenAI Chat Completions API.",
  },
  native: {
    title: "Native API providers",
    description: "Connected through each provider's own API.",
  },
  custom: {
    title: "Custom provider",
    description: "Your own OpenAI-compatible endpoint, such as a local server.",
  },
};

const CATEGORY_ORDER: ProviderCategory[] = ["compatible", "native", "custom"];

export const PROTOCOL_LABEL: Record<ProviderProtocol, string> = {
  "openai-responses": "Responses API",
  "openai-chat": "OpenAI-compatible",
  gemini: "Gemini API",
  anthropic: "Messages API",
  mock: "Mock",
};

export function viewFor(state: AIState, id: string): ProviderView | null {
  const provider = state.providers.find((p) => p.id === id);
  const status = state.statuses.find((s) => s.id === id);
  if (!provider || !status) return null;
  return {
    provider,
    status,
    name: displayNameOf(provider, status),
    isDefault: id === state.activeProvider,
    category: categoryOf(provider),
  };
}

export function categoryOf(provider: ProviderDescriptor): ProviderCategory {
  if (provider.id === "custom") return "custom";
  return provider.protocol === "openai-chat" ? "compatible" : "native";
}

export function displayNameOf(provider: ProviderDescriptor, status: ProviderStatus): string {
  const custom = provider.fields.includes("displayName") ? status.config.displayName?.trim() : "";
  return custom || provider.name;
}

export function organizeProviders(state: AIState): OrganizedProviders {
  const views: ProviderView[] = state.providers.map((provider) => {
    const status = state.statuses.find((s) => s.id === provider.id) ?? notConfigured(provider);
    return {
      provider,
      status,
      name: displayNameOf(provider, status),
      isDefault: provider.id === state.activeProvider,
      category: categoryOf(provider),
    };
  });
  const defaultProvider = views.find((v) => v.isDefault) ?? views[0];
  const connected = views
    .filter((v) => v.status.configured)
    .sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
  const available = CATEGORY_ORDER.map((category) => ({
    category,
    ...CATEGORY_META[category],
    providers: views.filter((v) => !v.status.configured && v.category === category),
  })).filter((group) => group.providers.length > 0);
  return { defaultProvider, connected, available };
}

function notConfigured(provider: ProviderDescriptor): ProviderStatus {
  return {
    id: provider.id,
    configured: false,
    maskedKey: null,
    connection: "not-configured",
    message: null,
    checkedAt: null,
    selectedModel: null,
    config: {},
  };
}

export type BadgeVariant = "neutral" | "accent" | "success" | "warning" | "danger";

export const CONNECTION_BADGE: Record<ConnectionState, { label: string; variant: BadgeVariant }> = {
  "not-configured": { label: "Not configured", variant: "neutral" },
  untested: { label: "Key saved", variant: "accent" },
  testing: { label: "Testing…", variant: "accent" },
  connected: { label: "Checked", variant: "success" },
  invalid: { label: "Invalid key", variant: "danger" },
  failed: { label: "Connection failed", variant: "warning" },
  offline: { label: "Offline", variant: "warning" },
};

export const PRICING_BADGE: Record<
  PricingTier,
  { label: string; variant: "success" | "warning" | "neutral" }
> = {
  free: { label: "Listed free", variant: "success" },
  paid: { label: "PAID", variant: "warning" },
  unknown: { label: "UNKNOWN", variant: "neutral" },
};

// ---- models -----------------------------------------------------------------------------------------

export type ModelFilter = "all" | PricingTier;
export const MODEL_FILTERS: ModelFilter[] = ["all", "free", "paid", "unknown"];

export function countByPricing(models: ModelMeta[]): Record<ModelFilter, number> {
  const counts: Record<ModelFilter, number> = { all: models.length, free: 0, paid: 0, unknown: 0 };
  for (const model of models) counts[model.pricing]++;
  return counts;
}

/**
 * Filter by pricing tier and a search over id, name and vendor (case-insensitive, all words must match).
 * The selected model always stays first so the user sees what is in use.
 */
export function filterModels(
  models: ModelMeta[],
  options: { filter: ModelFilter; query: string; selectedId?: string | null },
): ModelMeta[] {
  const words = options.query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const matches = models.filter((model) => {
    if (options.filter !== "all" && model.pricing !== options.filter) return false;
    const haystack = `${model.id} ${model.name}`.toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
  const selected = matches.findIndex((m) => m.id === options.selectedId);
  if (selected > 0) matches.unshift(...matches.splice(selected, 1));
  return matches;
}

/** "openai/gpt-oss-20b" → "openai" (OpenRouter-style ids); otherwise the provider's name. */
export function modelVendor(model: ModelMeta, providerName: string): string {
  const slash = model.id.indexOf("/");
  return slash > 0 ? model.id.slice(0, slash) : providerName;
}

/** 131072 → "131K", 1048576 → "1M"; null when unknown. */
export function formatContext(tokens: number | null | undefined): string | null {
  if (!tokens || tokens <= 0) return null;
  if (tokens >= 1_000_000) return `${+(tokens / 1_048_576).toFixed(tokens % 1_048_576 === 0 ? 0 : 1)}M`;
  return `${Math.round(tokens / 1000)}K`;
}

const usd = (value: number) =>
  value >= 1 ? `$${value.toFixed(2).replace(/\.00$/, "")}` : `$${+value.toFixed(value < 0.01 ? 4 : 3)}`;

/**
 * Price line for a model, only from what the provider reported: "Free", "$0.10 in · $0.40 out per 1M tokens",
 * or null (unknown — never guessed).
 */
export function formatPrice(model: ModelMeta): string | null {
  if (model.pricing === "free") return "Listed as free";
  if (model.pricing !== "paid") return null;
  const input = model.inputPer1M;
  const output = model.outputPer1M;
  if (input == null && output == null) return null;
  const parts = [input != null ? `${usd(input)} in` : null, output != null ? `${usd(output)} out` : null];
  return `${parts.filter(Boolean).join(" · ")} per 1M tokens`;
}

/** "Updated just now / 5 min ago / at 14:05" for the catalog's last refresh. */
export function formatRefreshed(refreshedAt: number | null, now = Date.now()): string | null {
  if (!refreshedAt) return null;
  const minutes = Math.floor((now - refreshedAt) / 60_000);
  if (minutes < 1) return "Updated just now";
  if (minutes < 60) return `Updated ${minutes} min ago`;
  return `Updated at ${new Date(refreshedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`;
}
