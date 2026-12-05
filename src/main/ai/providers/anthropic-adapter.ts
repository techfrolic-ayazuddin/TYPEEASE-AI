/**
 * TypeEase AI - Anthropic Claude native adapter (NOT an OpenAI shim). Uses the Messages API:
 *   POST {base}/messages   with headers x-api-key and anthropic-version, stream:true (SSE).
 * Streams plain text from content_block_delta events; language badge from on-device detection, script guard
 * validates. Claude does not use OpenAI request/response shapes.
 */
import { maxOutputTokens } from "../config/models";
import { aiErrorFromStatus, AIError } from "../errors";
import { buildMessages, extractPlainText } from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type GenerateEvent,
  type GenerateRequest,
} from "../types";
import { readSSE } from "./sse";
import { TextStreamer, type FetchConnection } from "./fetch-adapter";

const ANTHROPIC_VERSION = "2023-06-01";

export class AnthropicProvider implements AIProvider {
  readonly id = "anthropic";
  readonly supportsVariations = false;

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
