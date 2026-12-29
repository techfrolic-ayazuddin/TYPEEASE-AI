/**
 * TypeEase AI - Model discovery (Stage 7). Fetches each provider's model-list endpoint and normalizes it to
 * ModelMeta. Only OpenRouter reports pricing, so free/paid is derived there; everywhere else pricing is
 * "unknown" (never invented). Non-text models (audio, image, embeddings…) are filtered out heuristically.
 * Pure-ish: all I/O goes through the injected fetch. Parsers are exported for unit tests.
 */
import type { ModelMeta, PricingTier } from "../../../shared/ai/providers";
import type { ProviderDef } from "../providers/registry";
import { authHeaders } from "../providers/transport";
import { AIError, aiErrorFromStatus } from "../errors";

export type FetchLike = (input: string | URL, init?: RequestInit) => Promise<Response>;

export interface DiscoveryContext {
  baseURL: string;
  apiKey: string;
  fetchFn: FetchLike;
  online?: () => boolean;
  /** Extra non-secret headers a custom endpoint needs (Stage 8, validated by AIManager). */
  extraHeaders?: Record<string, string>;
}

export function isTextModel(id: string): boolean {
  // The empty alternation above always matches, so test explicitly instead.
  return !/whisper|tts|text-to-speech|\bembed|embedding|-image|image-|dall|rerank|guard|moderation|video|imagine|audio|speech|transcrib|bge-|kokoro|chatterbox/i.test(
    id,
  );
}

/** OpenRouter: pricing.prompt/completion are per-token USD strings; routers use "-1" sentinels. */
export function parseOpenRouter(json: unknown): ModelMeta[] {
  const data = (json as { data?: unknown[] })?.data ?? [];
  const out: ModelMeta[] = [];
  for (const raw of data) {
    const m = raw as {
      id?: string;
      name?: string;
      context_length?: number;
      pricing?: { prompt?: string; completion?: string };
      top_provider?: { max_completion_tokens?: number };
    };
    if (!m.id || !isTextModel(m.id)) continue;
    const prompt = Number(m.pricing?.prompt);
    const completion = Number(m.pricing?.completion);
    const known = Number.isFinite(prompt) && Number.isFinite(completion) && prompt >= 0 && completion >= 0;
    const pricing: PricingTier =
      m.id.endsWith(":free") || (known && prompt === 0 && completion === 0)
        ? "free"
        : known
          ? "paid"
          : "unknown";
    out.push({
      id: m.id,
      name: m.name ?? m.id,
      pricing,
      inputPer1M: known ? prompt * 1_000_000 : null,
      outputPer1M: known ? completion * 1_000_000 : null,
      contextLength: m.context_length ?? null,
      maxOutputTokens: m.top_provider?.max_completion_tokens ?? null,
      streaming: true,
      structuredOutput: false,
      source: "discovery",
    });
  }
  return out;
}

/** OpenAI-style { data: [{ id }] } (OpenAI, Groq, Cerebras, Mistral, DeepSeek, Qwen, Z.ai, custom). */
export function parseOpenAIList(json: unknown): ModelMeta[] {
  const data = (json as { data?: unknown[] })?.data ?? [];
  return data
    .map((raw) => (raw as { id?: string }).id)
    .filter((id): id is string => typeof id === "string" && isTextModel(id))
    .map((id) => model(id));
}

/** Gemini { models: [{ name: "models/gemini-…", supportedGenerationMethods }] }. */
export function parseGemini(json: unknown): ModelMeta[] {
  const models = (json as { models?: unknown[] })?.models ?? [];
  const out: ModelMeta[] = [];
  for (const raw of models) {
    const m = raw as { name?: string; displayName?: string; supportedGenerationMethods?: string[] };
    const id = m.name?.replace(/^models\//, "");
    if (!id || !isTextModel(id)) continue;
    if (m.supportedGenerationMethods && !m.supportedGenerationMethods.includes("generateContent")) continue;
    out.push({ ...model(id), name: m.displayName ?? id });
  }
  return out;
}

/** Anthropic { data: [{ id, display_name }] }. */
export function parseAnthropic(json: unknown): ModelMeta[] {
  const data = (json as { data?: unknown[] })?.data ?? [];
  return data
    .map((raw) => raw as { id?: string; display_name?: string })
    .filter((m): m is { id: string; display_name?: string } => typeof m.id === "string")
    .map((m) => ({ ...model(m.id), name: m.display_name ?? m.id }));
}

function model(id: string): ModelMeta {
  return {
    id,
    name: id,
    pricing: "unknown",
    inputPer1M: null,
    outputPer1M: null,
    contextLength: null,
    maxOutputTokens: null,
    streaming: true,
    structuredOutput: false,
    source: "discovery",
  };
}

/** The model-list URL for a provider. */
export function modelsUrl(def: ProviderDef, baseURL: string): string | null {
  switch (def.discovery) {
    case "openrouter":
    case "openai-list":
    case "gemini":
    case "anthropic":
      return `${baseURL}/models`;
    default:
      return null;
  }
}

/** Providers that page their list: ask for one full page, so a model is not reported missing by accident. */
const LIST_QUERY: Partial<Record<ProviderDef["discovery"], string>> = { anthropic: "?limit=1000", gemini: "?pageSize=1000" };

/** Read a JSON answer. A sign-in page or an unrelated body is an error, not an empty list. */
export async function readAnswer(response: Response, key: "data" | "models"): Promise<Record<string, unknown>> {
  let json: unknown;
  try {
    json = await response.json();
  } catch {
    json = null;
  }
  if (Array.isArray(json)) json = { [key]: json }; // Some OpenAI-compatible servers return the bare list.
  const value = json && typeof json === "object" ? (json as Record<string, unknown>)[key] : null;
  if (!value || typeof value !== "object") throw new AIError("bad-response", "Unexpected answer");
  return json as Record<string, unknown>;
}

/** Fetch and normalize a provider's models. Throws AIError on failure. */
export async function discoverModels(def: ProviderDef, ctx: DiscoveryContext): Promise<ModelMeta[]> {
  const url = modelsUrl(def, ctx.baseURL);
  if (!url) return [];
  let response: Response;
  try {
    response = await ctx.fetchFn(url + (LIST_QUERY[def.discovery] ?? ""), {
      method: "GET",
      // Auth last: a custom header can never replace the provider's own authorization header.
      headers: { ...ctx.extraHeaders, ...authHeaders(def, ctx.apiKey) },
    });
  } catch (error) {
    throw aiErrorFromStatus(0, String(error), ctx.online?.() ?? true);
  }
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw aiErrorFromStatus(response.status, body.slice(0, 500), ctx.online?.() ?? true);
  }
  const json = await readAnswer(response, def.discovery === "gemini" ? "models" : "data");
  switch (def.discovery) {
    case "openrouter":
      return parseOpenRouter(json);
    case "gemini":
      return parseGemini(json);
    case "anthropic":
      return parseAnthropic(json);
    default:
      return parseOpenAIList(json);
  }
}
