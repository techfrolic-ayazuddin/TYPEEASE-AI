import { z } from "zod";
import { PROVIDER_IDS, type AIState } from "../../../../shared/ai/providers";

export const GUIDE_KEY = "typeease-setup-v1";
export const guideSchema = z.object({
  step: z.number().int().min(1).max(8),
  state: z.enum(["open", "paused", "skipped", "finished"]),
  detailed: z.boolean().optional(),
  provider: z.enum(PROVIDER_IDS).optional(),
  sample: z.boolean().optional(),
  practiced: z.boolean().optional(),
  skipped: z.array(z.number().int().min(2).max(7)).max(6),
});
export type GuideProgress = z.infer<typeof guideSchema>;

export function readGuide(storage?: Pick<Storage, "getItem">): GuideProgress | null {
  try {
    const result = guideSchema.safeParse(JSON.parse((storage ?? localStorage).getItem(GUIDE_KEY) ?? "null"));
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function initialGuide(existing: boolean): GuideProgress {
  return { step: 1, state: existing ? "paused" : "open", skipped: [] };
}

export function freshProfile(ai: AIState, prior: boolean, activity: boolean) {
  return !prior && !activity && !ai.statuses.some((s) => s.configured);
}

export function advance(g: GuideProgress, skip = false): GuideProgress {
  const skipped = g.skipped.filter((step) => step !== g.step);
  if (skip && g.step > 1 && g.step < 8) skipped.push(g.step);
  return { ...g, skipped, step: Math.min(8, g.step + 1) };
}

export function taskStatus(g: GuideProgress, step: number, done: boolean) {
  return done ? "Completed" : g.skipped.includes(step) ? "Skipped" : "Incomplete";
}
