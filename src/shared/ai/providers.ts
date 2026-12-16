/**
 * TypeEase AI - Shared multi-provider types (Stage 7). The renderer renders Settings → AI from these; all
 * data comes from the main process over IPC. No secrets: keys appear only as a masked string.
 */

/** The providers TypeEase AI can talk to. "custom" is a user-configured OpenAI-compatible endpoint. */
export const PROVIDER_IDS = [
  "openai",
  "openrouter",
  "google",
  "anthropic",
  "qwen",
  "zai",
  "deepseek",
  "groq",
  "xai",
  "cerebras",
  "mistral",
  "custom",
] as const;
export type ProviderId = (typeof PROVIDER_IDS)[number];

/** The API shape an adapter speaks. */
export type ProviderProtocol = "openai-responses" | "openai-chat" | "gemini" | "anthropic" | "mock";

export type PricingTier = "free" | "paid" | "unknown";

export interface ModelMeta {
  id: string;
  name: string;
  family?: string;
  pricing: PricingTier;
  /** USD per 1M input/output tokens, when the provider reports it. */
  inputPer1M?: number | null;
  outputPer1M?: number | null;
  contextLength?: number | null;
  maxOutputTokens?: number | null;
  streaming: boolean;
  structuredOutput: boolean;
  /** Where this entry came from: live discovery or a curated fallback list. */
  source: "discovery" | "curated";
}

export interface ModelCatalog {
  providerId: ProviderId;
  models: ModelMeta[];
  /** epoch ms of the last successful discovery, or null if only curated/never fetched. */
  refreshedAt: number | null;
  /** True while a refresh is in flight. */
  loading: boolean;
  /** Set when the last discovery failed (curated fallback is shown). */
  error: string | null;
}

/**
 * Extra configuration fields a provider needs beyond the API key. "headers" (custom only) holds extra
 * NON-secret request headers, one `Name: value` per line; authorization-like headers are refused.
 */
export type ProviderField = "baseURL" | "region" | "workspaceId" | "displayName" | "modelId" | "headers";

/** Static descriptor (safe to show in the UI). */
export interface ProviderDescriptor {
  id: ProviderId;
  name: string;
  description: string;
  protocol: ProviderProtocol;
  /** Example of what the key looks like, e.g. "sk-…", "AIza…", "sk-ant-…". */
  keyHint: string;
  /** Extra fields the configuration panel must show. */
  fields: ProviderField[];
  /** Whether the provider has any genuinely free models/tier (gated — not a guarantee). */
  hasFreeOption: boolean;
  /** One-line note about how free access is gated, when relevant. */
  freeNote?: string;
  /** Documentation / key-creation URL (opened externally). */
  docsUrl: string;
  /** Model discovery is available (a model-list endpoint); otherwise manual entry / curated only. */
  discovery: boolean;
  /** Region choices for region-bound providers (Qwen); choosing one sets the matching endpoint. */
  regions?: ProviderRegion[];
}

export interface ProviderRegion {
  id: string;
  label: string;
  baseURL: string;
}

export type ConnectionState =
  "not-configured" | "untested" | "testing" | "connected" | "invalid" | "failed" | "offline";

export interface ProviderStatus {
  /** Session-only evidence. A catalogue response never sets verifiedModel. */
  verifiedModel?: string;
  configurationVersion?: number;
  id: ProviderId;
  configured: boolean;
  maskedKey: string | null;
  connection: ConnectionState;
  message: string | null;
  checkedAt: number | null;
  /** The model id selected for this provider (settings), if any. */
  selectedModel: string | null;
  /** Extra config currently saved (region/workspace/baseURL/displayName), non-secret. */
  config: Record<string, string>;
}

export interface AIState {
  practiceCompleted?: boolean;
  /** Development/E2E only. */
  providerMode: "normal" | "mock" | "compatible";
  encryptionAvailable: boolean;
  /** The active provider used for writing. */
  activeProvider: ProviderId;
  providers: ProviderDescriptor[];
  statuses: ProviderStatus[];
}

export type SaveKeyResult =
  { ok: true; status: ProviderStatus } | { ok: false; error: string; status: ProviderStatus };
