/**
 * TypeEase AI - Window state persistence (position, size, maximized).
 */
import { screen, type BrowserWindow } from "electron";
import Store from "electron-store";
import { resolveInitialBounds, unchangedBounds, type Rect } from "./bounds";

interface WindowStateData {
  bounds?: Rect;
  isMaximized: boolean;
}

let windowStore: Store<WindowStateData> | null = null;

/** Created lazily so app paths (userData) are final before the file is opened. */
function store(): Store<WindowStateData> {
  windowStore ??= new Store<WindowStateData>({
    name: "window-state",
    defaults: { isMaximized: false },
    clearInvalidConfig: true,
  });
  return windowStore;
}

export function getInitialWindowState(): { bounds: Rect; isMaximized: boolean } {
  const workAreas = screen.getAllDisplays().map((d) => d.workArea);
  const bounds = resolveInitialBounds(store().get("bounds"), workAreas, screen.getPrimaryDisplay().workArea);
  return { bounds, isMaximized: store().get("isMaximized") === true };
}

/** Persist bounds (debounced) and maximized state while the window lives. */
export function trackWindowState(window: BrowserWindow, wanted: Rect): void {
  // A window with a hidden title bar opens a few pixels larger than requested on scaled displays. Saving what Windows
  // reports made it grow on every start, so a side the user did not change keeps its requested value.
  window.setBounds(wanted);
  const opened = window.getNormalBounds();
  const current = () => unchangedBounds(wanted, opened, window.getNormalBounds());
  let timer: NodeJS.Timeout | undefined;
  const save = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (window.isDestroyed()) return;
      store().set("isMaximized", window.isMaximized());
      if (!window.isMaximized() && !window.isMinimized() && !window.isFullScreen()) {
        store().set("bounds", current());
      }
    }, 400);
  };
  window.on("resize", save);
  window.on("move", save);
  window.on("maximize", save);
  window.on("unmaximize", save);
  window.on("close", () => {
    clearTimeout(timer);
    if (!window.isDestroyed()) {
      store().set("isMaximized", window.isMaximized());
      if (!window.isMaximized() && !window.isMinimized()) store().set("bounds", current());
    }
  });
}
