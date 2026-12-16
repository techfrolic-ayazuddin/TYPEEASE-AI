import { describe, expect, it, vi } from "vitest";
import { BadRequestError } from "openai";
import { GeminiProvider } from "../../src/main/ai/providers/gemini-adapter";
import { AnthropicProvider } from "../../src/main/ai/providers/anthropic-adapter";
import {
  OpenAICompatibleProvider,
  type ChatClient,
} from "../../src/main/ai/providers/openai-compatible-provider";
import { OpenAIProvider, type ResponsesClient } from "../../src/main/ai/providers/openai-provider";
import { MockAIProvider } from "../../src/main/ai/providers/mock-provider";
import type { FetchConnection } from "../../src/main/ai/providers/fetch-adapter";
import { MODELS } from "../../src/main/ai/config/models";
import { GenerationCancelledError, type GenerateRequest } from "../../src/main/ai/types";

const request = (extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text: "I am not understand this task please explain me again.",
  mode: "improve",
  variation: null,
  inputLanguage: "en",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
  ...extra,
});

const ANSWER = {
  variations: [{ text: "I don't understand this task." }, { text: "Could you explain this task again?" }],
};

function conn(fetchFn: FetchConnection["fetchFn"]): FetchConnection {
  return {
    fetchFn,
    baseURL: "https://api.test/v1",
    apiKey: "k-123",
    modelId: "m-1",
    maxOutputTokensCap: 2048,
  };
}

const json = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json" } });

describe("GeminiProvider.generateAlternatives (native structured output)", () => {
  it("calls generateContent with a JSON MIME type + response schema and parses the answer", async () => {
    const capture: { url?: string; body?: Record<string, unknown>; headers?: Record<string, string> } = {};
    const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
      capture.url = String(url);
      capture.body = JSON.parse(String(init?.body));
      capture.headers = init?.headers as Record<string, string>;
      return json({ candidates: [{ content: { parts: [{ text: JSON.stringify(ANSWER) }] } }] });
    });
    const result = await new GeminiProvider(async () => conn(fetchFn)).generateAlternatives(
      request(),
      2,
      new AbortController().signal,
    );
    expect(capture.url).toBe("https://api.test/v1/models/m-1:generateContent");
    expect(capture.headers?.["x-goog-api-key"]).toBe("k-123");
    expect(capture.body?.generationConfig).toMatchObject({
      responseMimeType: "application/json",
      responseSchema: { type: "OBJECT" },
    });
    expect(result.map((a) => a.label)).toEqual(["Alternative 1", "Alternative 2"]);
  });

  it("rejects an invalid JSON answer and maps HTTP errors", async () => {
    const bad = async () => json({ candidates: [{ content: { parts: [{ text: "sorry, no JSON" }] } }] });
    await expect(
      new GeminiProvider(async () => conn(bad)).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: "bad-response" });
    const limited = async () => json({ error: { message: "slow down" } }, 429);
    await expect(
      new GeminiProvider(async () => conn(limited)).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: "rate-limit" });
  });

  it("honours an already-aborted signal", async () => {
    const controller = new AbortController();
    controller.abort();
    await expect(
      new GeminiProvider(async () => conn(async () => json(ANSWER))).generateAlternatives(
        request(),
        2,
        controller.signal,
      ),
    ).rejects.toBeInstanceOf(GenerationCancelledError);
  });
});

describe("AnthropicProvider.generateAlternatives (forced tool call)", () => {
  it("forces the submit_alternatives tool and reads tool_use.input", async () => {
    const capture: { body?: Record<string, unknown>; headers?: Record<string, string> } = {};
    const fetchFn = vi.fn(async (_url: string | URL, init?: RequestInit) => {
      capture.body = JSON.parse(String(init?.body));
      capture.headers = init?.headers as Record<string, string>;
      return json({ content: [{ type: "tool_use", name: "submit_alternatives", input: ANSWER }] });
    });
    const result = await new AnthropicProvider(async () => conn(fetchFn)).generateAlternatives(
      request(),
      2,
      new AbortController().signal,
    );
    expect(capture.headers?.["x-api-key"]).toBe("k-123");
    expect(capture.headers?.["anthropic-version"]).toBe("2023-06-01");
    expect(capture.body?.tool_choice).toEqual({ type: "tool", name: "submit_alternatives" });
    expect((capture.body?.tools as Array<{ input_schema: unknown }>)[0].input_schema).toMatchObject({
      required: ["variations"],
    });
    expect(capture.body).not.toHaveProperty("stream");
    expect(result).toHaveLength(2);
  });

  it("accepts a JSON text block, rejects malformed output, maps auth errors", async () => {
    const text = async () => json({ content: [{ type: "text", text: JSON.stringify(ANSWER) }] });
    expect(
      await new AnthropicProvider(async () => conn(text)).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).toHaveLength(2);
    const malformed = async () =>
      json({ content: [{ type: "tool_use", name: "submit_alternatives", input: { x: 1 } }] });
    await expect(
      new AnthropicProvider(async () => conn(malformed)).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: "bad-response" });
    const auth = async () =>
      json({ type: "error", error: { type: "authentication_error", message: "no" } }, 401);
    await expect(
      new AnthropicProvider(async () => conn(auth)).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: "auth" });
  });
});

/** A Chat Completions client that streams `text` in two chunks, or throws `error` for the first `failures` calls. */
function chatClient(text: string, options: { error?: unknown; failures?: number; finish?: string } = {}) {
  const bodies: Array<Record<string, unknown>> = [];
  const client: ChatClient = {
    chat: {
      completions: {
        create: async (body) => {
          bodies.push(body as unknown as Record<string, unknown>);
          if (options.error && bodies.length <= (options.failures ?? 1)) throw options.error;
          const half = Math.ceil(text.length / 2);
          return (async function* () {
            yield { choices: [{ delta: { content: text.slice(0, half) }, finish_reason: null }] } as never;
            yield { choices: [{ delta: { content: text.slice(half) }, finish_reason: options.finish ?? "stop" }] } as never;
          })();
        },
      },
    },
  };
  return { client, bodies };
}

const chatModel = { ...MODELS.fast, id: "vendor/model:free", maxOutputTokensCap: 4096 };

describe("OpenAICompatibleProvider.generateAlternatives", () => {
  it("rejects a length-limited stream even when its JSON parses and does not retry", async () => {
    const { client, bodies } = chatClient(JSON.stringify(ANSWER), { finish: "length" });
    const provider = new OpenAICompatibleProvider(async () => ({ client, model: chatModel, jsonMode: true }));
    await expect(provider.generateAlternatives(request(), 2, new AbortController().signal)).rejects.toMatchObject({
      kind: "bad-response",
    });
    expect(bodies).toHaveLength(1);
  });
  it("parses a streamed JSON answer; JSON mode only when the provider supports it", async () => {
    const { client, bodies } = chatClient(JSON.stringify(ANSWER));
    const provider = new OpenAICompatibleProvider(async () => ({
      client,
      model: chatModel,
      jsonMode: false,
    }));
    const result = await provider.generateAlternatives(request(), 2, new AbortController().signal);
    expect(result).toHaveLength(2);
    expect(bodies[0]).not.toHaveProperty("response_format");
    expect(bodies[0].model).toBe("vendor/model:free");
  });

  it("retries once without response_format when a model rejects JSON mode (400)", async () => {
    const rejected = new BadRequestError(
      400,
      { message: "response_format not supported" },
      "bad",
      new Headers(),
    );
    const { client, bodies } = chatClient(JSON.stringify(ANSWER), { error: rejected, failures: 1 });
    const provider = new OpenAICompatibleProvider(async () => ({ client, model: chatModel, jsonMode: true }));
    expect(await provider.generateAlternatives(request(), 2, new AbortController().signal)).toHaveLength(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[0].response_format).toEqual({ type: "json_object" });
    expect(bodies[1]).not.toHaveProperty("response_format");
  });

  it("rejects a non-JSON answer as bad-response", async () => {
    const { client } = chatClient("Sure! Here are two versions: one and two.");
    const provider = new OpenAICompatibleProvider(async () => ({ client, model: chatModel }));
    await expect(
      provider.generateAlternatives(request(), 2, new AbortController().signal),
    ).rejects.toMatchObject({
      kind: "bad-response",
    });
  });
});

describe("OpenAIProvider.generateAlternatives (Responses API)", () => {
  it("reads the structured JSON from output_text deltas", async () => {
    const text = JSON.stringify(ANSWER);
    const client: ResponsesClient = {
      responses: {
        create: async () =>
          (async function* () {
            yield { type: "response.output_text.delta", delta: text.slice(0, 10) } as never;
            yield { type: "response.output_text.delta", delta: text.slice(10) } as never;
            yield { type: "response.completed", response: { usage: null } } as never;
          })(),
      },
    };
    const result = await new OpenAIProvider(async () => ({
      client,
      model: MODELS.fast,
    })).generateAlternatives(request(), 2, new AbortController().signal);
    expect(result.map((a) => a.text)).toEqual(ANSWER.variations.map((v) => v.text));
  });

  it("maps a failed response to its error kind", async () => {
    const client: ResponsesClient = {
      responses: {
        create: async () =>
          (async function* () {
            yield {
              type: "response.failed",
              response: { error: { code: "rate_limit_exceeded", message: "slow" } },
            } as never;
          })(),
      },
    };
    await expect(
      new OpenAIProvider(async () => ({ client, model: MODELS.fast })).generateAlternatives(
        request(),
        2,
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: "rate-limit" });
  });
});

describe("MockAIProvider.generateAlternatives", () => {
  it("returns two distinct, deterministic alternatives", async () => {
    const mock = new MockAIProvider({ firstToken: [1, 1], perChunk: [1, 1] });
    const first = await mock.generateAlternatives(request(), 2, new AbortController().signal);
    const second = await mock.generateAlternatives(request(), 2, new AbortController().signal);
    expect(first).toHaveLength(2);
    expect(first[0].text).not.toBe(first[1].text);
    expect(second).toEqual(first);
  });
});
