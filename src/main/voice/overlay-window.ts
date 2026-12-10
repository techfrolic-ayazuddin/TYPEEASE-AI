/** Isolated, nonactivating capture context. Its in-memory partition cannot grant media to other windows. */
import { app, BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { PttState } from "../../shared/voice-ptt";
import { voicePresentation } from "../../shared/voice-presentation";
import type { PttController, PttView } from "./ptt-controller";
import { setupVoiceOverlayIpc } from "../ipc";
import type { VoiceDiagnosticTrace } from "./hold-diagnostics";
export function voiceBounds(area: Electron.Rectangle, expanded = false): Electron.Rectangle {
  const width = Math.min(expanded ? 360 : 300, area.width),
    height = Math.min(expanded ? 166 : 72, area.height);
  return {
    x: Math.round(area.x + (area.width - width) / 2),
    y: Math.max(area.y, area.y + area.height - height - 20),
    width,
    height,
  };
}
export class VoiceOverlay implements PttView {
  private window: BrowserWindow | null = null;
  private area: Electron.Rectangle | null = null;
  private expanded = false;
  create(controller: PttController, trace?: VoiceDiagnosticTrace): void {
    const window = new BrowserWindow({
      width: 300,
      height: 72,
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
      title: "TypeEase Voice",
      webPreferences: {
        preload: join(__dirname, "../preload/voice.js"),
        partition: "typeease-voice",
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
        webSecurity: true,
        backgroundThrottling: false,
        spellcheck: false,
        devTools: !app.isPackaged,
      },
    });
    this.window = window;
    const wc = window.webContents;
    const url =
      !app.isPackaged && process.env.ELECTRON_RENDERER_URL
        ? new URL("/voice/index.html", process.env.ELECTRON_RENDERER_URL).href
        : pathToFileURL(join(__dirname, "../renderer/voice/index.html")).href;
    setupVoiceOverlayIpc(window, url, controller);
    const trusted = (id: number | undefined, requestingUrl: string) =>
      id === wc.id &&
      requestingUrl === url &&
      wc.getURL() === url &&
      window.isVisible() &&
      controller.permissionArmed();
    wc.session.setPermissionCheckHandler(
      (sender, permission, _origin, d) =>
        permission === "media" && d.mediaType === "audio" && trusted(sender?.id, d.requestingUrl ?? ""),
    );
    wc.session.setPermissionRequestHandler((sender, permission, cb, d) =>
      cb(
        permission === "media" &&
          d.isMainFrame &&
          "mediaTypes" in d &&
          d.mediaTypes?.length === 1 &&
          d.mediaTypes[0] === "audio" &&
          trusted(sender.id, d.requestingUrl),
      ),
    );
    wc.setWindowOpenHandler(() => ({ action: "deny" }));
    wc.on("will-navigate", (e) => {
      e.preventDefault();
      controller.cancel(false);
    });
    wc.on("will-attach-webview", (e) => e.preventDefault());
    wc.on("render-process-gone", () => {
      trace?.("overlay-renderer", "process-gone");
      controller.cancel(false);
    });
    wc.on("did-finish-load", () => {
      trace?.("overlay-renderer", "loaded");
      this.send(controller.state);
    });
    if (trace) wc.on("did-fail-load", (_event, _code, _description, _url, mainFrame) => {
      if (mainFrame) trace("overlay-renderer", "load-failed");
    });
    window.on("focus", () => controller.overlayFocused());
    window.on("closed", () => {
      trace?.("overlay-renderer", "closed");
      controller.cancel(false);
    });
    void window.loadURL(url);
  }
  show(rect: Electron.Rectangle): void {
    const window = this.window;
    if (!window || window.isDestroyed()) return;
    this.area = screen.getDisplayMatching(screen.screenToDipRect(null, rect)).workArea;
    const bounds = voiceBounds(this.area, this.expanded);
    window.setBounds(bounds);
    window.showInactive();
    window.setBounds(bounds);
  }
  send(state: PttState): void {
    if (this.window && !this.window.isDestroyed()) {
      const { expanded } = voicePresentation(state.phase);
      if (expanded !== this.expanded) {
        this.expanded = expanded;
        if (this.area) this.window.setBounds(voiceBounds(this.area, expanded));
      }
      // Only the terminal views with buttons can receive focus by user action.
      this.window.setFocusable(expanded);
      this.window.webContents.send("voice-ptt:state", state);
    }
  }
  hide(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.hide();
      this.window.setFocusable(false);
    }
  }
}
