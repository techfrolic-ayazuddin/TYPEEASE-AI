/**
 * TypeEase AI - Google Gemini native adapter (NOT the OpenAI shim). Uses the Gemini generateContent API:
 *   POST {base}/models/{model}:streamGenerateContent?alt=sse   with header x-goog-api-key.
 * Streams plain text; the language badge comes from on-device detection and the script guard validates.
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

export class GeminiProvider implements AIProvider {
  readonly id = "google";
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
    const url = `${baseURL}/models/${encodeURIComponent(modelId)}:streamGenerateContent?alt=sse`;
    const body = {
      systemInstruction: { parts: [{ text: system }] },
      contents: [{ role: "user", parts: [{ text: user }] }],
      generationConfig: { maxOutputTokens: maxOutputTokens(request.text, maxOutputTokensCap, translating) },
    };

    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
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
      if (!event.data || event.data === "[DONE]") continue;
      let parsed: GeminiChunk;
      try {
        parsed = JSON.parse(event.data) as GeminiChunk;
      } catch {
        continue;
      }
      if (parsed.error)
        throw aiErrorFromStatus(parsed.error.code ?? 500, parsed.error.message ?? "", this.online());
      const text = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
      if (text) {
        const delta = streamer.push(text);
        if (delta) yield { type: "delta", text: delta };
      }
    }

    if (signal.aborted) throw new GenerationCancelledError();
    if (!streamer.hasContent) throw new AIError("bad-response", "Gemini returned an empty answer");
    yield { type: "done", text: streamer.final };
  }
}

interface GeminiChunk {
  candidates?: Array<{ content?: { parts?: Array<{ text?: string }> }; finishReason?: string }>;
  error?: { code?: number; message?: string; status?: string };
}

async function safeText(response: Response): Promise<string> {
  try {
    return (await response.text()).slice(0, 2000);
  } catch {
    return "";
  }
}
