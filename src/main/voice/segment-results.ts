import { z } from "zod";
import { queueLimit } from "../../shared/capture-policy";
import { VoiceSettingsSchema, type VoiceSettings } from "../../shared/voice";
import { failures, knownModel } from "./speech-policy";

const identity = {
  version: z.literal(1),
  session: z.string().uuid(),
  id: z.string().max(40),
  sequence: z.number().int().nonnegative().lt(queueLimit),
  provider: VoiceSettingsSchema.shape.provider,
  model: z.string().max(120),
  language: VoiceSettingsSchema.shape.language.removeDefault(),
  requestMs: z.number().int().nonnegative(),
};
export const outcome = z
  .discriminatedUnion("status", [
    z
      .object({
        ...identity,
        status: z.literal("complete"),
        text: z.string().trim().min(1).max(12000),
        dispatch: z.literal("confirmed"),
        retry: z.literal("never"),
      })
      .strict(),
    z
      .object({
        ...identity,
        status: z.literal("failed"),
        failure: z.enum(failures),
        dispatch: z.enum(["unsent", "rejected", "uncertain"]),
        retry: z.enum(["review-billing", "after-correction", "never"]),
        retryAfterSeconds: z.number().int().nonnegative().optional(),
      })
      .strict(),
  ])
  .refine(
    (r) =>
      knownModel(r.provider, r.model) &&
      r.id === r.session + "/" + r.sequence &&
      (r.status === "complete" ||
        (r.failure === "cancelled"
          ? r.retry === "never"
          : r.retry === (r.dispatch === "uncertain" ? "review-billing" : "after-correction"))),
  );
export type Outcome = z.infer<typeof outcome>;

export function assemble(
  session: string,
  settings: VoiceSettings,
  total: number,
  input: readonly unknown[],
  ranges?: readonly string[],
) {
  if (!Number.isInteger(total) || total < 1 || total > queueLimit || input.length > total)
    throw new Error("Invalid segment count");
  const ordered = Array.from<Outcome | undefined>({ length: total });
  for (const item of input) {
    const r = outcome.parse(item);
    if (
      r.session !== session ||
      r.provider !== settings.provider ||
      r.model !== settings.model ||
      r.language !== settings.language ||
      r.sequence >= total ||
      ordered[r.sequence]
    )
      throw new Error("Stale or duplicate result");
    ordered[r.sequence] = r;
  }
  let original = "";
  let marked = "";
  const missing: number[] = [];
  for (const [i, r] of ordered.entries()) {
    if (r?.status !== "complete") {
      missing.push(i);
      if (ranges) marked += (marked ? "\n\n" : "") + "[Missing audio transcript — " + ranges[i] + "]";
      continue;
    }
    const gap = i > 0 && ordered[i - 1]?.status !== "complete";
    const join = !original
      ? ""
      : gap
        ? "\n\n"
        : /^[.,!?;:।…)\]}]/u.test(r.text) || /[([{]$/u.test(original)
          ? ""
          : " ";
    marked += (i > 0 && ordered[i - 1]?.status !== "complete" ? "\n\n" : join) + r.text;
    original += join + r.text;
  }
  return {
    ordered,
    marked,
    original,
    missing,
    boundariesUnverified: total > 1,
    status: !missing.length ? "complete" : original ? "partial" : "failed",
  } as const;
}
