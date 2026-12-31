import { describe, expect, it } from "vitest";
import {
  PROVIDERS,
  PROVIDER_LIST,
  getProvider,
  resolveBaseURL,
  toDescriptor,
} from "../../src/main/ai/providers/registry";
import { authHeaders, validateBaseURL } from "../../src/main/ai/providers/transport";
import { readSSE } from "../../src/main/ai/providers/sse";
import {
  modelsUrl,
  parseAnthropic,
  parseGemini,
  parseOpenAIList,
  parseOpenRouter,
} from "../../src/main/ai/models/discovery";
import { PROVIDER_IDS } from "../../src/shared/ai/providers";

describe("provider registry", () => {
  it("defines every provider id with a sane descriptor", () => {
    for (const id of PROVIDER_IDS) {
      const def = getProvider(id);
      expect(def, id).toBeDefined();
      expect(def!.name.length).toBeGreaterThan(0);
      expect(def!.docsUrl.startsWith("https://")).toBe(true);
    }
    expect(PROVIDER_LIST).toHaveLength(PROVIDER_IDS.length);
  });

  it("uses the confirmed protocols: OpenAI responses, Gemini/Anthropic native, the rest chat", () => {
    expect(PROVIDERS.openai.protocol).toBe("openai-responses");
    expect(PROVIDERS.google.protocol).toBe("gemini");
    expect(PROVIDERS.anthropic.protocol).toBe("anthropic");
    for (const id of [
      "openrouter",
      "qwen",
      "zai",
      "deepseek",
      "groq",
      "cerebras",
      "mistral",
      "custom",
    ] as const) {
      expect(PROVIDERS[id].protocol, id).toBe("openai-chat");
    }
  });

  it("pins only confirmed curated model ids and never invents prices", () => {
    expect(PROVIDERS.anthropic.curated.map((m) => m.id)).toContain("claude-sonnet-5-5");
    // The first entry is the default. Groq retired its Llama 3.1 8B and 3.3 70B models on 2026-08-16.
    expect(PROVIDERS.groq.curated.map((m) => m.id)).toEqual(["openai/gpt-oss-20b", "openai/gpt-oss-120b"]);
    expect(PROVIDERS.deepseek.curated.map((m) => m.id)).toContain("deepseek-flash");
    for (const def of PROVIDER_LIST) {
      for (const m of def.curated) expect(["free", "paid", "unknown"]).toContain(m.pricing);
    }
  });

  it("marks custom with the right fields and no default base URL", () => {
    expect(PROVIDERS.custom.fields).toEqual(["displayName", "baseURL", "modelId", "headers"]);
    expect(PROVIDERS.custom.defaultBaseURL).toBeNull();
    expect(resolveBaseURL(PROVIDERS.custom, {})).toBeNull();
    expect(resolveBaseURL(PROVIDERS.custom, { baseURL: "https://x.test/v1/" })).toBe("https://x.test/v1");
  });

  it("resolveBaseURL prefers a saved override, strips trailing slashes", () => {
    expect(resolveBaseURL(PROVIDERS.openrouter, {})).toBe("https://openrouter.ai/api/v1");
    expect(
      resolveBaseURL(PROVIDERS.qwen, { baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1/" }),
    ).toBe("https://dashscope.aliyuncs.com/compatible-mode/v1");
    // B02: null became the relative address "/models" in the connection test.
    expect(resolveBaseURL(PROVIDERS.openai, {})).toBe("https://api.openai.com/v1");
  });

  it("descriptor hides internals and reports discovery availability", () => {
    const d = toDescriptor(PROVIDERS.openrouter);
    expect(d).toMatchObject({ id: "openrouter", discovery: true, hasFreeOption: true });
    expect(d).not.toHaveProperty("defaultBaseURL");
  });
});

describe("auth headers", () => {
  it("builds the right header per auth style", () => {
    expect(authHeaders(PROVIDERS.openrouter, "sk-or-x")).toEqual({ authorization: "Bearer sk-or-x" });
    expect(authHeaders(PROVIDERS.google, "AIza-x")).toEqual({ "x-goog-api-key": "AIza-x" });
    expect(authHeaders(PROVIDERS.anthropic, "sk-ant-x")).toEqual({
      "anthropic-version": "2023-06-01",
      "x-api-key": "sk-ant-x",
    });
  });
});

describe("validateBaseURL", () => {
  it("requires https for remote hosts", () => {
    expect(validateBaseURL("https://api.example.com/v1/", false)).toBe("https://api.example.com/v1");
    expect(() => validateBaseURL("http://api.example.com/v1", false)).toThrow(/https/);
    expect(() => validateBaseURL("ftp://x", false)).toThrow();
    expect(() => validateBaseURL("not a url", false)).toThrow();
  });

  it("allows http localhost only when dev-allowed", () => {
    expect(validateBaseURL("http://localhost:1234/v1", true)).toBe("http://localhost:1234/v1");
    expect(validateBaseURL("http://127.0.0.1:8080/v1", true)).toBe("http://127.0.0.1:8080/v1");
    expect(() => validateBaseURL("http://localhost:1234/v1", false)).toThrow();
    expect(() => validateBaseURL("http://evil.example.com", true)).toThrow();
  });
});

describe("SSE reader", () => {
  async function collect(text: string): Promise<Array<{ event: string | null; data: string }>> {
    const body = new Response(text).body!;
    const out = [];
    for await (const e of readSSE(body)) out.push(e);
    return out;
  }

  it("parses event/data blocks and multi-line data", async () => {
    const events = await collect(
      'event: a\ndata: one\n\ndata: {"x":1}\n\nevent: content_block_delta\ndata: line1\ndata: line2\n\n',
    );
    expect(events[0]).toEqual({ event: "a", data: "one" });
    expect(events[1]).toEqual({ event: null, data: '{"x":1}' });
    expect(events[2]).toEqual({ event: "content_block_delta", data: "line1\nline2" });
  });
});

describe("model discovery parsers", () => {
  it("OpenRouter: pricing → free/paid/unknown, :free suffix, -1 sentinel", () => {
    const models = parseOpenRouter({
      data: [
        {
          id: "a/free-model:free",
          name: "Free",
          pricing: { prompt: "0", completion: "0" },
          context_length: 8192,
        },
        { id: "a/paid", name: "Paid", pricing: { prompt: "0.000001", completion: "0.000002" } },
        { id: "openrouter/auto", name: "Auto", pricing: { prompt: "-1", completion: "-1" } },
        { id: "a/whisper-large", pricing: { prompt: "0", completion: "0" } },
      ],
    });
    const byId = Object.fromEntries(models.map((m) => [m.id, m]));
    expect(byId["a/free-model:free"].pricing).toBe("free");
    expect(byId["a/free-model:free"].contextLength).toBe(8192);
    expect(byId["a/paid"]).toMatchObject({ pricing: "paid", inputPer1M: 1, outputPer1M: 2 });
    expect(byId["openrouter/auto"].pricing).toBe("unknown"); // -1 sentinel, not free
    expect(byId["a/whisper-large"]).toBeUndefined(); // non-text filtered out
  });

  it("OpenAI list: ids with non-text filtered, pricing unknown", () => {
    const models = parseOpenAIList({
      data: [
        { id: "llama-3.3-70b" },
        { id: "whisper-large-v3" },
        { id: "text-embedding-3" },
        { id: "gpt-oss-20b" },
      ],
    });
    expect(models.map((m) => m.id)).toEqual(["llama-3.3-70b", "gpt-oss-20b"]);
    expect(models[0].pricing).toBe("unknown");
  });

  it("Gemini: keeps models that support generateContent", () => {
    const models = parseGemini({
      models: [
        {
          name: "models/gemini-3.5-flash",
          displayName: "Gemini 3.5 Flash",
          supportedGenerationMethods: ["generateContent"],
        },
        { name: "models/embedding-001", supportedGenerationMethods: ["embedContent"] },
      ],
    });
    expect(models.map((m) => m.id)).toEqual(["gemini-3.5-flash"]);
    expect(models[0].name).toBe("Gemini 3.5 Flash");
  });

  it("Anthropic: ids with display names", () => {
    const models = parseAnthropic({ data: [{ id: "claude-sonnet-5-5", display_name: "Claude Sonnet 5.5" }] });
    expect(models[0]).toMatchObject({
      id: "claude-sonnet-5-5",
      name: "Claude Sonnet 5.5",
      pricing: "unknown",
    });
  });

  it("model-list URL is {base}/models for discovery kinds", () => {
    expect(modelsUrl(PROVIDERS.openrouter, "https://openrouter.ai/api/v1")).toBe(
      "https://openrouter.ai/api/v1/models",
    );
    expect(modelsUrl(PROVIDERS.google, "https://x/v1beta")).toBe("https://x/v1beta/models");
  });
});
