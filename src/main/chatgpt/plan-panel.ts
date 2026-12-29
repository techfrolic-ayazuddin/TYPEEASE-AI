import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { PlanCommand, PlanEvent, PlanView } from "../../shared/chatgpt";
import { AIError } from "../ai/errors";
import { ChatGptWriting } from "./writing";

const command = z.discriminatedUnion("type", [
  z.strictObject({
    type: z.enum(["state", "cancel", "usage", "resume", "discover", "acknowledge", "start-writing"]),
  }),
  z.strictObject({
    type: z.literal("configure"),
    model: z.string().max(160),
    version: z.number().int().nonnegative(),
    writing: z.boolean(),
    formatting: z.boolean(),
  }),
  z.strictObject({
    type: z.literal("simulate"),
    sample: z.string().trim().min(1).max(4000),
    mode: z.enum(["improve", "grammar", "shorten", "rewrite", "professional", "friendly"]),
    scenario: z.enum(["success", "limit", "busy", "incomplete"]),
  }),
]);

// Local echo exercises the real adapter and parser. No reference to the signed-in account or network.
async function simulate(
  data: Extract<PlanCommand, { type: "simulate" }>,
  signal: AbortSignal,
  send: (event: PlanEvent) => void,
) {
  const local = new ChatGptWriting(
    { onBoundary: () => {}, accessToken: async () => "fixture", reportUsage: () => {} },
    async (_url, init) => {
      if (init.method === "GET")
        return Response.json({ models: [{ slug: "fixture", display_name: "Echo", visibility: "list" }] });
      const parts = Array.from(data.sample).join("").split(/(\s+)/u).filter(Boolean);
      const events: unknown[] = parts.map((delta, sequence_number) => ({
        type: "response.output_text.delta",
        sequence_number,
        delta,
      }));
      events.push(
        data.scenario === "success"
          ? { type: "response.completed", response: { status: "completed" } }
          : data.scenario === "incomplete"
            ? { type: "response.incomplete" }
            : {
                type: "response.failed",
                response: {
                  error: {
                    code:
                      data.scenario === "limit"
                        ? "subscription_sharing_usage_limit_exceeded"
                        : "subscription_sharing_usage_unavailable",
                  },
                },
              },
      );
      const body = events.map((event) => "data: " + JSON.stringify(event) + "\n\n").join("");
      return new Response(body, { headers: { "Content-Type": "text/event-stream" } });
    },
  );
  await local.discover();
  local.configure("fixture", true, false, local.state.version);
  for await (const e of local.generate(
    {
      text: data.sample,
      mode: data.mode,
      inputLanguage: "unknown",
      inputScript: "latin",
      variation: null,
      outputLanguage: "same",
      languageConfident: false,
    },
    signal,
  )) {
    if (e.type === "delta") {
      await delay(Math.min(110, 3000 / data.sample.length), undefined, { signal });
      if (!signal.aborted) send({ type: "delta", text: e.text });
    }
  }
}

export class PlanPanel {
  private simulation?: AbortController;
  private listener?: (event: PlanEvent) => void;
  constructor(private plan: ChatGptWriting) {}
  subscribe(listener: (event: PlanEvent) => void) {
    this.listener = listener;
  }
  update(clear: boolean) {
    if (clear) {
      this.simulation?.abort();
      this.listener?.({ type: "reset" });
    }
    this.listener?.({ type: "state", state: this.plan.state });
  }
  async run(payload: unknown, inFront: boolean, usage: () => Promise<void>): Promise<PlanView> {
    const parsed = command.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid plan action.");
    const data = parsed.data;
    if (!inFront && data.type !== "state" && data.type !== "cancel")
      throw new Error("Open TypeEase AI first.");
    try {
      switch (data.type) {
        case "acknowledge":
          this.plan.acknowledge();
          break;
        case "configure":
          this.plan.configure(data.model, data.writing, data.formatting, data.version);
          break;
        case "start-writing":
          this.plan.acknowledge();
          await this.plan.discover();
          break;
        case "discover":
          await this.plan.discover();
          break;
        case "usage":
          await usage();
          break;
        case "resume":
          this.plan.resume();
          break;
        case "cancel":
          this.simulation?.abort();
          break;
        case "simulate": {
          if (this.simulation) return { ...this.plan.state, problem: "plan-pending" };
          const run = new AbortController();
          this.simulation = run;
          try {
            await simulate(data, run.signal, (event) => this.listener?.(event));
          } finally {
            this.simulation = undefined;
          }
          return { ...this.plan.state, problem: undefined };
        }
      }
      return this.plan.state;
    } catch (error) {
      return { ...this.plan.state, problem: error instanceof AIError ? error.kind : "cancelled" };
    }
  }
}
