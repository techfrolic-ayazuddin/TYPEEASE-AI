/** B15 (independent QA): the main window must not grow on every start on a scaled display. */
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { BrowserWindow } from "electron";
import type { Rect } from "../../src/main/app/bounds";

const h = vi.hoisted(() => ({ saved: {} as Record<string, unknown> }));
vi.mock("electron", () => {
  const display = { workArea: { x: 0, y: 0, width: 1536, height: 816 } };
  return { screen: { getAllDisplays: () => [display], getPrimaryDisplay: () => display } };
});
vi.mock("electron-store", () => ({
  default: class {
    get = (key: string) => h.saved[key];
    set = (key: string, value: unknown) => { h.saved[key] = value; };
  },
}));
import { getInitialWindowState, trackWindowState } from "../../src/main/app/window-state";

/** Reports a slightly larger size than it was given, as Electron does at 125 % with a hidden title bar. */
class ScaledWindow {
  bounds: Rect = { x: 0, y: 0, width: 0, height: 0 };
  maximized = false;
  events = new Map<string, () => void>();
  setBounds(next: Rect) { this.bounds = { ...next, width: next.width + 2, height: next.height + 1 }; }
  getNormalBounds() { return { ...this.bounds }; }
  isDestroyed = () => false;
  isMinimized = () => false;
  isFullScreen = () => false;
  isMaximized = () => this.maximized;
  on(event: string, listener: () => void) { this.events.set(event, listener); }
}
function session(change: (window: ScaledWindow) => void = () => {}) {
  const window = new ScaledWindow();
  trackWindowState(window as unknown as BrowserWindow, getInitialWindowState().bounds);
  change(window);
  window.events.get("close")!();
  return h.saved.bounds as Rect;
}
beforeEach(() => { h.saved = { bounds: { x: 60, y: 60, width: 1200, height: 700 }, isMaximized: false }; });

describe("window size across restarts", () => {
  it("stays the same after twenty restarts", () => {
    for (let start = 0; start < 20; start++) expect(session()).toEqual({ x: 60, y: 60, width: 1200, height: 700 });
  });
  it("keeps the size when only the position changed", () => {
    expect(session((window) => { window.bounds.x = 90; })).toEqual({ x: 90, y: 60, width: 1200, height: 700 });
    expect(session()).toEqual({ x: 90, y: 60, width: 1200, height: 700 });
  });
  it("saves a size the user chose, then keeps that one", () => {
    const chosen = { x: 60, y: 60, width: 1100, height: 650 };
    expect(session((window) => { window.bounds = { ...chosen }; })).toEqual(chosen);
    expect(session()).toEqual(chosen);
  });
  it("remembers a maximized window without touching its normal size", () => {
    session((window) => { window.maximized = true; });
    expect(h.saved).toMatchObject({ isMaximized: true, bounds: { width: 1200, height: 700 } });
  });
});
