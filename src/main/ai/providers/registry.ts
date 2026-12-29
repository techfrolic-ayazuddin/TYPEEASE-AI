/**
 * TypeEase AI - Provider registry (Stage 7): the one place that names providers, endpoints and model IDs.
 *
 * Endpoints/auth verified against official docs on 2026-12-05. Model IDs drift fast, so curated lists are a
 * small confirmed fallback only — the app prefers live `GET /models` discovery and manual entry. Pricing is
 * reported only where the provider's catalog gives it (OpenRouter); everywhere else it is "unknown" (never
 * invented). Eight providers speak OpenAI Chat Completions (one swappable client); Gemini and Anthropic use
 * their native adapters.
 */
import type {
  ProviderDescriptor,
  ProviderField,
  ProviderId,
  ProviderProtocol,
  ProviderRegion,
  PricingTier,
} from "../../../shared/ai/providers";

export type AuthStyle = "bearer" | "x-api-key" | "x-goog-api-key";
export type DiscoveryKind = "openai-list" | "openrouter" | "gemini" | "anthropic" | "none";

export interface CuratedModel {
  id: string;
  name: string;
  pricing: PricingTier;
  contextLength?: number;
}

export interface ProviderDef {
  id: ProviderId;
  name: string;
  description: string;
  protocol: ProviderProtocol;
  /** null = user-provided (custom). REST calls build absolute URLs from this, so it must never be relative. */
  defaultBaseURL: string | null;
  authStyle: AuthStyle;
  /** Extra constant headers (e.g. Anthropic's required version header). */
  extraHeaders?: Record<string, string>;
  keyHint: string;
  discovery: DiscoveryKind;
  curated: CuratedModel[];
  /**
   * structuredOutput: native JSON-schema output (OpenAI Responses). jsonMode: the provider documents
   * Chat Completions `response_format: {type: "json_object"}` (used for "More variations"; a model that still
   * rejects it is retried without it, and the answer is always validated locally).
   */
  capabilities: { streaming: boolean; structuredOutput: boolean; jsonMode: boolean };
  fields: ProviderField[];
  hasFreeOption: boolean;
  freeNote?: string;
  docsUrl: string;
  /** Region-bound providers: each region's endpoint (keys only work in their own region). */
  regions?: ProviderRegion[];
  /**
   * For providers whose model list is PUBLIC (answers 200 without a valid key), an authenticated, token-free
   * endpoint that Test connection calls first so an invalid key is not reported as "Connected".
   */
  keyCheckPath?: string;
}

const CHAT_CAP = { streaming: true, structuredOutput: false, jsonMode: false };
/** OpenAI-compatible providers whose docs list JSON mode for chat completions. */
const CHAT_JSON_CAP = { streaming: true, structuredOutput: false, jsonMode: true };

export const PROVIDERS: Record<ProviderId, ProviderDef> = {
  openai: {
    id: "openai",
    name: "OpenAI",
    description: "GPT models with your OpenAI API account.",
    protocol: "openai-responses",
    defaultBaseURL: "https://api.openai.com/v1",
    authStyle: "bearer",
    keyHint: "sk-…",
    discovery: "openai-list",
    curated: [], // Model tiers come from config/models.ts (Fast / Quality).
    capabilities: { streaming: true, structuredOutput: true, jsonMode: false },
    fields: [],
    hasFreeOption: false,
    docsUrl: "https://platform.openai.com/api-keys",
  },
  openrouter: {
    id: "openrouter",
    name: "OpenRouter",
    description: "Models from many providers with one account.",
    protocol: "openai-chat",
    defaultBaseURL: "https://openrouter.ai/api/v1",
    authStyle: "bearer",
    keyHint: "sk-or-v1-…",
    discovery: "openrouter",
    curated: [{ id: "openrouter/auto", name: "Auto (router)", pricing: "unknown" }],
    capabilities: CHAT_CAP,
    fields: [],
    hasFreeOption: true,
    freeNote: "Models with “:free” in the name are listed as free.",
    docsUrl: "https://openrouter.ai/keys",
    // GET /models is public on OpenRouter (200 even for a bogus key, verified 2026-12-05); GET /key is
    // authenticated (401 for an invalid key) and costs no tokens.
    keyCheckPath: "/key",
  },
  google: {
    id: "google",
    name: "Google AI Studio",
    description: "Gemini models with a key from Google AI Studio.",
    protocol: "gemini",
    defaultBaseURL: "https://generativelanguage.googleapis.com/v1beta",
    authStyle: "x-goog-api-key",
    keyHint: "AIza…",
    discovery: "gemini",
    curated: [{ id: "gemini-3.5-flash", name: "Gemini 3.5 Flash", pricing: "unknown" }],
    capabilities: CHAT_CAP,
    fields: [],
    hasFreeOption: true,
    freeNote:
      "Review the data use terms for your plan.",
    docsUrl: "https://aistudio.google.com/apikey",
  },
  anthropic: {
    id: "anthropic",
    name: "Anthropic Claude",
    description: "Claude models with your Anthropic API account.",
    protocol: "anthropic",
    defaultBaseURL: "https://api.anthropic.com/v1",
    authStyle: "x-api-key",
    extraHeaders: { "anthropic-version": "2023-06-01" },
    keyHint: "sk-ant-…",
    discovery: "anthropic",
    curated: [
      { id: "claude-haiku-5-5", name: "Claude Haiku 5.5", pricing: "unknown" },
      { id: "claude-sonnet-5-5", name: "Claude Sonnet 5.5", pricing: "unknown" },
      { id: "claude-opus-5-5", name: "Claude Opus 5.5", pricing: "unknown" },
      { id: "claude-fable-5-2", name: "Claude Fable 5.2", pricing: "unknown" },
    ],
    capabilities: CHAT_CAP,
    fields: [],
    hasFreeOption: false,
    docsUrl: "https://console.anthropic.com/settings/keys",
  },
  qwen: {
    id: "qwen",
    name: "Alibaba Qwen",
    description: "Qwen models from Alibaba Model Studio. Choose the region of your key.",
    protocol: "openai-chat",
    defaultBaseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
    authStyle: "bearer",
    keyHint: "sk-…",
    discovery: "openai-list",
    curated: [
      { id: "qwen-flash", name: "Qwen Flash", pricing: "unknown" },
      { id: "qwen-plus", name: "Qwen Plus", pricing: "unknown" },
      { id: "qwen-max", name: "Qwen Max", pricing: "unknown" },
    ],
    capabilities: CHAT_JSON_CAP,
    fields: ["region", "baseURL"],
    hasFreeOption: true,
    freeNote: "Free use depends on your region and quota.",
    docsUrl: "https://www.alibabacloud.com/help/en/model-studio/get-api-key",
    regions: [
      {
        id: "intl",
        label: "International (Singapore)",
        baseURL: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1",
      },
      { id: "cn", label: "China (Beijing)", baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1" },
    ],
  },
  zai: {
    id: "zai",
    name: "Z.ai (GLM)",
    description: "GLM models with a Z.ai key.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.z.ai/api/paas/v4",
    authStyle: "bearer",
    keyHint: "your Z.ai key",
    discovery: "openai-list",
    curated: [{ id: "glm-5.1", name: "GLM-5.1", pricing: "unknown" }],
    capabilities: CHAT_JSON_CAP,
    fields: ["baseURL"],
    hasFreeOption: false,
    freeNote: "Free access depends on the model.",
    docsUrl: "https://docs.z.ai/",
  },
  deepseek: {
    id: "deepseek",
    name: "DeepSeek",
    description: "DeepSeek models with your DeepSeek account.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.deepseek.com",
    authStyle: "bearer",
    keyHint: "sk-…",
    discovery: "openai-list",
    curated: [
      { id: "deepseek-flash", name: "DeepSeek Flash", pricing: "unknown" },
      { id: "deepseek-v4-pro", name: "DeepSeek V4 Pro", pricing: "unknown" },
    ],
    capabilities: CHAT_JSON_CAP,
    fields: [],
    hasFreeOption: false,
    docsUrl: "https://platform.deepseek.com/api_keys",
  },
  groq: {
    id: "groq",
    name: "Groq",
    description: "Fast open models. The same key can also be used for voice typing.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.groq.com/openai/v1",
    authStyle: "bearer",
    keyHint: "gsk_…",
    discovery: "openai-list",
    curated: [
      { id: "llama-3.1-8b-instant", name: "Llama 3.1 8B Instant", pricing: "unknown" },
      { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B Versatile", pricing: "unknown" },
      { id: "openai/gpt-oss-20b", name: "GPT-OSS 20B", pricing: "unknown" },
      { id: "openai/gpt-oss-120b", name: "GPT-OSS 120B", pricing: "unknown" },
    ],
    capabilities: CHAT_JSON_CAP,
    fields: [],
    hasFreeOption: true,
    freeNote: "Free limits depend on your plan.",
    docsUrl: "https://console.groq.com/keys",
  },
  xai: {
    id: "xai",
    name: "Grok (xAI)",
    description: "Grok models with your xAI account and credits.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.x.ai/v1",
    authStyle: "bearer",
    keyHint: "xai-…",
    discovery: "openai-list",
    curated: [{ id: "grok-4.7", name: "Grok 4.7", pricing: "unknown" }],
    capabilities: CHAT_JSON_CAP,
    fields: [],
    hasFreeOption: false,
    docsUrl: "https://docs.x.ai/",
  },
  cerebras: {
    id: "cerebras",
    name: "Cerebras",
    description: "Fast open models with your Cerebras account.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.cerebras.ai/v1",
    authStyle: "bearer",
    keyHint: "csk-…",
    discovery: "openai-list",
    curated: [],
    capabilities: CHAT_JSON_CAP,
    fields: [],
    hasFreeOption: true,
    freeNote: "Free limits depend on your plan.",
    docsUrl: "https://cloud.cerebras.ai/",
  },
  mistral: {
    id: "mistral",
    name: "Mistral AI",
    description: "Mistral models with your Mistral account.",
    protocol: "openai-chat",
    defaultBaseURL: "https://api.mistral.ai/v1",
    authStyle: "bearer",
    keyHint: "your Mistral key",
    discovery: "openai-list",
    curated: [
      { id: "mistral-small-latest", name: "Mistral Small (latest)", pricing: "unknown" },
      { id: "mistral-medium-latest", name: "Mistral Medium (latest)", pricing: "unknown" },
      { id: "mistral-large-latest", name: "Mistral Large (latest)", pricing: "unknown" },
    ],
    capabilities: CHAT_JSON_CAP,
    fields: [],
    hasFreeOption: true,
    freeNote: "Check how your plan uses your data.",
    docsUrl: "https://console.mistral.ai/api-keys",
  },
  custom: {
    id: "custom",
    name: "Custom server",
    description: "Your own server or another service that works like the OpenAI API.",
    protocol: "openai-chat",
    defaultBaseURL: null, // user-provided
    authStyle: "bearer",
    keyHint: "your API key",
    discovery: "openai-list",
    curated: [],
    capabilities: CHAT_CAP,
    fields: ["displayName", "baseURL", "modelId", "headers"],
    hasFreeOption: false,
    docsUrl: "https://platform.openai.com/docs/api-reference",
  },
};

export const PROVIDER_LIST: ProviderDef[] = Object.values(PROVIDERS);

export function getProvider(id: string): ProviderDef | undefined {
  return (PROVIDERS as Record<string, ProviderDef>)[id];
}

/** The public descriptor (safe for the renderer). */
export function toDescriptor(def: ProviderDef): ProviderDescriptor {
  return {
    id: def.id,
    name: def.name,
    description: def.description,
    protocol: def.protocol as ProviderProtocol,
    keyHint: def.keyHint,
    fields: def.fields,
    hasFreeOption: def.hasFreeOption,
    freeNote: def.freeNote,
    docsUrl: def.docsUrl,
    discovery: def.discovery !== "none",
    ...(def.regions ? { regions: def.regions } : {}),
  };
}

/**
 * Resolve the base URL for a provider from its default and any saved config (custom/Qwen may override).
 * Returns null when the user still has to enter one (custom).
 */
export function resolveBaseURL(def: ProviderDef, config: Record<string, string>): string | null {
  const override = config.baseURL?.trim();
  return override ? override.replace(/\/+$/, "") : def.defaultBaseURL;
}

/** Explicit file-transcription routes, independent of text-generation protocol and model selection. */
export const TRANSCRIPTION_ROUTES = {
  openai: "https://api.openai.com/v1/audio/transcriptions",
  groq: "https://api.groq.com/openai/v1/audio/transcriptions",
} as const;

/** Never pass a renderer-supplied URL to the system browser. */
export function providerSetupLink(url: string): string | undefined {
  return PROVIDER_LIST.find(p => p.docsUrl.startsWith("https://") && new URL(p.docsUrl).href === url)?.docsUrl;
}
