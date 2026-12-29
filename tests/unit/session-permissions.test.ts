/** B01: windows share one Electron session, and a session keeps only its LAST permission handler. */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SettingsSchema } from "../../src/shared/settings/settings";

type Handler = (...args: unknown[]) => unknown;
const h = vi.hoisted(() => {
  class Session {
    check?: Handler;
    request?: Handler;
    setPermissionCheckHandler(fn: Handler) { this.check = fn; }
    setPermissionRequestHandler(fn: Handler) { this.request = fn; }
  }
  const state = { session: new Session() };
  let nextId = 10;
  class BrowserWindow {
    private readonly listeners = new Map<string, () => void>();
    visible = true;
    readonly webContents = {
      id: nextId++, session: state.session, mainFrame: {}, send: () => {}, on: () => {}, once: () => {}, setZoomFactor: () => {},
      setWindowOpenHandler: () => {}, getURL: () => "file:///app/main/index.html",
    };
    on(event: string, fn: () => void) { this.listeners.set(event, fn); return this; }
    once(event: string, fn: () => void) { this.listeners.set(event, fn); return this; }
    close() { this.listeners.get("closed")?.(); }
    isDestroyed() { return false; }
    isVisible() { return this.visible; }
    isFocused() { return true; }
    loadFile() { return Promise.resolve(); }
    setAlwaysOnTop() {}
    setBounds() {}
    getBounds() { return { x: 0, y: 0, width: 1, height: 1 }; }
    showInactive() {}
    moveTop() {}
    hide() {}
    setFocusable() {}
  }
  return { state, Session, BrowserWindow };
});
vi.mock("electron", () => ({
  app: { isPackaged: true, once: vi.fn(), getPath: () => "" },
  BrowserWindow: h.BrowserWindow,
  globalShortcut: { register: () => true, unregister: vi.fn(), isRegistered: () => true },
  ipcMain: { on: vi.fn(), removeListener: vi.fn() },
  nativeTheme: { on: vi.fn(), off: vi.fn(), shouldUseDarkColors: true, themeSource: "system" },
  screen: { screenToDipRect: (_w: unknown, r: unknown) => r },
  shell: {},
}));
vi.mock("../../resources/icon.png?asset", () => ({ default: "icon.png" }));
vi.mock("../../src/main/utils/logging", () => ({ logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } }));
vi.mock("../../src/main/utils/settings", () => ({
  getSettings: () => SettingsSchema.parse({ voice: { enabled: true } }),
  subscribeToSettings: () => () => {},
}));
vi.mock("../../src/main/app/window-state", () => ({
  getInitialWindowState: () => ({ bounds: {}, isMaximized: false }), trackWindowState: () => {},
}));

import type { BrowserWindow } from "electron";
import type { VoiceSession } from "../../src/main/voice/voice-session";
import { createMainWindow } from "../../src/main/windows/main-window";
import { PopupWindow } from "../../src/main/windows/popup-window";
import { SelectionButtonWindow } from "../../src/main/windows/selection-button-window";
import { installVoiceRuntime } from "../../src/main/voice/voice-runtime";

const url = "file:///app/main/index.html";
let armed = true;
function start() {
  const main = createMainWindow();
  installVoiceRuntime(
    main as BrowserWindow,
    { permissionArmed: () => armed, cancel: () => {}, suspend: () => {} } as unknown as VoiceSession,
    () => SettingsSchema.parse({ voice: { enabled: true } }),
    () => () => {},
    () => {},
  );
  return main as BrowserWindow;
}
/** What Electron would answer right now, using whichever handlers currently own the session. */
function microphone(id: number) {
  const contents = { id };
  let requested = false;
  h.state.session.request!(contents, "media", (ok: boolean) => { requested = ok; }, { isMainFrame: true, requestingUrl: url, mediaTypes: ["audio"] });
  const checked = h.state.session.check!(contents, "media", "file://", { mediaType: "audio", requestingUrl: url });
  return { requested, checked };
}
beforeEach(() => { armed = true; h.state.session = new h.Session(); });

describe("session permissions across windows", () => {
  it("keeps microphone access after the popup and Improve button load, close and load again", () => {
    const main = start();
    const allowed = { requested: true, checked: true };
    expect(microphone(main.webContents.id)).toEqual(allowed);
    for (let round = 0; round < 3; round++) {
      new PopupWindow(() => {}).create();
      expect(microphone(main.webContents.id)).toEqual(allowed);
      new SelectionButtonWindow(() => {}).create();
      expect(microphone(main.webContents.id)).toEqual(allowed);
    }
  });

  it("works in the other order too: deferred windows created before voice is installed", () => {
    new PopupWindow(() => {}).create();
    new SelectionButtonWindow(() => {}).create();
    const main = start();
    expect(microphone(main.webContents.id)).toEqual({ requested: true, checked: true });
  });

  it("never grants anything to the popup or the button, and nothing but audio to the main window", () => {
    const main = start();
    new PopupWindow(() => {}).create();
    new SelectionButtonWindow(() => {}).create();
    const refused = { requested: false, checked: false };
    for (const id of [1, main.webContents.id + 1, main.webContents.id + 2, 9_999]) expect(microphone(id)).toEqual(refused);
    armed = false;
    expect(microphone(main.webContents.id)).toEqual(refused);
    armed = true;
    for (const permission of ["clipboard-read", "clipboard-sanitized-write", "geolocation", "notifications", "display-capture", "openExternal"]) {
      let ok = true;
      h.state.session.request!({ id: main.webContents.id }, permission, (value: boolean) => { ok = value; }, { isMainFrame: true, requestingUrl: url });
      expect(ok).toBe(false);
      expect(h.state.session.check!({ id: main.webContents.id }, permission, "file://", { requestingUrl: url })).toBe(false);
    }
    let video = true;
    h.state.session.request!({ id: main.webContents.id }, "media", (value: boolean) => { video = value; }, { isMainFrame: true, requestingUrl: url, mediaTypes: ["audio", "video"] });
    expect(video).toBe(false);
  });

  it("has exactly one owner per session in the source, so a new window cannot replace the handlers", () => {
    const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith(".ts") ? [join(dir, e.name)] : []);
    const owners = files("src/main").filter((f) => /\.setPermission(Check|Request)Handler\(/.test(readFileSync(f, "utf8")))
      .map((f) => f.replaceAll("\\", "/"));
    // The voice overlay has its own in-memory partition ("typeease-voice").
    expect(owners.sort()).toEqual(["src/main/voice/overlay-window.ts", "src/main/windows/session-permissions.ts"]);
  });
});
