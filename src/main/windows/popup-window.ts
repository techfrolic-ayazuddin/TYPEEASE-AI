/**
 * TypeEase AI - Floating assistant window (Stage 4).
 *
 * Frameless, transparent and always-on-top. Normally non-focusable and shown with showInactive().
 * Instruction editing explicitly enables focus only after the controller invalidates Apply for that capture.
 * Created on demand. The card is drawn by the popup renderer; the window adds transparent
 * insets for the shadow (POPUP_INSETS).
 */
import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { join } from "path";
import { PopupActionSchema, type PopupAction, type PopupState } from "../../shared/popup/types";
import { POPUP_CARD_WIDTH, POPUP_INSETS, POPUP_MIN_HEIGHT } from "../../shared/popup/types";
import { logger } from "../utils/logging";
import type { PopupView } from "../popup/popup-controller";
import { contains, type DisplayInfo, type Placement, type Point } from "./positioning";

export const POPUP_CHANNELS = {
  state: "popup:state",
  action: "popup:action",
} as const;

const toDip = (rect: Placement["window"]) => screen.screenToDipRect(null, rect);

/** All displays with physical bounds/work areas, for the pure positioning code. */
export function physicalDisplays(): DisplayInfo[] {
  return screen.getAllDisplays().map((d) => ({
    bounds: screen.dipToScreenRect(null, d.bounds),
    workArea: screen.dipToScreenRect(null, d.workArea),
    scaleFactor: d.scaleFactor,
  }));
}

export function cursorPhysical(): Point {
  return screen.dipToScreenPoint(screen.getCursorScreenPoint());
}

export class PopupWindow implements PopupView {
  private window: BrowserWindow | null = null;
  private lastState: PopupState | null = null;
  private ready = false;

  constructor(private readonly onAction: (action: PopupAction) => void) {}

  private idle?: NodeJS.Timeout;
  private requested = false;
  private readonly subscribed = (event: IpcMainEvent) => {
    const window = this.window;
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame) return;
    this.ready = true;
    if (this.lastState) event.sender.send(POPUP_CHANNELS.state, this.lastState);
    if (this.requested) this.present(window);
  };

  create(): void {
    if (this.window) return;
    const window = new BrowserWindow({
      width: POPUP_CARD_WIDTH + POPUP_INSETS.left + POPUP_INSETS.right,
      height: POPUP_MIN_HEIGHT + POPUP_INSETS.top + POPUP_INSETS.bottom,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      title: "TypeEase AI",
      webPreferences: {
        preload: join(__dirname, "../preload/popup.js"),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    });
    window.setAlwaysOnTop(true, "pop-up-menu");

    const contents = window.webContents;
    contents.setWindowOpenHandler(() => ({ action: "deny" }));
    contents.on("will-navigate", (event) => event.preventDefault());
    contents.on("will-attach-webview", (event) => event.preventDefault());
    contents.session.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
    // React can subscribe after did-finish-load. Replay only to this window's main frame.
    ipcMain.on("popup:subscribed", this.subscribed);

    const devServer = process.env.ELECTRON_RENDERER_URL;
    const load =
      !app.isPackaged && devServer
        ? window.loadURL(new URL("popup/index.html", devServer.replace(/\/?$/, "/")).toString())
        : window.loadFile(join(__dirname, "../renderer/popup/index.html"));
    load.catch((error: unknown) => logger.error("Popup failed to load", { error: String(error) }));

    ipcMain.on(POPUP_CHANNELS.action, this.handleAction);
    window.on("closed", () => {
      clearTimeout(this.idle);
      this.requested = this.ready = false;
      this.lastState = null;
      ipcMain.removeListener("popup:subscribed", this.subscribed);
      ipcMain.removeListener(POPUP_CHANNELS.action, this.handleAction);
      this.window = null;
    });
    this.window = window;
  }

  send(state: PopupState): void {
    this.lastState = state;
    if (this.ready) this.window?.webContents.send(POPUP_CHANNELS.state, state);
  }

  show(placement: Placement): void {
    clearTimeout(this.idle);
    this.create();
    this.requested = true;
    const window = this.window;
    if (!window) return;
    const bounds = toDip(placement.window);
    window.setBounds(bounds);
    if (this.ready) this.present(window);
  }

  private present(window: BrowserWindow): void {
    if (!window.isVisible()) {
      const bounds = window.getBounds();
      window.showInactive(); // Never activates: the target app keeps focus and its selection.
      window.setBounds(bounds); // Windows may adjust a never-shown popup on first show (see Stage 2 notes).
    }
    window.moveTop();
  }

  setPlacement(placement: Placement): void {
    this.window?.setBounds(toDip(placement.window));
  }

  setInstructionFocus(enabled: boolean): void {
    this.window?.setFocusable(enabled);
    if (enabled) this.window?.focus();
  }

  ownsWindow(handle: string): boolean {
    const native = this.window?.getNativeWindowHandle();
    if (!native) return false;
    try {
      return (
        BigInt(handle) === (native.length >= 8 ? native.readBigUInt64LE() : BigInt(native.readUInt32LE()))
      );
    } catch {
      return false;
    }
  }

  hide(): void {
    this.setInstructionFocus(false);
    this.requested = false;
    this.window?.hide();
    clearTimeout(this.idle);
    if (this.window) this.idle = setTimeout(() => this.destroy(), 60_000);
  }

  containsPhysical(point: Point): boolean {
    const window = this.window;
    if (!window || !window.isVisible()) return false;
    return contains(screen.dipToScreenRect(null, window.getBounds()), point);
  }

  getPositionDip(): Point {
    const [x, y] = this.window?.getPosition() ?? [0, 0];
    return { x, y };
  }

  setPositionDip(point: Point): void {
    const window = this.window;
    if (!window) return;
    // Keep the card reachable: clamp to the work area of the display under the new position.
    const bounds = window.getBounds();
    const area = screen.getDisplayNearestPoint({
      x: point.x + bounds.width / 2,
      y: point.y + POPUP_INSETS.top,
    }).workArea;
    const x = Math.min(
      Math.max(point.x, area.x - POPUP_INSETS.left),
      area.x + area.width - bounds.width + POPUP_INSETS.right,
    );
    const y = Math.min(
      Math.max(point.y, area.y - POPUP_INSETS.top),
      area.y + area.height - bounds.height + POPUP_INSETS.bottom,
    );
    window.setBounds({ ...bounds, x: Math.round(x), y: Math.round(y) });
  }

  setHeightDip(windowHeight: number): void {
    const window = this.window;
    if (!window) return;
    window.setBounds({ ...window.getBounds(), height: Math.round(windowHeight) });
  }

  destroy(): void {
    this.window?.destroy();
    this.window = null;
  }

  private readonly handleAction = (event: IpcMainEvent, payload: unknown): void => {
    const window = this.window;
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame)
      return;
    const parsed = PopupActionSchema.safeParse(payload);
    if (!parsed.success) {
      logger.warn("Rejected invalid popup action");
      return;
    }
    this.onAction(parsed.data);
  };
}
