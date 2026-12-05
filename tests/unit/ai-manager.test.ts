import { describe, expect, it, vi } from "vitest";
import { AIManager, type ManagerSettings } from "../../src/main/ai/ai-manager";
import { SecretStore, type SecretCrypto, type StoredSecret } from "../../src/main/storage/secret-store";
import { MODELS } from "../../src/main/ai/config/models";
import { OpenAIProvider } from "../../src/main/ai/providers/openai-provider";
import { OpenAICompatibleProvider } from "../../src/main/ai/providers/openai-compatible-provider";
import { GeminiProvider } from "../../src/main/ai/providers/gemini-adapter";
import { AnthropicProvider } from "../../src/main/ai/providers/anthropic-adapter";

const crypto: SecretCrypto = {
  isEncryptionAvailable: () => true,
  encryptString: (p) => Buffer.from([...Buffer.from(p, "utf8")].map((b) => b ^ 0x5a)),
  decryptString: (d) => Buffer.from([...d].map((b) => b ^ 0x5a)).toString("utf8"),
};

function memoryPersistence() {
  const map = new Map<string, StoredSecret>();
  return {
    read: (id: string) => map.get(id) ?? null,
    write: (id: string, s: StoredSecret | null) => void (s ? map.set(id, s) : map.delete(id)),
    list: () => [...map.keys()],
  };
}

function memorySettings(initial: { activeProvider?: string } = {}): ManagerSettings {
  let active = initial.activeProvider ?? "openai";
  const models = new Map<string, string>();
  const config = new Map<string, Record<string, string>>();
  return {
    getActiveProvider: () => active,
    getModel: (id) => models.get(id),
    getConfig: (id) => config.get(id) ?? {},
    setActiveProvider: (id) => void (active = id),
    setModel: (id, m) => void models.set(id, m),
    setConfig: (id, c) => void config.set(id, c),
  };
}

const silent = { info: () => undefined, warn: () => undefined };

function manager(
  opts: { settings?: ManagerSettings; fetchFn?: typeof fetch; allowLocalHttp?: boolean } = {},
) {
  const secrets = new SecretStore(crypto, memoryPersistence());
  const m = new AIManager({
    secrets,
    settings: opts.settings ?? memorySettings(),
    online: () => true,
    logger: silent,
    fetchFn: (opts.fetchFn ?? (async () => new Response("{}", { status: 200 }))) as never,
    allowLocalHttp: opts.allowLocalHttp ?? false,
    openAiModel: () => MODELS.fast,
    createOpenAIClient: () => ({}) as never,
  });
  return { manager: m, secrets };
}

describe("AIManager provider resolution", () => {
  it("builds the right adapter per active provider protocol", () => {
    const settings = memorySettings();
    const { manager: m, secrets } = manager({ settings });
    for (const id of ["openai", "openrouter", "google", "anthropic", "qwen"])
      secrets.save(id, "sk-key-0000000000000000");
    settings.setModel("openrouter", "x/y");
    settings.setModel("qwen", "qwen-max");
    settings.setModel("google", "gemini-3.5-flash");
    settings.setModel("anthropic", "claude-sonnet-5-5");

    settings.setActiveProvider("openai");
    expect(m.provider()).toBeInstanceOf(OpenAIProvider);
    settings.setActiveProvider("openrouter");
    expect(m.provider()).toBeInstanceOf(OpenAICompatibleProvider);
    settings.setActiveProvider("google");
    expect(m.provider()).toBeInstanceOf(GeminiProvider);
    settings.setActiveProvider("anthropic");
    expect(m.provider()).toBeInstanceOf(AnthropicProvider);
    settings.setActiveProvider("qwen");
    expect(m.provider()).toBeInstanceOf(OpenAICompatibleProvider);
  });

  it("modelId uses the selected model, or the OpenAI tier default", () => {
    const settings = memorySettings({ activeProvider: "openai" });
    const { manager: m } = manager({ settings });
    expect(m.modelId()).toBe(MODELS.fast.id);
    settings.setModel("openai", "gpt-custom");
    expect(m.modelId()).toBe("gpt-custom");
    settings.setActiveProvider("groq");
    settings.setModel("groq", "llama-3.3-70b-versatile");
    expect(m.modelId()).toBe("llama-3.3-70b-versatile");
  });
});

describe("AIManager keys and status", () => {
  it("saves, masks, and removes keys per provider independently", () => {
    const { manager: m } = manager();
    expect(m.saveKey("openrouter", "sk-or-v1-abcdefabcdef1234").ok).toBe(true);
    expect(m.saveKey("groq", "gsk_abcdefabcdef1234").ok).toBe(true);
    const or = m.statusOf("openrouter");
    expect(or).toMatchObject({ configured: true, maskedKey: "••••••••••••1234", connection: "untested" });
    expect(m.statusOf("anthropic").configured).toBe(false);
    m.removeKey("openrouter");
    expect(m.statusOf("openrouter").configured).toBe(false);
    expect(m.statusOf("groq").configured).toBe(true);
  });

  it("rejects an invalid key and reports it", () => {
    const { manager: m } = manager();
    const result = m.saveKey("openai", "has spaces");
    expect(result.ok).toBe(false);
  });

  it("state lists every provider with a status and the active one", () => {
    const settings = memorySettings({ activeProvider: "openrouter" });
    const { manager: m } = manager({ settings });
    const state = m.state();
    expect(state.activeProvider).toBe("openrouter");
    expect(state.providers.length).toBe(state.statuses.length);
    expect(state.statuses.find((s) => s.id === "openai")).toBeDefined();
  });

  it("setConfig validates base URLs (https only unless dev-local)", () => {
    const { manager: m } = manager({ allowLocalHttp: false });
    expect(m.setConfig("custom", "baseURL", "http://evil.test/v1").ok).toBe(false);
    expect(m.setConfig("custom", "baseURL", "https://ok.test/v1").ok).toBe(true);
    expect(m.setConfig("custom", "displayName", "My LLM").ok).toBe(true);
    expect(m.setConfig("openai", "baseURL", "https://x").ok).toBe(false); // openai has no such field
  });
});

describe("AIManager connection test and discovery", () => {
  it("tests via the model-list endpoint (no text) and marks connected", async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({ data: [{ id: "a/b:free", pricing: { prompt: "0", completion: "0" } }] }),
          { status: 200 },
        ),
    );
    const settings = memorySettings();
    const { manager: m } = manager({ settings, fetchFn: fetchFn as never });
    m.saveKey("openrouter", "sk-or-v1-abcdefabcdef1234");
    const status = await m.testConnection("openrouter");
    expect(status.connection).toBe("connected");
    expect(fetchFn).toHaveBeenCalledWith(
      expect.stringContaining("/models"),
      expect.objectContaining({ method: "GET" }),
    );
  });

  it("maps a 401 test to invalid", async () => {
    const fetchFn = async () => new Response("no", { status: 401 });
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("groq", "gsk_abcdefabcdef1234");
    expect((await m.testConnection("groq")).connection).toBe("invalid");
  });

  it("discovers and caches models; classifies free/paid", async () => {
    let calls = 0;
    const fetchFn = async () => {
      calls++;
      return new Response(
        JSON.stringify({
          data: [
            { id: "a/free:free", pricing: { prompt: "0", completion: "0" } },
            { id: "a/paid", pricing: { prompt: "0.001", completion: "0.002" } },
          ],
        }),
        { status: 200 },
      );
    };
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("openrouter", "sk-or-v1-abcdefabcdef1234");
    const cat = await m.discover("openrouter");
    expect(cat.models.find((x) => x.id === "a/free:free")?.pricing).toBe("free");
    expect(cat.models.find((x) => x.id === "a/paid")?.pricing).toBe("paid");
    await m.discover("openrouter"); // cached
    expect(calls).toBe(1);
    await m.discover("openrouter", true); // forced
    expect(calls).toBe(2);
  });

  it("falls back to the curated list (no key) without calling the network", async () => {
    const fetchFn = vi.fn();
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    const cat = await m.discover("anthropic");
    expect(fetchFn).not.toHaveBeenCalled();
    expect(cat.models.map((x) => x.id)).toContain("claude-sonnet-5-5");
    expect(cat.models.every((x) => x.source === "curated")).toBe(true);
  });
});
