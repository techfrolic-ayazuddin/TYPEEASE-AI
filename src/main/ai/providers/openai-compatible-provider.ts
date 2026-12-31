/**
 * TypeEase AI - OpenAICompatibleProvider: Chat Completions for OpenAI-compatible endpoints.
 *
 * Serves the OpenAI-compatible providers of the registry (OpenRouter, Qwen, Z.ai, DeepSeek, Groq, Grok,
 * Cerebras, Mistral, Custom), each with its own base URL, key and model. Open models do not reliably honour strict JSON
 * schemas, so this provider asks for PLAIN TEXT and streams it directly; the language badge comes from the
 * on-device detector (layer 1), and the script guard still validates the result. Tolerant cleanup unwraps a
 * stray code fence / JSON object the model may add. Provider SDKs stay inside src/main/ai.
 */
import { routerVoiceText, type CompleteVoice } from "./router-voice";
import { BadRequestError } from "openai";
import type {
  ChatCompletionChunk,
  ChatCompletionCreateParamsStreaming,
} from "openai/resources/chat/completions";
import { LANGUAGE_SCRIPT } from "../../../shared/ai/types";
import { alternativesOutputTokens, maxOutputTokens, type ModelConfig } from "../config/models";
import { AIError } from "../errors";
import { buildAlternativesPrompt, buildMessages, extractPlainText, parseAlternatives } from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type Alternative,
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
  completeVoice?: CompleteVoice;
  model: ModelConfig;
  /** The provider documents `response_format: {type: "json_object"}` (registry capability). */
  jsonMode?: boolean;
}

/** Chat body for "More variations": JSON requested in the prompt, plus JSON mode where supported. */
export function buildAlternativesChatBody(
  request: GenerateRequest,
  model: ModelConfig,
  count: number,
  jsonMode: boolean,
): ChatCompletionCreateParamsStreaming {
  const prompt = buildAlternativesPrompt(request, count);
  const nonLatinTarget = prompt.translating && LANGUAGE_SCRIPT[prompt.target] !== "latin";
  return {
    model: model.id,
    messages: [
      { role: "system", content: prompt.system },
      { role: "user", content: prompt.user },
    ],
    stream: true,
    max_tokens: alternativesOutputTokens(request.text, model.maxOutputTokensCap, count, nonLatinTarget),
    ...(jsonMode ? { response_format: { type: "json_object" as const } } : {}),
  };
}

function isBadRequest(error: unknown): boolean {
  return error instanceof BadRequestError || (error as { status?: unknown } | null)?.status === 400;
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

/** A final chunk can report failure without any delta, even after apparently usable text. */
function textDelta(chunk: ChatCompletionChunk): string {
  const choice = chunk.choices?.[0];
  if (!choice) return ""; // Usage-only frame.
  const content = choice.delta?.content;
  if (
    ("error" in choice && choice.error != null) ||
    ["length", "content_filter", "error", "tool_calls", "function_call"].includes(choice.finish_reason ?? "") ||
    (content != null && typeof content !== "string")
  ) {
    throw new AIError("bad-response", "The model did not return a complete text answer");
  }
  return content ?? "";
}

export class OpenAICompatibleProvider implements AIProvider {
  readonly id = "openai-compatible";
  readonly supportsVariations = true;

  constructor(private readonly connect: () => Promise<ChatConnection>) {}

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const { client, model, completeVoice } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    yield { type: "start", note: null };

    const body = buildChatBody(request, model);
    // Dictation consumes only a final answer. Auto can route to a model that uses
    // the same completion budget for reasoning and visible text.
    if (request.voiceTransform && completeVoice) {
      const { data, status } = await completeVoice({
        ...body,
        stream: false,
        ...(model.id === "openrouter/auto"
          ? { max_tokens: model.maxOutputTokensCap, reasoning: { effort: "low" as const } }
          : { max_tokens: Math.min(model.maxOutputTokensCap, (body.max_tokens ?? 256) + 1024) }),
      }, signal);
      if (signal.aborted) throw new GenerationCancelledError();
      yield { type: "done", text: routerVoiceText(data, status, request.text) };
      return;
    }
    const stream = await client.chat.completions.create(body, { signal });

    let raw = ""; // Everything the model has produced so far.
    let emitted = ""; // What we have already streamed to the popup (cleaned).
    let held = false; // Whether we are still holding back the lead to strip a fence/quote.

    for await (const chunk of stream) {
      if (signal.aborted) throw new GenerationCancelledError();
      const delta = textDelta(chunk);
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
    const text = extractPlainText(raw, request.text);
    if (text.trim() === "") throw new AIError("bad-response", "The model returned an empty answer");
    yield { type: "done", text };
  }

  /**
   * "More variations" in one request. JSON mode is used where the provider supports it; a model that rejects
   * `response_format` (400) is retried once without it. The answer is always validated locally.
   */
  async generateAlternatives(
    request: GenerateRequest,
    count: number,
    signal: AbortSignal,
  ): Promise<Alternative[]> {
    const { client, model, jsonMode = false } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    let raw: string;
    try {
      raw = await collectText(client, buildAlternativesChatBody(request, model, count, jsonMode), signal);
    } catch (error) {
      if (!jsonMode || signal.aborted || !isBadRequest(error)) throw error;
      raw = await collectText(client, buildAlternativesChatBody(request, model, count, false), signal);
    }
    if (signal.aborted) throw new GenerationCancelledError();
    return parseAlternatives(raw, request.text, count);
  }
}

async function collectText(
  client: ChatClient,
  body: ChatCompletionCreateParamsStreaming,
  signal: AbortSignal,
): Promise<string> {
  const stream = await client.chat.completions.create(body, { signal });
  let raw = "";
  for await (const chunk of stream) {
    if (signal.aborted) throw new GenerationCancelledError();
    raw += textDelta(chunk);
  }
  if (raw.trim() === "") throw new AIError("bad-response", "The model returned no alternatives");
  return raw;
}
