/**
 * TypeEase AI - OpenAIProvider: the Responses API with streaming and Structured Outputs.
 *
 * - `store: false`, strict JSON schema {detectedLanguage, script, text}, reasoning effort from the model
 *   config, dynamic max_output_tokens, AbortSignal cancellation (the AI service adds the 20 s timeout).
 * - The streamed JSON is parsed incrementally with partial-json. Only the `text` field is streamed to the
 *   popup; raw or partial JSON is never shown. The final answer is validated with Zod.
 * - Provider-specific code stays here; the popup only sees GenerateEvents.
 */
import { Allow, parse as parsePartialJson } from "partial-json";
import type {
  ResponseCreateParamsStreaming,
  ResponseStreamEvent,
} from "openai/resources/responses/responses";
import { LANGUAGE_SCRIPT, LanguageSchema, ScriptSchema } from "../../../shared/ai/types";
import { AIError } from "../errors";
import { alternativesOutputTokens, maxOutputTokens, type ModelConfig } from "../config/models";
import {
  ALTERNATIVES_SCHEMA,
  buildAlternativesPrompt,
  buildPrompt,
  ModelAnswerSchema,
  parseAlternatives,
  RESPONSE_SCHEMA,
  stripCommentary,
} from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type Alternative,
  type GenerateEvent,
  type GenerateRequest,
} from "../types";

/** The part of the OpenAI client this provider uses (lets tests inject a fake stream). */
export interface ResponsesClient {
  responses: {
    create(
      body: ResponseCreateParamsStreaming,
      options?: { signal?: AbortSignal },
    ): PromiseLike<AsyncIterable<ResponseStreamEvent>>;
  };
}

export interface OpenAIConnection {
  client: ResponsesClient;
  model: ModelConfig;
}

export const RESPONSE_FORMAT_NAME = "typeease_rewrite";
export const ALTERNATIVES_FORMAT_NAME = "typeease_alternatives";

/** Responses API body for "More variations": Structured Outputs with the alternatives schema (exported for tests). */
export function buildAlternativesBody(
  request: GenerateRequest,
  model: ModelConfig,
  count: number,
): ResponseCreateParamsStreaming {
  const prompt = buildAlternativesPrompt(request, count);
  const nonLatinTarget = prompt.translating && LANGUAGE_SCRIPT[prompt.target] !== "latin";
  return {
    model: model.id,
    instructions: prompt.system,
    input: [{ role: "user", content: prompt.user }],
    stream: true,
    store: false,
    max_output_tokens: alternativesOutputTokens(
      request.text,
      model.maxOutputTokensCap,
      count,
      nonLatinTarget,
    ),
    ...(model.reasoningEffort ? { reasoning: { effort: model.reasoningEffort } } : {}),
    text: {
      format: {
        type: "json_schema",
        name: ALTERNATIVES_FORMAT_NAME,
        strict: true,
        schema: ALTERNATIVES_SCHEMA as unknown as Record<string, unknown>,
      },
    },
  };
}

/** Build the Responses API request body (exported for tests). */
export function buildRequestBody(
  request: GenerateRequest,
  model: ModelConfig,
): ResponseCreateParamsStreaming {
  const prompt = buildPrompt(request);
  const nonLatinTarget = prompt.translating && LANGUAGE_SCRIPT[prompt.target] !== "latin";
  return {
    model: model.id,
    instructions: prompt.instructions,
    input: [{ role: "user", content: prompt.input }],
    stream: true,
    store: false,
    max_output_tokens: maxOutputTokens(request.text, model.maxOutputTokensCap, nonLatinTarget),
    ...(model.reasoningEffort ? { reasoning: { effort: model.reasoningEffort } } : {}),
    text: {
      format: {
        type: "json_schema",
        name: RESPONSE_FORMAT_NAME,
        strict: true,
        schema: RESPONSE_SCHEMA as unknown as Record<string, unknown>,
      },
    },
  };
}

interface PartialAnswer {
  detectedLanguage?: unknown;
  script?: unknown;
  text?: unknown;
}

function parsePartial(buffer: string): PartialAnswer | null {
  try {
    const value: unknown = parsePartialJson(buffer, Allow.ALL);
    return value && typeof value === "object" && !Array.isArray(value) ? (value as PartialAnswer) : null;
  } catch {
    return null; // Incomplete or malformed so far: wait for more.
  }
}

function errorFromStreamCode(code: string | null | undefined, message: string): AIError {
  if (code === "insufficient_quota") return new AIError("quota", message, { code });
  if (code === "rate_limit_exceeded") return new AIError("rate-limit", message, { code });
  if (code === "invalid_api_key") return new AIError("auth", message, { code });
  return new AIError("server", message, { code: code ?? null });
}

export class OpenAIProvider implements AIProvider {
  readonly id = "openai";
  readonly supportsVariations = true; // Stage 8: variations are part of the prompt (prompts/variations.ts).

  /** `connect` throws AIError("not-configured") when no API key is saved. */
  constructor(private readonly connect: () => Promise<OpenAIConnection>) {}

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const { client, model } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    yield { type: "start", note: null };

    const stream = await client.responses.create(buildRequestBody(request, model), { signal });
    let buffer = "";
    let refusal = "";
    let emitted = "";
    let languageSent = false;
    let usage: { inputTokens: number; outputTokens: number } | null = null;
    let completed = false;

    for await (const event of stream) {
      if (signal.aborted) throw new GenerationCancelledError();
      switch (event.type) {
        case "response.output_text.delta": {
          buffer += event.delta;
          const partial = parsePartial(buffer);
          if (!partial) break;
          // Properties arrive in schema order: once "text" exists, language and script are complete.
          if (!languageSent && partial.text !== undefined) {
            languageSent = true;
            const language = LanguageSchema.safeParse(partial.detectedLanguage);
            const script = ScriptSchema.safeParse(partial.script);
            if (language.success && language.data !== "unknown" && script.success) {
              yield { type: "language", language: language.data, script: script.data };
            }
          }
          if (
            typeof partial.text === "string" &&
            partial.text.length > emitted.length &&
            partial.text.startsWith(emitted)
          ) {
            yield { type: "delta", text: partial.text.slice(emitted.length) };
            emitted = partial.text;
          }
          break;
        }
        case "response.refusal.delta":
          refusal += event.delta;
          break;
        case "response.completed": {
          completed = true;
          const u = event.response.usage;
          usage = u ? { inputTokens: u.input_tokens, outputTokens: u.output_tokens } : null;
          break;
        }
        case "response.incomplete": {
          const reason = event.response.incomplete_details?.reason ?? "unknown";
          throw new AIError("bad-response", `Response incomplete (${reason})`, { code: reason });
        }
        case "response.failed": {
          const failure = event.response.error;
          throw errorFromStreamCode(failure?.code ?? null, failure?.message ?? "Response failed");
        }
        case "error":
          throw errorFromStreamCode(event.code, event.message || "Stream error");
        default:
          break;
      }
    }

    if (signal.aborted) throw new GenerationCancelledError();
    if (!completed && buffer === "") throw new AIError("server", "Stream ended without a response");
    if (refusal && buffer === "") throw new AIError("bad-response", "The model declined the request");

    let parsed: unknown;
    try {
      parsed = JSON.parse(buffer);
    } catch {
      throw new AIError("bad-response", "Malformed JSON from the model");
    }
    const answer = ModelAnswerSchema.safeParse(parsed);
    if (!answer.success) throw new AIError("bad-response", "Answer did not match the schema");

    const language = answer.data.detectedLanguage;
    yield {
      type: "done",
      text: stripCommentary(answer.data.text, request.text),
      language: language === "other" || language === "unknown" ? undefined : language,
      script: answer.data.script,
      usage,
    };
  }

  /** "More variations": Structured Outputs guarantee the JSON shape; the answer is still validated locally. */
  async generateAlternatives(
    request: GenerateRequest,
    count: number,
    signal: AbortSignal,
  ): Promise<Alternative[]> {
    const { client, model } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    const stream = await client.responses.create(buildAlternativesBody(request, model, count), { signal });
    let buffer = "";
    for await (const event of stream) {
      if (signal.aborted) throw new GenerationCancelledError();
      switch (event.type) {
        case "response.output_text.delta":
          buffer += event.delta;
          break;
        case "response.incomplete": {
          const reason = event.response.incomplete_details?.reason ?? "unknown";
          throw new AIError("bad-response", `Response incomplete (${reason})`, { code: reason });
        }
        case "response.failed": {
          const failure = event.response.error;
          throw errorFromStreamCode(failure?.code ?? null, failure?.message ?? "Response failed");
        }
        case "error":
          throw errorFromStreamCode(event.code, event.message || "Stream error");
        default:
          break;
      }
    }
    if (signal.aborted) throw new GenerationCancelledError();
    if (buffer === "") throw new AIError("bad-response", "The model returned no alternatives");
    return parseAlternatives(buffer, request.text, count);
  }
}
