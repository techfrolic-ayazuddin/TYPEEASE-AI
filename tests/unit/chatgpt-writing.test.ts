import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChatGptWriting, type Transport } from "../../src/main/chatgpt/writing";
import { PlanPanel } from "../../src/main/chatgpt/plan-panel";
import { AIService } from "../../src/main/ai/ai-service";
import type { AIProvider, GenerateRequest, GenerateEvent } from "../../src/main/ai/types";
import { ToneSchema, VariationSchema, WritingModeSchema } from "../../src/shared/ai/types";
import { DEFAULT_WRITING_STYLE, PersonalToneSchema } from "../../src/shared/settings/writing-style";
import { ChatGptStandIn, createBench, IDENTITY_SCOPES, type Bench } from "../support/chatgpt-standin";
import { formatVoice } from "../../src/main/voice/format-voice";

const input: GenerateRequest = {
  text: "Check this message.",
  mode: "improve",
  variation: null,
  inputLanguage: "en",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
};
const model = { slug: "local-2", display_name: "Second", visibility: "list" };
const other = { slug: "local-1", display_name: "First", visibility: "list" };
const catalog = () => Response.json({ models: [model, other] });
const delta = (delta: string, sequence_number = 1) => ({
  type: "response.output_text.delta",
  delta,
  sequence_number,
});
const end = { type: "response.completed", response: { status: "completed" } };
const frames = (...events: unknown[]) =>
  events.map((e) => "data: " + JSON.stringify(e) + "\r\n\r\n").join("");
const sse = (body: BodyInit) =>
  new Response(body, { headers: { "content-type": "text/event-stream; charset=utf-8" } });
const output = (text: string) => sse(frames(delta(text), end));
async function collect(plan: AIProvider, req = input, signal = new AbortController().signal) {
  const events: GenerateEvent[] = [];
  for await (const event of plan.generate(req, signal)) events.push(event);
  return events;
}
function fixture(timeout?: number) {
  let reset: () => void = () => {};
  const account = {
    accessToken: vi.fn(async () => "stand-in-only"),
    reportUsage: vi.fn(),
    onBoundary: (cb: () => void) => {
      reset = cb;
    },
  };
  const fetch = vi.fn<Transport>(async (_url, init) =>
    init.method === "GET" ? catalog() : output("Please check this message."),
  );
  const plan = new ChatGptWriting(account, fetch, vi.fn(), timeout);
  const logger = { info: vi.fn(), warn: vi.fn() };
  const service = new AIService({
    provider: () => plan,
    activeProviderId: () => plan.id,
    modelId: () => plan.model,
    logger,
  });
  const setup = async () => {
    await plan.discover();
    plan.configure(model.slug, true, false, plan.state.version);
    fetch.mockClear();
  };
  return { plan, fetch, account, reset, service, logger, setup };
}
describe("account-specific catalog", () => {
  it("deduplicates requests and visible slugs, drops invalid and hidden records and leaves both routes off", async () => {
    const { plan, fetch } = fixture();
    fetch.mockResolvedValueOnce(
      Response.json({
        models: [null, model, { ...other, visibility: "hide" }, model, { ...other, display_name: "" }, other],
      }),
    );
    await Promise.all([plan.discover(), plan.discover()]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      "https://api.openai.com/v1/models",
      expect.objectContaining({
        headers: { Authorization: "Bearer stand-in-only" },
        method: "GET",
        credentials: "omit",
        redirect: "error",
      }),
    );
    expect(plan.state).toMatchObject({
      models: [
        { slug: "local-2", name: "Second" },
        { slug: "local-1", name: "First" },
      ],
      model: "",
      writing: false,
      formatting: false,
    });
    expect(() => plan.configure("unknown", true, false, plan.state.version)).toThrow();
    await expect(collect(plan)).rejects.toMatchObject({ kind: "plan-model" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("rejects stale choices and never substitutes another model or key on removal", async () => {
    const { plan, fetch, setup, reset } = fixture();
    await setup();
    const version = plan.state.version;
    fetch.mockResolvedValueOnce(Response.json({ models: [] }));
    await plan.discover();
    expect(plan.state).toMatchObject({ models: [], model: "", writing: true });
    await expect(collect(plan)).rejects.toMatchObject({ kind: "plan-model" });
    await plan.discover();
    expect(() => plan.configure(model.slug, true, true, version)).toThrow();
    plan.configure(other.slug, false, true, plan.state.version);
    reset();
    expect(plan.state).toMatchObject({ models: [], model: "", formatting: true, writing: false });
    plan.configure("", false, false, plan.state.version);
    expect(plan.formatting).toBe(false);
  });
  it("does not publish a previous account's late catalog", async () => {
    const { plan, fetch, reset } = fixture();
    let finish!: (response: Response) => void;
    fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finish = resolve;
        }),
    );
    const old = plan.discover();
    await vi.waitFor(() => expect(fetch).toHaveBeenCalledTimes(1));
    reset();
    await plan.discover();
    finish(Response.json({ models: [] }));
    await expect(old).rejects.toMatchObject({ name: "GenerationCancelledError" });
    expect(plan.state.models).toHaveLength(2);
  });
  it("rejects an API key model list", async () => {
    const { plan, fetch } = fixture();
    fetch.mockResolvedValueOnce(Response.json({ data: [model] }));
    await expect(plan.discover()).rejects.toMatchObject({ kind: "bad-response" });
  });
});
describe("plan writing", () => {
  it("lets a cancelled writer stop waiting for a shared renewal before any text leaves", async () => {
    const { account, plan, setup, fetch } = fixture();
    await setup();
    let release!: (value: string) => void;
    const waiting = new Promise<string>((resolve) => {
      release = resolve;
    });
    account.accessToken.mockReturnValueOnce(waiting);
    const abort = new AbortController();
    const stream = plan.generate(input, abort.signal)[Symbol.asyncIterator]();
    await stream.next();
    const pending = stream.next();
    await Promise.resolve();
    expect(account.accessToken).toHaveBeenCalledTimes(2);
    abort.abort();
    await expect(pending).rejects.toMatchObject({ name: "GenerationCancelledError" });
    release("renewed");
    await waiting;
    expect(fetch).not.toHaveBeenCalled();
  });
  it("bounds waiting for a transport that ignores cancellation", async () => {
    const { plan, setup, fetch } = fixture(100);
    await setup();
    fetch.mockImplementationOnce(() => new Promise<Response>(() => {}));
    await expect(collect(plan)).rejects.toMatchObject({ kind: "timeout" });
    expect((await collect(plan)).at(-1)?.type).toBe("done");
  });
  it("sends only the approved payload and relevant dictionary terms and never logs text or credentials", async () => {
    const { fetch, service, setup, logger } = fixture();
    await setup();
    const req = {
      ...input,
      text: "Send KitFox to Neha.",
      writingStyle: {
        ...DEFAULT_WRITING_STYLE,
        enabled: true,
        dictionary: ["KitFox", "UnrelatedSecret"],
        instructions: "Use brief phrases.",
      },
    };
    await collect(service, req);
    const [url, init] = fetch.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/responses");
    expect(init).toMatchObject({
      method: "POST",
      headers: { Authorization: "Bearer stand-in-only" },
      credentials: "omit",
      redirect: "error",
      cache: "no-store",
    });
    expect(JSON.parse(String(init.body))).toEqual({
      model: model.slug,
      instructions: expect.any(String),
      stream: true,
      store: false,
      input: [{ role: "user", content: expect.stringContaining(req.text) }],
    });
    expect(String(init.body)).toContain("Use brief phrases.");
    expect(String(init.body).match(/KitFox/g)?.length).toBeGreaterThan(1);
    expect(String(init.body)).not.toContain("UnrelatedSecret");
    expect(JSON.stringify([logger.info.mock.calls, logger.warn.mock.calls])).not.toMatch(
      /Neha|stand-in-only|KitFox/,
    );
  });
  const created = { type: "response.created", sequence_number: 0, response: { id: "r" } };
  const completed = {
    type: "response.completed",
    sequence_number: 2,
    response: {
      id: "r",
      status: "completed",
      output: [{ type: "message", content: [{ type: "output_text", text: "Okay" }] }],
    },
  };
  it("accepts a complete Responses stream when Electron exposes no Content-Type", async () => {
    const { fetch, plan, setup } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(
      new Response(new TextEncoder().encode(frames(created, delta("Okay"), completed))),
    );
    expect(await collect(plan)).toEqual([
      { type: "start", note: null },
      { type: "delta", text: "Okay" },
      { type: "done", text: "Okay" },
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    ["no opening event", frames(delta("Okay"), completed), null],
    ["no final output", frames(created, delta("Okay"), end), null],
    ["divergent output", frames(created, delta("different"), completed), null],
    ["explicit HTML", frames(created, delta("Okay"), completed), "text/html"],
    ["invalid MIME suffix", frames(created, delta("Okay"), completed), "text/event-stream-fake"],
  ])("rejects %s without retrying", async (_, body, mime) => {
    const { fetch, plan, setup } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(
      new Response(new TextEncoder().encode(body), {
        headers: mime ? { "Content-Type": mime } : {},
      }),
    );
    await expect(collect(plan)).rejects.toMatchObject({ kind: "bad-response" });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it("reads one UTF-8 byte at a time, ignores a replay and checks final text", async () => {
    const { fetch, plan, setup } = fixture();
    await setup();
    const text = "नमस्ते 🌏";
    const last = {
      type: end.type,
      response: {
        status: "completed",
        output: [{ type: "message", content: [{ type: "output_text", text }] }],
      },
    };
    const bytes = new TextEncoder().encode(frames(delta("नमस्ते"), delta("नमस्ते"), delta(" 🌏", 2), last));
    fetch.mockResolvedValueOnce(
      sse(
        new ReadableStream({
          start(c) {
            for (const b of bytes) c.enqueue(Uint8Array.of(b));
            c.close();
          },
        }),
      ),
    );
    expect(await collect(plan)).toEqual([
      { type: "start", note: null },
      { type: "delta", text: "नमस्ते" },
      { type: "delta", text: " 🌏" },
      { type: "done", text },
    ]);
  });
  it.each([
    ["interrupted", frames(delta("half")), "plan-interrupted"],
    ["incomplete", frames(delta("half"), { type: "response.incomplete" }), "plan-incomplete"],
    ["failed", frames({ type: "response.failed" }), "plan-failed"],
    ["error", frames({ type: "error", message: "private" }), "plan-failed"],
    ["refusal", frames({ type: "response.refusal.delta" }), "plan-failed"],
    ["empty", frames(end), "bad-response"],
    ["blank", frames(delta("  "), end), "bad-response"],
    ["invalid", "data: bad\n\n", "bad-response"],
    ["conflict", frames(delta("a"), delta("b"), end), "bad-response"],
    [
      "mismatched",
      frames(delta("x"), { type: end.type, response: { status: "completed", output: [] } }),
      "bad-response",
    ],
    ["no status", frames(delta("x"), { type: end.type }), "bad-response"],
    [
      "different response",
      frames({ type: "response.created", response: { id: "a" } }, delta("x"), {
        type: end.type,
        response: { status: "completed", id: "b" },
      }),
      "bad-response",
    ],
    ["wrong MIME", "", "bad-response"],
  ])("rejects %s with no retry or final event", async (_, body, kind) => {
    const { service, fetch, setup } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(body ? sse(body) : new Response("{}"));
    const events: GenerateEvent[] = [];
    await expect(
      (async () => {
        for await (const e of service.generate(input, new AbortController().signal)) events.push(e);
      })(),
    ).rejects.toMatchObject({ kind });
    expect(events.some((e) => e.type === "done")).toBe(false);
    expect(fetch).toHaveBeenCalledTimes(1);
  });
  it.each([
    [401, "invalid_token", "plan-login"],
    [403, "no_scope", "plan-permission"],
    [403, "subscription_sharing_user_not_eligible", "plan-account"],
    [429, "subscription_sharing_usage_limit_exceeded", "plan-limit"],
    [503, "subscription_sharing_usage_unavailable", "plan-busy"],
    [404, "model_not_found", "plan-model"],
  ] as const)("blocks resubmission after %s %s", async (status, code, kind) => {
    const { service, plan, fetch, setup } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(Response.json({ error: { code, message: "private" } }, { status }));
    await expect(collect(service)).rejects.toMatchObject({ kind });
    await expect(collect(service)).rejects.toMatchObject({ kind });
    expect(fetch).toHaveBeenCalledTimes(1);
    if (kind === "plan-limit") {
      plan.resume();
      expect((await collect(service)).at(-1)?.type).toBe("done");
    }
  });
  it.each(["switch", "disconnect", "cancel", "timeout"])(
    "cancels a hanging stream on %s and blocks concurrent requests",
    async (reason) => {
      const { plan, fetch, setup, reset } = fixture(reason === "timeout" ? 150 : undefined);
      await setup();
      const controller = new AbortController();
      const cancel = vi.fn();
      fetch.mockResolvedValueOnce(
        sse(
          new ReadableStream({
            start(c) {
              c.enqueue(new TextEncoder().encode(frames(delta("partial"))));
            },
            cancel,
          }),
        ),
      );
      const stream = plan.generate(input, controller.signal)[Symbol.asyncIterator]();
      await stream.next();
      expect((await stream.next()).value).toMatchObject({ type: "delta" });
      const pending = stream.next();
      await expect(collect(plan)).rejects.toMatchObject({ kind: "plan-pending" });
      if (reason === "switch") plan.configure(other.slug, false, true, plan.state.version);
      if (reason === "disconnect") reset();
      if (reason === "cancel") controller.abort();
      await expect(pending).rejects.toMatchObject(
        reason === "timeout" ? { kind: "timeout" } : { name: "GenerationCancelledError" },
      );
      expect(cancel).toHaveBeenCalledOnce();
      expect(fetch).toHaveBeenCalledOnce();
    },
  );
  it("supports structured alternatives in one plain text response", async () => {
    const { service, fetch, setup } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(
      output(JSON.stringify({ variations: [{ text: "Option one." }, { text: "Option two." }] })),
    );
    expect(
      (await service.generateAlternatives(input, 2, new AbortController().signal)).map((v) => v.text),
    ).toEqual(["Option one.", "Option two."]);
    expect(fetch).toHaveBeenCalledOnce();
  });
  it.each(WritingModeSchema.options)("routes %s through shared validation", async (mode) => {
    const { service, fetch, setup } = fixture();
    await setup();
    const req: GenerateRequest = { ...input, mode };
    if (mode === "change-tone") req.tone = "polite";
    if (mode === "custom-instructions") req.customInstruction = "Use plain English";
    if (mode === "smart-reply") req.contentSubtype = "short";
    if (mode === "summarize") req.contentSubtype = "key-points";
    if (mode === "explain") req.contentSubtype = "simple";
    if (mode === "transliterate") {
      req.transliterationDirection = "hi-latin-to-deva";
      req.text = "Namaste";
      fetch.mockResolvedValueOnce(output("नमस्ते"));
    }
    expect((await collect(service, req)).at(-1)?.type).toBe("done");
    expect(fetch).toHaveBeenCalledOnce();
  });
  it.each([
    ...ToneSchema.options.map((tone) => ({ ...input, mode: "change-tone" as const, tone })),
    ...VariationSchema.options.map((variation) => ({ ...input, variation })),
    ...PersonalToneSchema.options.map((tone) => ({
      ...input,
      writingStyle: { ...DEFAULT_WRITING_STYLE, enabled: true, tone },
    })),
  ])("supports preset %#", async (req) => {
    const { service, setup } = fixture();
    await setup();
    expect((await collect(service, req)).at(-1)?.type).toBe("done");
  });
  it.each([
    ["recieve", "same", "receive"],
    ["Send the report.", "hi", "रिपोर्ट भेजें।"],
    ["Kal aana", "hinglish", "Kal aaiye."],
    ["कृपया कल आएं", "hinglish", "Kripya kal aayein."],
    ["A".repeat(4000), "same", "OK"],
  ] as const)("handles language and length case %#", async (text, outputLanguage, result) => {
    const { service, setup, fetch } = fixture();
    await setup();
    fetch.mockResolvedValueOnce(output(result));
    const reverse = text.startsWith("कृ");
    const req: GenerateRequest = {
      ...input,
      text,
      outputLanguage,
      ...(reverse
        ? {
            mode: "transliterate",
            transliterationDirection: "hi-deva-to-latin",
            inputLanguage: "hi",
            inputScript: "devanagari",
          }
        : outputLanguage === "hinglish"
          ? { mode: "rewrite", inputLanguage: "hinglish" }
          : {}),
    };
    expect((await collect(service, req)).at(-1)).toMatchObject({ type: "done", text: result });
    expect(fetch).toHaveBeenCalledOnce();
  });
  it("formats text only, keeps original locally and rejects unfinished voice output", async () => {
    const { service, plan, setup, fetch } = fixture();
    await setup();
    plan.configure(model.slug, false, true, plan.state.version);
    const original = "Please check this message.";
    const run = (mode: "original" | "improve") =>
      formatVoice(
        original,
        { mode, instruction: "", output: "preserve" },
        new AbortController().signal,
        service,
        DEFAULT_WRITING_STYLE,
      );
    expect(await run("original")).toBe(original);
    expect(fetch).not.toHaveBeenCalled();
    expect(await run("improve")).toBe(original);
    expect(String(fetch.mock.calls[0][1].body)).toContain(original);
    fetch.mockResolvedValueOnce(sse(frames(delta("partial"))));
    await expect(run("improve")).rejects.toMatchObject({ kind: "plan-interrupted" });
    expect(await run("original")).toBe(original);
    expect(fetch).toHaveBeenCalledTimes(2);
  });
});
describe("trusted session + mock Responses", () => {
  let service: ChatGptStandIn, bench: Bench;
  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    service = await new ChatGptStandIn().start();
    bench = createBench(service);
  });
  afterEach(async () => {
    vi.useRealTimers();
    await service.stop();
  });
  it("requires sign-in and plan scope before discovery", async () => {
    const transport = vi.fn<Transport>();
    const plan = new ChatGptWriting(bench.account, transport);
    await expect(plan.discover()).rejects.toMatchObject({ kind: "plan-login" });
    bench.choices = [{ scopes: IDENTITY_SCOPES }];
    await bench.account.connect();
    await expect(plan.discover()).rejects.toMatchObject({ kind: "plan-permission" });
    expect(transport).not.toHaveBeenCalled();
  });
  it("renews before use and cancels on sign-out before revocation finishes", async () => {
    const transport = vi.fn<Transport>(async () => catalog());
    const plan = new ChatGptWriting(bench.account, transport);
    await bench.account.connect();
    await plan.discover();
    plan.configure(model.slug, true, false, plan.state.version);
    vi.setSystemTime(Date.now() + 3600001);
    transport.mockResolvedValueOnce(output("Check."));
    await collect(plan);
    expect(transport.mock.calls[1][1].headers).not.toEqual(transport.mock.calls[0][1].headers);
    const stream = plan.generate(input, new AbortController().signal)[Symbol.asyncIterator]();
    await stream.next();
    const done = bench.account.disconnect();
    expect(plan.state.models).toEqual([]);
    await expect(stream.next()).rejects.toMatchObject({ name: "GenerationCancelledError" });
    await done;
  });
});
describe("development commands", () => {
  it.each([
    ["success", undefined],
    ["busy", "plan-busy"],
    ["limit", "plan-limit"],
    ["incomplete", "plan-incomplete"],
  ])("runs %s entirely locally", async (scenario, problem) => {
    const { plan, account, fetch } = fixture();
    const panel = new PlanPanel(plan);
    const event = vi.fn();
    panel.subscribe(event);
    const result = await panel.run(
      { type: "simulate", sample: "Hello", mode: "improve", scenario },
      true,
      vi.fn(),
    );
    expect(result.problem).toBe(problem);
    expect(event).toHaveBeenCalledWith({ type: "delta", text: "Hello" });
    expect(fetch).not.toHaveBeenCalled();
    expect(account.accessToken).not.toHaveBeenCalled();
  });
  it("rejects arbitrary inputs, hidden actions and cancels local playback", async () => {
    const { plan, fetch } = fixture();
    const panel = new PlanPanel(plan);
    await expect(panel.run({ type: "usage", url: "bad" }, true, vi.fn())).rejects.toThrow();
    await expect(panel.run({ type: "discover" }, false, vi.fn())).rejects.toThrow();
    const active = panel.run(
      { type: "simulate", sample: "Cancel me", mode: "grammar", scenario: "success" },
      true,
      vi.fn(),
    );
    await panel.run({ type: "cancel" }, false, vi.fn());
    expect((await active).problem).toBe("cancelled");
    expect(fetch).not.toHaveBeenCalled();
  });
});
