/**
 * TypeEase AI - Multi-provider manager (Stage 7). Owns per-provider keys (SecretStore), the active provider
 * and model (settings), builds the right adapter for AIService, runs connection tests and model discovery,
 * and reports status to the renderer. No secrets ever leave the main process (renderers get masked keys only).
 */
import { EventEmitter } from "node:events";
import OpenAI from "openai";
import type {
  AIState,
  ConnectionState,
  ModelCatalog,
  ProviderId,
  ProviderStatus,
  SaveKeyResult,
} from "../../shared/ai/providers";
import { type ModelConfig } from "./config/models";
import { AIError, aiErrorFromStatus, mapError } from "./errors";
import { discoverModels, isTextModel, readAnswer, type FetchLike } from "./models/discovery";
import { AnthropicProvider } from "./providers/anthropic-adapter";
import { GeminiProvider } from "./providers/gemini-adapter";
import {
  OpenAICompatibleProvider,
  type ChatClient,
  type ChatConnection,
} from "./providers/openai-compatible-provider";
import { OpenAIProvider } from "./providers/openai-provider";
import {
  getProvider,
  PROVIDER_LIST,
  resolveBaseURL,
  toDescriptor,
  type ProviderDef,
} from "./providers/registry";
import { authHeaders, parseCustomHeaders, validateBaseURL } from "./providers/transport";
import { SecretStore, SecretStoreError } from "../storage/secret-store";
import type { AILogger } from "./ai-service";
import type { FetchConnection } from "./providers/fetch-adapter";
import type { AIProvider } from "./types";

export const TEST_TIMEOUT_MS = 10_000;
export const DEFAULT_MAX_OUTPUT = 4096;
const CATALOG_TTL_MS = 30 * 60 * 1000;

export interface ManagerSettings {
  getActiveProvider(): string;
  getModel(providerId: string): string | undefined;
  getConfig(providerId: string): Record<string, string>;
  setActiveProvider(id: string): void;
  setModel(providerId: string, modelId: string): void;
  setConfig(providerId: string, config: Record<string, string>): void;
}

export interface AIManagerOptions {
  secrets: SecretStore;
  settings: ManagerSettings;
  online: () => boolean;
  logger: AILogger;
  fetchFn: FetchLike;
  allowLocalHttp: boolean;
  openAiModel: () => ModelConfig; // OpenAI Fast/Quality tier
  /** Test seam: build an OpenAI SDK client. */
  createOpenAIClient?: (apiKey: string, baseURL: string | undefined) => OpenAI;
  /** Development/E2E provider override ("mock" | "compatible"), exposed in state only. */
  providerMode?: "normal" | "mock" | "compatible";
  /** Dev only: base URL for the OpenAI (Responses) client, e.g. a local test server. */
  devOpenAiBaseURL?: string;
}

interface ConnState {
  connection: ConnectionState;
  message: string | null;
  checkedAt: number | null;
}

export class AIManager extends EventEmitter<{ state: [AIState]; "key-changed": [ProviderId] }> {
  private readonly versions = new Map<ProviderId, number>();
  private readonly verified = new Map<ProviderId, string>();
  private routeVersion = 0;
  private practiceCompleted = false;

  private resetEvidence(id: ProviderId): void {
    this.versions.set(id, (this.versions.get(id) ?? 0) + 1);
    this.verified.delete(id);
    this.conn.delete(id);
    this.catalogs.delete(id);
  }

  // Capture the route before I/O. Never credit an old response to a replacement key or model.
  beginWritingCheck(): (success: boolean) => void {
    const id = this.activeId;
    const model = this.modelId();
    const version = this.versions.get(id);
    const route = this.routeVersion;
    return (success) => {
      if (route !== this.routeVersion || version !== this.versions.get(id) ||
          id !== this.activeId || model !== this.modelId() || !this.options.secrets.hasKey(id) ||
          (this.options.providerMode ?? "normal") !== "normal") return;
      if (!success) return this.markAuthFailed();
      if (model) this.verified.set(id, model);
      this.setConn(id, "connected", null);
    };
  }

  completePractice(): void {
    if (this.practiceCompleted || (this.options.providerMode ?? "normal") !== "normal") return;
    this.practiceCompleted = true;
    this.emitState();
  }

  private readonly conn = new Map<ProviderId, ConnState>();
  private readonly catalogs = new Map<ProviderId, ModelCatalog>();
  private readonly openAiProvider: OpenAIProvider;

  constructor(private readonly options: AIManagerOptions) {
    super();
    this.openAiProvider = new OpenAIProvider(() => this.openAiConnection());
  }

  // ---- active provider, for AIService --------------------------------------

  get activeId(): ProviderId {
    const id = this.options.settings.getActiveProvider();
    return getProvider(id) ? (id as ProviderId) : "openai";
  }

  /** The active provider's display name (e.g. "OpenRouter"), for user-facing error copy. Never a secret. */
  activeProviderName(): string {
    const def = getProvider(this.activeId)!;
    // A custom endpoint may carry the user's own display name.
    const custom = def.fields.includes("displayName")
      ? this.options.settings.getConfig(def.id).displayName
      : "";
    return custom?.trim() || def.name;
  }

  /**
   * Where a request would go right now: provider id, display name and model id. The popup keys its session
   * cache on this so a result from one provider/model is never reused for another. No secrets.
   */
  activeRoute(): { providerId: ProviderId; providerName: string; modelId: string } {
    return { providerId: this.activeId, providerName: this.activeProviderName(), modelId: this.modelId() };
  }

  /** The model id the active provider will use (selected, else a sensible default). */
  modelId(): string {
    const def = getProvider(this.activeId)!;
    if (def.id === "openai") return this.options.settings.getModel("openai") ?? this.options.openAiModel().id;
    return this.selectedModel(def);
  }

  /** The AIProvider instance for the active provider (built per call so settings/keys stay current). */
  provider(): AIProvider {
    const def = getProvider(this.activeId)!;
    switch (def.protocol) {
      case "openai-responses":
        return this.openAiProvider;
      case "gemini":
        return new GeminiProvider(() => this.fetchConnection(def), this.options.online);
      case "anthropic":
        return new AnthropicProvider(() => this.fetchConnection(def), this.options.online);
      case "openai-chat":
      default:
        return new OpenAICompatibleProvider(() => this.chatConnection(def));
    }
  }

  // ---- key management ------------------------------------------------------

  saveKey(providerId: string, rawKey: unknown): SaveKeyResult {
    const def = getProvider(providerId);
    if (!def) return { ok: false, error: "Unknown provider.", status: this.fallbackStatus(providerId) };
    if (typeof rawKey !== "string")
      return { ok: false, error: "Enter an API key.", status: this.status(def) };
    try {
      this.options.secrets.save(def.id, rawKey);
    } catch (error) {
      const message = error instanceof SecretStoreError ? error.message : "The key could not be saved.";
      this.options.logger.warn("Provider key not saved", {
        provider: def.id,
        reason: error instanceof SecretStoreError ? error.code : "error",
      });
      return { ok: false, error: message, status: this.status(def) };
    }
    this.resetEvidence(def.id);
    this.setConn(def.id, "untested", null);
    this.options.logger.info("Provider key saved", { provider: def.id, encrypted: true });
    this.emit("key-changed", def.id);
    this.emitState();
    return { ok: true, status: this.status(def) };
  }

  removeKey(providerId: string): ProviderStatus {
    const def = getProvider(providerId);
    if (!def) return this.fallbackStatus(providerId);
    this.options.secrets.remove(def.id);
    this.resetEvidence(def.id);
    this.options.logger.info("Provider key removed", { provider: def.id });
    this.emit("key-changed", def.id);
    this.emitState();
    return this.status(def);
  }

  // ---- settings mutations --------------------------------------------------

  setActive(providerId: string): ProviderStatus {
    const def = getProvider(providerId);
    if (!def) return this.fallbackStatus(providerId);
    this.routeVersion++;
    this.options.settings.setActiveProvider(def.id);
    this.options.logger.info("Active provider set", { provider: def.id });
    this.emitState();
    return this.status(def);
  }

  setModel(providerId: string, modelId: string): ProviderStatus {
    const def = getProvider(providerId);
    if (!def) return this.fallbackStatus(providerId);
    this.routeVersion++;
    this.verified.delete(def.id);
    this.options.settings.setModel(def.id, String(modelId).slice(0, 200));
    this.emitState();
    return this.status(def);
  }

  /** Save non-secret extra config (region/workspaceId/baseURL/displayName). Validates base URLs. */
  setConfig(
    providerId: string,
    field: string,
    value: string,
  ): { ok: boolean; error?: string; status: ProviderStatus } {
    const def = getProvider(providerId);
    if (!def) return { ok: false, error: "Unknown provider.", status: this.fallbackStatus(providerId) };
    if (!def.fields.includes(field as never)) {
      return { ok: false, error: "This provider has no such setting.", status: this.status(def) };
    }
    let clean = String(value).slice(0, 2048).trim();
    if (field === "headers" && clean) {
      try {
        const headers = parseCustomHeaders(clean);
        clean = Object.entries(headers)
          .map(([name, headerValue]) => `${name}: ${headerValue}`)
          .join("\n");
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "Invalid headers.",
          status: this.status(def),
        };
      }
    }
    if (field === "region" && clean && def.regions) {
      // A known region also selects its endpoint (the registry is the only place naming endpoints).
      const region = def.regions.find((r) => r.id === clean);
      if (!region) return { ok: false, error: "Unknown region.", status: this.status(def) };
      const config = {
        ...this.options.settings.getConfig(def.id),
        region: region.id,
        baseURL: region.baseURL,
      };
      this.options.settings.setConfig(def.id, config);
      this.resetEvidence(def.id);
      this.emitState();
      return { ok: true, status: this.status(def) };
    }
    if (field === "baseURL" && clean) {
      try {
        clean = validateBaseURL(clean, this.options.allowLocalHttp);
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : "Invalid URL.",
          status: this.status(def),
        };
      }
    }
    const config = { ...this.options.settings.getConfig(def.id), [field]: clean };
    if (!clean) delete config[field];
    this.options.settings.setConfig(def.id, config);
    this.resetEvidence(def.id); // base URL / region may change the catalog
    this.emitState();
    return { ok: true, status: this.status(def) };
  }

  // ---- connection test -----------------------------------------------------

  /** Test a provider by listing its models (auth + connectivity, no text, no tokens). */
  async testConnection(providerId: string): Promise<ProviderStatus> {
    const def = getProvider(providerId);
    if (!def) return this.fallbackStatus(providerId);
    const version = this.versions.get(def.id);
    const apiKey = this.readKey(def);
    if (!apiKey) {
      this.setConn(def.id, "not-configured", null);
      return this.status(def);
    }
    const baseURL = this.baseURLFor(def);
    if (baseURL === "") {
      this.setConn(def.id, "failed", "Enter the server address first.");
      return this.status(def);
    }
    this.setConn(def.id, "testing", null);
    const started = Date.now();
    try {
      // A public model list proves nothing about the key: check it on an authenticated endpoint first.
      if (def.keyCheckPath) await withTimeout(this.checkKey(def, baseURL, apiKey), TEST_TIMEOUT_MS);
      if (version !== this.versions.get(def.id)) return this.status(def);
      const models = await withTimeout(
        discoverModels(def, {
          baseURL,
          apiKey,
          fetchFn: this.options.fetchFn,
          online: this.options.online,
          extraHeaders: this.customHeaders(def),
        }),
        TEST_TIMEOUT_MS,
      );
      if (version !== this.versions.get(def.id)) return this.status(def);
      this.cacheCatalog(def.id, models, null);
      this.setConn(def.id, "connected", missingModel(this.status(def).selectedModel, models));
      this.emit("key-changed", def.id); // lets the AI service lift an auth block
      this.options.logger.info("Provider connection test", {
        provider: def.id,
        result: "connected",
        models: models.length,
        latencyMs: Date.now() - started,
      });
    } catch (error) {
      const mapped = error instanceof AIError ? error : mapError(error, { online: this.options.online() });
      if (version !== this.versions.get(def.id)) return this.status(def);
      const [state, message] = describeFailure(mapped, def);
      this.setConn(def.id, state, message);
      this.options.logger.warn("Provider connection test", {
        provider: def.id,
        result: state,
        error: mapped.kind,
        latencyMs: Date.now() - started,
      });
    }
    return this.status(def);
  }

  // ---- model discovery (cached) --------------------------------------------

  async discover(providerId: string, force = false): Promise<ModelCatalog> {
    const def = getProvider(providerId);
    if (!def) return emptyCatalog(providerId as ProviderId);
    const version = this.versions.get(def.id);
    const cached = this.catalogs.get(def.id);
    if (!force && cached && cached.refreshedAt && Date.now() - cached.refreshedAt < CATALOG_TTL_MS) {
      return cached;
    }
    const apiKey = this.readKey(def);
    const baseURL = this.baseURLFor(def);
    if (!apiKey || baseURL === "" || def.discovery === "none") {
      return this.cacheCatalog(
        def.id,
        curatedModels(def),
        null,
        apiKey ? null : "Add an API key to list models.",
      );
    }
    this.catalogs.set(def.id, { ...this.catalog(def.id), loading: true });
    this.emitState();
    try {
      const models = await withTimeout(
        discoverModels(def, {
          baseURL,
          apiKey,
          fetchFn: this.options.fetchFn,
          online: this.options.online,
          extraHeaders: this.customHeaders(def),
        }),
        TEST_TIMEOUT_MS,
      );
      if (version !== this.versions.get(def.id)) return this.catalog(def.id);
      const merged = models.length > 0 ? models : curatedModels(def);
      return this.cacheCatalog(def.id, merged, models.length > 0 ? Date.now() : null, null);
    } catch (error) {
      const mapped = error instanceof AIError ? error : mapError(error, { online: this.options.online() });
      if (version !== this.versions.get(def.id)) return this.catalog(def.id);
      this.options.logger.warn("Model discovery failed", { provider: def.id, error: mapped.kind });
      return this.cacheCatalog(
        def.id,
        curatedModels(def),
        null,
        describeFailure(mapped, def)[1] + (def.curated.length ? " Showing a short built-in list." : ""),
      );
    }
  }

  catalog(providerId: string): ModelCatalog {
    return this.catalogs.get(providerId as ProviderId) ?? emptyCatalog(providerId as ProviderId);
  }

  // ---- auth-block hooks (for AIService) ------------------------------------

  markAuthFailed(): void {
    const def = getProvider(this.activeId)!;
    this.setConn(def.id, "invalid", "The API key was rejected. Test the connection to try it again, or save a new key.");
  }

  markConnected(): void {
    const def = getProvider(this.activeId)!;
    if (this.conn.get(def.id)?.connection !== "connected") this.setConn(def.id, "connected", null);
  }

  // ---- state ---------------------------------------------------------------

  state(): AIState {
    return {
      practiceCompleted: this.practiceCompleted,
      providerMode: this.options.providerMode ?? "normal",
      encryptionAvailable: this.options.secrets.encryptionAvailable,
      activeProvider: this.activeId,
      providers: PROVIDER_LIST.map(toDescriptor),
      statuses: PROVIDER_LIST.map((def) => this.status(def)),
    };
  }

  /** Status by provider id (public; tolerates unknown ids). */
  statusOf(providerId: string): ProviderStatus {
    const def = getProvider(providerId);
    return def ? this.status(def) : this.fallbackStatus(providerId);
  }

  status(def: ProviderDef): ProviderStatus {
    const configured = this.options.secrets.hasKey(def.id);
    const c = this.conn.get(def.id);
    return {
      id: def.id,
      configured,
      configurationVersion: this.versions.get(def.id) ?? 0,
      verifiedModel: configured ? this.verified.get(def.id) : undefined,
      maskedKey: this.options.secrets.masked(def.id),
      connection: configured ? (c?.connection ?? "untested") : "not-configured",
      message: configured ? (c?.message ?? null) : null,
      checkedAt: c?.checkedAt ?? null,
      selectedModel:
        this.options.settings.getModel(def.id) ??
        (def.id === "openai" ? this.options.openAiModel().id : this.selectedModel(def) || null),
      config: this.options.settings.getConfig(def.id),
    };
  }

  // ---- internals -----------------------------------------------------------

  private selectedModel(def: ProviderDef): string {
    return this.options.settings.getModel(def.id) ?? def.curated[0]?.id ?? "";
  }

  private readKey(def: ProviderDef): string | null {
    try {
      return this.options.secrets.read(def.id);
    } catch {
      return null;
    }
  }

  /** Absolute base URL for REST calls; "" when the user still has to enter one (custom). */
  private baseURLFor(def: ProviderDef): string {
    if (def.id === "openai" && this.options.devOpenAiBaseURL) return this.options.devOpenAiBaseURL.replace(/\/+$/, "");
    return resolveBaseURL(def, this.options.settings.getConfig(def.id)) ?? "";
  }

  private async openAiConnection(): Promise<{ client: OpenAI; model: ModelConfig }> {
    const def = getProvider("openai")!;
    const key = this.readKey(def);
    if (!key) throw new AIError("not-configured", "No API key");
    const base = this.options.openAiModel();
    const selected = this.options.settings.getModel("openai");
    const model = selected ? { ...base, id: selected } : base;
    return { client: this.openAIClient(key, this.options.devOpenAiBaseURL), model };
  }

  private async chatConnection(def: ProviderDef): Promise<ChatConnection> {
    const key = this.readKey(def);
    if (!key) throw new AIError("not-configured", "No API key");
    const baseURL = this.baseURLFor(def);
    if (baseURL === "") throw new AIError("bad-request", "Enter the server address for this provider.");
    const modelId = this.selectedModel(def);
    if (!modelId) throw new AIError("bad-request", "Choose a model for this provider.");
    const headers = { ...this.customHeaders(def), ...(def.extraHeaders ?? {}) };
    const client = this.openAIClient(key, baseURL, headers);
    const model: ModelConfig = {
      tier: "fast",
      id: modelId,
      label: def.name,
      description: "",
      reasoningEffort: null,
      maxOutputTokensCap: DEFAULT_MAX_OUTPUT,
    };
    return {
      client: client as unknown as ChatClient, model, jsonMode: def.capabilities.jsonMode,
      completeVoice: def.id !== "openrouter" ? undefined : async (body, signal) => {
        try {
          const { data, response } = await client.chat.completions.create(body, { signal }).withResponse();
          if (process.env.TYPEEASE_VOICE_DIAGNOSTICS === "1") {
            const count = (n: unknown) =>
              typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 1_000_000 ? n : null;
            this.options.logger.info("Voice translation response", {
              provider: "openrouter", status: response.status, limit: count(body.max_tokens),
              lengthLimited: data?.choices?.[0]?.finish_reason === "length",
              completionTokens: count(data?.usage?.completion_tokens),
              reasoningTokens: count(data?.usage?.completion_tokens_details?.reasoning_tokens),
            });
          }
          return { data, status: response.status };
        } catch (error) {
          if (error instanceof SyntaxError)
            throw new AIError("bad-response", "Invalid completion envelope", { code: "voice-envelope" });
          throw error;
        }
      },
    };
  }

  /** GET {base}{keyCheckPath} with the provider's auth; any non-2xx becomes the matching AIError (no tokens). */
  private async checkKey(def: ProviderDef, baseURL: string, apiKey: string): Promise<void> {
    let response: Response;
    try {
      response = await this.options.fetchFn(`${baseURL}${def.keyCheckPath}`, {
        method: "GET",
        headers: { ...this.customHeaders(def), ...authHeaders(def, apiKey) },
      });
    } catch (error) {
      throw aiErrorFromStatus(0, String(error), this.options.online());
    }
    if (!response.ok) {
      const body = await response.text().catch(() => "");
      throw aiErrorFromStatus(response.status, body.slice(0, 500), this.options.online());
    }
    await readAnswer(response, "data");
  }

  /** A custom endpoint's extra (non-secret, validated on save) headers; {} for every other provider. */
  private customHeaders(def: ProviderDef): Record<string, string> {
    if (!def.fields.includes("headers")) return {};
    try {
      return parseCustomHeaders(this.options.settings.getConfig(def.id).headers ?? "");
    } catch {
      return {}; // Saved values are validated; a hand-edited invalid value is ignored rather than sent.
    }
  }

  private async fetchConnection(def: ProviderDef): Promise<FetchConnection> {
    const key = this.readKey(def);
    if (!key) throw new AIError("not-configured", "No API key");
    const baseURL = this.baseURLFor(def);
    if (!baseURL) throw new AIError("bad-request", "Enter the server address for this provider.");
    const modelId = this.selectedModel(def);
    if (!modelId) throw new AIError("bad-request", "Choose a model for this provider.");
    return {
      fetchFn: this.options.fetchFn,
      baseURL,
      apiKey: key,
      modelId,
      maxOutputTokensCap: DEFAULT_MAX_OUTPUT,
    };
  }

  private openAIClient(
    apiKey: string,
    baseURL: string | undefined,
    extraHeaders?: Record<string, string>,
  ): OpenAI {
    if (this.options.createOpenAIClient) return this.options.createOpenAIClient(apiKey, baseURL);
    return new OpenAI({
      apiKey,
      baseURL,
      maxRetries: 0,
      timeout: 20_000,
      defaultHeaders: extraHeaders,
      fetch: this.options.fetchFn as unknown as typeof fetch,
    });
  }

  private setConn(id: ProviderId, connection: ConnectionState, message: string | null): void {
    if (connection === "invalid" || connection === "failed" || connection === "offline")
      this.verified.delete(id);
    this.conn.set(id, {
      connection,
      message,
      checkedAt:
        connection === "connected" || connection === "invalid" || connection === "failed"
          ? Date.now()
          : (this.conn.get(id)?.checkedAt ?? null),
    });
    this.emitState();
  }

  private cacheCatalog(
    id: ProviderId,
    models: ModelCatalog["models"],
    refreshedAt: number | null,
    error: string | null = null,
  ): ModelCatalog {
    const catalog: ModelCatalog = { providerId: id, models, refreshedAt, loading: false, error };
    this.catalogs.set(id, catalog);
    this.emitState();
    return catalog;
  }

  private fallbackStatus(providerId: string): ProviderStatus {
    return {
      id: providerId as ProviderId,
      configured: false,
      maskedKey: null,
      connection: "not-configured",
      message: "Unknown provider.",
      checkedAt: null,
      selectedModel: null,
      config: {},
    };
  }

  private emitState(): void {
    this.emit("state", this.state());
  }
}

function curatedModels(def: ProviderDef): ModelCatalog["models"] {
  return def.curated.map((m) => ({
    id: m.id,
    name: m.name,
    pricing: m.pricing,
    inputPer1M: null,
    outputPer1M: null,
    contextLength: m.contextLength ?? null,
    maxOutputTokens: null,
    streaming: true,
    structuredOutput: def.protocol === "openai-responses",
    source: "curated" as const,
  }));
}

function emptyCatalog(providerId: ProviderId): ModelCatalog {
  return { providerId, models: [], refreshedAt: null, loading: false, error: null };
}

/** The key works, but writing with the selected model may not. Dated releases count as their alias. */
function missingModel(selected: string | null, listed: ModelCatalog["models"]): string | null {
  if (!selected || !listed.length || !isTextModel(selected) || selected.startsWith("openrouter/")) return null;
  if (listed.some((m) => m.id === selected || m.id.startsWith(`${selected}-`))) return null;
  return `Connected, but "${selected.slice(0, 80)}" is not in this account's model list. Choose another model if writing fails.`;
}

/** Say what failed. A base URL is mentioned only where the user can change it. */
function describeFailure(error: AIError, def: ProviderDef): [ConnectionState, string] {
  const editable = def.fields.includes("baseURL");
  switch (error.kind) {
    case "auth":
      return ["invalid", "The API key was rejected. Check it and save it again."];
    case "permission":
      return ["failed", "The provider refused this request. Check the key's permissions, project and region."];
    case "offline":
      return ["offline", "You're offline. Check your internet connection."];
    case "model-access":
      return ["failed", "The provider's model list was not found." + (editable ? " Check the server address." : " Try again later.")];
    case "quota":
      return ["failed", "No credit left. Check your billing with the provider."];
    case "rate-limit":
      return ["failed", "Too many requests. Wait a moment, then try again."];
    case "timeout":
      return ["failed", "The provider did not answer in time."];
    case "server":
      return ["failed", "The provider had a problem. Your key was not checked. Try again later."];
    case "bad-request":
      return ["failed", "The provider did not accept the check. Your key was not verified."];
    case "bad-response":
      return ["failed", "The provider sent an unexpected answer. Your network may ask you to sign in first" + (editable ? ", or the server address is wrong." : ".")];
    default:
      return ["failed", "Couldn't reach the provider. Check your connection" + (editable ? " and the server address." : ".")];
  }
}

async function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new AIError("timeout", "Timed out")), ms);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    clearTimeout(timer!);
  }
}
