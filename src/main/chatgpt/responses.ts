import { z } from "zod";
import { AIError } from "../ai/errors";
import { readSSE } from "../ai/providers/sse";
import type { AIErrorKind } from "../../shared/ai/errors";

export function failure(kind: AIErrorKind): AIError {
  return new AIError(kind, kind);
}

// Never propagate provider messages, response bodies, headers or request content into diagnostics.
const ErrorInfo = z.object({
  code: z.string().optional(),
  error: z.object({ code: z.string().optional() }).optional(),
});
export function providerError(status: number, data: unknown): AIError {
  const parsed = ErrorInfo.safeParse(data).data;
  const code = parsed?.error?.code ?? parsed?.code;
  switch (code) {
    case "subscription_sharing_user_not_eligible":
      return failure("plan-account");
    case "subscription_sharing_usage_limit_exceeded":
      return failure("plan-limit");
    case "subscription_sharing_user_unavailable":
    case "subscription_sharing_usage_unavailable":
      return failure("plan-busy");
    case "subscription_sharing_invalid_user":
    case "invalid_token":
      return failure("plan-login");
    case "model_not_found":
    case "model_not_available":
      return failure("plan-model");
    case "subscription_sharing_unsupported_capability":
    case "subscription_sharing_route_not_supported":
      return failure("plan-failed");
  }
  if (status === 401) return failure("plan-login");
  if (status === 403) return failure("plan-permission");
  if (status === 404) return failure("plan-model");
  if (status >= 500 || status === 429) return failure("plan-busy");
  return failure("plan-failed");
}

const Event = z.object({
  type: z.string().min(1),
  sequence_number: z.number().int().nonnegative().optional(),
  delta: z.unknown().optional(),
  response: z
    .object({
      id: z.string().optional(),
      status: z.string().optional(),
      error: z.unknown().optional(),
      output: z
        .array(
          z.object({
            type: z.string(),
            content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
          }),
        )
        .optional(),
    })
    .optional(),
});

// A delta is preview-only. Only the return value of this iterator may become a result.
export async function* answer(
  body: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  { requireEnvelope = false } = {},
): AsyncGenerator<string, string> {
  const seen = new Map<number, string>();
  let raw = "",
    id: string | undefined,
    last = -1;
  for await (const frame of readSSE(body, 2_000_000, signal)) {
    signal.throwIfAborted();
    let value: unknown;
    try {
      value = JSON.parse(frame.data);
    } catch {
      throw failure("bad-response");
    }
    const parsed = Event.safeParse(value);
    if (!parsed.success) throw failure("bad-response");
    const { type, sequence_number: n, response, delta } = parsed.data;
    if (frame.event && frame.event !== type) throw failure("bad-response");
    // Electron can expose a valid Responses stream without Content-Type. In that
    // case require an identified opening event before any preview and a matching final message.
    if (
      requireEnvelope &&
      !id &&
      type !== "error" &&
      type !== "response.error" &&
      type !== "response.failed"
    ) {
      if (type !== "response.created" || !response?.id) throw failure("bad-response");
    }
    if (response?.id) {
      if (id && id !== response.id) throw failure("bad-response");
      id = response.id;
    }
    if (n !== undefined) {
      if (seen.get(n) === frame.data) continue;
      if (n <= last) throw failure("bad-response");
      last = n;
      seen.set(n, frame.data);
    }
    if (type === "response.failed") throw providerError(0, response ?? value);
    if (type === "error" || type === "response.error") throw providerError(0, value);
    if (type === "response.incomplete") throw failure("plan-incomplete");
    if (type === "response.cancelled" || type.startsWith("response.refusal.")) throw failure("plan-failed");
    if (type === "response.output_text.delta") {
      if (typeof delta !== "string" || raw.length + delta.length > 120000) throw failure("bad-response");
      raw += delta;
      if (delta) yield delta;
    }
    if (type === "response.completed") {
      if (!response || response.status !== "completed" || response.error) throw failure("bad-response");
      if (requireEnvelope && (!response.id || !response.output)) throw failure("bad-response");
      if (response.output) {
        const parts = response.output
          .filter((item) => item.type === "message")
          .flatMap((item) => item.content ?? []);
        if (parts.some((p) => p.type !== "output_text" || typeof p.text !== "string"))
          throw failure("bad-response");
        const final = parts.map((p) => p.text).join("");
        if (raw && raw !== final) throw failure("bad-response");
        raw = final;
      }
      if (!raw.trim() || raw.length > 120000) throw failure("bad-response");
      return raw;
    }
  }
  throw failure("plan-interrupted");
}
