/**
 * B02/B03: what each supported provider is really asked for by Test connection, Refresh models and a writing
 * request. Earlier tests answered every URL with 200, so a relative URL ("/models") for OpenAI went unnoticed.
 * The mock below behaves like the network: an unknown or relative address does not resolve.
 */
import { describe, expect, it, vi } from "vitest";
import { AIManager, type ManagerSettings } from "../../src/main/ai/ai-manager";
import { AIService } from "../../src/main/ai/ai-service";
import { MODELS } from "../../src/main/ai/config/models";
import { aiErrorFromStatus } from "../../src/main/ai/errors";
import { PROVIDERS } from "../../src/main/ai/providers/registry";
import type { GenerateRequest } from "../../src/main/ai/types";
import { SecretStore, type StoredSecret } from "../../src/main/storage/secret-store";
import type { ProviderId } from "../../src/shared/ai/providers";

const KEY = "synthetic-offline-key-000000";
const CUSTOM = "https://llm.example.test/v1";
/** Official list endpoint and authentication header of every provider (docs read 2026-12-24, see registry). */
const expected: Record<ProviderId, { list: string; first?: string; auth: [string, string]; write: string }> = {
  openai: { list: "https://api.openai.com/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.openai.com/v1/responses" },
  openrouter: { list: "https://openrouter.ai/api/v1/models", first: "https://openrouter.ai/api/v1/key", auth: ["authorization", `Bearer ${KEY}`], write: "https://openrouter.ai/api/v1/chat/completions" },
  google: { list: "https://generativelanguage.googleapis.com/v1beta/models", auth: ["x-goog-api-key", KEY], write: "https://generativelanguage.googleapis.com/v1beta/models/m-1:streamGenerateContent?alt=sse" },
  anthropic: { list: "https://api.anthropic.com/v1/models", auth: ["x-api-key", KEY], write: "https://api.anthropic.com/v1/messages" },
  qwen: { list: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions" },
  zai: { list: "https://api.z.ai/api/paas/v4/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.z.ai/api/paas/v4/chat/completions" },
  deepseek: { list: "https://api.deepseek.com/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.deepseek.com/chat/completions" },
  groq: { list: "https://api.groq.com/openai/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.groq.com/openai/v1/chat/completions" },
  xai: { list: "https://api.x.ai/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.x.ai/v1/chat/completions" },
  cerebras: { list: "https://api.cerebras.ai/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.cerebras.ai/v1/chat/completions" },
  mistral: { list: "https://api.mistral.ai/v1/models", auth: ["authorization", `Bearer ${KEY}`], write: "https://api.mistral.ai/v1/chat/completions" },
  custom: { list: `${CUSTOM}/models`, auth: ["authorization", `Bearer ${KEY}`], write: `${CUSTOM}/chat/completions` },
};
const ids = Object.keys(PROVIDERS) as ProviderId[];
const listBody = (id: ProviderId) => (id === "google"
  ? { models: [{ name: "models/m-1", supportedGenerationMethods: ["generateContent"] }] }
  : { data: [{ id: "m-1", display_name: "M 1" }] });

function headerRecord(init: HeadersInit | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  new Headers(init).forEach((value, name) => { out[name] = value; });
  return out;
}
interface Sent { url: string; method: string; headers: Record<string, string>; body: string }
type Reply = (sent: Sent) => Response | Promise<Response>;

function setup(id: ProviderId, reply: Reply = () => Response.json(listBody(id)), dev?: string) {
  const sent: Sent[] = [];
  const stored = new Map<string, StoredSecret>();
  const crypto = { isEncryptionAvailable: () => true, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() };
  const secrets = new SecretStore(crypto, {
    read: (k) => stored.get(k) ?? null, write: (k, v) => void (v ? stored.set(k, v) : stored.delete(k)),
  } as ConstructorParameters<typeof SecretStore>[1]);
  const models = new Map<string, string>([[id, "m-1"]]);
  const config = new Map<string, Record<string, string>>();
  const settings: ManagerSettings = {
    getActiveProvider: () => id, getModel: (p) => models.get(p), getConfig: (p) => config.get(p) ?? {},
    setActiveProvider: () => {}, setModel: (p, m) => void models.set(p, m), setConfig: (p, c) => void config.set(p, c),
  };
  const fetchFn = vi.fn(async (input: string | URL | Request, init: RequestInit = {}) => {
    const url = input instanceof Request ? input.url : String(input);
    // Same rule as Electron's net.fetch: an address without a scheme and host is not a request at all.
    if (!URL.canParse(url)) throw new TypeError(`Failed to parse URL from ${url}`);
    const request = { url, method: init.method ?? "GET", headers: headerRecord(init.headers), body: String(init.body ?? "") };
    sent.push(request);
    return reply(request);
  });
  const manager = new AIManager({
    secrets, settings, online: () => true, logger: { info: () => {}, warn: () => {} }, fetchFn: fetchFn as never,
    allowLocalHttp: !!dev, openAiModel: () => MODELS.fast, devOpenAiBaseURL: dev,
  });
  if (id === "custom") manager.setConfig("custom", "baseURL", CUSTOM);
  manager.saveKey(id, KEY);
  const service = new AIService({
    provider: () => manager.provider(), activeProviderId: () => manager.activeId, modelId: () => manager.modelId(),
    logger: { info: () => {}, warn: () => {} }, backoffMs: 1, beginWritingCheck: () => manager.beginWritingCheck(),
  });
  manager.on("key-changed", (changed) => service.clearAuthBlock(changed));
  const write = (extra: Partial<GenerateRequest> = {}) => (async () => {
    for await (const event of service.generate({ text: "please check this short text", mode: "improve", variation: null, inputLanguage: "en",
      inputScript: "latin", languageConfident: true, outputLanguage: "same", ...extra }, new AbortController().signal)) void event;
  })();
  return { manager, service, sent, write };
}

describe.each(ids)("requests sent for %s", (id) => {
  const want = expected[id];
  it("Test connection asks the official endpoint with this provider's authentication", async () => {
    const f = setup(id);
    const status = await f.manager.testConnection(id);
    expect(status.connection).toBe("connected");
    expect(f.sent.map((s) => s.url.split("?")[0])).toEqual([want.first, want.list].filter(Boolean));
    for (const s of f.sent) {
      expect(s.method).toBe("GET");
      expect(s.headers[want.auth[0]]).toBe(want.auth[1]);
      expect(s.url).not.toContain(KEY);
      expect(s.body).toBe("");
    }
  });
  it("Refresh models asks the same endpoint and lists what came back", async () => {
    const f = setup(id);
    const catalog = await f.manager.discover(id, true);
    expect(catalog.error).toBeNull();
    expect(catalog.models.map((m) => m.id)).toEqual(["m-1"]);
    expect(f.sent.map((s) => s.url.split("?")[0])).toEqual([want.list]);
    expect(f.sent[0].headers[want.auth[0]]).toBe(want.auth[1]);
  });
  it("a writing request goes to the same provider", async () => {
    const f = setup(id, () => new Response("{}", { status: 400 }));
    await f.write().catch(() => undefined);
    expect(f.sent.map((s) => s.url)).toEqual([want.write]);
    expect(f.sent[0].headers[want.auth[0]]).toBe(want.auth[1]);
  });

  const failures: Array<[string, Reply, string, RegExp]> = [
    ["an invalid key (401)", () => new Response("{}", { status: 401 }), "invalid", /rejected/i],
    ["a refused request (403)", () => new Response("{}", { status: 403 }), "failed", /permission|not allowed/i],
    ["no credit (402)", () => new Response("{}", { status: 402 }), "failed", /credit|billing/i],
    ["a rate limit (429)", () => new Response('{"error":{"code":"rate_limit_exceeded"}}', { status: 429 }), "failed", /too many requests/i],
    ["an exhausted quota (429)", () => new Response('{"error":{"code":"credit_balance_exhausted"}}', { status: 429 }), "failed", /credit|billing/i],
    ["a server fault (500)", () => new Response("oops", { status: 500 }), "failed", /provider had a problem/i],
    ["a dropped connection", () => { throw new TypeError("fetch failed"); }, "failed", /reach/i],
    ["a login page instead of an answer", () => new Response("<html>Sign in to Wi-Fi</html>"), "failed", /unexpected answer/i],
    ["an empty answer", () => Response.json({}), "failed", /unexpected answer/i],
  ];
  it.each(failures)("reports %s as itself and never as connected", async (_name, reply, connection, message) => {
    const f = setup(id, reply);
    const status = await f.manager.testConnection(id);
    expect(status.connection).toBe(connection);
    expect(status.message).toMatch(message);
    expect(status.message).not.toContain(KEY);
    if (!PROVIDERS[id].fields.includes("baseURL")) expect(status.message).not.toMatch(/base URL/i);
    expect(f.sent.length).toBeLessThanOrEqual(1); // No automatic retry.
    const catalog = await f.manager.discover(id, true);
    expect(catalog.error).toMatch(message);
    expect(catalog.refreshedAt).toBeNull();
  });
});

describe("connection test details", () => {
  it("uses the development server for OpenAI in every request, never the real host", async () => {
    const f = setup("openai", undefined, "http://127.0.0.1:9999/v1");
    await f.manager.testConnection("openai");
    await f.manager.discover("openai", true);
    expect(f.sent.map((s) => s.url)).toEqual(["http://127.0.0.1:9999/v1/models", "http://127.0.0.1:9999/v1/models"]);
  });
  it("says so when the key works but the chosen model is not in the account's list", async () => {
    const f = setup("groq");
    f.manager.setModel("groq", "retired-model");
    const status = await f.manager.testConnection("groq");
    expect(status.connection).toBe("connected");
    expect(status.message).toMatch(/retired-model.*not in/i);
    f.manager.setModel("groq", "m-1");
    expect((await f.manager.testConnection("groq")).message).toBeNull();
  });
  it("accepts a dated release of the chosen alias and an empty but valid list", async () => {
    const f = setup("anthropic", () => Response.json({ data: [{ id: "claude-x-1-20261001" }] }));
    f.manager.setModel("anthropic", "claude-x-1");
    expect(await f.manager.testConnection("anthropic")).toMatchObject({ connection: "connected", message: null });
    const empty = setup("custom", () => Response.json({ data: [] }));
    expect((await empty.manager.testConnection("custom")).connection).toBe("connected");
  });
  it("recognizes Google's 400 for a bad key as a bad key", () => {
    expect(aiErrorFromStatus(400, '{"error":{"message":"API key not valid.","details":[{"reason":"API_KEY_INVALID"}]}}').kind).toBe("auth");
    expect(aiErrorFromStatus(400, '{"error":{"message":"Invalid model"}}').kind).toBe("bad-request");
  });
});

describe("recovery after a rejected key (B03)", () => {
  const ok = (id: ProviderId): Reply => (s) => s.method === "GET" ? Response.json(listBody(id)) : new Response(
    'data: {"choices":[{"delta":{"content":"Please check this short text."}}]}\n\ndata: [DONE]\n\n', { headers: { "content-type": "text/event-stream" } });

  it("blocks automatic requests, then lets one explicit retry through when the provider recovers", async () => {
    vi.useFakeTimers();
    try {
      let status = 401;
      const f = setup("groq", (s) => (status === 200 ? ok("groq")(s) : new Response("{}", { status })));
      await expect(f.write()).rejects.toMatchObject({ kind: "auth" });
      for (let i = 0; i < 5; i++) await expect(f.write()).rejects.toMatchObject({ kind: "auth" });
      expect(f.sent).toHaveLength(1); // The rejected key was sent once.
      // An explicit retry waits for the cooldown, so the key cannot be hammered.
      const early = await f.write({ reconnect: true }).catch((e) => e);
      expect(early).toMatchObject({ kind: "auth" });
      expect(early.retryAfterMs).toBeGreaterThan(0);
      expect(f.sent).toHaveLength(1);
      vi.advanceTimersByTime(early.retryAfterMs);
      await expect(f.write({ reconnect: true })).rejects.toMatchObject({ kind: "auth" });
      expect(f.sent).toHaveLength(2); // Still wrong: one more request, then blocked again, for longer.
      const again = await f.write({ reconnect: true }).catch((e) => e);
      expect(again.retryAfterMs).toBeGreaterThan(early.retryAfterMs);
      expect(f.sent).toHaveLength(2);
      status = 200;
      vi.advanceTimersByTime(again.retryAfterMs);
      await f.write({ reconnect: true });
      await f.write({ mode: "professional" }); // Unblocked for everything that follows.
      expect(f.sent).toHaveLength(4);
      expect(f.manager.statusOf("groq").connection).toBe("connected");
    } finally { vi.useRealTimers(); }
  });

  it.each(ids)("Test connection reconnects %s without a new key", async (id) => {
    let status = 401;
    const f = setup(id, (s) => (status === 200 ? ok(id)(s) : new Response("{}", { status })));
    await expect(f.write()).rejects.toMatchObject({ kind: "auth" });
    expect(f.service.isAuthBlocked(id)).toBe(true);
    expect((await f.manager.testConnection(id)).connection).toBe("invalid");
    expect(f.service.isAuthBlocked(id)).toBe(true);
    status = 200;
    expect((await f.manager.testConnection(id)).connection).toBe("connected");
    expect(f.service.isAuthBlocked(id)).toBe(false);
  });

  it.each([402, 403, 429, 500, 503])("a %i answer is not treated as an invalid key", async (status) => {
    for (const id of ["openai", "anthropic", "google", "groq"] as const) {
      const f = setup(id, () => new Response("{}", { status }));
      const error = await f.write().catch((e) => e);
      expect(error.kind, id).not.toBe("auth");
      expect(f.service.isAuthBlocked(id), id).toBe(false);
      expect(f.manager.statusOf(id).connection, id).not.toBe("invalid");
    }
  });
  it("maps a permission refusal and an empty balance the same way for SDK and fetch adapters", async () => {
    for (const id of ["openai", "groq", "anthropic", "google"] as const) {
      expect((await setup(id, () => new Response("{}", { status: 403 })).write().catch((e) => e)).kind, id).toBe("permission");
      expect((await setup(id, () => new Response("{}", { status: 402 })).write().catch((e) => e)).kind, id).toBe("quota");
    }
    for (const code of ["credit_balance_exhausted", "project_spend_limit_exceeded", "organization_usage_limit_exceeded"])
      expect((await setup("openai", () => Response.json({ error: { code, message: "limit" } }, { status: 429 })).write().catch((e) => e)).kind, code).toBe("quota");
  });
});
