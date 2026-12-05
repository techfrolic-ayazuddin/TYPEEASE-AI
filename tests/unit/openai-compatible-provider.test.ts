import { describe, expect, it } from "vitest";
import type { ChatCompletionChunk } from "openai/resources/chat/completions";
import {
  buildChatBody,
  OpenAICompatibleProvider,
  type ChatClient,
} from "../../src/main/ai/providers/openai-compatible-provider";
import { MODELS } from "../../src/main/ai/config/models";
import { buildMessages, extractPlainText } from "../../src/main/ai/prompts";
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

function chunks(text: string, size = 5): ChatCompletionChunk[] {
  const out: ChatCompletionChunk[] = [];
  for (let i = 0; i < text.length; i += size) {
    out.push({
      id: "c",
      object: "chat.completion.chunk",
      created: 0,
      model: "m",
      choices: [{ index: 0, delta: { content: text.slice(i, i + size) }, finish_reason: null }],
    } as ChatCompletionChunk);
  }
  out.push({
    id: "c",
    object: "chat.completion.chunk",
    created: 0,
    model: "m",
    choices: [{ index: 0, delta: {}, finish_reason: "stop" }],
  } as ChatCompletionChunk);
  return out;
}

function fakeClient(
  stream: ChatCompletionChunk[],
  capture: { body?: unknown; signal?: AbortSignal } = {},
): ChatClient {
  return {
    chat: {
      completions: {
        create: async (body, options) => {
          capture.body = body;
          capture.signal = options?.signal;
          return (async function* () {
            for (const c of stream) {
              await Promise.resolve();
              yield c;
            }
          })();
        },
      },
    },
  };
}

const provider = (stream: ChatCompletionChunk[], capture = {}) =>
  new OpenAICompatibleProvider(async () => ({ client: fakeClient(stream, capture), model: MODELS.fast }));

async function collect(iterable: AsyncIterable<GenerateEvent>): Promise<GenerateEvent[]> {
  const out: GenerateEvent[] = [];
  for await (const event of iterable) out.push(event);
  return out;
}

describe("chat messages", () => {
  it("builds a system + user message pair asking for plain text", () => {
    const { messages } = buildMessages(request("Mujhe kal late ho sakta hai"));
    expect(messages).toHaveLength(2);
    expect(messages[0].role).toBe("system");
    expect(messages[0].content).toMatch(/Reply with ONLY the transformed text/);
    expect(messages[0].content).toMatch(/Hinglish/);
    expect(messages[0].content).toMatch(/No JSON/i); // it tells the model NOT to emit JSON
    expect(messages[1].content).toContain("<selected_text>");
  });

  it("builds a streaming chat body with a token budget", () => {
    const body = buildChatBody(request("x y z"), MODELS.fast);
    expect(body).toMatchObject({ model: "gpt-6-luna", stream: true });
    expect(body.max_tokens).toBeGreaterThan(0);
    expect("response_format" in body).toBe(false); // open models get plain text, not strict JSON
  });
});

describe("extractPlainText", () => {
  it("unwraps a code fence and pulls a JSON text field the model added anyway", () => {
    expect(extractPlainText('```json\n{"improved": "I went to the market."}\n```', "i has went")).toBe(
      "I went to the market.",
    );
    expect(extractPlainText('{"text":"Fixed sentence."}', "x")).toBe("Fixed sentence.");
    expect(extractPlainText("```\nplain fenced text\n```", "x")).toBe("plain fenced text");
    expect(extractPlainText('"Quoted result."', "x")).toBe("Quoted result.");
    expect(extractPlainText("Here is the improved text: Done.", "x")).toBe("Done.");
    expect(extractPlainText("just text", "x")).toBe("just text");
  });
});

describe("OpenAICompatibleProvider", () => {
  it("streams plain-text deltas and reconstructs the result", async () => {
    const result = await collect(
      provider(chunks("Mujhe kal office aane mein thodi der ho sakti hai.")).generate(
        request("x"),
        new AbortController().signal,
      ),
    );
    expect(result[0]).toEqual({ type: "start", note: null });
    const deltas = result.filter((e) => e.type === "delta").map((e) => (e.type === "delta" ? e.text : ""));
    expect(deltas.length).toBeGreaterThan(3);
    expect(result.at(-1)).toMatchObject({
      type: "done",
      text: "Mujhe kal office aane mein thodi der ho sakti hai.",
    });
    expect(deltas.join("")).toBe("Mujhe kal office aane mein thodi der ho sakti hai.");
  });

  it("does not stream a leading code fence to the popup", async () => {
    const result = await collect(
      provider(chunks("```\nI went to the market.\n```", 3)).generate(
        request("x"),
        new AbortController().signal,
      ),
    );
    const streamed = result
      .filter((e) => e.type === "delta")
      .map((e) => (e.type === "delta" ? e.text : ""))
      .join("");
    expect(streamed).not.toContain("```");
    expect(result.at(-1)).toMatchObject({ type: "done", text: "I went to the market." });
  });

  it("passes the abort signal and stops when cancelled", async () => {
    const capture: { signal?: AbortSignal } = {};
    const controller = new AbortController();
    const iterator = provider(chunks("some long streamed answer here"), capture)
      .generate(request("x"), controller.signal)
      [Symbol.asyncIterator]();
    await iterator.next(); // start
    await iterator.next(); // first delta (after create() runs)
    expect(capture.signal).toBe(controller.signal);
    controller.abort();
    await expect(iterator.next()).rejects.toBeInstanceOf(GenerationCancelledError);
  });

  it("rejects an empty answer", async () => {
    await expect(
      collect(provider(chunks("   ")).generate(request("x"), new AbortController().signal)),
    ).rejects.toMatchObject({
      kind: "bad-response",
    });
  });

  it("supports variations (Stage 8: the variation instruction is part of the prompt)", () => {
    expect(provider([]).supportsVariations).toBe(true);
  });
});
