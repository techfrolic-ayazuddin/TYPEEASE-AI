/**
 * TypeEase AI - OpenAICompatibleProvider: Chat Completions for OpenAI-compatible endpoints.
 *
 * For BYO endpoints (OpenRouter, RunCrate, local llama.cpp/Ollama/vLLM...). Dev/BYO only; the shipping
 * default is the OpenAI Responses API (OpenAIProvider). Open models do not reliably honour strict JSON
 * schemas, so this provider asks for PLAIN TEXT and streams it directly; the language badge comes from the
 * on-device detector (layer 1), and the script guard still validates the result. Tolerant cleanup unwraps a
 * stray code fence / JSON object the model may add. Provider SDKs stay inside src/main/ai.
 */
import type {
  ChatCompletionChunk,
  ChatCompletionCreateParamsStreaming,
} from "openai/resources/chat/completions";
import { maxOutputTokens, type ModelConfig } from "../config/models";
import { AIError } from "../errors";
import { buildMessages, extractPlainText } from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type GenerateEvent,
  type GenerateRequest,
} from "../types";

export interface ChatClient {
  chat: {
    completions: {
      create(
        body: ChatCompletionCreateParamsStreaming,
        options?: { signal?: AbortSignal },
      ): PromiseLike<AsyncIterable<ChatCompletionChunk>>;
    };
  };
}

export interface ChatConnection {
  client: ChatClient;
  model: ModelConfig;
}

/** Leading characters that a code fence or quote wrapper can start with (held back briefly while streaming). */
const LEAD_HOLD = 8;

export function buildChatBody(
  request: GenerateRequest,
  model: ModelConfig,
): ChatCompletionCreateParamsStreaming {
  const { messages, translating } = buildMessages(request);
  return {
    model: model.id,
    messages,
    stream: true,
    max_tokens: maxOutputTokens(request.text, model.maxOutputTokensCap, translating),
  };
}

export class OpenAICompatibleProvider implements AIProvider {
  readonly id = "openai-compatible";
  readonly supportsVariations = false;

  constructor(private readonly connect: () => Promise<ChatConnection>) {}

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const { client, model } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    yield { type: "start", note: null };

    const stream = await client.chat.completions.create(buildChatBody(request, model), { signal });

    let raw = ""; // Everything the model has produced so far.
    let emitted = ""; // What we have already streamed to the popup (cleaned).
    let held = false; // Whether we are still holding back the lead to strip a fence/quote.
    let finish: string | null = null;

    for await (const chunk of stream) {
      if (signal.aborted) throw new GenerationCancelledError();
      const choice = chunk.choices?.[0];
      const delta = choice?.delta?.content;
      finish = choice?.finish_reason ?? finish;
      if (!delta) continue;
      raw += delta;

      // Hold the first few characters so a leading ``` fence or opening quote is stripped before display.
      if (!held && raw.trimStart().length < LEAD_HOLD && /^[\s`"'{[]*$/.test(raw)) continue;
      held = true;

      const clean = extractPlainText(raw, request.text);
      if (clean.length > emitted.length && clean.startsWith(emitted)) {
        yield { type: "delta", text: clean.slice(emitted.length) };
        emitted = clean;
      } else if (clean !== emitted) {
        // The cleaned text diverged (e.g. a closing fence appeared): resync without duplicating.
        emitted = clean;
      }
    }

    if (signal.aborted) throw new GenerationCancelledError();
    if (finish === "length") {
      // Ran into the token cap: still usable, but surfaced by the service as a normal result.
    }
    const text = extractPlainText(raw, request.text);
    if (text.trim() === "") throw new AIError("bad-response", "The model returned an empty answer");
    yield { type: "done", text };
  }
}
