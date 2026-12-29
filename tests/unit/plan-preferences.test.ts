import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PlanPreferences, disabledRoutes, unavailablePlan } from "../../src/main/ai/plan-preferences";
import { ChatGptWriting } from "../../src/main/chatgpt/writing";
import { PlanPanel } from "../../src/main/chatgpt/plan-panel";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "typeease-routes-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));
const connected = { available: true, status: "connected", planPermission: true } as const;
const first = "a".repeat(64);
function boot(ref: string | undefined = first) {
  const prefs = new PlanPreferences(dir);
  const transport = vi.fn(async () =>
    Response.json({ models: [{ visibility: "list", slug: "chosen", display_name: "Example" }] }),
  );
  let reset = () => {};
  const plan = new ChatGptWriting(
    {
      accessToken: async () => "local-test-only",
      reportUsage: vi.fn(),
      onBoundary(fn) {
        reset = fn;
      },
    },
    transport,
    undefined,
    30000,
    prefs,
    () => ref,
  );
  return {
    plan,
    prefs,
    transport,
    reset,
    forget: () => {
      ref = undefined;
      reset();
      plan.syncAccount({ ...connected, status: "disconnected", planPermission: false });
    },
  };
}
async function choose(writing = true, formatting = false) {
  const b = boot();
  b.plan.syncAccount(connected);
  await b.plan.discover();
  b.plan.configure("chosen", writing, formatting, b.plan.state.version);
  return b;
}
it.each([
  [true, false],
  [false, true],
  [true, true],
  [false, false],
])(
  "reopens writing %s and formatting %s separately without issuing a request",
  async (writing, formatting) => {
    await choose(writing, formatting);
    const b = boot();
    b.plan.syncAccount(connected);
    expect(b.plan.state).toMatchObject({ model: "chosen", writing, formatting });
    expect(b.transport).not.toHaveBeenCalled();
    expect(readFileSync(join(dir, "development-plan-routes.json"), "utf8")).not.toContain("local-test-only");
  },
);
it("offers the plan once, keeps current provider and does not fetch models on dismissal", async () => {
  const b = boot();
  b.plan.syncAccount(connected);
  expect(b.plan.state.welcome).toBe(true);
  await new PlanPanel(b.plan).run({ type: "acknowledge" }, true, async () => {});
  const again = boot();
  again.plan.syncAccount(connected);
  expect(again.plan.state).toMatchObject({ welcome: false, writing: false, formatting: false });
  expect(b.transport).not.toHaveBeenCalled();
});
it("keeps signed-out routes paused, restores only the same verified account, forgets on removal", async () => {
  const b = await choose(true, true);
  b.reset();
  b.plan.syncAccount({ ...connected, status: "disconnected", planPermission: false });
  expect(b.plan.state).toMatchObject({ writing: true, formatting: true, model: "" });
  b.plan.syncAccount(connected);
  expect(b.plan.model).toBe("chosen");
  b.forget();
  expect(boot().prefs.value.selection).toBeUndefined();
  expect(boot().plan.writing).toBe(true);
});
it("does not transfer models to a new account or a permissionless session", async () => {
  await choose();
  const b = boot();
  b.plan.syncAccount({ ...connected, status: "expired" });
  expect(b.transport).not.toHaveBeenCalled();
  b.plan.syncAccount({ ...connected, status: "connected-without-plan", planPermission: false });
  expect(b.plan.state).toMatchObject({ writing: true, model: "", models: [] });
  const other = boot("b".repeat(64));
  other.plan.syncAccount(connected);
  expect(other.plan.model).toBe("");
  expect(other.prefs.value.selection).toBeUndefined();
});
it("never resurrects a removed model on restart", async () => {
  const b = await choose();
  b.transport.mockResolvedValueOnce(Response.json({ models: [] }));
  await b.plan.discover();
  expect(b.plan.state.missingModel).toBe(true);
  const again = boot();
  again.plan.syncAccount(connected);
  expect(again.plan.state).toMatchObject({ writing: true, model: "" });
});
it("requires an explicit foreground choice for each locked route and rejects stale switches", async () => {
  await choose(true, true);
  const close = vi.fn();
  const guard = disabledRoutes(boot().prefs, close);
  const change = { type: "configure", writing: false, formatting: true, version: 0, model: "" };
  expect(() => guard(change, false)).toThrow();
  expect(guard(change, true)).toMatchObject({ writing: false, formatting: true, disabled: true });
  expect(() => guard(change, true)).toThrow();
  expect(() => guard({ ...change, writing: true, version: 1 }, true)).toThrow();
  expect(close).toHaveBeenCalledTimes(1);
  expect(boot().prefs.value.formatting).toBe(true);
  expect(() => Reflect.apply(unavailablePlan.generate, unavailablePlan, [])).toThrow("Plan unavailable");
});
it("fails closed on malformed preferences and preserves the API provider file", () => {
  const api = join(dir, "settings.json");
  writeFileSync(api, "original");
  writeFileSync(join(dir, "development-plan-routes.json"), "{");
  const b = boot();
  expect(b.plan.state).toMatchObject({ writing: true, formatting: true, model: "" });
  expect(() => b.prefs.save({ selection: { account: "unsafe", slug: "bad" } })).toThrow();
  expect(readFileSync(api, "utf8")).toBe("original");
});
