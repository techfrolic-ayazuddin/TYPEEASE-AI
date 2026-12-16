/** Isolated, nonactivating capture context. Its in-memory partition cannot grant media to other windows. */
import { app, BrowserWindow, screen } from "electron";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { overlayState, type PttState } from "../../shared/voice-ptt";
import { voicePresentation } from "../../shared/voice-presentation";
import type { PttController, PttView } from "./ptt-controller";
import { setupVoiceOverlayIpc } from "../ipc";
import type { VoiceDiagnosticTrace } from "./hold-diagnostics";
export function voiceBounds(area: Electron.Rectangle, expanded = false, review = false, controls = false): Electron.Rectangle {
  const width = Math.min(review || controls ? 456 : expanded ? 360 : 300, area.width),
    height = Math.min(review ? 300 : controls ? 130 : expanded ? 166 : 72, area.height);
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
  private review = false;
  private controls = false;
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
      controller.cancel(false, "", "overlay-navigation");
    });
    wc.on("will-attach-webview", (e) => e.preventDefault());
    wc.on("render-process-gone", () => {
      trace?.("overlay-renderer", "process-gone");
      controller.cancel(false, "", "process-gone");
    });
    wc.on("did-finish-load", () => {
      trace?.("overlay-renderer", "loaded");
      this.send(controller.state);
    });
    if (trace) wc.on("did-fail-load", (_event, _code, _description, _url, mainFrame) => {
      if (mainFrame) trace("overlay-renderer", "load-failed");
    });
    window.on("unresponsive", () => {
      if (["preparing", "listening", "stopping"].includes(controller.state.phase)) {
        // A hung capture renderer cannot be trusted to process cancellation IPC.
        try { controller.cancel(false, "", "overlay-unresponsive"); } finally { if (!window.isDestroyed()) window.destroy(); }
      }
    });
    window.on("focus", () => controller.overlayFocused());
    window.on("hide", () => {
      // Ignore delayed hide events after reuse and intentional hiding during transcription.
      if (!window.isDestroyed() && !window.isVisible() &&
          ["preparing", "listening", "stopping"].includes(controller.state.phase)) {
        controller.cancel(false, "", "overlay-hidden");
      }
    });
    window.on("closed", () => {
      trace?.("overlay-renderer", "closed");
      controller.cancel(false, "", "closed");
    });
    void window.loadURL(url);
  }
  show(rect: Electron.Rectangle): boolean {
    const window = this.window;
    if (!window || window.isDestroyed()) return false;
    this.area = screen.getDisplayMatching(screen.screenToDipRect(null, rect)).workArea;
    const bounds = voiceBounds(this.area, this.expanded, this.review, this.controls);
    window.setBounds(bounds);
    window.showInactive();
    window.setBounds(bounds);
    return window.isVisible();
  }
  send(state: PttState): void {
    if (this.window && !this.window.isDestroyed()) {
      const { expanded } = voicePresentation(state.phase);
      // A status without a reviewable session needs only the compact message surface.
      const review = state.phase === "review" && !!state.session;
      const controls = !!state.handsFree && ["preparing", "listening"].includes(state.phase);
      if (expanded !== this.expanded || review !== this.review || controls !== this.controls) {
        this.controls = controls;
        this.review = review;
        this.expanded = expanded;
        if (this.area) this.window.setBounds(voiceBounds(this.area, expanded, review, controls));
      }
      // Only the terminal views can receive focus by user action.
      // On Windows even a redundant setFocusable(false) can deactivate a visible widget.
      if (this.window.isFocusable() !== expanded) this.window.setFocusable(expanded);
      this.window.webContents.send("voice-ptt:state", overlayState(state));
    }
  }
  hide(): void {
    if (this.window && !this.window.isDestroyed()) {
      this.window.hide();
      this.window.setFocusable(false);
    }
  }
}
