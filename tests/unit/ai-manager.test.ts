import { formatVoice } from "../../src/main/voice/format-voice";
import { AIService } from "../../src/main/ai/ai-service";
import { FileTranscriber } from "../../src/main/voice/transcription";
import { VoiceSession } from "../../src/main/voice/voice-session";
import { DEFAULT_SETTINGS } from "../../src/shared/settings/settings";
import { voiceRoute } from "../../src/renderer/main/voice/processing-route";
import { describe, expect, it, vi } from "vitest";
import OpenAI from "openai";
import { MORE_ACTIONS, ToneSchema, WritingModeSchema } from "../../src/shared/ai/types";
import { styleInstruction } from "../../src/main/ai/prompts";
import { AIManager, type ManagerSettings } from "../../src/main/ai/ai-manager";
import { SecretStore, type SecretCrypto, type StoredSecret } from "../../src/main/storage/secret-store";
import { MODELS } from "../../src/main/ai/config/models";
import { OpenAIProvider } from "../../src/main/ai/providers/openai-provider";
import { OpenAICompatibleProvider } from "../../src/main/ai/providers/openai-compatible-provider";
import { GeminiProvider } from "../../src/main/ai/providers/gemini-adapter";
import { AnthropicProvider } from "../../src/main/ai/providers/anthropic-adapter";
import type { GenerateEvent, GenerateRequest } from "../../src/main/ai/types";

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
  opts: {
    logger?: typeof silent;
    settings?: ManagerSettings;
    fetchFn?: typeof fetch;
    allowLocalHttp?: boolean;
    createOpenAIClient?: (key: string, baseURL: string | undefined) => OpenAI;
  } = {},
) {
  const secrets = new SecretStore(crypto, memoryPersistence());
  const m = new AIManager({
    secrets,
    settings: opts.settings ?? memorySettings(),
    online: () => true,
    logger: opts.logger ?? silent,
    fetchFn: (opts.fetchFn ?? (async () => new Response("{}", { status: 200 }))) as never,
    allowLocalHttp: opts.allowLocalHttp ?? false,
    openAiModel: () => MODELS.fast,
    createOpenAIClient: opts.createOpenAIClient ?? (() => ({}) as never),
  });
  return { manager: m, secrets };
}

describe("writing access evidence", () => {
  it("keeps storage, connection, and completed writing distinct", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "gpt-4o-mini" }] })));
    const { manager: m } = manager({ fetchFn });
    expect(m.saveKey("openai", "synthetic-test-only-12345678").ok).toBe(true);
    expect(m.statusOf("openai").connection).toBe("untested");
    expect(fetchFn).not.toHaveBeenCalled();
    const tested = await m.testConnection("openai");
    expect(tested.connection).toBe("connected");
    expect(tested.verifiedModel).toBeUndefined();
    m.beginWritingCheck()(true);
    expect(m.statusOf("openai").verifiedModel).toBe(m.modelId());
    m.setModel("openai", "gpt-4o");
    expect(m.statusOf("openai").verifiedModel).toBeUndefined();
    expect(m.state().practiceCompleted).toBeFalsy();
    m.completePractice();
    expect(m.state().practiceCompleted).toBe(true);
  });
  it("discards late success and denial after replacing a key", () => {
    const { manager: m } = manager();
    m.saveKey("openai", "synthetic-test-only-12345678");
    const complete = m.beginWritingCheck();
    m.saveKey("openai", "synthetic-test-only-87654321");
    complete(true);
    complete(false);
    expect(m.statusOf("openai").connection).toBe("untested");
    expect(m.statusOf("openai").verifiedModel).toBeUndefined();
  });
});

describe("AIManager provider resolution", () => {
  it("routes every writing action through the xAI SDK endpoint and consumes SSE without network access", async () => {
    const requests: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const mockFetch: typeof fetch = async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
        body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      });
      const chunk = (content: string, finish_reason: string | null = null) =>
        `data: ${JSON.stringify({ id: "fixture", object: "chat.completion.chunk", choices: [{ index: 0, delta: { content }, finish_reason }] })}\n\n`;
      return new Response(chunk("Synthetic ") + chunk("result", "stop") + "data: [DONE]\n\n", {
        headers: { "content-type": "text/event-stream" },
      });
    };
    const settings = memorySettings({ activeProvider: "xai" });
    const { manager: m, secrets } = manager({
      settings,
      createOpenAIClient: (apiKey, baseURL) =>
        new OpenAI({ apiKey, baseURL, fetch: mockFetch, maxRetries: 0 }),
    });
    secrets.save("xai", "xai-synthetic-fixture-key");
    settings.setModel("xai", "grok-manual-fixture");
    for (const mode of WritingModeSchema.options) {
      const request: GenerateRequest = {
        text: "Synthetic source",
        mode,
        variation: null,
        inputLanguage: "en",
        inputScript: "latin",
        languageConfident: true,
        outputLanguage: "same",
        ...(mode === "smart-reply"
          ? { contentSubtype: "professional" as const }
          : mode === "summarize"
            ? { contentSubtype: "short" as const }
            : mode === "explain"
              ? { contentSubtype: "simple" as const }
              : {}),
        ...(mode === "transliterate" ? { transliterationDirection: "hi-latin-to-deva" as const } : {}),
      };
      const events: GenerateEvent[] = [];
      for await (const event of m.provider().generate(request, new AbortController().signal))
        events.push(event);
      expect(events.some((e) => e.type === "delta")).toBe(true);
      expect(events.at(-1)).toMatchObject({ type: "done", text: "Synthetic result" });
    }
    expect(requests).toHaveLength(WritingModeSchema.options.length);
    for (const request of requests) {
      expect(request.url).toBe("https://api.x.ai/v1/chat/completions");
      expect(request.headers.get("authorization")).toBe("Bearer xai-synthetic-fixture-key");
      expect(request.body).toMatchObject({ model: "grok-manual-fixture", stream: true });
      expect(request.body.max_tokens).toBeGreaterThan(0);
      expect(request.body).not.toHaveProperty("response_format");
      expect(request.body.messages).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ role: "system" }),
          expect.objectContaining({ role: "user" }),
        ]),
      );
    }
  });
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
  it("isolates encrypted xAI credentials, masked renderer state, model and default selection", () => {
    const settings = memorySettings();
    const { manager: m, secrets } = manager({ settings });
    const key = "xai-synthetic-private-12345678";
    expect(m.saveKey("xai", key).ok).toBe(true);
    expect(m.saveKey("openrouter", "sk-other-synthetic-87654321").ok).toBe(true);
    expect(JSON.stringify(m.state())).not.toContain(key);
    expect(m.statusOf("xai").maskedKey).toContain("5678");
    m.setModel("xai", "grok-manual-fixture");
    m.setActive("xai");
    expect(m.provider()).toBeInstanceOf(OpenAICompatibleProvider);
    expect(m.modelId()).toBe("grok-manual-fixture");
    expect(m.saveKey("xai", "xai-updated-private-abcdefgh").ok).toBe(true);
    expect(secrets.masked("xai")).toContain("efgh");
    m.setActive("openrouter");
    m.removeKey("xai");
    expect(m.statusOf("xai").configured).toBe(false);
    expect(m.statusOf("openrouter").configured).toBe(true);
    expect(m.state().activeProvider).toBe("openrouter");
  });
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
  it("discovers xAI text models using bearer auth without generation or another endpoint", async () => {
    const fetchFn = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            data: [{ id: "grok-text-fixture" }, { id: "grok-imagine-image" }, { id: "grok-video" }],
          }),
        ),
    );
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("xai", "xai-synthetic-12345678");
    expect((await m.testConnection("xai")).connection).toBe("connected");
    const models = await m.discover("xai", true);
    expect(models.models.map((x) => x.id)).toEqual(["grok-text-fixture"]);
    for (const call of fetchFn.mock.calls as unknown as Array<[string, RequestInit]>) {
      expect(call[0]).toBe("https://api.x.ai/v1/models");
      expect(call[1]).toMatchObject({
        method: "GET",
        headers: { authorization: "Bearer xai-synthetic-12345678" },
      });
    }
  });
  it.each([401, 402, 404, 429, 500])(
    "reports xAI connection failure %i without provider fallback",
    async (status) => {
      const settings = memorySettings({ activeProvider: "xai" });
      const fetchFn = vi.fn(async () => new Response("synthetic error", { status }));
      const { manager: m } = manager({ settings, fetchFn: fetchFn as never });
      m.saveKey("xai", "xai-synthetic-12345678");
      expect((await m.testConnection("xai")).connection).not.toBe("connected");
      expect(m.state().activeProvider).toBe("xai");
      expect(fetchFn).toHaveBeenCalledTimes(1);
    },
  );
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

// A client that satisfies both the Responses API and Chat Completions with a tiny valid stream.
function fakeStreamClient(): unknown {
  return {
    responses: {
      create: () =>
        Promise.resolve(
          (async function* () {
            yield {
              type: "response.output_text.delta",
              delta: JSON.stringify({ detectedLanguage: "en", script: "latin", text: "Hi" }),
            };
            yield { type: "response.completed", response: { usage: null } };
          })(),
        ),
    },
    chat: {
      completions: {
        create: () =>
          Promise.resolve(
            (async function* () {
              yield { choices: [{ delta: { content: "Hi there" }, finish_reason: null }] };
              yield { choices: [{ delta: {}, finish_reason: "stop" }] };
            })(),
          ),
      },
    },
  };
}

const genRequest = (): GenerateRequest => ({
  text: "hi",
  mode: "improve",
  variation: null,
  inputLanguage: "en",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
});

async function collectEvents(it: AsyncIterable<GenerateEvent>): Promise<GenerateEvent[]> {
  const out: GenerateEvent[] = [];
  for await (const e of it) out.push(e);
  return out;
}

/** Build a manager that captures every OpenAI-SDK client it constructs (apiKey + baseURL). */
function managerWithCapture(activeProvider: string) {
  const built: Array<{ apiKey: string; baseURL: string | undefined }> = [];
  const secrets = new SecretStore(crypto, memoryPersistence());
  const settings = memorySettings({ activeProvider });
  const m = new AIManager({
    secrets,
    settings,
    online: () => true,
    logger: silent,
    fetchFn: (async () => new Response("{}", { status: 200 })) as never,
    allowLocalHttp: false,
    openAiModel: () => MODELS.fast,
    createOpenAIClient: (apiKey, baseURL) => {
      built.push({ apiKey, baseURL });
      return fakeStreamClient() as never;
    },
  });
  return { m, secrets, settings, built };
}

describe("AIManager provider routing uses the right adapter AND credentials", () => {
  const OPENAI_KEY = "sk-openai-key-aaaaaaaaaaaa";
  const OPENROUTER_KEY = "sk-or-v1-router-bbbbbbbb";

  it("OpenRouter: the OpenAI-compatible adapter with the OpenRouter base URL and key (not OpenAI's)", async () => {
    const { m, secrets, settings, built } = managerWithCapture("openrouter");
    secrets.save("openai", OPENAI_KEY);
    secrets.save("openrouter", OPENROUTER_KEY);
    settings.setModel("openrouter", "x/y:free");

    const provider = m.provider();
    expect(provider).toBeInstanceOf(OpenAICompatibleProvider);
    const events = await collectEvents(provider.generate(genRequest(), new AbortController().signal));

    expect(events.at(-1)).toMatchObject({ type: "done", text: "Hi there" });
    expect(built).toEqual([{ apiKey: OPENROUTER_KEY, baseURL: "https://openrouter.ai/api/v1" }]);
  });

  it("OpenAI: the Responses adapter with the OpenAI key (not OpenRouter's) and the default base URL", async () => {
    const { m, secrets, built } = managerWithCapture("openai");
    secrets.save("openai", OPENAI_KEY);
    secrets.save("openrouter", OPENROUTER_KEY);

    const provider = m.provider();
    expect(provider).toBeInstanceOf(OpenAIProvider);
    const events = await collectEvents(provider.generate(genRequest(), new AbortController().signal));

    expect(events.at(-1)).toMatchObject({ type: "done" });
    expect(built).toHaveLength(1);
    expect(built[0].apiKey).toBe(OPENAI_KEY);
    expect(built[0].baseURL).toBeUndefined();
  });

  it("activeProviderName returns the active provider's display name", () => {
    const { m, settings } = managerWithCapture("openrouter");
    expect(m.activeProviderName()).toBe("OpenRouter");
    settings.setActiveProvider("openai");
    expect(m.activeProviderName()).toBe("OpenAI");
  });
});

// ---- Stage 8: variations and More variations go to the ACTIVE provider, with ITS key ---------------------

const KEYS = {
  openai: "sk-openai-key-aaaaaaaaaaaa",
  openrouter: "sk-or-v1-router-bbbbbbbb",
  google: "AIza-google-key-cccccccc",
  anthropic: "sk-ant-anthropic-dddddddd",
};

function sse(blocks: string[]): Response {
  return new Response(blocks.join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}

/** A manager with every test key saved, a capturing fetch (Gemini/Anthropic) and a capturing SDK client. */
function routedManager(activeProvider: string) {
  const fetches: Array<{ url: string; headers: Record<string, string>; body: Record<string, unknown> }> = [];
  const clients: Array<{
    apiKey: string;
    baseURL: string | undefined;
    bodies: Array<Record<string, unknown>>;
  }> = [];
  const fetchFn = async (url: string | URL, init?: RequestInit) => {
    const entry = {
      url: String(url),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {},
    };
    fetches.push(entry);
    const answer = JSON.stringify({ variations: [{ text: "Version one." }, { text: "Version two." }] });
    if (entry.url.includes(":generateContent"))
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: answer }] } }] }));
    if (entry.url.includes(":streamGenerateContent"))
      return sse([
        `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text: "Gemini text." }] } }] })}\n\n`,
      ]);
    if (entry.url.endsWith("/messages") && entry.body.tools)
      return new Response(
        JSON.stringify({
          content: [{ type: "tool_use", name: "submit_alternatives", input: JSON.parse(answer) }],
        }),
      );
    if (entry.url.endsWith("/messages"))
      return sse([
        `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "Claude text." } })}\n\n`,
      ]);
    return new Response("{}", { status: 200 });
  };
  const secrets = new SecretStore(crypto, memoryPersistence());
  for (const [id, key] of Object.entries(KEYS)) secrets.save(id, key);
  const settings = memorySettings({ activeProvider });
  settings.setModel("openrouter", "x/y:free");
  settings.setModel("google", "gemini-3.5-flash");
  settings.setModel("anthropic", "claude-sonnet-5-5");
  const m = new AIManager({
    secrets,
    settings,
    online: () => true,
    logger: silent,
    fetchFn: fetchFn as never,
    allowLocalHttp: false,
    openAiModel: () => MODELS.fast,
    createOpenAIClient: (apiKey, baseURL) => {
      const record = { apiKey, baseURL, bodies: [] as Array<Record<string, unknown>> };
      clients.push(record);
      const answer = JSON.stringify({ variations: [{ text: "Version one." }, { text: "Version two." }] });
      return {
        responses: {
          create: async (body: Record<string, unknown>) => {
            record.bodies.push(body);
            const json =
              body.text && (body.text as { format: { name: string } }).format.name === "typeease_alternatives"
                ? answer
                : JSON.stringify({ detectedLanguage: "en", script: "latin", text: "OpenAI text." });
            return (async function* () {
              yield { type: "response.output_text.delta", delta: json };
              yield { type: "response.completed", response: { usage: null } };
            })();
          },
        },
        chat: {
          completions: {
            create: async (body: Record<string, unknown>) => {
              record.bodies.push(body);
              const text =
                body.max_tokens &&
                String((body.messages as Array<{ content: string }>)[0].content).includes("alternative")
                  ? answer
                  : "OpenRouter text.";
              return (async function* () {
                yield { choices: [{ delta: { content: text }, finish_reason: "stop" }] };
              })();
            },
          },
        },
      } as never;
    },
  });
  return { m, settings, fetches, clients, secrets };
}

const variationRequest = (): GenerateRequest => ({ ...genRequest(), variation: "polite" });

describe("Stage 8 provider regression: variations use the selected provider and its credentials", () => {
  it("OpenRouter variations use OpenRouter (base URL + key) and carry the variation instruction", async () => {
    const { m, clients, fetches } = routedManager("openrouter");
    const events = await collectEvents(
      m.provider().generate(variationRequest(), new AbortController().signal),
    );
    expect(events.at(-1)).toMatchObject({ type: "done", text: "OpenRouter text." });
    expect(clients).toHaveLength(1);
    expect(clients[0]).toMatchObject({ apiKey: KEYS.openrouter, baseURL: "https://openrouter.ai/api/v1" });
    const system = (clients[0].bodies[0].messages as Array<{ content: string }>)[0].content;
    expect(system).toContain("Variation: Polite");
    expect(fetches).toHaveLength(0); // nothing went to Gemini/Anthropic
  });

  it("OpenAI variations use OpenAI with the OpenAI key", async () => {
    const { m, clients } = routedManager("openai");
    await collectEvents(m.provider().generate(variationRequest(), new AbortController().signal));
    expect(clients[0].apiKey).toBe(KEYS.openai);
    expect(String(clients[0].bodies[0].instructions)).toContain("Variation: Polite");
  });

  it("Gemini variations use the native Gemini API with the Google key", async () => {
    const { m, fetches, clients } = routedManager("google");
    const events = await collectEvents(
      m.provider().generate(variationRequest(), new AbortController().signal),
    );
    expect(events.at(-1)).toMatchObject({ type: "done", text: "Gemini text." });
    expect(fetches[0].url).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:streamGenerateContent?alt=sse",
    );
    expect(fetches[0].headers["x-goog-api-key"]).toBe(KEYS.google);
    expect(JSON.stringify(fetches[0].body)).toContain("Variation: Polite");
    expect(clients).toHaveLength(0); // never the OpenAI SDK
  });

  it("Anthropic variations use the Claude Messages API with the Anthropic key", async () => {
    const { m, fetches } = routedManager("anthropic");
    const events = await collectEvents(
      m.provider().generate(variationRequest(), new AbortController().signal),
    );
    expect(events.at(-1)).toMatchObject({ type: "done", text: "Claude text." });
    expect(fetches[0].url).toBe("https://api.anthropic.com/v1/messages");
    expect(fetches[0].headers["x-api-key"]).toBe(KEYS.anthropic);
    expect(String(fetches[0].body.system)).toContain("Variation: Polite");
  });

  it("More variations also go to the active provider with its key", async () => {
    for (const [id, check] of [
      [
        "google",
        (r: ReturnType<typeof routedManager>) => r.fetches[0].headers["x-goog-api-key"] === KEYS.google,
      ],
      [
        "anthropic",
        (r: ReturnType<typeof routedManager>) => r.fetches[0].headers["x-api-key"] === KEYS.anthropic,
      ],
      ["openrouter", (r: ReturnType<typeof routedManager>) => r.clients[0].apiKey === KEYS.openrouter],
      ["openai", (r: ReturnType<typeof routedManager>) => r.clients[0].apiKey === KEYS.openai],
    ] as const) {
      const routed = routedManager(id);
      const alternatives = await routed.m.provider().generateAlternatives!(
        genRequest(),
        2,
        new AbortController().signal,
      );
      expect(
        alternatives.map((a) => a.text),
        id,
      ).toEqual(["Version one.", "Version two."]);
      expect(check(routed), id).toBe(true);
    }
  });

  it("switching provider never reuses another provider's key", async () => {
    const routed = routedManager("google");
    await collectEvents(routed.m.provider().generate(genRequest(), new AbortController().signal));
    routed.settings.setActiveProvider("anthropic");
    await collectEvents(routed.m.provider().generate(genRequest(), new AbortController().signal));
    expect(routed.fetches.map((f) => f.headers["x-goog-api-key"] ?? f.headers["x-api-key"])).toEqual([
      KEYS.google,
      KEYS.anthropic,
    ]);
    expect(routed.fetches[1].headers).not.toHaveProperty("x-goog-api-key");
  });

  it("routes 50 provider changes without duplicate mock requests or stale headers", async () => {
    const routed = routedManager("google");
    for (let i = 0; i < 50; i++) {
      const id = i % 2 ? "google" : "anthropic";
      routed.settings.setActiveProvider(id);
      expect(routed.m.activeRoute().providerId).toBe(id);
      await collectEvents(routed.m.provider().generate(genRequest(), new AbortController().signal));
      const headers = routed.fetches[i].headers;
      expect(headers[i % 2 ? "x-goog-api-key" : "x-api-key"]).toBe(KEYS[id]);
      expect(headers[i % 2 ? "x-api-key" : "x-goog-api-key"]).toBeUndefined();
    }
    expect(routed.fetches).toHaveLength(50);
  });

  it("activeRoute names the provider and model used for the session cache and error copy", () => {
    const { m, settings } = routedManager("openrouter");
    expect(m.activeRoute()).toEqual({
      providerId: "openrouter",
      providerName: "OpenRouter",
      modelId: "x/y:free",
    });
    settings.setActiveProvider("anthropic");
    expect(m.activeRoute()).toEqual({
      providerId: "anthropic",
      providerName: "Anthropic Claude",
      modelId: "claude-sonnet-5-5",
    });
  });
});

describe("Stage 8 provider configuration", () => {
  it("custom headers: non-secret headers are saved and sent; credential-like headers are refused", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ data: [{ id: "local-model" }] })));
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("custom", "sk-custom-key-0000");
    expect(m.setConfig("custom", "baseURL", "https://llm.example.com/v1").ok).toBe(true);
    expect(m.setConfig("custom", "headers", "X-Org-Id: team-1\n  X-Region : eu ").ok).toBe(true);
    expect(m.statusOf("custom").config.headers).toBe("X-Org-Id: team-1\nX-Region: eu");
    for (const bad of [
      "Authorization: Bearer x",
      "X-Api-Key: secret",
      "Cookie: a=b",
      "no colon here",
      "Host: x",
    ]) {
      const result = m.setConfig("custom", "headers", bad);
      expect(result.ok, bad).toBe(false);
    }
    expect(m.setConfig("openrouter", "headers", "X-Org-Id: a").ok).toBe(false); // only Custom has headers
    await m.testConnection("custom");
    const headers = (fetchFn.mock.calls[0] as unknown as [string, RequestInit])[1].headers as Record<
      string,
      string
    >;
    expect(headers["X-Org-Id"]).toBe("team-1");
    expect(headers.authorization).toBe("Bearer sk-custom-key-0000");
  });

  it("Qwen: choosing a region sets that region's endpoint", () => {
    const { manager: m } = manager();
    expect(m.setConfig("qwen", "region", "cn").ok).toBe(true);
    expect(m.statusOf("qwen").config).toMatchObject({
      region: "cn",
      baseURL: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    });
    expect(m.setConfig("qwen", "region", "mars").ok).toBe(false);
    expect(
      m
        .state()
        .providers.find((p) => p.id === "qwen")
        ?.regions?.map((r) => r.id),
    ).toEqual(["intl", "cn"]);
  });
});

describe("OpenRouter key check (public model list)", () => {
  it("an invalid key is reported as invalid even though /models answers 200", async () => {
    const urls: string[] = [];
    const fetchFn = async (url: string | URL) => {
      urls.push(String(url));
      if (String(url).endsWith("/key"))
        return new Response('{"error":{"message":"User not found.","code":401}}', { status: 401 });
      return new Response(
        JSON.stringify({ data: [{ id: "a/b:free", pricing: { prompt: "0", completion: "0" } }] }),
      );
    };
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("openrouter", "sk-or-v1-revoked-0000000000");
    const status = await m.testConnection("openrouter");
    expect(status.connection).toBe("invalid");
    expect(urls[0]).toBe("https://openrouter.ai/api/v1/key");
    expect(urls.some((u) => u.endsWith("/models"))).toBe(false); // never reached
  });

  it("a valid key passes the key check, then lists models", async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const fetchFn = async (url: string | URL, init?: RequestInit) => {
      calls.push({ url: String(url), headers: init?.headers as Record<string, string> });
      if (String(url).endsWith("/key"))
        return new Response(JSON.stringify({ data: { label: "test", is_free_tier: true } }));
      return new Response(
        JSON.stringify({ data: [{ id: "a/b:free", pricing: { prompt: "0", completion: "0" } }] }),
      );
    };
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("openrouter", "sk-or-v1-valid-00000000000");
    expect((await m.testConnection("openrouter")).connection).toBe("connected");
    expect(calls.map((c) => c.url)).toEqual([
      "https://openrouter.ai/api/v1/key",
      "https://openrouter.ai/api/v1/models",
    ]);
    expect(calls[0].headers.authorization).toBe("Bearer sk-or-v1-valid-00000000000");
  });

  it("providers whose model list is authenticated need no extra call", async () => {
    const urls: string[] = [];
    const fetchFn = async (url: string | URL) => {
      urls.push(String(url));
      return new Response(JSON.stringify({ data: [{ id: "llama-3.3-70b-versatile" }] }));
    };
    const { manager: m } = manager({ fetchFn: fetchFn as never });
    m.saveKey("groq", "gsk_abcdefabcdef1234");
    await m.testConnection("groq");
    expect(urls).toEqual(["https://api.groq.com/openai/v1/models"]);
  });
});

it("routes every additional action and tone through each registered adapter with the selected model", async () => {
  for (const { id } of routedManager("openai").m.state().providers) {
    const { m, secrets, settings, clients, fetches } = routedManager(id);
    const key = "unit-test-credential-" + id;
    secrets.save(id, key);
    settings.setModel(id, "fixture-model");
    if (id === "custom") m.setConfig(id, "baseURL", "https://custom.test/v1");
    const actions = MORE_ACTIONS.flatMap<GenerateRequest>(({ id: mode }) =>
      mode === "change-tone"
        ? ToneSchema.options.map((tone) => ({ ...genRequest(), mode, tone }))
        : [{ ...genRequest(), mode }],
    );
    for (const req of actions) {
      const events = await collectEvents(m.provider().generate(req, new AbortController().signal));
      expect(events.at(-1), id).toMatchObject({ type: "done" });
      const client = clients.at(-1),
        fetched = fetches.at(-1);
      const body = client?.bodies.at(-1) ?? fetched?.body;
      expect(JSON.stringify(body), id).toContain(JSON.stringify(styleInstruction(req)).slice(1, -1));
      expect(JSON.stringify(body) + (fetched?.url ?? ""), id).toContain("fixture-model");
      expect(client?.apiKey ?? fetched?.headers["x-goog-api-key"] ?? fetched?.headers["x-api-key"], id).toBe(
        key,
      );
    }
  }
});

describe("privacy at the transport boundary", () => {
  function setup() {
    const requests: { url: string; auth: string | null; body: string; form?: FormData }[] = [];
    const replies: string[] = [];
    const logger = { info: vi.fn(), warn: vi.fn() };
    const fetchFn: typeof fetch = async (input, init) => {
      const form = init?.body instanceof FormData ? init.body : undefined;
      requests.push({
        url: String(input),
        auth: new Headers(init?.headers).get("authorization"),
        body: form ? "" : String(init?.body ?? ""),
        form,
      });
      if (form) return Response.json({ text: "TranscriptCanary from a synthetic recording." });
      if (String(input).endsWith("/models")) return Response.json({ data: [] });
      const content = replies.shift() ?? "Here is the improved sentence.";
      return new Response(
        "data: " +
          JSON.stringify({
            id: "fixture",
            object: "chat.completion.chunk",
            choices: [{ index: 0, delta: { content }, finish_reason: "stop" }],
          }) +
          "\n\ndata: [DONE]\n\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    };
    const prefs = structuredClone(DEFAULT_SETTINGS);
    prefs.ai.activeProvider = "groq";
    const settings: ManagerSettings = {
      getActiveProvider: () => prefs.ai.activeProvider,
      getModel: (id) => prefs.ai.models[id],
      getConfig: (id) => prefs.ai.config[id] ?? {},
      setActiveProvider: (id) => void (prefs.ai.activeProvider = id),
      setModel: (id, model) => void (prefs.ai.models[id] = model),
      setConfig: (id, config) => void (prefs.ai.config[id] = config),
    };
    const { manager: m, secrets } = manager({
      logger,
      settings,
      fetchFn,
      createOpenAIClient: (apiKey, baseURL) => new OpenAI({ apiKey, baseURL, fetch: fetchFn, maxRetries: 0 }),
    });
    const key = "gsk_WritingCanary00001234";
    expect(m.saveKey("groq", key).ok).toBe(true);
    expect(m.saveKey("openai", "sk-AudioKeyCanary5678").ok).toBe(true);
    const service = new AIService({
      provider: () => m.provider(),
      modelId: () => m.modelId(),
      logger,
      backoffMs: 1,
    });
    prefs.writingStyle = {
      ...prefs.writingStyle,
      enabled: true,
      tone: "friendly",
      length: "detailed",
      instructions: "StyleCanary",
      dictionary: ["UnrelatedCanary"],
    };
    const req: GenerateRequest = {
      text: "SelectionCanary for the draft.",
      mode: "improve",
      variation: null,
      inputLanguage: "en",
      inputScript: "latin",
      languageConfident: true,
      outputLanguage: "same",
      writingStyle: prefs.writingStyle,
    };
    const signal = new AbortController().signal;
    async function generate(change: Partial<GenerateRequest> = {}) {
      const events: GenerateEvent[] = [];
      for await (const event of service.generate({ ...req, ...change }, signal)) events.push(event);
      expect(events.at(-1)?.type).toBe("done");
    }
    function checkLogs() {
      expect(JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls, m.state()])).not.toContain(
        "Canary",
      );
      expect(JSON.stringify(prefs)).not.toMatch(/WritingCanary|AudioKeyCanary|RotationCanary/);
    }
    return { prefs, req, m, key, secrets, fetchFn, generate, requests, replies, service, signal, checkLogs };
  }

  it("separates selection, one-time instructions, preferences, retries, cached answers and provider checks", async () => {
    const { prefs, req, m, key, secrets, generate, requests, replies, service, signal, checkLogs } = setup();
    await generate();
    await generate();
    expect(requests).toHaveLength(1);
    const last = () => requests.at(-1)!.body;
    expect(last()).toContain("StyleCanary");
    expect(last()).toContain("UnrelatedCanary");
    await generate({ mode: "custom-instructions", customInstruction: "OneTimeCanary" });
    expect(last()).toContain("OneTimeCanary");
    await generate({ writingStyle: { ...prefs.writingStyle, enabled: false } });
    expect(last()).not.toMatch(/StyleCanary|UnrelatedCanary|OneTimeCanary/);
    await generate({ mode: "grammar" });
    expect(last()).toContain("UnrelatedCanary");
    expect(last()).not.toContain("StyleCanary");
    replies.push("Please try again in English.", "यह एक उदाहरण वाक्य है।");
    const before = requests.length;
    await generate({ outputLanguage: "hi" });
    expect(requests.length - before).toBe(2);
    for (const r of requests.slice(before)) expect(r.body).toContain("StyleCanary");
    replies.push("यह एक उदाहरण वाक्य है।");
    await generate({
      mode: "transliterate",
      transliterationDirection: "hi-latin-to-deva",
      inputLanguage: "hinglish",
      outputLanguage: "hi",
    });
    expect(last()).toContain("UnrelatedCanary");
    expect(last()).not.toContain("StyleCanary");
    for (const action of [
      { mode: "smart-reply", contentSubtype: "professional" },
      { mode: "summarize", contentSubtype: "short" },
      { mode: "explain", contentSubtype: "simple" },
      { variation: "concise" },
    ] as const) {
      await generate(action);
      expect(last()).toContain("StyleCanary");
      expect(last()).toContain("UnrelatedCanary");
    }
    replies.push(JSON.stringify({ variations: [{ text: "First version." }, { text: "Second version." }] }));
    expect(await service.generateAlternatives(req, 2, signal)).toHaveLength(2);
    expect(last()).toContain("UnrelatedCanary");
    for (const r of requests) {
      expect(r.url).toBe("https://api.groq.com/openai/v1/chat/completions");
      expect(r.auth).toBe("Bearer " + key);
      expect(r.body).toContain("SelectionCanary");
      expect(r.body).not.toMatch(/AudioKeyCanary|WritingCanary|TranscriptCanary/);
    }
    expect(requests.filter((r) => r.body.includes("OneTimeCanary"))).toHaveLength(1);
    const initial = requests.length;
    expect(m.saveKey("groq", "gsk_RotationCanary00009876").ok).toBe(true);
    await m.testConnection("groq");
    await m.discover("groq", true);
    expect(requests.length).toBeGreaterThan(initial);
    for (const r of requests.slice(initial)) {
      expect(r.url).toBe("https://api.groq.com/openai/v1/models");
      expect(r.auth).toBe("Bearer gsk_RotationCanary00009876");
      expect(r.body).toBe("");
    }
    checkLogs();
    m.removeKey("groq");
    expect(secrets.read("groq")).toBeNull();
    expect(secrets.read("openai")).toBe("sk-AudioKeyCanary5678");
    checkLogs();
  });

  it.each(["openai", "groq"] as const)(
    "limits %s audio to transcription and routes only requested transcript work to writing",
    async (provider) => {
      const { prefs, requests, service, fetchFn, m, secrets, checkLogs } = setup();
      prefs.writingStyle.dictionary.push("TranscriptCanary");
      prefs.voice = {
        ...prefs.voice,
        enabled: true,
        provider,
        model: provider === "openai" ? "whisper-1" : "whisper-large-v3",
        language: provider === "groq" ? "en" : "auto",
        instruction: "VoiceInstructionCanary",
      };
      const v = new VoiceSession(
        () => prefs,
        new FileTranscriber((id) => secrets.read(id), fetchFn),
        service,
        async () => true,
      );
      const { session } = v.arm();
      const audio = new Uint8Array(128);
      audio.set([0x1a, 0x45, 0xdf, 0xa3]);
      audio.set(new TextEncoder().encode("AudioBytesCanary"), 4);
      await v.transcribe({ session, audio, duration: 1000 });
      const r = requests[0]!;
      expect(r.url).toBe(
        (provider === "openai" ? "https://api.openai.com/v1" : "https://api.groq.com/openai/v1") +
          "/audio/transcriptions",
      );
      expect(r.auth).toBe("Bearer " + secrets.read(provider));
      const form = r.form!;
      const keys: string[] = [];
      form.forEach((_, key) => keys.push(key));
      expect(keys.sort()).toEqual(
        provider === "groq"
          ? ["file", "language", "model", "response_format"]
          : ["file", "model", "response_format"],
      );
      expect(form.get("language")).toBe(provider === "groq" ? "en" : null);
      expect(form.get("model")).toBe(prefs.voice.model);
      expect(form.get("response_format")).toBe("json");
      expect(await (form.get("file") as Blob).text()).toContain("AudioBytesCanary");
      expect(audio.every((b) => b === 0)).toBe(true);
      const route = () => voiceRoute(prefs.voice, m.state());
      expect(route()).toContain(prefs.voice.model);
      expect(route()).toContain("No other AI request is made");
      await v.improve({ session, mode: "original", output: "preserve", instruction: "" });
      expect(requests).toHaveLength(1);
      prefs.voice.output = "en";
      expect(route()).toContain("to translate it. That is a second request.");
      expect(route()).toContain(m.modelId());
      await v.improve({ session, mode: "original", output: "en", instruction: "" });
      expect(requests[1]?.body).not.toContain("StyleCanary");
      prefs.voice.mode = "improve";
      prefs.voice.output = "preserve";
      expect(route()).toContain("to format it. That is a second request.");
      await v.improve({ session, mode: "improve", output: "preserve", instruction: "" });
      expect(requests[2]?.body).toContain("StyleCanary");
      expect(requests).toHaveLength(3);
      for (const write of requests.slice(1)) {
        expect(write.url).toBe("https://api.groq.com/openai/v1/chat/completions");
        expect(write.auth).toBe("Bearer " + secrets.read("groq"));
        expect(write.body).toContain("TranscriptCanary");
        expect(write.body).not.toContain("UnrelatedCanary");
        expect(write.body).not.toMatch(
          /AudioBytesCanary|SelectionCanary|AudioKeyCanary|WritingCanary|VoiceInstructionCanary/,
        );
      }
      checkLogs();
    },
  );
});

describe("OpenRouter dictation through the SDK with offline transport", () => {
  function run(source: string, target: "en" | "hi", content: string, finish = "stop", model = "openrouter/auto", usage?: unknown) {
    const settings = memorySettings({ activeProvider: "openrouter" });
    settings.setModel("openrouter", model);
    const transport = vi.fn(async (_url: unknown, _init?: RequestInit) =>
      Response.json({ usage, choices: [{ message: { content, reasoning: "private" }, finish_reason: finish }] })
    );
    const logger = { info: vi.fn(), warn: vi.fn() };
    const { manager: m } = manager({
      settings, logger,
      createOpenAIClient: (apiKey, baseURL) => new OpenAI({ apiKey, baseURL, maxRetries: 0, fetch: transport }),
    });
    m.saveKey("openrouter", "sk-or-v1-abcdefabcdef1234");
    const result = formatVoice(source, { mode: "original", output: target, instruction: "" },
      new AbortController().signal, m.provider(), DEFAULT_SETTINGS.writingStyle);
    return { transport, result, logger };
  }

  it("logs bounded counts only and withholds even plausible partial answers at the cap", async () => {
    vi.stubEnv("TYPEEASE_VOICE_DIAGNOSTICS", "1");
    try {
      const { transport, result, logger } = run("नमस्ते", "en", "Hello", "length", "openrouter/auto", {
        completion_tokens: 4096, completion_tokens_details: { reasoning_tokens: "sensitive" },
      });
      await expect(result).rejects.toMatchObject({ options: { code: "voice-length" } });
      expect(transport).toHaveBeenCalledTimes(1);
      expect(logger.info).toHaveBeenCalledWith("Voice translation response", {
        provider: "openrouter", status: 200, limit: 4096, lengthLimited: true, completionTokens: 4096,
        reasoningTokens: null,
      });
      expect(JSON.stringify(logger.info.mock.calls)).not.toMatch(/नमस्ते|Hello|sensitive|private|sk-or-v1/);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it.each([
    ["हेलो भाई, क्या हाल चाल है?", "Hey bro, how are you?"],
    ["क्या कर रहे हो आजकल?", "What have you been up to lately?"],
    ["कल सुबह दस बजे मीटिंग है।", "The meeting is at 10 tomorrow morning."],
    ["आज मुझे वेबसाइट का डिजाइन पूरा करना है।", "I need to finish the website design today."],
    ["Please send me the updated file.", "कृपया मुझे अपडेट की गई फ़ाइल भेजें।"],
    ["Kal client ke saath meeting hai.", "There's a meeting with the client tomorrow."],
    ["Rahul ko 12 reports bhej dena.", "Send Rahul 12 reports."],
    ["मेरा नाम रिया है।", "My name is Riya."],
    ["I will complete this by tomorrow evening.", "मैं इसे कल शाम तक पूरा कर दूँगा।"],
    ["भाई आज ऑफिस आ रहे हो क्या?", "Bro, are you coming to the office today?"],
    ["नमस्ते", "Hello"],
  ])("accepts complete plain text for %s", async (source, translation) => {
    const { transport, result } = run(source, /[ऀ-ॿ]/.test(translation) ? "hi" : "en", translation);
    await expect(result).resolves.toBe(translation);
    expect(transport).toHaveBeenCalledTimes(1);
    const [url, init] = transport.mock.calls[0];
    expect(String(url)).toBe("https://openrouter.ai/api/v1/chat/completions");
    const payload = JSON.parse(String(init?.body));
    expect(payload).toMatchObject({ stream: false, model: "openrouter/auto" });
    expect(payload.max_tokens).toBe(4096);
    expect(payload.reasoning).toEqual({ effort: "low" });
    expect(payload).not.toHaveProperty("response_format");
  });

  it.each([
    ["10", "10 AM tomorrow"],
    ["१०", "10:00 a.m. tomorrow"],
    ["दस", "10 a.m. tomorrow"],
    ["10", "ten tomorrow morning"],
    ["दस", "ten o’clock tomorrow morning"],
    ["10", "tomorrow morning at 10"],
  ])("preserves an equivalent Hindi time %s in a complete English response with %s", async (hour, clock) => {
    const source = `हेलो भाई, क्या हाल चाल है? क्या कर रहे हो आजकल? आज मुझे वेबसाइट का डिजाइन पूरा करना है। कल सुबह ${hour} बजे मीटिंग है।`;
    const answer = `Hey bro, how are you? What have you been up to lately? I need to finish the website design today. There's a meeting ${clock.startsWith("tomorrow") ? "" : "at "}${clock}.`;
    const { result, transport } = run(source, "en", answer);
    await expect(result).resolves.toBe(answer);
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it.each(["eleven tomorrow morning", "ten tomorrow evening", "10:30 AM tomorrow", "10 PM tomorrow", "10 AM tomorrow with 2 clients", "10 AM tomorrow and 10 AM Friday"])("refuses a changed morning hour or added quantity at %s", async clock => {
    await expect(run("कल सुबह दस बजे मीटिंग है।", "en", "The meeting is at " + clock + ".").result)
      .rejects.toMatchObject({ options: { code: "voice-validation" } });
  });

  it("keeps two spoken questions separate without requiring a second translation", async () => {
    const answer = "Hey bro, how are you? What have you been up to lately?";
    const { transport, result } = run("हेलो भाई क्या हाल चाल है क्या कर रहे हो आजकल", "en", answer);
    await expect(result).resolves.toBe(answer);
    expect(transport).toHaveBeenCalledTimes(1);
    const payload = JSON.parse(String(transport.mock.calls[0][1]?.body));
    expect(payload.messages[0].content).toContain("Punctuate each question once");
  });

  it("does not force Auto reasoning settings onto a pinned OpenRouter model", async () => {
    const { transport, result } = run("नमस्ते", "en", "Hello", "stop", "openai/gpt-4o-mini");
    await expect(result).resolves.toBe("Hello");
    const payload = JSON.parse(String(transport.mock.calls[0][1]?.body));
    expect(payload.model).toBe("openai/gpt-4o-mini");
    expect(payload.reasoning).toBeUndefined();
    expect(payload.max_tokens).toBeLessThan(4096);
  });

  it.each(["The meeting is at 11 tomorrow morning.", "The meeting is at 9:10 tomorrow morning.", "The meeting is at 10 PM tomorrow.", "Send 10 reports tomorrow morning."])("blocks incorrect time or extra quantity %s", async text => {
    await expect(run("कल सुबह दस बजे मीटिंग है।", "en", text).result).rejects.toMatchObject({ options: { code: "voice-validation" } });
  });

  it.each([
    ["", "stop", "voice-empty"],
    ["Send 12 files.", "length", "voice-length"],
    ["Send 12 files.", "content_filter", "voice-refusal"],
    ["Send 12 files.", "error", "voice-upstream"],
    ["Send files.", "stop", "voice-validation"],
    ["12 फ़ाइलें भेजें।", "stop", "voice-validation"],
    ["Send 12 files.\nExplanation: literal.", "stop", "voice-envelope"],
  ])("rejects %s / %s without retry", async (content, finish, code) => {
    const { transport, result } = run("12 फ़ाइलें भेजें।", "en", content, finish);
    await expect(result).rejects.toMatchObject({ options: { code } });
    expect(transport).toHaveBeenCalledTimes(1);
  });
});
