/**
 * TypeEase AI - Google Gemini native adapter (NOT the OpenAI shim). Uses the Gemini generateContent API:
 *   POST {base}/models/{model}:streamGenerateContent?alt=sse   with header x-goog-api-key.
 * Streams plain text; the language badge comes from on-device detection and the script guard validates.
 */
import { LANGUAGE_SCRIPT } from "../../../shared/ai/types";
import { alternativesOutputTokens, maxOutputTokens } from "../config/models";
import { aiErrorFromStatus, AIError } from "../errors";
import { buildAlternativesPrompt, buildMessages, extractPlainText, parseAlternatives } from "../prompts";
import {
  GenerationCancelledError,
  type AIProvider,
  type Alternative,
  type GenerateEvent,
  type GenerateRequest,
} from "../types";
import { readSSE } from "./sse";
import { TextStreamer, type FetchConnection } from "./fetch-adapter";

/** The alternatives shape in Gemini's native schema dialect (OpenAPI subset, upper-case types). */
export const GEMINI_ALTERNATIVES_SCHEMA = {
  type: "OBJECT",
  properties: {
    variations: {
      type: "ARRAY",
      items: { type: "OBJECT", properties: { text: { type: "STRING" } }, required: ["text"] },
    },
  },
  required: ["variations"],
} as const;

export class GeminiProvider implements AIProvider {
  readonly id = "google";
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

  /** "More variations" with Gemini's native structured output (JSON MIME type + response schema). */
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
      systemInstruction: { parts: [{ text: prompt.system }] },
      contents: [{ role: "user", parts: [{ text: prompt.user }] }],
      generationConfig: {
        maxOutputTokens: alternativesOutputTokens(request.text, maxOutputTokensCap, count, nonLatinTarget),
        responseMimeType: "application/json",
        responseSchema: GEMINI_ALTERNATIVES_SCHEMA,
      },
    };
    let response: Response;
    try {
      response = await fetchFn(`${baseURL}/models/${encodeURIComponent(modelId)}:generateContent`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
        body: JSON.stringify(body),
        signal,
      });
    } catch (error) {
      if (signal.aborted) throw new GenerationCancelledError();
      throw aiErrorFromStatus(0, String(error), this.online());
    }
    if (!response.ok) throw aiErrorFromStatus(response.status, await safeText(response), this.online());
    let parsed: GeminiChunk;
    try {
      parsed = (await response.json()) as GeminiChunk;
    } catch {
      if (signal.aborted) throw new GenerationCancelledError();
      throw new AIError("bad-response", "Gemini returned a malformed response");
    }
    if (signal.aborted) throw new GenerationCancelledError();
    if (parsed.error)
      throw aiErrorFromStatus(parsed.error.code ?? 500, parsed.error.message ?? "", this.online());
    const text = parsed.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text.trim()) throw new AIError("bad-response", "Gemini returned no alternatives");
    return parseAlternatives(text, request.text, count);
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
