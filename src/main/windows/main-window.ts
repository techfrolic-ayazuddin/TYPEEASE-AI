/**
 * TypeEase AI - Main application window.
 *
 * Frameless (titleBarStyle "hidden") with the native Windows caption buttons drawn by
 * titleBarOverlay. The renderer reserves the overlay area and provides drag regions.
 */
import { app, BrowserWindow, nativeTheme, shell } from "electron";
import { join } from "path";
import appIconPath from "../../../resources/icon.png?asset";
import { providerSetupLink } from "../ai/providers/registry";
import { MIN_WINDOW_SIZE } from "../app/bounds";
import { getInitialWindowState, trackWindowState } from "../app/window-state";
import { getSettings, subscribeToSettings } from "../utils/settings";
import { logger } from "../utils/logging";
import { denySessionPermissions } from "./session-permissions";

/** Matches the renderer title bar (h-12) so caption buttons align with the breadcrumb. */
export const TITLEBAR_HEIGHT = 48;
function setTheme(preference: ReturnType<typeof getSettings>["appearance"]["theme"]) {
  try {
    if (nativeTheme.themeSource !== preference) nativeTheme.themeSource = preference;
  } catch {
    logger.warn("Could not apply the selected theme");
  }
}
function windowPalette() {
  let dark = true;
  try { dark = nativeTheme.shouldUseDarkColors; } catch { logger.warn("Could not read the system theme"); }
  return dark
    ? { color: "#0b0b10", symbolColor: "#a1a1b0" }
    : { color: "#f7f7fb", symbolColor: "#504e60" };
}

/** URL of the renderer document. The Vite root is src/renderer, so the page lives at /main/. */
function getRendererTarget(): { kind: "url"; value: string } | { kind: "file"; value: string } {
  const devServer = process.env.ELECTRON_RENDERER_URL;
  if (!app.isPackaged && devServer) {
    return { kind: "url", value: new URL("main/index.html", devServer.replace(/\/?$/, "/")).toString() };
  }
  return { kind: "file", value: join(__dirname, "../renderer/main/index.html") };
}

export function applyInterfaceScale(window: BrowserWindow): void {
  window.webContents.setZoomFactor(getSettings().appearance.interfaceScale / 100);
}

export function createMainWindow(hidden = false): BrowserWindow {
  const { bounds, isMaximized } = getInitialWindowState();

  setTheme(getSettings().appearance.theme);
  const palette = windowPalette();
  const window = new BrowserWindow({
    ...bounds,
    minWidth: MIN_WINDOW_SIZE.width,
    minHeight: MIN_WINDOW_SIZE.height,
    show: false,
    title: "TypeEase AI",
    titleBarStyle: "hidden",
    titleBarOverlay: { ...palette, height: TITLEBAR_HEIGHT },
    backgroundColor: palette.color,
    icon: appIconPath,
    webPreferences: {
      preload: join(__dirname, "../preload/main.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      allowRunningInsecureContent: false,
      experimentalFeatures: false,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });

  const refreshPalette = () => {
    const colors = windowPalette();
    window.setBackgroundColor(colors.color);
    window.setTitleBarOverlay({ ...colors, height: TITLEBAR_HEIGHT });
  };
  nativeTheme.on("updated", refreshPalette);
  const unsubscribe = subscribeToSettings(({ appearance }) => {
    setTheme(appearance.theme);
  });
  window.once("closed", () => {
    unsubscribe();
    nativeTheme.off("updated", refreshPalette);
  });
  trackWindowState(window, bounds);
  hardenWebContents(window);
  if (!app.isPackaged) attachDevDiagnostics(window);

  window.once("ready-to-show", () => {
    if (hidden) { window.setSkipTaskbar(true); return; }
    if (isMaximized) window.maximize();
    window.show();
    logger.info("Main window shown");
  });

  window.webContents.on("did-finish-load", () => applyInterfaceScale(window));

  const target = getRendererTarget();
  logger.info("Loading renderer", { target: target.kind === "url" ? target.value : "file" });
  const load = target.kind === "url" ? window.loadURL(target.value) : window.loadFile(target.value);
  load.catch((error: unknown) => logger.error("Renderer load failed", { error: String(error) }));

  return window;
}

/** Deny new windows, foreign navigation, webviews and permission prompts. */
function hardenWebContents(window: BrowserWindow): void {
  const contents = window.webContents;
  const target = getRendererTarget();
  const allowedOrigin = target.kind === "url" ? new URL(target.value).origin : "file://";

  contents.setWindowOpenHandler(({ url, postBody }) => {
    const setup = !postBody && providerSetupLink(url);
    if (setup) {
      void shell.openExternal(setup).catch(() => logger.warn("Could not open provider setup page"));
    } else {
      logger.warn("Blocked window.open", { origin: safeOrigin(url) });
    }
    return { action: "deny" };
  });

  contents.on("will-navigate", (event, url) => {
    const ok = allowedOrigin === "file://" ? url.startsWith("file://") : safeOrigin(url) === allowedOrigin;
    if (!ok) {
      event.preventDefault();
      logger.warn("Blocked navigation", { origin: safeOrigin(url) });
    }
  });

  contents.on("will-attach-webview", (event) => event.preventDefault());
  denySessionPermissions(contents.session);
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return "invalid-url";
  }
}

/** Development diagnostics: surface renderer failures in the main-process log. */
function attachDevDiagnostics(window: BrowserWindow): void {
  const contents = window.webContents;

  contents.on("did-fail-load", (_e, code, description, url) => {
    logger.error("Renderer failed to load", { code, description, url });
  });
  contents.on("console-message", (_e, level, message, line, sourceId) => {
    if (level >= 2) logger.error("Renderer console error", { message, line, source: sourceId });
  });
  contents.on("render-process-gone", (_e, details) => {
    logger.error("Renderer process gone", { reason: details.reason, exitCode: details.exitCode });
  });
  contents.on("preload-error", (_e, preloadPath, error) => {
    logger.error("Preload failed", { preloadPath, error: error.message });
  });
  contents.on("did-finish-load", () => {
    // Catch "blank window" regressions: the React root should have content shortly after load.
    setTimeout(() => {
      if (window.isDestroyed()) return;
      contents
        .executeJavaScript("document.getElementById('root')?.childElementCount ?? -1")
        .then((count: number) => {
          if (count > 0) logger.info("Renderer mounted", { url: contents.getURL() });
          else logger.error("Renderer root is empty after load", { url: contents.getURL(), count });
        })
        .catch(() => undefined);
    }, 2000);
  });

  // Dev shortcuts (window-local, not global): F12 / Ctrl+Shift+I devtools, Ctrl+R reload.
  contents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const key = input.key.toLowerCase();
    if (input.key === "F12" || (input.control && input.shift && key === "i")) {
      contents.toggleDevTools();
      event.preventDefault();
    } else if (input.control && !input.shift && key === "r") {
      contents.reload();
      event.preventDefault();
    }
  });
}
