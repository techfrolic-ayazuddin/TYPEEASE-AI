import { z } from "zod";
const identity = { session: z.string().uuid(), revision: z.number().int().nonnegative() };
export const recoveryAction = z.discriminatedUnion("action", [
  z
    .object({
      ...identity,
      action: z.literal("retry"),
      sequence: z.number().int().min(0).max(14).optional(),
      confirmCharge: z.boolean(),
    })
    .strict(),
  z.object({ ...identity, action: z.literal("format"), confirmCharge: z.literal(true) }).strict(),
  z.object({ ...identity, action: z.literal("abort") }).strict(),
  z.object({ ...identity, action: z.literal("discard") }).strict(),
]);
export type RecoveryAction = z.infer<typeof recoveryAction>;
export interface RecoveryView {
  revision: number;
  gaps: { sequence: number; range: string; eligible: boolean; unknown: boolean }[];
  available: boolean;
  busy: boolean;
  format: boolean;
  translation?: boolean;
  waitSeconds: number;
  /** Nothing has been sent yet: the recording stopped because the editor lost focus. */
  held?: boolean;
  /** When the audio and text in memory are wiped (epoch milliseconds). */
  expiresAt?: number;
}
