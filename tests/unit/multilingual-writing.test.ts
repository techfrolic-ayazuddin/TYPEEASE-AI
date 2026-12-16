/** Exercise writing through serialized chat requests and streamed replies without contacting a provider. */
import OpenAI from "openai";
import { describe, expect, it } from "vitest";
import { AIService } from "../../src/main/ai/ai-service";
import { MODELS } from "../../src/main/ai/config/models";
import { OpenAICompatibleProvider } from "../../src/main/ai/providers/openai-compatible-provider";
import type { GenerateEvent, GenerateRequest } from "../../src/main/ai/types";
import { detectLanguage } from "../../src/main/language/detector";
import { DEFAULT_WRITING_STYLE } from "../../src/shared/settings/writing-style";

function source(text: string, options: Partial<GenerateRequest> = {}): GenerateRequest {
  const detected = detectLanguage(text);
  return {
    text,
    mode: "improve",
    variation: null,
    inputLanguage: detected.language,
    inputScript: detected.script,
    languageConfident: !detected.uncertain,
    outputLanguage: "hi",
    ...options,
  };
}

function streamReplies(...replies: (string | unknown[])[]) {
  const bodies: { model: string; stream: boolean; messages: { content: string }[] }[] = [];
  const client = new OpenAI({
    apiKey: "offline-fixture",
    baseURL: "https://example.invalid",
    maxRetries: 0,
    organization: null,
    project: null,
    logLevel: "off",
    fetch: async (_, init) => {
      bodies.push(JSON.parse(String(init?.body)));
      const reply = replies.shift() ?? "";
      const chunks = Array.isArray(reply)
        ? reply
        : [reply.slice(0, 6), reply.slice(6), ""].map((content, i) => ({
            choices: [{ index: 0, delta: { content }, finish_reason: i === 2 ? "stop" : null }],
          }));
      const frames = chunks.map((chunk) => "data: " + JSON.stringify(chunk) + "\n\n");
      return new Response(frames.join("") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    },
  });
  const model = { ...Object.values(MODELS)[0], id: "openrouter/auto", maxOutputTokensCap: 4096 };
  const provider = new OpenAICompatibleProvider(async () => ({ client, model }));
  const service = new AIService({
    provider: () => provider,
    activeProviderId: () => "openrouter",
    modelId: () => model.id,
    logger: { info: () => {}, warn: () => {} },
  });
  async function generate(request: GenerateRequest) {
    const events: GenerateEvent[] = [];
    for await (const event of service.generate(request, new AbortController().signal)) events.push(event);
    return { result: events.at(-1), restarts: events.filter((e) => e.type === "restart") };
  }
  return { generate, bodies };
}

const english = "Please send the project report by tomorrow morning.";
const hindi = "कृपया कल सुबह तक परियोजना की रिपोर्ट भेज दें।";
const url = "https://example.test/engineering/deployment/status";
const mixed = source("Riya, please do not publish the API v2.1 report at " + url);
const protectedReply = "Riya, कृपया API v2.1 की रिपोर्ट यहाँ प्रकाशित न करें: " + url;
const style = {
  ...DEFAULT_WRITING_STYLE,
  enabled: true,
  dictionary: ["ZyloKit", "Mira", "NX_42", "UnusedTerm"],
};

describe("multilingual writing through the chat adapter", () => {
  const partial = { choices: [{ index: 0, delta: { content: "कल 12 रिपोर्ट भेजें।" }, finish_reason: null }] };
  const request = source("Send 12 reports tomorrow. Do not send them today.");
  const complete = "कल 12 रिपोर्ट भेजें। उन्हें आज न भेजें।";
  it.each([
    ["length", { finish_reason: "length" }],
    ["moderation", { finish_reason: "content_filter" }],
    ["stream failure", { finish_reason: "error" }],
    ["tool request", { finish_reason: "tool_calls" }],
    ["legacy function request", { finish_reason: "function_call" }],
    ["choice error", { error: { code: 502, message: "fixture" } }],
    ["non-text content", { delta: { content: { text: "fixture" } } }],
  ] as const)("rejects a partial answer with %s without retrying or caching it", async (_, terminal) => {
    const { generate, bodies } = streamReplies(
      [partial, { choices: [{ index: 0, delta: {}, ...terminal }] }],
      complete,
    );
    await expect(generate(request)).rejects.toMatchObject({ kind: "bad-response" });
    expect(bodies).toHaveLength(1);
    expect((await generate(request)).result).toMatchObject({ type: "done", text: complete, warning: null });
    expect(bodies).toHaveLength(2);
  });
  it.each([
    ["whitespace", { choices: [{ delta: { content: "  " }, finish_reason: "stop" }] }],
    ["missing content", { choices: [{ delta: {}, finish_reason: "stop" }] }],
    ["missing choices", { usage: { completion_tokens: 0 } }],
    ["non-stream shape", { choices: [{ message: { content: complete } }] }],
    ["reasoning only", { choices: [{ delta: { reasoning: "fixture" }, finish_reason: "length" }] }],
  ] as const)("rejects a 200 stream with %s", async (_, frame) => {
    const { generate, bodies } = streamReplies([frame]);
    await expect(generate(request)).rejects.toMatchObject({ kind: "bad-response" });
    expect(bodies).toHaveLength(1);
  });
  it("accepts a normal stop followed by a usage-only frame", async () => {
    const { generate } = streamReplies([
      { choices: [{ delta: { content: complete }, finish_reason: "stop" }] },
      { choices: [], usage: { completion_tokens: 42 } },
    ]);
    expect((await generate(request)).result).toMatchObject({ type: "done", text: complete, warning: null });
  });
  it("does not complete after an SDK stream error", async () => {
    const { generate, bodies } = streamReplies([partial, { error: { code: 502, message: "fixture" } }]);
    await expect(generate(request)).rejects.toThrow();
    expect(bodies).toHaveLength(1);
  });
  it.each([
    [
      source("Mira, do not deploy API v2.1 before 4:30 PM IST on 15/12/2026."),
      "Mira, 15/12/2026 को 4:30 PM IST से पहले API v2.1 को डिप्लॉय न करें।",
    ],
    [source(english), hindi],
    [
      source("Riya, do not deploy version 2.1 before 4:30 PM IST."),
      "Riya, संस्करण 2.1 को 4:30 PM IST से पहले डिप्लॉय न करें।",
    ],
    [
      source("कृपया आज रिपोर्ट मत भेजना।", {
        mode: "transliterate",
        transliterationDirection: "hi-deva-to-latin",
        outputLanguage: "hinglish",
      }),
      "Kripya aaj report mat bhejna.",
    ],
    [
      source("Ravi, kal 3 baje tak report mat bhejna.", {
        mode: "transliterate",
        transliterationDirection: "hi-latin-to-deva",
      }),
      "Ravi, कल 3 बजे तक रिपोर्ट मत भेजना।",
    ],
    [
      source("Aman, API v2.1 ko deploy mat karo, latency abhi high hai.", {
        mode: "grammar",
        outputLanguage: "same",
      }),
      "Aman, API v2.1 ko deploy mat karo. Latency abhi high hai.",
    ],
    [
      source("Mira, please check NX_42 in ZyloKit.", { writingStyle: style }),
      "Mira, कृपया ZyloKit में NX_42 की जाँच करें।",
    ],
    [mixed, protectedReply],
  ] as const)("preserves the authored reply for %s", async (request, reply) => {
    const { generate, bodies } = streamReplies(reply, reply);
    const { result, restarts } = await generate(request);
    expect(bodies[0]).toMatchObject({ model: "openrouter/auto", stream: true });
    const [system, user] = bodies[0].messages;
    expect(user.content).toContain(request.text);
    if (request.mode === "improve") expect(system.content).toContain("Hindi in Devanagari script");
    if (request.writingStyle) {
      for (const term of style.dictionary) expect(user.content).toContain(term);
      expect(system.content).toContain("Do not insert absent dictionary terms");
      expect(reply).not.toContain("UnusedTerm");
    }
    expect(restarts).toHaveLength(0);
    expect(result).toMatchObject({ type: "done", text: reply, warning: null });
    expect((await generate(request)).result).toMatchObject({ type: "done", text: reply, warning: null });
    expect(bodies).toHaveLength(1);
  });
  it("distinguishes a completed HTTP stream with no content from a result", async () => {
    const { generate, bodies } = streamReplies("");
    await expect(generate(source(english))).rejects.toMatchObject({ kind: "bad-response" });
    expect(bodies).toHaveLength(1);
  });
  it("retries the wrong language once and returns only the corrected result", async () => {
    const { generate, bodies } = streamReplies(english, hindi);
    const { result, restarts } = await generate(source(english));
    expect(restarts).toEqual([{ type: "restart", reason: "language" }]);
    expect(bodies).toHaveLength(2);
    expect(bodies[1].messages[0].content).toContain("A previous answer");
    expect(result).toMatchObject({ type: "done", text: hindi, warning: null });
  });
  it.each([
    "Please do not publish the report " + url,
    "क " + url,
    protectedReply.replace(url, url + "/invented"),
    protectedReply + " " + url,
  ])("keeps script warnings for %s", async (reply) => {
    const { generate, bodies } = streamReplies(reply, reply, hindi);
    const { result } = await generate(mixed);
    expect(result).toMatchObject({ type: "done", warning: expect.any(String) });
    expect(bodies).toHaveLength(2);
    expect((await generate(mixed)).result).toMatchObject({ text: hindi, warning: null });
    expect(bodies).toHaveLength(3);
  });
});
