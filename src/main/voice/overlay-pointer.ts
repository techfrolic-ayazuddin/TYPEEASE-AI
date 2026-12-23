import { screen, type BrowserWindow } from "electron";

// Windows Electron 45 returns MA_NOACTIVATEANDEAT on a non-focusable widget.
// Forward only the consumed primary client press, inside this same WebContents.
// Keep the HWND nonactivating. Never synthesize system-wide input.
export function bindOverlayPointer(win: BrowserWindow, cursor = () => screen.getCursorScreenPoint()) {
  if (process.platform !== "win32") return;
  win.hookWindowMessage(0x0021, (_w, l) => {
    if (l.readUInt16LE(0) !== 1 || l.readUInt16LE(2) !== 0x0201 ||
        win.isDestroyed() || win.isFocusable() || !win.isVisible()) return;
    const point = cursor();
    const bounds = win.getContentBounds();
    const x = point.x - bounds.x, y = point.y - bounds.y;
    if (x < 0 || y < 0 || x >= bounds.width || y >= bounds.height) return;
    const wc = win.webContents;
    if (wc.isDestroyed() || wc.isLoadingMainFrame()) return;
    for (const type of ["mouseDown", "mouseUp"] as const)
      wc.sendInputEvent({ type, x, y, button: "left", clickCount: 1 });
  });
}
