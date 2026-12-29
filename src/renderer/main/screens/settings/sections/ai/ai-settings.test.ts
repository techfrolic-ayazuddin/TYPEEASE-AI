import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  AIState,
  ModelMeta,
  ProviderDescriptor,
  ProviderId,
  ProviderStatus,
} from "../../../../../../shared/ai/providers";
import {
  categoryOf,
  countByPricing,
  filterModels,
  formatContext,
  formatPrice,
  formatRefreshed,
  modelVendor,
  organizeProviders,
} from "./model";
import { AvailableProviders, ConnectedProviders, DefaultProviderCard, ModelList } from "./parts";

const descriptor = (
  id: ProviderId,
  protocol: ProviderDescriptor["protocol"],
  extra: Partial<ProviderDescriptor> = {},
): ProviderDescriptor => ({
  id,
  name:
    {
      openai: "OpenAI",
      openrouter: "OpenRouter",
      google: "Google AI Studio",
      anthropic: "Anthropic Claude",
      groq: "Groq",
      custom: "Custom (OpenAI-compatible)",
    }[id as string] ?? id,
  description: `${id} description that is fairly long and must never be truncated in the card layout.`,
  protocol,
  keyHint: "key…",
  fields: id === "custom" ? ["displayName", "baseURL", "modelId", "headers"] : [],
  hasFreeOption: id === "openrouter" || id === "groq",
  docsUrl: "https://example.com",
  discovery: true,
  ...extra,
});

const status = (id: ProviderId, extra: Partial<ProviderStatus> = {}): ProviderStatus => ({
  id,
  configured: false,
  maskedKey: null,
  connection: "not-configured",
  message: null,
  checkedAt: null,
  selectedModel: null,
  config: {},
  ...extra,
});

function state(
  active: ProviderId,
  configured: Partial<Record<ProviderId, Partial<ProviderStatus>>>,
): AIState {
  const providers = [
    descriptor("openai", "openai-responses"),
    descriptor("openrouter", "openai-chat"),
    descriptor("google", "gemini"),
    descriptor("anthropic", "anthropic"),
    descriptor("groq", "openai-chat"),
    descriptor("custom", "openai-chat"),
  ];
  return {
    providerMode: "normal",
    encryptionAvailable: true,
    activeProvider: active,
    providers,
    statuses: providers.map((p) =>
      configured[p.id]
        ? status(p.id, {
            configured: true,
            connection: "connected",
            maskedKey: "••••••••••••a775",
            ...configured[p.id],
          })
        : status(p.id),
    ),
  };
}

const model = (id: string, pricing: ModelMeta["pricing"], extra: Partial<ModelMeta> = {}): ModelMeta => ({
  id,
  name: id,
  pricing,
  streaming: true,
  structuredOutput: false,
  source: "discovery",
  ...extra,
});

describe("organizeProviders", () => {
  it("default provider first; connected = only providers with a saved key; available grouped by API type", () => {
    const organized = organizeProviders(
      state("openrouter", { openrouter: { selectedModel: "x/y:free" }, google: { connection: "untested" } }),
    );
    expect(organized.defaultProvider.provider.id).toBe("openrouter");
    expect(organized.connected.map((v) => v.provider.id)).toEqual(["openrouter", "google"]);
    expect(organized.connected[0].isDefault).toBe(true);
    expect(organized.available.map((g) => [g.category, g.providers.map((v) => v.provider.id)])).toEqual([
      ["native", ["openai", "anthropic"]],
      ["compatible", ["groq"]],
      ["custom", ["custom"]],
    ]);
  });

  it("never invents connected providers; the default is shown even when not configured", () => {
    const organized = organizeProviders(state("openai", {}));
    expect(organized.connected).toEqual([]);
    expect(organized.defaultProvider).toMatchObject({ isDefault: true, status: { configured: false } });
    expect(organized.available.flatMap((g) => g.providers)).toHaveLength(6);
  });

  it("uses a custom endpoint's own display name", () => {
    const organized = organizeProviders(
      state("custom", { custom: { config: { displayName: "Office LLM" } } }),
    );
    expect(organized.defaultProvider.name).toBe("Office LLM");
  });

  it("categorizes providers by protocol", () => {
    expect(categoryOf(descriptor("openrouter", "openai-chat"))).toBe("compatible");
    expect(categoryOf(descriptor("google", "gemini"))).toBe("native");
    expect(categoryOf(descriptor("openai", "openai-responses"))).toBe("native");
    expect(categoryOf(descriptor("custom", "openai-chat"))).toBe("custom");
  });
});

describe("model selector logic", () => {
  const models = [
    model("meta-llama/llama-3.3-70b:free", "free", { contextLength: 131072 }),
    model("openai/gpt-x", "paid", { inputPer1M: 0.1, outputPer1M: 0.4 }),
    model("vendor/mystery", "unknown"),
    model("google/gemma-3:free", "free"),
  ];

  it("filters by Free / Paid / Unknown with counts", () => {
    expect(countByPricing(models)).toEqual({ all: 4, free: 2, paid: 1, unknown: 1 });
    expect(filterModels(models, { filter: "free", query: "" }).map((m) => m.id)).toEqual([
      "meta-llama/llama-3.3-70b:free",
      "google/gemma-3:free",
    ]);
    expect(filterModels(models, { filter: "unknown", query: "" }).map((m) => m.pricing)).toEqual(["unknown"]);
  });

  it("search matches every word, case-insensitively; the selected model stays first", () => {
    expect(filterModels(models, { filter: "all", query: "LLAMA free" }).map((m) => m.id)).toEqual([
      "meta-llama/llama-3.3-70b:free",
    ]);
    expect(filterModels(models, { filter: "all", query: "", selectedId: "vendor/mystery" })[0].id).toBe(
      "vendor/mystery",
    );
  });

  it("never invents prices: unknown and price-less paid models show no price", () => {
    expect(formatPrice(models[0])).toBe("Listed as free");
    expect(formatPrice(models[1])).toBe("$0.1 in · $0.4 out per 1M tokens");
    expect(formatPrice(models[2])).toBeNull();
    expect(formatPrice(model("p", "paid"))).toBeNull();
  });

  it("formats context, vendor and refresh time", () => {
    expect(formatContext(131072)).toBe("131K");
    expect(formatContext(1_048_576)).toBe("1M");
    expect(formatContext(null)).toBeNull();
    expect(modelVendor(models[0], "OpenRouter")).toBe("meta-llama");
    expect(modelVendor(model("glm-5.1", "unknown"), "Z.ai (GLM)")).toBe("Z.ai (GLM)");
    const now = Date.now();
    expect(formatRefreshed(now - 10_000, now)).toBe("Updated just now");
    expect(formatRefreshed(now - 5 * 60_000, now)).toBe("Updated 5 min ago");
    expect(formatRefreshed(null, now)).toBeNull();
  });
});

describe("Settings → AI parts (static render)", () => {
  const organized = organizeProviders(
    state("openrouter", { openrouter: { selectedModel: "particle-ai/particle-1:free" }, google: {} }),
  );

  it("default provider card: name, status, model, Change provider/model", () => {
    const html = renderToStaticMarkup(
      createElement(DefaultProviderCard, {
        view: organized.defaultProvider,
        changeProvider: createElement("button", null, "Change provider"),
        onChangeModel: () => undefined,
        onSetUp: () => undefined,
      }),
    );
    expect(html).toContain("Default API-key provider");
    expect(html).toContain("OpenRouter");
    expect(html).toContain("Key accepted");
    // An accepted key says nothing about the model yet.
    expect(html).toContain("The model is checked with your first request.");
    expect(html).not.toContain("already answered a request");
    expect(html).toContain("particle-ai/particle-1:free");
    expect(html).toContain("Change model");
    expect(html).not.toContain("Set up OpenRouter");
  });

  it("an unconfigured default offers Set up instead of Change model", () => {
    const html = renderToStaticMarkup(
      createElement(DefaultProviderCard, {
        view: organizeProviders(state("openai", {})).defaultProvider,
        changeProvider: null,
        onChangeModel: () => undefined,
        onSetUp: () => undefined,
      }),
    );
    expect(html).toContain("Not set up");
    expect(html).toContain("Set up OpenAI");
    expect(html).not.toContain("Change model");
  });

  it("connected list: only configured providers, one In use badge, Use for writing for the others, no key shown", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectedProviders, {
        views: organized.connected,
        onConfigure: () => undefined,
        onSetDefault: () => undefined,
      }),
    );
    expect(html).toContain('data-testid="connected-openrouter"');
    expect(html).toContain('data-testid="connected-google"');
    expect(html).not.toContain('data-testid="connected-anthropic"');
    expect(html.match(/>In use</g)).toHaveLength(1);
    expect(html).toContain("Use for writing");
    expect(html).not.toContain("a775"); // the masked key lives in the drawer, never in the list
  });

  it("empty connected list is a compact hint", () => {
    const html = renderToStaticMarkup(
      createElement(ConnectedProviders, {
        views: [],
        onConfigure: () => undefined,
        onSetDefault: () => undefined,
      }),
    );
    expect(html).toContain("No API key saved yet");
  });

  it("available providers: grouped, responsive (container queries), full descriptions, no protocol names", () => {
    const html = renderToStaticMarkup(
      createElement(AvailableProviders, { groups: organized.available, onConfigure: () => undefined }),
    );
    expect(html).toContain("OpenAI, Google and Anthropic");
    expect(html).toContain("More providers");
    expect(html).toContain("For experts");
    expect(html).toContain("@container");
    expect(html).toContain("@lg:grid-cols-2");
    expect(html).not.toMatch(/Messages API|Responses API|Chat Completions/);
    expect(html).toContain("May offer free use");
    expect(html).not.toMatch(/line-clamp|truncate[^"]*">[^<]*description/);
    expect(html).toContain("must never be truncated in the card layout.");
  });

  it("model list: pricing badges, selected state, honest availability, empty and loading states", () => {
    const models = [
      model("a/free:free", "free", { contextLength: 32768 }),
      model("b/paid", "paid"),
      model("c/x", "unknown", { source: "curated" }),
    ];
    const html = renderToStaticMarkup(
      createElement(ModelList, {
        models,
        selectedId: "b/paid",
        providerName: "OpenRouter",
        loading: false,
        emptyMessage: "none",
        onSelect: () => undefined,
      }),
    );
    expect(html).toContain(">Listed free<");
    expect(html).not.toContain(">FREE<");
    expect(html).toContain(">Paid<");
    expect(html).toContain(">Price not listed<");
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain("Selected");
    expect(html).toContain("reads up to 33K tokens");
    expect(html).toContain("Suggested, not checked");
    expect(html).toContain("In your account's list".replace("'", "&#x27;"));

    const empty = renderToStaticMarkup(
      createElement(ModelList, {
        models: [],
        selectedId: null,
        providerName: "X",
        loading: false,
        emptyMessage: "Nothing matches.",
        onSelect: () => undefined,
      }),
    );
    expect(empty).toContain("Nothing matches.");
    const loading = renderToStaticMarkup(
      createElement(ModelList, {
        models: [],
        selectedId: null,
        providerName: "X",
        loading: true,
        emptyMessage: "",
        onSelect: () => undefined,
      }),
    );
    expect(loading).toContain('aria-busy="true"');
  });
});
