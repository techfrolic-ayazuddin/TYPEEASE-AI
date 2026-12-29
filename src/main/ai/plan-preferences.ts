import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { AIError } from "./errors";
import type { AIProvider } from "./types";

const schema = z.strictObject({
  writing: z.boolean(),
  formatting: z.boolean(),
  acknowledged: z.boolean(),
  selection: z
    .strictObject({
      account: z.string().regex(/^[a-f0-9]{64}$/),
      slug: z.string().regex(/^[a-zA-Z0-9._:/-]{1,160}$/),
    })
    .optional(),
});
export type Preferences = z.infer<typeof schema>;

// Separate from the API configuration. Read even when the integration is disabled so an
// unavailable development feature cannot quietly redirect work to a billed key.
export class PlanPreferences {
  private readonly path: string;
  value: Preferences;
  constructor(profile: string) {
    this.path = join(profile, "development-plan-routes.json");
    try {
      this.value = schema.parse(JSON.parse(readFileSync(this.path, "utf8")));
    } catch (error) {
      const blocked = (error as NodeJS.ErrnoException).code !== "ENOENT";
      this.value = { writing: blocked, formatting: blocked, acknowledged: false };
    }
  }
  save(change: Partial<Preferences>) {
    const next = schema.parse({ ...this.value, ...change });
    writeFileSync(this.path + ".tmp", JSON.stringify(next), { mode: 0o600, flush: true });
    renameSync(this.path + ".tmp", this.path);
    this.value = next;
  }
}

export const unavailablePlan: AIProvider = {
  id: "chatgpt",
  singlePass: true,
  routeIdentity: "plan-off",
  supportsVariations: false,
  generate() {
    throw new AIError("plan-login", "Plan unavailable");
  },
};

// This route can only turn OFF an existing choice, never authorize an account.
export function disabledRoutes(prefs: PlanPreferences, close: () => void) {
  let version = 0;
  return (payload: unknown, inFront: boolean) => {
    const action = z
      .union([
        z.strictObject({ type: z.literal("state") }),
        z.strictObject({
          type: z.literal("configure"),
          model: z.literal(""),
          version: z.number(),
          writing: z.boolean(),
          formatting: z.boolean(),
        }),
      ])
      .parse(payload);
    if (action.type === "configure") {
      if (
        !inFront ||
        action.version !== version ||
        (action.writing && !prefs.value.writing) ||
        (action.formatting && !prefs.value.formatting)
      )
        throw new Error("Check the current choice.");
      prefs.save({ writing: action.writing, formatting: action.formatting });
      version++;
      close();
    }
    const { writing, formatting } = prefs.value;
    return { version, writing, formatting, model: "", models: [], disabled: true };
  };
}
