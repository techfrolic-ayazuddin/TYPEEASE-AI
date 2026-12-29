/**
 * TypeEase AI - Floating "Improve" button shown next to a mouse selection.
 *
 * A tiny always-on-top window that is NOT focusable (WS_EX_NOACTIVATE): showing or clicking it never takes
 * focus from the app where the text is selected, so the selection stays intact.
 * The window is always exactly the size of the pill (the renderer reports its width), so there is no
 * invisible area blocking clicks to the app underneath and no click-through tricks are needed.
 */
import { app, BrowserWindow, ipcMain, screen, type IpcMainEvent } from "electron";
import { join } from "path";
import { IpcChannels } from "../../shared/types/channels";
import type { SelectionAvailable } from "../../shared/types/helper";
import type { SelectionButtonState } from "../../shared/types/ipc";
import { logger } from "../utils/logging";
import { denySessionPermissions } from "./session-permissions";
import {
  BUTTON_COLLAPSED_WIDTH,
  BUTTON_MIN_WIDTH,
  BUTTON_WINDOW,
  containsPoint,
  placeButton,
} from "../selection/placement";

const AUTO_HIDE_MS = 12_000;

export class SelectionButtonWindow {
  private window: BrowserWindow | null = null;
  private hideTimer: NodeJS.Timeout | null = null;
  private idle?: NodeJS.Timeout;
  private visible = false;
  private busy = false;
  private width: number = BUTTON_COLLAPSED_WIDTH;

  constructor(private readonly onActivate: () => void) {}

  create(): void {
    if (this.window) return;
    const window = new BrowserWindow({
      width: BUTTON_COLLAPSED_WIDTH,
      height: BUTTON_WINDOW.height,
      useContentSize: true,
      show: false,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      hasShadow: false,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      alwaysOnTop: true,
      title: "TypeEase AI",
      webPreferences: {
        preload: join(__dirname, "../preload/selectionButton.js"),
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
    denySessionPermissions(contents.session);

    const devServer = process.env.ELECTRON_RENDERER_URL;
    const load =
      !app.isPackaged && devServer
        ? window.loadURL(new URL("selection-button/index.html", devServer.replace(/\/?$/, "/")).toString())
        : window.loadFile(join(__dirname, "../renderer/selection-button/index.html"));
    load.catch((error: unknown) => logger.error("Selection button failed to load", { error: String(error) }));

    ipcMain.on(IpcChannels.SELECTION_BUTTON_ACTIVATE, this.handleActivate);
    ipcMain.on(IpcChannels.SELECTION_BUTTON_HOVER, this.handleHover);
    ipcMain.on(IpcChannels.SELECTION_BUTTON_RESIZE, this.handleResize);
    window.on("closed", () => {
      ipcMain.removeListener(IpcChannels.SELECTION_BUTTON_ACTIVATE, this.handleActivate);
      ipcMain.removeListener(IpcChannels.SELECTION_BUTTON_HOVER, this.handleHover);
      ipcMain.removeListener(IpcChannels.SELECTION_BUTTON_RESIZE, this.handleResize);
      clearTimeout(this.idle);
      clearTimeout(this.hideTimer ?? undefined);
      this.visible = this.busy = false;
      this.width = BUTTON_COLLAPSED_WIDTH;
      this.window = null;
    });
    this.window = window;
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Show near a selection reported by the helper (physical screen pixels). */
  showFor(selection: SelectionAvailable): void {
    if (this.busy) return;
    clearTimeout(this.idle);
    this.create();
    const window = this.window;
    if (!window) return;

    const anchor = screen.screenToDipPoint(selection.anchor);
    const rect = selection.rect ? screen.screenToDipRect(null, selection.rect) : null;
    const display = screen.getDisplayNearestPoint(anchor);
    const position = placeButton(anchor, rect, display.workArea);

    this.setState({ kind: "idle" });
    const bounds = { ...position, width: this.width, height: BUTTON_WINDOW.height };
    window.setBounds(bounds);
    window.showInactive(); // Never activates: the target app keeps focus and its selection.
    // Windows can resize a never-shown popup on its first appearance, leaving Chromium with a stale
    // viewport (the pill rendered clipped). Re-applying the bounds once visible keeps them in sync.
    window.setBounds(bounds);
    window.moveTop();
    this.visible = true;
    this.armAutoHide();
  }

  hide(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = null;
    // A hidden button is never mid-capture: without this, hiding it after a capture (Stage 4 hands the
    // result to the popup) would leave `busy` set and showFor() would refuse every later selection.
    this.busy = false;
    if (!this.visible) return;
    this.visible = false;
    this.window?.hide();
    this.idle = setTimeout(() => this.destroy(), 60_000);
  }

  /** A mouse button went down somewhere (physical pixels): dismiss unless it is on the button. */
  handlePointerDown(physical: { x: number; y: number }): void {
    if (!this.visible || !this.window || this.busy) return;
    const point = screen.screenToDipPoint(physical);
    if (!containsPoint(this.window.getBounds(), point)) this.hide();
  }

  setState(state: SelectionButtonState): void {
    this.busy = state.kind === "busy";
    this.window?.webContents.send(IpcChannels.SELECTION_BUTTON_STATE, state);
    if (state.kind === "done" || state.kind === "error") {
      if (this.hideTimer) clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => this.hide(), state.kind === "done" ? 900 : 2_200);
    }
  }

  destroy(): void {
    this.hide();
    clearTimeout(this.idle);
    this.window?.destroy();
    this.window = null;
  }

  private armAutoHide(): void {
    if (this.hideTimer) clearTimeout(this.hideTimer);
    this.hideTimer = setTimeout(() => this.hide(), AUTO_HIDE_MS);
  }

  private isFromButton(event: IpcMainEvent): boolean {
    return (
      Boolean(this.window) &&
      event.sender === this.window?.webContents &&
      event.senderFrame === event.sender.mainFrame
    );
  }

  private readonly handleActivate = (event: IpcMainEvent): void => {
    if (!this.isFromButton(event) || !this.visible || this.busy) return;
    this.onActivate();
  };

  private readonly handleHover = (event: IpcMainEvent, hovering: unknown): void => {
    if (!this.isFromButton(event) || typeof hovering !== "boolean") return;
    // Keep the button while the pointer is on it.
    if (hovering && this.visible && !this.busy) this.armAutoHide();
  };

  /** The pill changed width (hover expansion, state label): match the window to it, left edge fixed. */
  private readonly handleResize = (event: IpcMainEvent, width: unknown): void => {
    if (!this.isFromButton(event) || typeof width !== "number" || !Number.isFinite(width)) return;
    this.width = Math.round(Math.min(Math.max(width, BUTTON_MIN_WIDTH), BUTTON_WINDOW.width));
    const window = this.window;
    if (!window) return;
    const bounds = window.getContentBounds();
    if (bounds.width !== this.width)
      window.setContentBounds({ ...bounds, width: this.width, height: BUTTON_WINDOW.height });
  };
}
