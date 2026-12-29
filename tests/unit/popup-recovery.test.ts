/** B03 and B12: the popup's way back after a failed request. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PopupController, type PopupEnvironment, type PopupView } from "../../src/main/popup/popup-controller";
import { AIError } from "../../src/main/ai/errors";
import type { AIProvider, GenerateRequest } from "../../src/main/ai/types";
import type { AIErrorKind } from "../../src/shared/ai/errors";
import type { PopupState } from "../../src/shared/popup/types";
import type { SelectionDetected } from "../../src/shared/types/helper";

let state: PopupState;
let requests: GenerateRequest[];
let fail: AIErrorKind | null;
let recorded: unknown[];
let applied: string[];
let controller: PopupController;
const capture = {
  captureId: 1, status: "ok", trigger: "hotkey", text: "please check this short text", textLength: 28, method: "uia", isEditable: true,
  app: { windowHandle: "0x10", processId: 1, processName: "notepad.exe", windowClass: "Notepad", appName: "Notepad" },
  rect: { x: 200, y: 200, width: 300, height: 20 }, latencyMs: 5,
} as unknown as SelectionDetected;
const settle = () => vi.advanceTimersByTimeAsync(200);

beforeEach(() => {
  vi.useFakeTimers();
  requests = []; recorded = []; applied = []; fail = null;
  const view = {
    send: (next: PopupState) => { state = next; }, show: () => {}, setPlacement: () => {}, hide: () => {}, containsPhysical: () => false,
    getPositionDip: () => ({ x: 0, y: 0 }), setPositionDip: () => {}, setHeightDip: () => {},
  } satisfies PopupView;
  const provider: AIProvider = {
    id: "fixture", supportsVariations: true,
    async *generate(request) {
      requests.push(request);
      await Promise.resolve();
      if (fail) throw new AIError(fail, "x", { retryAfterMs: fail === "auth" ? 5_000 : null });
      yield { type: "done", text: `${request.mode}/${request.variation ?? "-"} result` };
    },
  };
  const env: PopupEnvironment = {
    now: () => Date.now(), displays: () => [{ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 }, scaleFactor: 1 }],
    cursorPhysical: () => ({ x: 1, y: 1 }), reduceMotion: () => false, activeRoute: () => ({ providerId: "groq", providerName: "Groq", modelId: "m" }),
    copyText: async () => true, applyText: async (_c, text) => { applied.push(text); return { outcome: "applied", method: "paste", clipboardRestore: "restored" }; },
    openMainApp: () => {}, openSettings: () => {}, setTimer: (cb, ms) => setTimeout(cb, ms), clearTimer: (h) => clearTimeout(h as NodeJS.Timeout),
    recordAction: (p) => void recorded.push(p),
  };
  controller = new PopupController(view, provider, env);
});
afterEach(() => vi.useRealTimers());

describe("keeping the last good result (B12)", () => {
  it.each(["server", "offline", "rate-limit", "timeout", "auth", "plan-limit", "plan-interrupted"] as const)("offers it back after a %s failure, with its own mode and chips", async (kind) => {
    controller.open(capture, null);
    await settle();
    controller.handleAction({ type: "set-variation", variation: "concise" });
    await settle();
    expect(state).toMatchObject({ phase: "result", output: "improve/concise result", canRestore: false });
    fail = kind;
    controller.handleAction({ type: "set-mode", mode: "change-tone", tone: "confident" });
    await settle();
    expect(state).toMatchObject({ phase: "error", errorKind: kind, canRestore: true, mode: "change-tone" });
    const sent = requests.length;
    controller.handleAction({ type: "restore-result" });
    expect(state).toMatchObject({ phase: "result", output: "improve/concise result", mode: "improve", variation: "concise", tone: "polite", error: null, canRestore: false });
    expect(requests).toHaveLength(sent); // Going back costs nothing.
    controller.handleAction({ type: "apply" });
    await settle();
    expect(applied).toEqual(["improve/concise result"]);
    expect(recorded).toEqual([expect.objectContaining({ mode: "improve", result: "improve/concise result", action: "applied" })]);
  });
  it("offers nothing when no result was shown, and never carries one into another selection", async () => {
    fail = "server";
    controller.open(capture, null);
    await settle();
    expect(state).toMatchObject({ phase: "error", canRestore: false });
    controller.handleAction({ type: "restore-result" });
    expect(state.phase).toBe("error");
    fail = null;
    controller.handleAction({ type: "retry" });
    await settle();
    expect(state.phase).toBe("result");
    fail = "server";
    controller.open({ ...capture, text: "another selection entirely here" }, null);
    await settle();
    expect(state).toMatchObject({ phase: "error", canRestore: false });
  });
  it("does not make a stale selection applicable again", async () => {
    controller.open(capture, null);
    await settle();
    controller.handleAction({ type: "toggle-pin" });
    controller.handleNewSelection();
    fail = "server";
    controller.handleAction({ type: "set-mode", mode: "professional" });
    await settle();
    controller.handleAction({ type: "restore-result" });
    controller.handleAction({ type: "apply" });
    await settle();
    expect(state).toMatchObject({ phase: "result", selectionValid: false });
    expect(applied).toEqual([]);
  });
});

describe("retry after a rejected key (B03)", () => {
  it("offers Retry, waits for the cooldown, and marks only that request as an explicit reconnection", async () => {
    fail = "auth";
    controller.open(capture, null);
    await settle();
    expect(state).toMatchObject({ phase: "error", errorKind: "auth", canRetry: true });
    expect(state.retryAt).toBeGreaterThan(Date.now());
    controller.handleAction({ type: "retry" });
    await settle();
    expect(requests).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(5_000);
    fail = null;
    controller.handleAction({ type: "retry" });
    await settle();
    expect(requests.map((r) => !!r.reconnect)).toEqual([false, true]);
    expect(state.phase).toBe("result");
    controller.handleAction({ type: "set-mode", mode: "professional" });
    await settle();
    expect(requests.at(-1)?.reconnect).toBeFalsy();
  });
  it("opening another selection, or choosing a chip, is not a reconnection", async () => {
    fail = "auth";
    controller.open(capture, null);
    await settle();
    controller.handleAction({ type: "set-mode", mode: "professional" });
    await settle();
    controller.open({ ...capture, text: "another selection entirely here" }, null);
    await settle();
    expect(requests.every((r) => !r.reconnect)).toBe(true);
  });
});
