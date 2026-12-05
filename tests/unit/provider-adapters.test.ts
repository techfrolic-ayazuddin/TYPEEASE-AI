import { describe, expect, it, vi } from "vitest";
import { GeminiProvider } from "../../src/main/ai/providers/gemini-adapter";
import { AnthropicProvider } from "../../src/main/ai/providers/anthropic-adapter";
import type { FetchConnection } from "../../src/main/ai/providers/fetch-adapter";
import { GenerationCancelledError, type GenerateEvent, type GenerateRequest } from "../../src/main/ai/types";

const request = (text: string, extra: Partial<GenerateRequest> = {}): GenerateRequest => ({
  text,
  mode: "improve",
  variation: null,
  inputLanguage: "hinglish",
  inputScript: "latin",
  languageConfident: true,
  outputLanguage: "same",
  ...extra,
});

/** A Response whose body streams the given SSE blocks (each should end with \n\n). */
function sseResponse(blocks: string[], perMs = 0): Response {
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      const enc = new TextEncoder();
      for (const b of blocks) {
        controller.enqueue(enc.encode(b));
        if (perMs) await new Promise((r) => setTimeout(r, perMs));
      }
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "content-type": "text/event-stream" } });
}

function conn(fetchFn: FetchConnection["fetchFn"]): FetchConnection {
  return { fetchFn, baseURL: "https://api.test/v1", apiKey: "k", modelId: "m", maxOutputTokensCap: 2048 };
}

async function collect(iterable: AsyncIterable<GenerateEvent>): Promise<GenerateEvent[]> {
  const out: GenerateEvent[] = [];
  for await (const e of iterable) out.push(e);
  return out;
}

describe("GeminiProvider", () => {
  const data = (text: string) =>
    `data: ${JSON.stringify({ candidates: [{ content: { parts: [{ text }] } }] })}\n\n`;

  it("calls streamGenerateContent with x-goog-api-key and streams text", async () => {
    const capture: { url?: string; init?: RequestInit } = {};
    const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
      capture.url = String(url);
      capture.init = init;
      return sseResponse([data("Mujhe kal office aane "), data("mein thodi der ho sakti hai.")]);
    });
    const events = await collect(
      new GeminiProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
    );
    expect(capture.url).toContain("/models/m:streamGenerateContent?alt=sse");
    expect((capture.init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("k");
    expect(events[0]).toEqual({ type: "start", note: null });
    expect(events.at(-1)).toMatchObject({
      type: "done",
      text: "Mujhe kal office aane mein thodi der ho sakti hai.",
    });
  });

  it("maps an HTTP error to an AIError", async () => {
    const fetchFn = async () =>
      new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 });
    await expect(
      collect(
        new GeminiProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
      ),
    ).rejects.toMatchObject({ kind: "auth" });
  });

  it("stops when the signal is aborted mid-stream", async () => {
    const controller = new AbortController();
    const fetchFn = async () => sseResponse([data("one "), data("two "), data("three")], 30);
    const iterator = new GeminiProvider(async () => conn(fetchFn))
      .generate(request("x"), controller.signal)
      [Symbol.asyncIterator]();
    await iterator.next(); // start
    const pending = (async () => {
      for (;;) {
        const r = await iterator.next();
        if (r.done) return;
      }
    })();
    setTimeout(() => controller.abort(), 20);
    await expect(pending).rejects.toBeInstanceOf(GenerationCancelledError);
  });
});

describe("AnthropicProvider", () => {
  const delta = (text: string) =>
    `event: content_block_delta\ndata: ${JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text } })}\n\n`;

  it("calls /messages with x-api-key + version and streams content_block_delta text", async () => {
    const capture: { url?: string; init?: RequestInit } = {};
    const fetchFn = vi.fn(async (url: string | URL, init?: RequestInit) => {
      capture.url = String(url);
      capture.init = init;
      return sseResponse([
        `event: message_start\ndata: {"type":"message_start"}\n\n`,
        delta("I don't fully "),
        delta("understand this task."),
        `event: message_stop\ndata: {"type":"message_stop"}\n\n`,
      ]);
    });
    const events = await collect(
      new AnthropicProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
    );
    expect(capture.url).toBe("https://api.test/v1/messages");
    const headers = capture.init?.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("k");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    expect(events.at(-1)).toMatchObject({ type: "done", text: "I don't fully understand this task." });
  });

  it("maps a stream error event to an AIError", async () => {
    const fetchFn = async () =>
      sseResponse([
        `event: error\ndata: ${JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "slow" } })}\n\n`,
      ]);
    await expect(
      collect(
        new AnthropicProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
      ),
    ).rejects.toMatchObject({ kind: "rate-limit" });
  });

  it("maps an HTTP 401 to auth", async () => {
    const fetchFn = async () => new Response("unauthorized", { status: 401 });
    await expect(
      collect(
        new AnthropicProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
      ),
    ).rejects.toMatchObject({ kind: "auth" });
  });

  it("rejects an empty answer", async () => {
    const fetchFn = async () => sseResponse([`event: message_stop\ndata: {"type":"message_stop"}\n\n`]);
    await expect(
      collect(
        new AnthropicProvider(async () => conn(fetchFn)).generate(request("x"), new AbortController().signal),
      ),
    ).rejects.toMatchObject({ kind: "bad-response" });
  });
});
