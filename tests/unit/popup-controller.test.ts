import { CONTENT_ACTIONS, type ContentAction } from "../../src/shared/ai/content-actions";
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
import { MockAIProvider, mockImprove } from "../../src/main/ai/providers/mock-provider";
import { AIError } from "../../src/main/ai/errors";
import { DEFAULT_WRITING_STYLE } from "../../src/shared/settings/writing-style";
import type { AIProvider, GenerateRequest } from "../../src/main/ai/types";
import type { Variation } from "../../src/shared/ai/types";
import type { Placement, Point } from "../../src/main/windows/positioning";
import { POPUP_MAX_HEIGHT, type PopupState } from "../../src/shared/popup/types";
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
/** The active provider/model the controller sees (tests may switch it). */
let route: { providerId: string; providerName: string; modelId: string };

beforeEach(() => {
  vi.useFakeTimers();
  route = { providerId: "openrouter", providerName: "OpenRouter", modelId: "x/y:free" };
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
    activeRoute: () => ({ ...route }),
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

describe("Stage 10.5C transliteration sessions", () => {
  function useTransliterationProvider() {
    const requests: GenerateRequest[] = [];
    const signals: AbortSignal[] = [];
    controller = new PopupController(
      view,
      {
        id: "fixture",
        supportsVariations: true,
        async *generate(r, signal) {
          requests.push(r);
          signals.push(signal);
          await new Promise((resolve) => setTimeout(resolve, 50));
          yield {
            type: "done",
            text:
              r.mode !== "transliterate"
                ? "initial"
                : r.transliterationDirection === "hi-latin-to-deva"
                  ? "मुझे आज जाना है।"
                  : "Mujhe aaj jana hai.",
          };
        },
      },
      env,
    );
    return { requests, signals };
  }
  it("keeps read-only captures idle until explicit conversion and rejects Apply", async () => {
    const { requests } = useTransliterationProvider();
    controller.open({ ...capture("Mujhe aaj jana hai."), isEditable: false }, null);
    await vi.advanceTimersByTimeAsync(100);
    expect(requests).toHaveLength(0);
    controller.handleAction({
      type: "transliterate",
      sessionId: view.last.sessionId,
      direction: "hi-latin-to-deva",
    });
    await vi.advanceTimersByTimeAsync(100);
    expect(requests[0]).toMatchObject({
      text: "Mujhe aaj jana hai.",
      mode: "transliterate",
      transliterationDirection: "hi-latin-to-deva",
      variation: null,
    });
    controller.handleAction({ type: "apply" });
    expect(env.applied).toEqual([]);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(10);
    expect(env.copied).toEqual(["मुझे आज जाना है।"]);
  });
  it("routes valid editable Apply through the existing replacement handler", async () => {
    useTransliterationProvider();
    controller.open(capture("Mujhe aaj jana hai."), null);
    controller.handleAction({
      type: "transliterate",
      sessionId: view.last.sessionId,
      direction: "hi-latin-to-deva",
    });
    await vi.advanceTimersByTimeAsync(100);
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(100);
    expect(env.applied).toEqual([{ text: "Mujhe aaj jana hai.", replacement: "मुझे आज जाना है।" }]);
  });
  it("cancels stale directions, isolates session cache and refuses stale sessions and variations", async () => {
    const { requests, signals } = useTransliterationProvider();
    controller.open(capture("Mujhe aaj jana hai."), null);
    const sessionId = view.last.sessionId;
    controller.handleAction({
      type: "transliterate",
      sessionId: sessionId - 1,
      direction: "hi-latin-to-deva",
    });
    expect(requests).toHaveLength(1);
    controller.handleAction({ type: "transliterate", sessionId, direction: "hi-latin-to-deva" });
    controller.handleAction({ type: "transliterate", sessionId, direction: "hi-deva-to-latin" });
    await vi.advanceTimersByTimeAsync(100);
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(true);
    expect(view.last.output).toBe("Mujhe aaj jana hai.");
    controller.handleAction({ type: "more-variations" });
    expect(requests).toHaveLength(3);
    controller.handleAction({ type: "transliterate", sessionId, direction: "hi-latin-to-deva" });
    await vi.advanceTimersByTimeAsync(100);
    controller.handleAction({ type: "transliterate", sessionId, direction: "hi-deva-to-latin" });
    expect(view.last.output).toBe("Mujhe aaj jana hai.");
    expect(requests).toHaveLength(4);
  });
  it("keeps an invalidated writable selection Copy-only after conversion", async () => {
    useTransliterationProvider();
    controller.open(capture("Mujhe aaj jana hai."), null);
    await vi.advanceTimersByTimeAsync(100);
    controller.handleAction({ type: "edit-instructions", sessionId: view.last.sessionId });
    controller.handleAction({ type: "cancel-instructions", sessionId: view.last.sessionId });
    controller.handleAction({
      type: "transliterate",
      sessionId: view.last.sessionId,
      direction: "hi-latin-to-deva",
    });
    await vi.advanceTimersByTimeAsync(100);
    controller.handleAction({ type: "apply" });
    expect(env.applied).toEqual([]);
    expect(view.last.selectionValid).toBe(false);
  });
});

describe("Stage 10.5A instruction sessions", () => {
  it("invalidates Apply before focusing, including Back, and permits explicit Copy", async () => {
    const focus = vi.fn((enabled: boolean) => {
      if (enabled) {
        controller.handleAction({ type: "apply" });
        expect(env.applied).toEqual([]);
      }
    });
    Object.assign(view, { setInstructionFocus: focus, ownsWindow: (hwnd: string) => hwnd === "0x20" });
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    controller.handleAction({ type: "edit-instructions", sessionId: view.last.sessionId });
    expect(focus).toHaveBeenLastCalledWith(true);
    controller.handleForegroundChange("0x20");
    expect(view.last.closing).toBe(false);
    controller.handleAction({ type: "cancel-instructions", sessionId: view.last.sessionId });
    expect(focus).toHaveBeenLastCalledWith(false);
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(100);
    expect(env.applied).toEqual([]);
    expect(env.copied).toEqual([]);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(10);
    expect(env.copied).toEqual([IMPROVED]);
  });
  it("routes custom requests through the current provider with the captured source and preferences", async () => {
    const requests: GenerateRequest[] = [];
    const provider: AIProvider = {
      id: "fixture",
      supportsVariations: true,
      async *generate(req) {
        requests.push(req);
        yield { type: "done", text: req.customInstruction ?? "initial" };
      },
    };
    env.writingStyle = () => ({
      ...DEFAULT_WRITING_STYLE,
      enabled: true,
      language: "fr",
      dictionary: ["TypeEase"],
    });
    controller = new PopupController(view, provider, env);
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(10);
    expect(view.last).toMatchObject({ outputLanguage: "same", preferredLanguage: "fr" });
    const id = view.last.sessionId;
    controller.handleAction({ type: "edit-instructions", sessionId: id });
    controller.handleAction({
      type: "custom-instructions",
      sessionId: id,
      instruction: "Write in Hindi",
      language: "same",
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(requests.at(-1)).toMatchObject({
      text: TEXT,
      customInstruction: "Write in Hindi",
      mode: "custom-instructions",
      outputLanguage: "hi",
      writingStyle: { enabled: true, dictionary: ["TypeEase"] },
    });
    expect(view.last.selectionValid).toBe(false);
    controller.handleAction({ type: "apply" });
    expect(env.applied).toEqual([]);
    const before = requests.length;
    controller.handleAction({ type: "edit-instructions", sessionId: id });
    controller.handleAction({
      type: "custom-instructions",
      sessionId: id,
      instruction: "Write in Hindi",
      language: "hi",
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(before);
    controller.handleAction({ type: "edit-instructions", sessionId: id });
    controller.handleAction({
      type: "custom-instructions",
      sessionId: id,
      instruction: "Keep this polite",
      language: "hi",
    });
    await vi.advanceTimersByTimeAsync(10);
    expect(requests).toHaveLength(before + 1);
    route.modelId = "different-fixture";
    controller.handleAction({ type: "retry" });
    await vi.advanceTimersByTimeAsync(500);
    expect(requests).toHaveLength(before + 2);
  });
  it("rejects stale editor actions, cancels generation and clears instruction memory on close/new capture", async () => {
    controller.open(capture(), null);
    const oldId = view.last.sessionId;
    controller.handleAction({ type: "edit-instructions", sessionId: oldId });
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.output).toBe("");
    controller.handleAction({ type: "cancel-instructions", sessionId: oldId });
    expect(view.last.phase).toBe("error");
    controller.open(capture("New synthetic selection for testing."), null);
    controller.handleAction({ type: "edit-instructions", sessionId: oldId });
    controller.handleAction({
      type: "custom-instructions",
      sessionId: oldId,
      instruction: "stale",
      language: "same",
    });
    expect(view.last.editingInstructions).toBe(false);
    expect(view.last.customInstruction).toBe("");
    expect(view.last.selectionValid).toBe(true);
    controller.handleAction({ type: "edit-instructions", sessionId: view.last.sessionId });
    controller.handleAction({
      type: "custom-instructions",
      sessionId: view.last.sessionId,
      instruction: "ephemeral fixture",
      language: "same",
    });
    controller.close();
    await vi.advanceTimersByTimeAsync(500);
    expect(view.last).toMatchObject({ visible: false, customInstruction: "", editingInstructions: false });
  });
  it("cancels in-flight requests and invalidates caches immediately on preference changes", async () => {
    let enabled = true;
    env.writingStyle = () => ({ ...DEFAULT_WRITING_STYLE, enabled, language: "fr" });
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(120);
    enabled = false;
    controller.writingStyleChanged();
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last).toMatchObject({ phase: "error", preferredLanguage: "same" });
    controller.handleAction({ type: "retry" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.phase).toBe("result");
  });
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

  it("clears the streaming preview when the provider reports an incomplete answer", async () => {
    const failing: AIProvider = {
      id: "openai-compatible",
      supportsVariations: false,
      async *generate() {
        yield { type: "start", note: null };
        yield { type: "delta", text: "कल 12 रिपोर्ट भेजें।" };
        throw new AIError("bad-response", "incomplete");
      },
    };
    const c = new PopupController(view, failing, env);
    c.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.states.some((s) => s.output === "कल 12 रिपोर्ट भेजें।")).toBe(true);
    expect(view.last).toMatchObject({ phase: "error", errorKind: "bad-response", output: "" });
    expect(view.states.some((s) => s.phase === "result")).toBe(false);
  });

  it("names the active provider in a failed generation (provider-specific error)", async () => {
    // Regression: an auth failure must blame the ACTIVE provider (here OpenRouter), never a hardcoded brand.
    const failing: AIProvider = {
      id: "openai-compatible",
      supportsVariations: false,
      // eslint-disable-next-line require-yield
      async *generate() {
        throw new AIError("auth", "rejected");
      },
    };
    const c = new PopupController(view, failing, env);
    c.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last.phase).toBe("error");
    expect(view.last.errorKind).toBe("auth");
    expect(view.last.providerName).toBe("OpenRouter");
  });

  it("keeps a new grammar action open after copying a previous result", async () => {
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(2000);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(160);
    expect(view.last.copied).toBe(true);
    controller.handleAction({ type: "set-mode", mode: "grammar" });
    await vi.advanceTimersByTimeAsync(2000);
    expect(view.last).toMatchObject({
      phase: "result",
      mode: "grammar",
      visible: true,
      closing: false,
    });
    expect(view.hidden).toBe(0);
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

  it("does not generate for a selection without any words", async () => {
    controller.open(capture("12 : 30"), null);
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

  it("resizes within 180–420 and keeps the position after a user drag", () => {
    controller.open(capture(), null);
    controller.handleAction({ type: "resize", height: 999 });
    expect(view.placements.at(-1)?.card.height).toBe(POPUP_MAX_HEIGHT);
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

  it("retains a result after an ambiguous write and blocks repeat Apply", async () => {
    env.applyResult = { outcome: "failed", reason: "replace-not-applied" };
    await toResult();
    controller.handleAction({ type: "apply" });
    controller.handleAction({ type: "copy" });
    controller.handleForegroundChange("another-window");
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(view.last.applyAdvice).toContain("Check your document");
    expect(view.last).toMatchObject({ selectionValid: false, output: IMPROVED });
    controller.handleAction({ type: "apply" });
    expect(env.applied).toHaveLength(1);
    expect(env.copied).toEqual([]);
  });
  it("reports Copy failure and accepts a deliberate retry without parallel copies", async () => {
    await toResult();
    const copy = vi.spyOn(env, "copyText").mockRejectedValueOnce(new Error("sensitive"));
    controller.handleAction({ type: "copy" });
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(copy).toHaveBeenCalledTimes(1);
    expect(view.last.copyFailed).toBe(true);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(view.last.copied).toBe(true);
  });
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

  it("keeps a clipboard restoration warning visible after a successful replacement", async () => {
    await toResult();
    env.applyResult = { outcome: "applied", method: "paste", clipboardRestore: "failed" };
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + CLOSE_AFTER_APPLY_MS + 100);
    expect(view.last.applyStatus).toBe("applied");
    expect(view.last.warning).toContain("clipboard could not be restored");
    expect(view.last.visible).toBe(true);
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

  it("a failed Apply leaves the clipboard untouched until explicit Copy", async () => {
    env.applyResult = { outcome: "failed", reason: "input-blocked" };
    await toResult();
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(view.last).toMatchObject({
      applyStatus: "failed",
      applyMessage: "Couldn't apply here.",
      copied: false,
    });
    expect(env.copied).toEqual([]);
    controller.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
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

// ---- Stage 8: variations, session cache, More variations, language switching ----------------------------

/** Wraps the mock provider and counts every request that actually reaches it. */
class CountingProvider implements AIProvider {
  readonly id = "counting";
  readonly supportsVariations = true;
  calls: GenerateRequest[] = [];
  alternativeCalls: GenerateRequest[] = [];
  constructor(
    private readonly inner = new MockAIProvider({ firstToken: [100, 100], perChunk: [10, 10] }),
    private readonly alternativesError: unknown = null,
  ) {}
  async *generate(request: GenerateRequest, signal: AbortSignal) {
    this.calls.push(request);
    yield* this.inner.generate(request, signal);
  }
  async generateAlternatives(request: GenerateRequest, count: number, signal: AbortSignal) {
    this.alternativeCalls.push(request);
    if (this.alternativesError) throw this.alternativesError;
    return this.inner.generateAlternatives(request, count, signal);
  }
}

const expected = (variation: Variation | null, extra: Partial<GenerateRequest> = {}) =>
  mockImprove({
    text: TEXT,
    mode: "improve",
    variation,
    inputLanguage: "en",
    inputScript: "latin",
    languageConfident: true,
    outputLanguage: "same",
    ...extra,
  }).text;

/** Open with a counting provider and wait for the first (Improve) result. */
async function openCounting(provider = new CountingProvider()) {
  const c = new PopupController(view, provider, env);
  c.open(capture(), null);
  await vi.advanceTimersByTimeAsync(1500);
  expect(view.last).toMatchObject({ phase: "result", output: IMPROVED });
  return { c, provider };
}

const chip = (c: PopupController, variation: Variation | null) =>
  c.handleAction({ type: "set-variation", variation });

describe("PopupController variations (Stage 8)", () => {
  it("generates a variation lazily: one request on first click, zero on repeat clicks (session cache)", async () => {
    const { c, provider } = await openCounting();
    expect(provider.calls).toHaveLength(1);

    chip(c, "professional");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(2);
    expect(provider.calls[1].variation).toBe("professional");
    expect(view.last).toMatchObject({
      phase: "result",
      variation: "professional",
      output: expected("professional"),
    });

    chip(c, "friendly");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(3);

    // Re-selecting is instant: the cached text is shown synchronously, no loading state, no request.
    chip(c, "professional");
    expect(view.last).toMatchObject({ phase: "result", output: expected("professional") });
    chip(c, "friendly");
    expect(view.last).toMatchObject({ phase: "result", output: expected("friendly") });
    chip(c, null); // back to the Improve result
    expect(view.last).toMatchObject({ phase: "result", variation: null, output: IMPROVED });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(3);
  });

  it("covers all six variation chips with the matching instruction", async () => {
    const { c, provider } = await openCounting();
    for (const variation of ["professional", "friendly", "simple", "polite", "concise", "natural"] as const) {
      chip(c, variation);
      await vi.advanceTimersByTimeAsync(1500);
      expect(view.last).toMatchObject({ phase: "result", variation, output: expected(variation) });
    }
    expect(provider.calls.map((r) => r.variation)).toEqual([
      null,
      "professional",
      "friendly",
      "simple",
      "polite",
      "concise",
      "natural",
    ]);
  });

  it("the cache key includes provider and model: switching either never reuses a result", async () => {
    const { c, provider } = await openCounting();
    chip(c, "concise");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(2);

    route = { ...route, modelId: "another/model" };
    chip(c, null);
    await vi.advanceTimersByTimeAsync(1500);
    chip(c, "concise");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(4); // Improve and Concise again, for the new model

    route = { ...route, providerId: "google", providerName: "Google AI Studio" };
    chip(c, null);
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(5);
  });

  it("10 chip clicks within 2 s: only the last request is sent, and only it updates the result", async () => {
    const { c, provider } = await openCounting();
    const order = ["professional", "friendly", "simple", "polite", "concise", "natural"] as const;
    const clicks = [...order, "professional", "friendly", "simple", "concise"] as const;
    const before = view.states.length;
    for (const variation of clicks) {
      chip(c, variation);
      await vi.advanceTimersByTimeAsync(100); // faster than the switch delay
    }
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(2); // the initial Improve + the final Concise only
    expect(provider.calls[1].variation).toBe("concise");
    expect(view.last).toMatchObject({ phase: "result", variation: "concise", output: expected("concise") });
    // The chip stayed on the latest click throughout; no other variation's text was ever shown.
    const after = view.states.slice(before);
    const others = order.filter((v) => v !== "concise").map((v) => expected(v));
    expect(after.some((s) => others.includes(s.output))).toBe(false);
  });

  it("an older request that already started never overwrites a newer one", async () => {
    const slow = new CountingProvider(new MockAIProvider({ firstToken: [400, 400], perChunk: [10, 10] }));
    const { c } = await openCounting(slow);
    chip(c, "polite");
    await vi.advanceTimersByTimeAsync(300); // Polite's request has started (switch delay passed)
    chip(c, "simple");
    await vi.advanceTimersByTimeAsync(2000);
    expect(slow.calls.map((r) => r.variation)).toEqual([null, "polite", "simple"]);
    expect(view.last).toMatchObject({ variation: "simple", output: expected("simple") });
    expect(view.states.some((s) => s.output === expected("polite"))).toBe(false);
  });

  it("Copy uses the selected variation's text", async () => {
    const { c } = await openCounting();
    chip(c, "simple");
    await vi.advanceTimersByTimeAsync(1500);
    c.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(env.copied).toEqual([expected("simple")]);
  });

  it("Apply replaces the selection with the selected variation (Stage 6 Apply flow)", async () => {
    const { c } = await openCounting();
    chip(c, "polite");
    await vi.advanceTimersByTimeAsync(1500);
    c.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(env.applied).toEqual([{ text: TEXT, replacement: expected("polite") }]);
  });

  it("a new selection drops the session cache", async () => {
    const { c, provider } = await openCounting();
    chip(c, "natural");
    await vi.advanceTimersByTimeAsync(1500);
    c.open(capture(), null); // same text, new capture → new session
    await vi.advanceTimersByTimeAsync(1500);
    chip(c, "natural");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls.filter((r) => r.variation === "natural")).toHaveLength(2);
  });
});

describe("PopupController More variations (Stage 8)", () => {
  it("one request → two alternatives; selecting one makes it the active result for Copy/Apply", async () => {
    const { c, provider } = await openCounting();
    c.handleAction({ type: "more-variations" });
    expect(view.last.alternativesStatus).toBe("loading");
    await vi.advanceTimersByTimeAsync(500);
    expect(provider.alternativeCalls).toHaveLength(1);
    expect(provider.alternativeCalls[0]).toMatchObject({ mode: "improve", variation: null });
    expect(view.last.alternatives).toEqual([
      { id: "variation-1", label: "Alternative 1" },
      { id: "variation-2", label: "Alternative 2" },
    ]);
    expect(view.last.output).toBe(IMPROVED); // The current result stays until one is chosen.

    c.handleAction({ type: "select-alternative", id: "variation-2" });
    const alternative = view.last.output;
    expect(view.last).toMatchObject({ selectedAlternative: "variation-2", phase: "result", variation: null });
    expect(alternative).not.toBe(IMPROVED);
    c.handleAction({ type: "copy" });
    await vi.advanceTimersByTimeAsync(0);
    expect(env.copied).toEqual([alternative]);

    // Asking again for the same mode + language is free; deselecting returns to the cached result.
    c.handleAction({ type: "more-variations" });
    c.handleAction({ type: "select-alternative", id: null });
    expect(view.last).toMatchObject({ selectedAlternative: null, output: IMPROVED });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.alternativeCalls).toHaveLength(1);
    expect(provider.calls).toHaveLength(1);
  });

  it("Apply uses the selected alternative", async () => {
    const { c } = await openCounting();
    c.handleAction({ type: "more-variations" });
    await vi.advanceTimersByTimeAsync(500);
    c.handleAction({ type: "select-alternative", id: "variation-1" });
    const alternative = view.last.output;
    c.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + 10);
    expect(env.applied.at(-1)).toEqual({ text: TEXT, replacement: alternative });
  });

  it("an invalid answer shows a provider-specific inline error and keeps the current result", async () => {
    const failing = new CountingProvider(undefined, new AIError("bad-response", "malformed JSON"));
    const { c } = await openCounting(failing);
    c.handleAction({ type: "more-variations" });
    await vi.advanceTimersByTimeAsync(10);
    expect(view.last).toMatchObject({ alternativesStatus: "error", alternatives: [], output: IMPROVED });
    expect(view.last.alternativesError).toMatch(/unusable answer/);

    const limited = new CountingProvider(undefined, new AIError("rate-limit", "429"));
    const second = await openCounting(limited);
    second.c.handleAction({ type: "more-variations" });
    await vi.advanceTimersByTimeAsync(10);
    expect(view.last.alternativesError).toContain("OpenRouter is limiting requests");
  });

  it("changing mode or output language resets (and cancels) alternatives", async () => {
    const { c, provider } = await openCounting();
    c.handleAction({ type: "more-variations" });
    c.handleAction({ type: "set-output-language", language: "en" }); // while loading
    await vi.advanceTimersByTimeAsync(1500);
    expect(view.last).toMatchObject({ alternativesStatus: "idle", alternatives: [] });
    c.handleAction({ type: "more-variations" });
    await vi.advanceTimersByTimeAsync(500);
    expect(provider.alternativeCalls.at(-1)?.outputLanguage).toBe("en");
    c.handleAction({ type: "set-mode", mode: "grammar" });
    expect(view.last).toMatchObject({ alternativesStatus: "idle", selectedAlternative: null });
  });
});

describe("PopupController output language (Stage 8)", () => {
  it("cancels, regenerates in the new language without flashing the old result, and caches per language", async () => {
    const { c, provider } = await openCounting();
    const before = view.states.length;
    c.handleAction({ type: "set-output-language", language: "hi" });
    // Immediately: loading, no old text on screen.
    expect(view.last).toMatchObject({ phase: "loading", output: "", outputLanguage: "hi" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls.at(-1)).toMatchObject({ outputLanguage: "hi", text: TEXT });
    expect(view.last.phase).toBe("result");
    // Between the switch and the new result the old English result never reappeared.
    const between = view.states.slice(before, -1);
    expect(between.some((s) => s.output === IMPROVED)).toBe(false);

    c.handleAction({ type: "set-output-language", language: "same" });
    expect(view.last).toMatchObject({ phase: "result", output: IMPROVED }); // cached, instant
    expect(view.last.original).toBe(TEXT); // the original input is never modified
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(2);
  });

  it("a variation keeps its chip across a language change", async () => {
    const { c, provider } = await openCounting();
    chip(c, "concise");
    await vi.advanceTimersByTimeAsync(1500);
    c.handleAction({ type: "set-output-language", language: "hinglish" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls.at(-1)).toMatchObject({ variation: "concise", outputLanguage: "hinglish" });
    expect(view.last.variation).toBe("concise");
  });
});

describe("PopupController work-area limit (Stage 8)", () => {
  it("never grows the card beyond the display's work area", async () => {
    env.displays = () => [
      {
        bounds: { x: 0, y: 0, width: 1280, height: 400 },
        workArea: { x: 0, y: 0, width: 1280, height: 400 },
        scaleFactor: 1,
      },
    ];
    const c = new PopupController(view, new CountingProvider(), env);
    c.open(capture(), null);
    const max = 400 - 8 - 24; // work area minus the window's top/bottom insets
    expect(view.last.maxCardHeight).toBe(max);
    c.handleAction({ type: "resize", height: 999 });
    expect(view.placements.at(-1)?.card.height).toBe(max);
    expect(view.placements.at(-1)!.window.y + view.placements.at(-1)!.window.height).toBeLessThanOrEqual(400);
  });
});

it("keeps a manual tone on refresh and switches to the next app's default on a new target", () => {
  env.defaultMode = (process) => (process === "notepad.exe" ? "shorten" : "professional");
  controller.open(capture(), null);
  expect(controller.current.mode).toBe("shorten");
  controller.handleAction({ type: "set-mode", mode: "change-tone", tone: "confident" });
  controller.open(capture("Another selected sentence."), null);
  expect(controller.current).toMatchObject({ mode: "change-tone", tone: "confident" });
  const next = capture("A separate target.", "0x12");
  controller.open({ ...next, app: { ...next.app!, processName: "writer.exe" } }, null);
  expect(controller.current.mode).toBe("professional");
});

describe("Stage 10.5B content safety", () => {
  const choices = Object.entries(CONTENT_ACTIONS).flatMap(([mode, values]) =>
    values.map(([subtype]) => ({ mode: mode as ContentAction, subtype })),
  );
  it.each(choices)(
    "keeps $mode / $subtype Copy-only even for writable sources",
    async ({ mode, subtype }) => {
      const { c } = await openCounting();
      const record = vi.fn();
      env.recordAction = record;
      c.handleAction({ type: "content-action", sessionId: c.current.sessionId, mode, subtype });
      if (subtype === "custom")
        c.handleAction({
          type: "custom-instructions",
          sessionId: c.current.sessionId,
          instruction: "Ask for clarification.",
          language: "same",
        });
      await vi.advanceTimersByTimeAsync(1500);
      expect(c.current).toMatchObject({ phase: "result", mode, contentSubtype: subtype });
      c.handleAction({ type: "apply" });
      await vi.advanceTimersByTimeAsync(200);
      expect(env.applied).toHaveLength(0);
      expect(env.copied).toHaveLength(0);
      c.handleAction({ type: "copy" });
      await vi.advanceTimersByTimeAsync(10);
      expect(env.copied).toHaveLength(1);
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          storeText: false,
          original: "",
          result: "",
          mode,
          action: "copied",
          variationLabel: expect.any(String),
        }),
      );
    },
  );
  it("requires an explicit action for read-only captures and blocks ordinary actions", async () => {
    const provider = new CountingProvider();
    const c = new PopupController(view, provider, env);
    c.open({ ...capture(), isEditable: false }, null);
    expect(c.current).toMatchObject({ phase: "choose-action", selectionValid: false, readOnly: true });
    c.handleAction({ type: "set-output-language", language: "hi" });
    c.handleAction({ type: "retry" });
    c.handleAction({ type: "set-mode", mode: "improve" });
    c.handleAction({ type: "edit-instructions", sessionId: c.current.sessionId });
    await vi.advanceTimersByTimeAsync(2000);
    expect(provider.calls).toHaveLength(0);
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "summarize",
      subtype: "key-points",
    });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(1);
    c.handleAction({ type: "apply" });
    expect(env.applied).toHaveLength(0);
  });
  it("rejects stale sessions, mismatched subtypes and mode bypasses", async () => {
    const { c, provider } = await openCounting();
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId + 1,
      mode: "explain",
      subtype: "simple",
    });
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "explain",
      subtype: "polite",
    });
    c.handleAction({ type: "set-mode", mode: "smart-reply" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(1);
  });
  it("isolates subtype caches and ignores rewrite variations for content actions", async () => {
    const { c, provider } = await openCounting();
    const choose = (subtype: "short" | "detailed") =>
      c.handleAction({ type: "content-action", sessionId: c.current.sessionId, mode: "summarize", subtype });
    choose("short");
    await vi.advanceTimersByTimeAsync(1500);
    choose("detailed");
    await vi.advanceTimersByTimeAsync(1500);
    choose("short");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(3);
    c.handleAction({ type: "set-variation", variation: "friendly" });
    c.handleAction({ type: "more-variations" });
    c.handleAction({ type: "select-alternative", id: "variation-1" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(3);
    expect(provider.alternativeCalls).toHaveLength(0);
    route = { ...route, modelId: "other-model" };
    choose("short");
    await vi.advanceTimersByTimeAsync(1500);
    expect(provider.calls).toHaveLength(4);
  });
  it("cancels stale content streams when another action or capture arrives", async () => {
    const { c, provider } = await openCounting(
      new CountingProvider(new MockAIProvider({ firstToken: [400, 400], perChunk: [10, 10] })),
    );
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "explain",
      subtype: "simple",
    });
    await vi.advanceTimersByTimeAsync(50);
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "smart-reply",
      subtype: "polite",
    });
    await vi.advanceTimersByTimeAsync(1500);
    expect(c.current).toMatchObject({ mode: "smart-reply", contentSubtype: "polite", phase: "result" });
    c.open({ ...capture("New readonly source for a separate capture."), isEditable: false }, null);
    await vi.advanceTimersByTimeAsync(1500);
    expect(c.current).toMatchObject({ phase: "choose-action", customInstruction: "", output: "" });
    expect(provider.calls.at(-1)?.contentSubtype).toBe("polite");
  });
  it("invalidates before Custom Reply focus and keeps Back safe without generating", async () => {
    const { c, provider } = await openCounting();
    const focus = vi.fn((enabled: boolean) => {
      if (enabled) expect(c.current.selectionValid).toBe(false);
    });
    Object.assign(view, { setInstructionFocus: focus });
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "smart-reply",
      subtype: "custom",
    });
    expect(c.current.editingInstructions).toBe(true);
    expect(focus).toHaveBeenLastCalledWith(true);
    c.handleAction({ type: "cancel-instructions", sessionId: c.current.sessionId });
    c.handleAction({ type: "retry" });
    await vi.advanceTimersByTimeAsync(1500);
    expect(c.current).toMatchObject({ phase: "choose-action", selectionValid: false });
    expect(provider.calls).toHaveLength(1);
    expect(focus).toHaveBeenLastCalledWith(false);
  });
  it("rejects content generation over the bound without silent truncation", async () => {
    const provider = new CountingProvider();
    const c = new PopupController(view, provider, env);
    c.open(capture("word ".repeat(801)), null);
    c.handleAction({
      type: "content-action",
      sessionId: c.current.sessionId,
      mode: "summarize",
      subtype: "short",
    });
    await vi.advanceTimersByTimeAsync(1500);
    expect(c.current.phase).toBe("too-long");
    expect(provider.calls).toHaveLength(0);
  });
});
