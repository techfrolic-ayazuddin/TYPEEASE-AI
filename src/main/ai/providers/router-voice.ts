import type { ChatCompletionCreateParamsNonStreaming } from "openai/resources/chat/completions";
import { z } from "zod";
import { AIError } from "../errors";
import { extractPlainText } from "../prompts";

export type CompleteVoice = (body: ChatCompletionCreateParamsNonStreaming & { reasoning?: { effort: "low" } }, signal: AbortSignal) =>
  Promise<{ data: unknown; status: number }>;

const envelope = z.object({
  error: z.unknown().nullish(),
  choices: z.array(z.object({
    error: z.unknown().nullish(),
    finish_reason: z.string().nullish(),
    message: z.object({
      content: z.unknown(),
      refusal: z.unknown().nullish(),
      tool_calls: z.array(z.unknown()).nullish(),
      function_call: z.unknown().nullish(),
    }).nullish(),
  })).length(1),
});

/** Never concatenate reasoning, tool output, alternate choices or partial answers into dictation. */
export function routerVoiceText(data: unknown, status: number, source: string): string {
  function reject(code: string): never {
    throw new AIError("bad-response", "Incomplete voice response", { code, status });
  }
  const result = envelope.safeParse(data);
  if (!result.success) return reject("voice-envelope");
  const [choice] = result.data.choices;
  if (result.data.error != null || choice.error != null || choice.finish_reason === "error")
    return reject("voice-upstream");
  if (choice.finish_reason === "length") return reject("voice-length");
  const message = choice.message;
  if (choice.finish_reason === "content_filter" || message?.refusal) return reject("voice-refusal");
  if (choice.finish_reason !== "stop" || message?.tool_calls?.length || message?.function_call)
    return reject("voice-incomplete");
  const raw = message?.content;
  if (raw == null || (typeof raw === "string" && !raw.trim())) return reject("voice-empty");
  if (typeof raw !== "string") return reject("voice-envelope");
  const text = extractPlainText(raw, source).trim();
  if (!text || /^(?:[[{]|\x60{3}|<think>|<reasoning>)/i.test(text) ||
      /(?:^|\n)\s*(?:(?:english |hindi )?translation|explanation|translator['’]s note|here(?:'s| is) (?:the|your) translation)\s*:/i.test(text))
    return reject("voice-envelope");
  return text;
}
