/**
 * TypeEase AI - Anthropic Claude native adapter (NOT an OpenAI shim). Uses the Messages API:
 *   POST {base}/messages   with headers x-api-key and anthropic-version, stream:true (SSE).
 * Streams plain text from content_block_delta events; language badge from on-device detection, script guard
 * validates. Claude does not use OpenAI request/response shapes.
 */
import { LANGUAGE_SCRIPT } from "../../../shared/ai/types";
import { alternativesOutputTokens, maxOutputTokens } from "../config/models";
import { aiErrorFromStatus, AIError } from "../errors";
import {
  ALTERNATIVES_SCHEMA,
  buildAlternativesPrompt,
  buildMessages,
  extractPlainText,
  parseAlternatives,
} from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type Alternative,
  type GenerateEvent,
  type GenerateRequest,
} from "../types";
import { readSSE } from "./sse";
import { TextStreamer, type FetchConnection } from "./fetch-adapter";

const ANTHROPIC_VERSION = "2023-06-01";

export class AnthropicProvider implements AIProvider {
  readonly id = "anthropic";
  readonly supportsVariations = true;

  constructor(
    private readonly connect: () => Promise<FetchConnection>,
    private readonly online: () => boolean = () => true,
  ) {}

  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncIterable<GenerateEvent> {
    const { fetchFn, baseURL, apiKey, modelId, maxOutputTokensCap } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    yield { type: "start", note: null };

    const { messages, translating } = buildMessages(request);
    const system = messages.find((m) => m.role === "system")?.content ?? "";
    const user = messages.find((m) => m.role === "user")?.content ?? request.text;
    const body = {
      model: modelId,
      max_tokens: maxOutputTokens(request.text, maxOutputTokensCap, translating),
      system,
      messages: [{ role: "user", content: user }],
      stream: true,
    };

    let response: Response;
    try {
      response = await fetchFn(`${baseURL}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw new GenerationCancelledError();
      throw aiErrorFromStatus(0, String(error), this.online());
    }
    if (!response.ok || !response.body) {
      throw aiErrorFromStatus(response.status, await safeText(response), this.online());
    }

    const streamer = new TextStreamer(request.text, extractPlainText);
    for await (const event of readSSE(response.body)) {
      if (signal.aborted) throw new GenerationCancelledError();
      if (!event.data) continue;
      let parsed: AnthropicEvent;
      try {
        parsed = JSON.parse(event.data) as AnthropicEvent;
      } catch {
        continue;
      }
      if (parsed.type === "error") {
        throw aiErrorFromStatus(
          statusForAnthropicError(parsed.error?.type),
          parsed.error?.message ?? "",
          this.online(),
        );
      }
      if (parsed.type === "content_block_delta" && parsed.delta?.type === "text_delta" && parsed.delta.text) {
        const delta = streamer.push(parsed.delta.text);
        if (delta) yield { type: "delta", text: delta };
      }
      // message_stop ends the stream naturally.
    }

    if (signal.aborted) throw new GenerationCancelledError();
    if (!streamer.hasContent) throw new AIError("bad-response", "Claude returned an empty answer");
    yield { type: "done", text: streamer.final };
  }

  /**
   * "More variations" with Claude's native structure: a forced tool call whose input schema is the
   * alternatives shape, so the answer arrives as a parsed `tool_use.input` object (validated locally).
   */
  async generateAlternatives(
    request: GenerateRequest,
    count: number,
    signal: AbortSignal,
  ): Promise<Alternative[]> {
    const { fetchFn, baseURL, apiKey, modelId, maxOutputTokensCap } = await this.connect();
    if (signal.aborted) throw new GenerationCancelledError();
    const prompt = buildAlternativesPrompt(request, count);
    const nonLatinTarget = prompt.translating && LANGUAGE_SCRIPT[prompt.target] !== "latin";
    const body = {
      model: modelId,
      max_tokens: alternativesOutputTokens(request.text, maxOutputTokensCap, count, nonLatinTarget),
      system: prompt.system,
      messages: [{ role: "user", content: prompt.user }],
      tools: [
        {
          name: ALTERNATIVES_TOOL,
          description: `Return exactly ${count} alternative versions of the transformed text.`,
          input_schema: ALTERNATIVES_SCHEMA,
        },
      ],
      tool_choice: { type: "tool", name: ALTERNATIVES_TOOL },
    };
    let response: Response;
    try {
      response = await fetchFn(`${baseURL}/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": ANTHROPIC_VERSION,
        },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw new GenerationCancelledError();
      throw aiErrorFromStatus(0, String(error), this.online());
    }
    if (!response.ok) {
      const text = await safeText(response);
      let type: string | undefined;
      try {
        type = (JSON.parse(text) as { error?: { type?: string } }).error?.type;
      } catch {
        type = undefined;
      }
      throw aiErrorFromStatus(type ? statusForAnthropicError(type) : response.status, text, this.online());
    }
    let message: AnthropicMessage;
    try {
      message = (await response.json()) as AnthropicMessage;
    } catch {
      if (signal.aborted) throw new GenerationCancelledError();
      throw new AIError("bad-response", "Claude returned a malformed response");
    }
    if (signal.aborted) throw new GenerationCancelledError();
    const call = message.content?.find(
      (block) => block.type === "tool_use" && block.name === ALTERNATIVES_TOOL,
    );
    if (call?.input !== undefined) return parseAlternatives(call.input, request.text, count);
    // Some deployments answer in a text block instead: still accept a valid JSON object there.
    const text = message.content?.find((block) => block.type === "text")?.text ?? "";
    if (!text.trim()) throw new AIError("bad-response", "Claude returned no alternatives");
    return parseAlternatives(text, request.text, count);
  }
}

const ALTERNATIVES_TOOL = "submit_alternatives";

interface AnthropicMessage {
  content?: Array<{ type: string; name?: string; input?: unknown; text?: string }>;
}

interface AnthropicEvent {
  type: string;
  delta?: { type?: string; text?: string };
  error?: { type?: string; message?: string };
}

function statusForAnthropicError(type: string | undefined): number {
  switch (type) {
    case "authentication_error":
      return 401;
    case "permission_error":
      return 403;
    case "rate_limit_error":
      return 429;
    case "invalid_request_error":
      return 400;
    case "not_found_error":
      return 404;
    case "overloaded_error":
    case "api_error":
      return 503;
    default:
      return 500;
  }
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 2000);
  } catch {
    return "";
  }
}
