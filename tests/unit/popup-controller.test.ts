import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPLY_MIN_VISIBLE_MS,
  CLOSE_AFTER_APPLY_MS,
  CLOSE_AFTER_COPY_MS,
  CLOSE_ANIMATION_MS,
  PopupController,
  type PopupEnvironment,
  type PopupView,
} from "../../src/main/popup/popup-controller";
import { MockAIProvider } from "../../src/main/ai/providers/mock-provider";
import type { Placement, Point } from "../../src/main/windows/positioning";
import type { PopupState } from "../../src/shared/popup/types";
import type { SelectionDetected } from "../../src/shared/types/helper";

const TEXT = "I am not understand this task please explain me again.";
const IMPROVED = "I don't fully understand this task. Could you please explain it to me again?";

class FakeView implements PopupView {
  states: PopupState[] = [];
  shown: Placement[] = [];
  placements: Placement[] = [];
  hidden = 0;
  inside = false;
  position: Point = { x: 100, y: 100 };
  heights: number[] = [];
  send(state: PopupState) {
    this.states.push(state);
  }
  show(placement: Placement) {
    this.shown.push(placement);
  }
  setPlacement(placement: Placement) {
    this.placements.push(placement);
  }
  hide() {
    this.hidden++;
  }
  containsPhysical() {
    return this.inside;
  }
  getPositionDip() {
    return this.position;
  }
  setPositionDip(point: Point) {
    this.position = point;
  }
  setHeightDip(height: number) {
    this.heights.push(height);
  }
  get last(): PopupState {
    return this.states[this.states.length - 1];
  }
}

function capture(text = TEXT, windowHandle = "0x10"): SelectionDetected {
  return {
    captureId: 1,
    status: "ok",
    trigger: "button",
    text,
    textLength: text.length,
    method: "uia",
    app: {
      windowHandle,
      processId: 1,
      processName: "notepad.exe",
      windowClass: "Notepad",
      appName: "Notepad",
    },
    rect: { x: 200, y: 200, width: 300, height: 20 },
    latencyMs: 5,
  } as SelectionDetected;
}

let view: FakeView;
let env: PopupEnvironment & {
  copied: string[];
  copyResult: boolean;
  openedApp: number;
  openedSettings: number;
  applied: Array<{ text: string; replacement: string }>;
  applyResult: import("../../src/main/helper/protocol").TextReplaceResult;
};
let controller: PopupController;

beforeEach(() => {
  vi.useFakeTimers();
  view = new FakeView();
  env = {
    copied: [],
    copyResult: true,
    openedApp: 0,
    openedSettings: 0,
    applied: [],
    applyResult: { outcome: "applied", method: "paste", clipboardRestore: "restored" },
    now: () => Date.now(),
    displays: () => [
      {
        bounds: { x: 0, y: 0, width: 1920, height: 1080 },
        workArea: { x: 0, y: 0, width: 1920, height: 1032 },
        scaleFactor: 1,
      },
    ],
    cursorPhysical: () => ({ x: 500, y: 500 }),
    reduceMotion: () => false,
    copyText: async (text) => {
      env.copied.push(text);
      return env.copyResult;
    },
    applyText: async (capture, replacement) => {
      env.applied.push({ text: capture.text ?? "", replacement });
      return env.applyResult;
    },
    openMainApp: () => {
      env.openedApp++;
    },
    openSettings: () => {
      env.openedSettings++;
    },
    setTimer: (cb, ms) => setTimeout(cb, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  controller = new PopupController(
    view,
    new MockAIProvider({ firstToken: [100, 100], perChunk: [10, 10] }),
    env,
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("PopupController", () => {
  it("opens below the selection without activation and streams the mock result", async () => {
    controller.open(capture(), null);
    expect(view.shown).toHaveLength(1);
    expect(view.shown[0].card.y).toBe(228);
    expect(view.last.phase).toBe("loading");
    await vi.advanceTimersByTimeAsync(120);
    expect(view.last.phase).toBe("streaming");
    await vi.advanceTimersByTimeAsync(1000);
    expect(view.last).toMatchObject({ phase: "result", output: IMPROVED });
    expect(
      view.states.some(
        (s) => s.phase === "streaming" && s.output.length > 0 && s.output.length < IMPROVED.length,
      ),
    ).toBe(true);
  });

  it("does not touch the clipboard on open; copies only on click, then closes", async () => {
    controller.open(capture(), null);
    controller.handleAction({ type: "copy" }); // Too early: no result yet.
    await vi.advanceTimersByTimeAsync(2000);
    expect(env.copied).toEqual([]);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(env.copied).toEqual([IMPROVED]);
    expect(view.last.copied).toBe(true);
    await vi.advanceTimersByTimeAsync(CLOSE_AFTER_COPY_MS + CLOSE_ANIMATION_MS + 5);
    expect(view.hidden).toBe(1);
    expect(view.last.visible).toBe(false);
  });

  it("stays open when the copy fails", async () => {
    env.copyResult = false;
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last).toMatchObject({ visible: true, copied: false });
  });

  it("switching mode cancels the running generation and regenerates", async () => {
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(130);
    controller.handleAction({ type: "set-mode", mode: "professional" });
    expect(view.last.phase).toBe("loading");
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.output).toBe(
      "I do not fully understand this task. Could you please explain it to me once more?",
    );
    expect(view.last.output).not.toContain("don't fully");
  });

  it("a new selection refreshes in place and drops the old generation", async () => {
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(130);
    controller.open(capture("Mujhe kal office aane me thoda late ho sakta hai."), null);
    expect(view.last).toMatchObject({ visible: true, closing: false, inputLanguage: "hinglish" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.output).toBe("Mujhe kal office aane mein thodi der ho sakti hai.");
    expect(view.hidden).toBe(0);
  });

  it("outside click closes after the grace period; inside clicks and pinned popups stay", async () => {
    controller.open(capture(), null);
    controller.handlePointerDown({ x: 0, y: 0 });
    expect(view.last.closing).toBe(false); // Within 300 ms.
    await vi.advanceTimersByTimeAsync(400);
    view.inside = true;
    controller.handlePointerDown({ x: 300, y: 300 });
    expect(view.last.closing).toBe(false);
    view.inside = false;
    controller.handleAction({ type: "toggle-pin" });
    controller.handlePointerDown({ x: 0, y: 0 });
    expect(view.last.closing).toBe(false);
    controller.handleAction({ type: "toggle-pin" });
    controller.handlePointerDown({ x: 0, y: 0 });
    expect(view.last.closing).toBe(true);
    await vi.advanceTimersByTimeAsync(CLOSE_ANIMATION_MS + 5);
    expect(view.hidden).toBe(1);
  });

  it("Alt+Tab closes; when pinned only Copy remains", async () => {
    controller.open(capture(), null);
    controller.handleForegroundChange("0x10");
    expect(view.last.closing).toBe(false);
    controller.handleAction({ type: "toggle-pin" });
    controller.handleForegroundChange("0x99");
    expect(view.last).toMatchObject({ closing: false, selectionValid: false });
    controller.handleAction({ type: "toggle-pin" });
    controller.handleForegroundChange("0x99");
    expect(view.last.closing).toBe(true);
  });

  it("a new selection elsewhere invalidates a pinned popup", () => {
    controller.open(capture(), null);
    controller.handleNewSelection();
    expect(view.last.selectionValid).toBe(true);
    controller.handleAction({ type: "toggle-pin" });
    controller.handleNewSelection();
    expect(view.last.selectionValid).toBe(false);
  });

  it("does not generate for a too-short selection", async () => {
    controller.open(capture("Hi there"), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.phase).toBe("too-short");
    expect(view.last.output).toBe("");
  });

  it("error state retries the capture and can open the main app", () => {
    const retry = vi.fn();
    controller.openError("Couldn't read the selection.", { x: 400, y: 400 }, "0x10", retry);
    expect(view.last).toMatchObject({ phase: "error", canRetry: true });
    controller.handleAction({ type: "retry" });
    expect(retry).toHaveBeenCalledOnce();
    controller.handleAction({ type: "open-app" });
    expect(env.openedApp).toBe(1);
    expect(view.last.closing).toBe(true);
  });

  it("resizes within 180–380 and keeps the position after a user drag", () => {
    controller.open(capture(), null);
    controller.handleAction({ type: "resize", height: 999 });
    expect(view.placements.at(-1)?.card.height).toBe(380);
    controller.handleAction({ type: "drag", phase: "start", screenX: 10, screenY: 10 });
    controller.handleAction({ type: "drag", phase: "move", screenX: 60, screenY: 30 });
    controller.handleAction({ type: "drag", phase: "end", screenX: 70, screenY: 40 });
    expect(view.position).toEqual({ x: 160, y: 130 });
    controller.handleAction({ type: "resize", height: 200 });
    expect(view.heights.at(-1)).toBe(200 + 8 + 24);
  });

  it("a refresh keeps the position the user dragged the popup to; a fresh open follows the selection", () => {
    controller.open(capture(), null);
    controller.handleAction({ type: "drag", phase: "start", screenX: 0, screenY: 0 });
    controller.handleAction({ type: "drag", phase: "end", screenX: 300, screenY: 200 });
    const shows = view.shown.length;
    controller.open(capture("Another sentence to improve right now."), null);
    expect(view.shown).toHaveLength(shows); // Not moved back to the selection.
    expect(view.position).toEqual({ x: 400, y: 300 });
    expect(view.last.placement).toBe("below");
    controller.close();
    vi.advanceTimersByTime(CLOSE_ANIMATION_MS + 5);
    controller.open(capture(), null);
    expect(view.shown).toHaveLength(shows + 1);
  });

  async function toResult() {
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.phase).toBe("result");
  }

  it("applies the result: sends it to the helper, shows the undo hint, then closes", async () => {
    await toResult();
    controller.handleAction({ type: "apply" });
    expect(view.last.applyStatus).toBe("applying");
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(env.applied).toEqual([{ text: TEXT, replacement: IMPROVED }]);
    expect(view.last.applyStatus).toBe("applied");
    await vi.advanceTimersByTimeAsync(CLOSE_AFTER_APPLY_MS + CLOSE_ANIMATION_MS + 10);
    expect(view.hidden).toBe(1);
    expect(view.last.visible).toBe(false);
  });

  it("ignores duplicate Apply clicks while an Apply is in progress", async () => {
    await toResult();
    controller.handleAction({ type: "apply" });
    controller.handleAction({ type: "apply" });
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(env.applied).toHaveLength(1);
  });

  it("a safety block keeps the result open with the right message and no auto-copy", async () => {
    for (const [outcome, message] of [
      ["selection-changed", "Selection changed in the app."],
      ["target-changed", "Target app is no longer active."],
      ["elevated-target", "This app runs as administrator; TypeEase can't edit it."],
    ] as const) {
      env.applied = [];
      env.copied = [];
      env.applyResult = { outcome };
      await toResult();
      controller.handleAction({ type: "apply" });
      await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
      expect(view.last).toMatchObject({ visible: true, applyStatus: "blocked", applyMessage: message });
      expect(env.copied).toEqual([]); // No auto-copy on a block.
      controller.close();
      await vi.advanceTimersByTimeAsync(CLOSE_ANIMATION_MS + 10);
    }
  });

  it("an outright failure copies the result instead and says so", async () => {
    env.applyResult = { outcome: "failed", reason: "input-blocked" };
    await toResult();
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(view.last).toMatchObject({
      applyStatus: "failed",
      applyMessage: "Couldn't apply here — copied instead.",
      copied: true,
    });
    expect(env.copied).toEqual([IMPROVED]);
  });

  it("switching mode after a block clears the apply state", async () => {
    env.applyResult = { outcome: "selection-changed" };
    await toResult();
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(view.last.applyStatus).toBe("blocked");
    controller.handleAction({ type: "set-mode", mode: "professional" });
    expect(view.last.applyStatus).toBe("idle");
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.applyStatus).toBe("idle");
  });

  it("does not apply before a result is ready", async () => {
    controller.open(capture(), null);
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(50);
    expect(env.applied).toEqual([]);
  });

  it("closes immediately with reduced motion", async () => {
    env.reduceMotion = () => true;
    controller.open(capture(), null);
    controller.handleAction({ type: "close" });
    await vi.advanceTimersByTimeAsync(0);
    expect(view.hidden).toBe(1);
  });
});
