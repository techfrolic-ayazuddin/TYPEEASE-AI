/** B09 keyboard use, B18 short text and B19 slow requests of the floating assistant (controller, no real windows). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  APPLY_MIN_VISIBLE_MS,
  CLOSE_AFTER_APPLY_MS,
  CLOSE_ANIMATION_MS,
  PopupController,
  type PopupEnvironment,
  type PopupView,
  SLOW_REQUEST_MS,
} from "../../src/main/popup/popup-controller";
import type { AIProvider, GenerateEvent, GenerateRequest } from "../../src/main/ai/types";
import type { PopupState } from "../../src/shared/popup/types";
import type { SelectionDetected } from "../../src/shared/types/helper";
import { arrowTarget } from "../../src/renderer/popup/keyboard";
import { buildMessages, buildPrompt } from "../../src/main/ai/prompts";

const EDITOR = "0x10";
const POPUP = "0x99";
const TEXT = "I am not understand this task please explain me again.";

function capture(text = TEXT, extra: Partial<SelectionDetected> = {}): SelectionDetected {
  return {
    captureId: 1,
    status: "ok",
    trigger: "hotkey",
    text,
    textLength: text.length,
    method: "uia",
    app: { windowHandle: EDITOR, processId: 42, processName: "notepad.exe", windowClass: "Notepad" },
    rect: { x: 200, y: 200, width: 300, height: 20 },
    latencyMs: 5,
    ...extra,
  } as SelectionDetected;
}

/** A desk with one editor and the popup. Windows only moves the focus when it is where the caller says. */
class Desk {
  foreground = EDITOR;
  keysHeld = 0;
  refuse: string | null = null;
  moves: string[] = [];
  move = vi.fn(async (from: string, to: string, toPid: number | null) => {
    this.moves.push(`${from}>${to}:${toPid}`);
    if (this.keysHeld > 0) {
      this.keysHeld--;
      return { moved: false, reason: "modifiers-held" };
    }
    if (this.refuse || this.foreground !== from) return { moved: false, reason: this.refuse ?? "focus-changed" };
    this.foreground = to;
    controller.handleFocus(to === POPUP);
    return { moved: true };
  });
}

/** Answers only when the test says so. */
class SlowProvider implements AIProvider {
  id = "fixture";
  supportsVariations = true;
  requests: GenerateRequest[] = [];
  signals: AbortSignal[] = [];
  answers: Array<(text: string) => void> = [];
  alternatives = 0;
  async *generate(request: GenerateRequest, signal: AbortSignal): AsyncGenerator<GenerateEvent> {
    this.requests.push(request);
    this.signals.push(signal);
    yield { type: "done", text: await new Promise<string>((resolve) => this.answers.push(resolve)) } as GenerateEvent;
  }
  generateAlternatives(_request: GenerateRequest, _count: number, signal: AbortSignal): Promise<never> {
    this.alternatives++;
    this.signals.push(signal);
    return new Promise(() => undefined);
  }
}

let desk: Desk;
let provider: SlowProvider;
let states: PopupState[];
let focusable: boolean[];
let applied: Array<{ replacement: string; foreground: string }>;
let applyResult: Awaited<ReturnType<PopupEnvironment["applyText"]>>;
let hidden: string[];
let controller: PopupController;
const last = () => states[states.length - 1];
const settle = () => vi.advanceTimersByTimeAsync(0);

beforeEach(() => {
  vi.useFakeTimers();
  desk = new Desk();
  provider = new SlowProvider();
  states = [];
  focusable = [];
  applied = [];
  hidden = [];
  applyResult = { outcome: "applied", method: "typing", clipboardRestore: null };
  const view: PopupView = {
    send: (state) => void states.push(state),
    show: () => undefined,
    setPlacement: () => undefined,
    hide: () => void hidden.push(desk.foreground),
    containsPhysical: () => false,
    getPositionDip: () => ({ x: 0, y: 0 }),
    setPositionDip: () => undefined,
    setHeightDip: () => undefined,
    setKeyboardFocus: (enabled) => void focusable.push(enabled),
    focusContent: vi.fn(),
    hasFocus: () => desk.foreground === POPUP,
    handle: () => POPUP,
    ownsWindow: (handle) => handle === POPUP,
  };
  controller = new PopupController(view, provider, {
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
    activeRoute: () => ({ providerId: "p", providerName: "Fixture AI", modelId: "m" }),
    copyText: async () => true,
    applyText: async (_capture, replacement) => {
      applied.push({ replacement, foreground: desk.foreground });
      return applyResult;
    },
    moveFocus: desk.move,
    openMainApp: () => undefined,
    openSettings: () => undefined,
    setTimer: (cb, ms) => setTimeout(cb, ms),
    clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
  });
});
afterEach(() => vi.useRealTimers());

async function toResult(text = "Better text.") {
  controller.open(capture(), null, "Ctrl+Alt+Space");
  await settle();
  provider.answers.shift()!(text);
  await settle();
  expect(last()).toMatchObject({ phase: "result", output: text });
}

describe("keyboard focus (B09)", () => {
  it("opens without focus and takes it only on request, without a second request", async () => {
    await toResult();
    expect(last()).toMatchObject({ keyboard: false, keyboardHint: "Ctrl+Alt+Space" });
    expect(desk.moves).toEqual([]);
    expect(controller.continues(capture())).toBe(true);
    await controller.enterKeyboard();
    expect(desk.foreground).toBe(POPUP);
    expect(last()).toMatchObject({ keyboard: true, selectionValid: true, output: "Better text." });
    expect(provider.requests).toHaveLength(1);
  });

  it("treats a different text, window or position as a new selection", async () => {
    await toResult();
    for (const other of [
      capture("Something else entirely here."),
      capture(TEXT, { app: { ...capture().app!, windowHandle: "0x11" } }),
      capture(TEXT, { rect: { x: 200, y: 260, width: 300, height: 20 } }),
      capture(TEXT, { runtimeId: "42.7" }),
    ])
      expect(controller.continues(other)).toBe(false);
  });

  it("does not lose the selection when Windows reports the popup itself in front", async () => {
    await toResult();
    await controller.enterKeyboard();
    controller.handleForegroundChange(POPUP);
    expect(last()).toMatchObject({ visible: true, closing: false, selectionValid: true });
  });

  it("gives the focus back to the original editor before Apply writes anything", async () => {
    await toResult();
    await controller.enterKeyboard();
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS);
    expect(desk.moves).toEqual([`${EDITOR}>${POPUP}:null`, `${POPUP}>${EDITOR}:42`]);
    expect(applied).toEqual([{ replacement: "Better text.", foreground: EDITOR }]);
    expect(last().applyStatus).toBe("applied");
  });

  it("writes nothing when the editor cannot get the focus back, and keeps Copy", async () => {
    await toResult();
    await controller.enterKeyboard();
    desk.refuse = "focus-changed";
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS);
    expect(applied).toEqual([]);
    expect(last()).toMatchObject({ applyStatus: "blocked", phase: "result", output: "Better text." });
  });

  it("a held Enter writes nothing and leaves Apply available", async () => {
    await toResult();
    await controller.enterKeyboard();
    desk.keysHeld = 1;
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS);
    expect(applied).toEqual([]);
    expect(last()).toMatchObject({ applyStatus: "idle", selectionValid: true, keyboard: true });
    expect(last().note).toContain("Let go of the key");
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS);
    expect(applied).toEqual([{ replacement: "Better text.", foreground: EDITOR }]);
    expect(last()).toMatchObject({ applyStatus: "applied", note: null });
  });

  it("stays focusable until it is hidden, so closing never hands the focus to the taskbar", async () => {
    await toResult();
    await controller.enterKeyboard();
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS + CLOSE_AFTER_APPLY_MS + CLOSE_ANIMATION_MS + 10);
    expect(hidden).toEqual([EDITOR]);
    expect(focusable).toEqual([true]); // The window itself resets this after it is hidden.
  });

  it("gives mouse users their editor back when they leave the instructions", async () => {
    await toResult();
    controller.handleAction({ type: "edit-instructions", sessionId: last().sessionId });
    desk.foreground = POPUP; // Windows gives the popup the focus for typing.
    controller.handleAction({ type: "cancel-instructions", sessionId: last().sessionId });
    await settle();
    expect(desk.moves).toEqual([`${POPUP}>${EDITOR}:42`]);
    expect(desk.foreground).toBe(EDITOR);
  });

  it("writes nothing when the popup closes while the focus is on its way back", async () => {
    await toResult();
    await controller.enterKeyboard();
    let finish!: () => void;
    desk.move.mockImplementationOnce(
      () => new Promise((resolve) => (finish = () => ((desk.foreground = EDITOR), resolve({ moved: true })))),
    );
    controller.handleAction({ type: "apply" });
    controller.close();
    await vi.advanceTimersByTimeAsync(CLOSE_ANIMATION_MS + 1);
    finish();
    await vi.advanceTimersByTimeAsync(1000);
    expect(applied).toEqual([]);
    expect(last().visible).toBe(false);
  });

  it("returns to the popup after a refused Apply, so Copy can be reached with the keyboard", async () => {
    await toResult();
    await controller.enterKeyboard();
    applyResult = { outcome: "target-changed", reason: "selection-changed" } as typeof applyResult;
    controller.handleAction({ type: "apply" });
    await vi.advanceTimersByTimeAsync(APPLY_MIN_VISIBLE_MS);
    expect(desk.foreground).toBe(POPUP);
    expect(last()).toMatchObject({ applyStatus: "blocked", keyboard: true });
  });

  it("closes only after the editor has the focus, waiting for a key that is still held", async () => {
    await toResult();
    await controller.enterKeyboard();
    desk.keysHeld = 2;
    controller.handleAction({ type: "close" });
    await vi.advanceTimersByTimeAsync(CLOSE_ANIMATION_MS + 1);
    expect(hidden).toEqual([EDITOR]);
    expect(desk.moves).toHaveLength(4); // In, two refusals, back.
    expect(last().visible).toBe(false);
  });

  it("a late focus return never hides a popup that was opened again", async () => {
    await toResult();
    await controller.enterKeyboard();
    let finish!: () => void;
    desk.move.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve({ moved: true }))));
    controller.close();
    await vi.advanceTimersByTimeAsync(CLOSE_ANIMATION_MS + 1);
    controller.open(capture("A completely different selection."), null);
    finish();
    await settle();
    expect(hidden).toEqual([]);
    expect(last()).toMatchObject({ visible: true, closing: false });
  });

  it("stays non-focusable when Windows refuses the focus", async () => {
    await toResult();
    desk.refuse = "focus-changed";
    await controller.enterKeyboard();
    expect(focusable).toEqual([true, false]);
    expect(last().keyboard).toBe(false);
  });

  it("captures again from the editor, not from the popup", async () => {
    const seen: string[] = [];
    controller.openError("Nothing selected", null, EDITOR, () => void seen.push(desk.foreground), {
      pid: 42,
      keyboardHint: "Ctrl+Alt+Space",
    });
    await controller.enterKeyboard();
    controller.handleAction({ type: "retry" });
    await settle();
    expect(seen).toEqual([EDITOR]);
  });

  it("moves inside a group with arrow, Home and End keys", () => {
    expect(["ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "Home", "End"].map((key) => arrowTarget(key, 1, 4)))
      .toEqual([2, 2, 0, 0, 0, 3]);
    expect(arrowTarget("ArrowRight", 3, 4)).toBe(0);
    expect(arrowTarget("ArrowLeft", 0, 4)).toBe(3);
    expect(arrowTarget("ArrowLeft", -1, 4)).toBe(3);
    expect(arrowTarget("a", 1, 4)).toBeNull();
    expect(arrowTarget("ArrowRight", -1, 0)).toBeNull();
  });
});

describe("slow requests (B19)", () => {
  it("says that it is still working after eight seconds and sends nothing again", async () => {
    controller.open(capture(), null);
    await vi.advanceTimersByTimeAsync(SLOW_REQUEST_MS - 1);
    expect(last().slow).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(last()).toMatchObject({ slow: true, phase: "loading" });
    await vi.advanceTimersByTimeAsync(30_000);
    expect(provider.requests).toHaveLength(1);
    provider.answers.shift()!("Finally.");
    await settle();
    expect(last()).toMatchObject({ slow: false, phase: "result", output: "Finally." });
  });

  it("never shows the notice for a request that already finished", async () => {
    await toResult();
    await vi.advanceTimersByTimeAsync(SLOW_REQUEST_MS * 2);
    expect(states.some((s) => s.slow)).toBe(false);
  });

  it("cancels the first request without a result: Retry is the only way to send again", async () => {
    controller.open(capture(), null);
    await settle();
    controller.handleAction({ type: "cancel" });
    expect(provider.signals[0].aborted).toBe(true);
    expect(last()).toMatchObject({ phase: "error", errorKind: "cancelled", canRetry: true, providerName: "Fixture AI" });
    provider.answers.shift()!("Too late.");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(last().output).toBe("");
    expect(provider.requests).toHaveLength(1);
    controller.handleAction({ type: "retry" });
    await vi.advanceTimersByTimeAsync(200);
    expect(provider.requests).toHaveLength(2);
  });

  it("brings the last good result back when a later request is cancelled", async () => {
    await toResult();
    controller.handleAction({ type: "set-mode", mode: "professional" });
    await vi.advanceTimersByTimeAsync(200);
    controller.handleAction({ type: "cancel" });
    expect(last()).toMatchObject({ phase: "result", mode: "improve", output: "Better text.", selectionValid: true });
    expect(last().note).toContain("previous result");
    await vi.advanceTimersByTimeAsync(20_000);
    expect(provider.requests).toHaveLength(2);
  });

  it("cancels alternatives and keeps the result", async () => {
    await toResult();
    controller.handleAction({ type: "more-variations" });
    await vi.advanceTimersByTimeAsync(SLOW_REQUEST_MS);
    expect(last()).toMatchObject({ alternativesStatus: "loading", alternativesSlow: true, phase: "result" });
    controller.handleAction({ type: "more-variations" }); // Ignored while one is running.
    controller.handleAction({ type: "cancel" });
    expect(last()).toMatchObject({ alternativesStatus: "idle", output: "Better text." });
    expect(provider.alternatives).toBe(1);
    expect(provider.signals[1].aborted).toBe(true);
  });
});

describe("short text (B18)", () => {
  it("sends nothing until the user chooses, then corrects or translates", async () => {
    controller.open(capture("recieve"), null);
    await vi.advanceTimersByTimeAsync(5000);
    expect(last()).toMatchObject({ phase: "choose-action", shortText: true });
    expect(provider.requests).toHaveLength(0);
    controller.handleAction({ type: "set-mode", mode: "grammar" });
    await vi.advanceTimersByTimeAsync(200);
    expect(provider.requests).toMatchObject([{ mode: "grammar", outputLanguage: "same", text: "recieve" }]);
    controller.handleAction({ type: "set-output-language", language: "hi" });
    await vi.advanceTimersByTimeAsync(200);
    expect(provider.requests[1]).toMatchObject({ mode: "grammar", outputLanguage: "hi" });
  });

  it("asks the model for the word only", () => {
    const request: GenerateRequest = {
      text: "recieve",
      mode: "grammar",
      variation: null,
      inputLanguage: "en",
      inputScript: "latin",
      languageConfident: true,
      outputLanguage: "same",
    };
    const rule = "Return only that word or phrase";
    expect(buildPrompt(request).instructions).toContain(rule);
    expect(buildMessages({ ...request, outputLanguage: "hi" }).messages[0].content).toContain(rule);
    expect(buildPrompt({ ...request, text: TEXT }).instructions).not.toContain(rule);
    expect(buildPrompt({ ...request, mode: "expand" }).instructions).not.toContain(rule);
    expect(buildPrompt({ ...request, voiceTransform: "original" }).instructions).not.toContain(rule);
  });
});
