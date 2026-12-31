import { recordingClock } from "../../src/renderer/voice/waveform";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { VoiceOverlay, voiceBounds } from "../../src/main/voice/overlay-window";
import type { PttController } from "../../src/main/voice/ptt-controller";
import type { PttState } from "../../src/shared/voice-ptt";

const fixture = vi.hoisted(() => {
  const wc = {
    id: 22, setZoomFactor: vi.fn(),
    getURL: vi.fn(),
    on: vi.fn(),
    send: vi.fn(),
    setWindowOpenHandler: vi.fn(),
    session: {
      setPermissionCheckHandler: vi.fn(),
      setPermissionRequestHandler: vi.fn(),
    },
  };
  const win = {
    hookWindowMessage:vi.fn(),
    webContents: wc,
    on: vi.fn(),
    loadURL: vi.fn(async (_url: string) => undefined),
    isVisible: vi.fn(() => true),
    isDestroyed: vi.fn(() => false),
    setBounds: vi.fn(),
    setFocusable: vi.fn(),
    isFocusable: vi.fn(() => false),
    showInactive: vi.fn(),
    hide: vi.fn(),
    destroy: vi.fn(),
    focus: vi.fn(),
    show: vi.fn(),
  };
  return {
    wc,
    win,
    on: vi.fn(), off: vi.fn(), construct: vi.fn(),
    convert: vi.fn((_: unknown, rect: Electron.Rectangle) => rect),
    display: vi.fn(() => ({ workArea: { x: -1600, y: 0, width: 1600, height: 860 } })),
  };
});
vi.mock("electron", () => ({
  app: { isPackaged: true },
  BrowserWindow: function (options: unknown) {
    fixture.construct(options);
    return fixture.win;
  },
  screen: { on: fixture.on, removeListener: fixture.off, screenToDipRect: fixture.convert, getDisplayMatching: fixture.display },
}));
vi.mock("../../src/main/ipc", () => ({ setupVoiceOverlayIpc: vi.fn() }));
beforeEach(() => {
  vi.clearAllMocks();
  fixture.win.isVisible.mockReturnValue(true);
});
function create() {
  const controller = { permissionArmed: vi.fn(() => true), cancel: vi.fn(), state: { phase: "idle" } as PttState };
  const overlay = new VoiceOverlay();
  overlay.create(controller as unknown as PttController);
  const url = fixture.win.loadURL.mock.calls[0][0];
  fixture.wc.getURL.mockReturnValue(url);
  return { overlay, controller, url };
}
describe("nonactivating voice capture window", () => {
  it("keeps a single error surface and permission handler across repeated setup", () => {
    const { overlay, controller } = create();
    overlay.create(controller as unknown as PttController);
    expect(fixture.construct).toHaveBeenCalledTimes(1);
    expect(fixture.wc.session.setPermissionRequestHandler).toHaveBeenCalledTimes(1);
  });
  it("isolates media and preload, stays out of taskbar and uses showInactive", () => {
    const f = create();
    expect(fixture.construct).toHaveBeenCalledWith(
      expect.objectContaining({
        focusable: false,
        show: false,
        skipTaskbar: true,
        alwaysOnTop: true,
        webPreferences: expect.objectContaining({
          partition: "typeease-voice",
          sandbox: true,
          contextIsolation: true,
          nodeIntegration: false,
        }),
      }),
    );
    f.overlay.show({ x: -3200, y: 0, width: 3200, height: 1800 });
    expect(fixture.convert).toHaveBeenCalledWith(null, { x: -3200, y: 0, width: 3200, height: 1800 });
    expect(fixture.win.setBounds).toHaveBeenCalledWith({ x: -950, y: 768, width: 300, height: 72 });
    expect(fixture.win.showInactive).toHaveBeenCalledTimes(1);
    expect(fixture.win.show).not.toHaveBeenCalled();
    expect(fixture.win.focus).not.toHaveBeenCalled();
  });
  it("does not deactivate an already non-focusable overlay during capture", () => {
    const { overlay } = create();
    overlay.show({ x: 0, y: 0, width: 500, height: 400 });
    for (const phase of ["preparing", "listening", "stopping"]) overlay.send({ phase } as PttState);
    expect(fixture.win.setFocusable).not.toHaveBeenCalled();
    expect(fixture.win.focus).not.toHaveBeenCalled();
  });
  it("allows review controls to activate, then removes focus eligibility for the next capture", () => {
    const { overlay } = create();
    for (const phase of ["review", "error"] as const) {
      overlay.send({ phase } as PttState);
      expect(fixture.win.setFocusable).toHaveBeenLastCalledWith(true);
    }
    overlay.hide();
    expect(fixture.win.hide).toHaveBeenCalled();
    expect(fixture.win.setFocusable).toHaveBeenLastCalledWith(false);
    for (const phase of [
      "idle",
      "cancelled",
      "completed",
      "preparing",
      "listening",
      "stopping",
      "transcribing",
      "improving",
      "inserting",
    ] as const) {
      overlay.send({ phase } as PttState);
      expect(fixture.win.setFocusable).toHaveBeenLastCalledWith(false);
    }
    expect(fixture.win.focus).not.toHaveBeenCalled();
    expect(fixture.win.show).not.toHaveBeenCalled();
  });
  it("grants only audio in the visible trusted armed top frame", () => {
    const f = create();
    const check = fixture.wc.session.setPermissionCheckHandler.mock.calls[0][0];
    const request = fixture.wc.session.setPermissionRequestHandler.mock.calls[0][0];
    const cb = vi.fn();
    const details = { requestingUrl: f.url, isMainFrame: true, mediaTypes: ["audio"] };
    request(fixture.wc, "media", cb, details);
    expect(cb).toHaveBeenLastCalledWith(true);
    for (const d of [
      { ...details, isMainFrame: false },
      { ...details, mediaTypes: ["audio", "video"] },
      { ...details, requestingUrl: "file:///main/index.html" },
    ]) {
      request(fixture.wc, "media", cb, d);
      expect(cb).toHaveBeenLastCalledWith(false);
    }
    expect(check(fixture.wc, "media", "", { requestingUrl: f.url, mediaType: "audio" })).toBe(true);
    expect(check({ id: 23 }, "media", "", { requestingUrl: f.url, mediaType: "audio" })).toBe(false);
    f.controller.permissionArmed.mockReturnValue(false);
    request(fixture.wc, "media", cb, details);
    expect(cb).toHaveBeenLastCalledWith(false);
    f.controller.permissionArmed.mockReturnValue(true);
    fixture.win.isVisible.mockReturnValue(false);
    request(fixture.wc, "media", cb, details);
    expect(cb).toHaveBeenLastCalledWith(false);
  });
  it("expands review messages on the original monitor and compacts before capture without activation", () => {
    const { overlay } = create();
    overlay.show({ x: -500, y: 20, width: 100, height: 40 });
    overlay.send({ phase: "review" } as PttState);
    expect(fixture.win.setBounds).toHaveBeenLastCalledWith({ x: -980, y: 674, width: 360, height: 166 });
    overlay.send({ phase: "preparing" } as PttState);
    expect(fixture.win.setBounds).toHaveBeenLastCalledWith({ x: -950, y: 768, width: 300, height: 72 });
    fixture.win.setBounds.mockClear();
    for (const phase of ["listening", "stopping", "transcribing", "inserting", "completed"] as const) {
      overlay.send({ phase } as PttState);
    }
    expect(fixture.win.setBounds).not.toHaveBeenCalled();
    expect(fixture.win.focus).not.toHaveBeenCalled();
  });
  it("ends capture on indicator loss without cancelling a visible replacement or hidden processing", () => {
    const { controller } = create();
    const hide = new Map(fixture.win.on.mock.calls.map(([name, callback]) => [name, callback] as const)).get("hide");
    controller.state.phase = "listening";
    hide?.();
    fixture.win.isVisible.mockReturnValue(false);
    controller.state.phase = "transcribing";
    hide?.();
    expect(controller.cancel).not.toHaveBeenCalled();
    for (const phase of ["preparing", "listening", "stopping"] as const) {
      controller.state.phase = phase;
      hide?.();
      expect(controller.cancel).toHaveBeenCalledWith(false, "", "overlay-hidden");
      controller.cancel.mockClear();
    }
  });
  it("shows both controls without activation and tears down a hung capture window", () => {
    const { overlay, controller } = create();
    const rect = { x: 10, y: 20, width: 500, height: 400 };
    expect(overlay.show(rect)).toBe(true);
    for (const phase of ["preparing", "listening"] as const) {
      controller.state.phase = phase;
      overlay.send({ ...controller.state, handsFree: true });
    }
    expect(fixture.win.setBounds).toHaveBeenLastCalledWith(expect.objectContaining({ width: 300, height: 72 }));
    expect(fixture.win.setFocusable).not.toHaveBeenCalled();
    expect(fixture.win.focus).not.toHaveBeenCalled();
    const events = new Map(fixture.win.on.mock.calls.map(([name, callback]) => [name, callback] as const));
    events.get("unresponsive")();
    expect(controller.cancel).toHaveBeenCalledWith(false, "", "overlay-unresponsive");
    expect(fixture.win.destroy).toHaveBeenCalledOnce();
    fixture.win.isDestroyed.mockReturnValueOnce(true);
    expect(overlay.show(rect)).toBe(false);
  });
  it("cancels on renderer loss, navigation or close", () => {
    const f = create();
    const events = new Map(fixture.wc.on.mock.calls.map(([name, callback]) => [name, callback] as const));
    const preventDefault = vi.fn();
    events.get("will-navigate")({ preventDefault });
    expect(preventDefault).toHaveBeenCalled();
    events.get("render-process-gone")();
    new Map(fixture.win.on.mock.calls.map(([name, callback]) => [name, callback] as const)).get("closed")();
    expect(f.controller.cancel).toHaveBeenCalledTimes(3);
    expect(fixture.wc.setWindowOpenHandler.mock.calls[0][0]()).toEqual({ action: "deny" });
  });
  it.each([
    { x: 0, y: 0, width: 1920, height: 1040 },
    { x: -1280, y: -720, width: 1280, height: 680 },
    { x: 10, y: 20, width: 200, height: 50 },
  ])("clamps to work area including small and negative-coordinate displays", (area) => {
    for (const expanded of [false, true]) {
      const rect = voiceBounds(area, expanded);
      expect(rect.x).toBeGreaterThanOrEqual(area.x);
      expect(rect.y).toBeGreaterThanOrEqual(area.y);
      expect(rect.x + rect.width).toBeLessThanOrEqual(area.x + area.width);
      expect(rect.y + rect.height).toBeLessThanOrEqual(area.y + area.height);
    }
  });
});

it("recomputes scaled bounds after monitor removal and unregisters display observers", () => {
  const { overlay, controller } = create();
  overlay.send({ ...controller.state, scale: 1.1 });
  const target = { x: -650, y: -480, width: 600, height: 400 };
  overlay.show(target);
  expect(fixture.wc.setZoomFactor).toHaveBeenCalledWith(1.1);
  fixture.display.mockReturnValueOnce({ workArea: { x: 0, y: -800, width: 900, height: 800 } });
  const handler = fixture.on.mock.calls.find(([event]) => event === "display-removed")![1];
  handler();
  expect(fixture.win.setBounds).toHaveBeenLastCalledWith({ x: 285, y: -100, width: 330, height: 80 });
  fixture.win.on.mock.calls.find(([event]) => event === "closed")![1]();
  expect(fixture.off).toHaveBeenCalledWith("display-removed", handler);
});

it("formats the offline quarter-hour boundary without wrapping", () => {
  expect([119, 120, 895, 900].map(recordingClock)).toEqual(["1:59", "2:00", "14:55", "15:00"]);
});
