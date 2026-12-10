/** Foreground-only microphone permission and conflict-aware voice shortcut, with foreground configuration pause. */
import { app, globalShortcut, type BrowserWindow } from "electron";
import { IpcChannels } from "../../shared/types/channels";
import type { Settings } from "../../shared/settings/settings";
import type { VoiceSession } from "./voice-session";
import type { VoiceDiagnosticTrace } from "./hold-diagnostics";

export function installVoiceRuntime(
  window: BrowserWindow,
  voice: VoiceSession,
  getSettings: () => Settings,
  subscribe: (cb: (s: Settings) => void) => () => void,
  pushToTalk: (callback?: number) => void,
  isQuitting: () => boolean = () => false,
  helper?: { ready: () => boolean; subscribe: (cb: () => void) => () => void },
  trace?: VoiceDiagnosticTrace,
): () => string {
  let stopped = false;
  let accelerator = "";
  let status = "Disabled";
  let callbacks = 0;
  let lastEnabled: boolean | undefined;
  let lastInactive: string | undefined;
  const trusted = (id: number | undefined, url: string) =>
    !window.isDestroyed() &&
    window.isFocused() &&
    window.isVisible() &&
    id === window.webContents.id &&
    url === window.webContents.getURL() &&
    voice.permissionArmed() &&
    getSettings().voice.enabled;
  const session = window.webContents.session;
  session.setPermissionCheckHandler(
    (wc, permission, _origin, details) =>
      permission === "media" && details.mediaType === "audio" && trusted(wc?.id, details.requestingUrl ?? ""),
  );
  session.setPermissionRequestHandler((wc, permission, callback, details) => {
    callback(
      permission === "media" &&
        details.isMainFrame &&
        "mediaTypes" in details &&
        details.mediaTypes?.length === 1 &&
        details.mediaTypes[0] === "audio" &&
        trusted(wc.id, details.requestingUrl),
    );
  });
  const configure = () => {
    if (stopped || isQuitting()) return;
    const next = getSettings().voice;
    const paused = next.enabled && window.isFocused();
    const waiting = next.enabled && helper && !helper.ready();
    const inactiveStatus = waiting ? "Waiting for native helper" : paused ? "Paused while this window is focused" : "Disabled";
    const desired = next.enabled && !paused && !waiting ? next.shortcut : "";
    if (trace && lastEnabled !== next.enabled) {
      trace("voice-enabled", next.enabled ? "enabled" : "disabled");
      lastEnabled = next.enabled;
    }
    const inactive = desired ? undefined : waiting ? "waiting-for-helper" : paused ? "paused" : "disabled";
    if (inactive && lastInactive !== inactive) trace?.("shortcut-registration", inactive);
    lastInactive = inactive;
    if (desired === accelerator && (desired === "" || globalShortcut.isRegistered(desired))) {
      if (!desired) status = inactiveStatus;
      return;
    }
    status = inactiveStatus;
    if (accelerator) {
      globalShortcut.unregister(accelerator);
      trace?.("shortcut-registration", "unregistered");
    }
    accelerator = desired;
    if (desired) {
      try {
        const registered = globalShortcut.register(desired, () => {
          const callback = trace ? ++callbacks : undefined;
          const context = { callback };
          trace?.("shortcut-callback", undefined, context);
          const blocked = stopped ? "stopped" : isQuitting() ? "quitting" : window.isDestroyed() ? "window-destroyed" :
            window.isFocused() ? "window-focused" : accelerator !== desired ? "stale-registration" :
              helper && !helper.ready() ? "helper-not-ready" : null;
          trace?.("activation-guard", blocked ?? "allowed", context);
          if (blocked) return;
          try {
            pushToTalk(callback);
          } catch (error) {
            trace?.("activation-dispatch-failed", undefined, context);
            throw error;
          }
        });
        status = registered ? "Active" : "Shortcut is already in use. Choose another.";
        trace?.("shortcut-registration", registered ? "registered" : "unavailable");
      } catch {
        status = "Could not register this shortcut. Choose another.";
        trace?.("shortcut-registration", "register-error");
      }
    }
    if (!next.enabled) voice.cancel();
  };
  configure();
  const unsubscribe = subscribe(configure);
  const unsubscribeHelper = helper?.subscribe(configure);
  const cancel = () => {
    voice.suspend();
    if (!window.isDestroyed()) window.webContents.send(IpcChannels.VOICE_SUSPEND);
  };
  window.on("focus", configure);
  window.on("blur", () => {
    cancel();
    configure();
  });
  window.on("hide", cancel);
  window.webContents.on("render-process-gone", () => voice.cancel());
  window.webContents.on("did-start-navigation", () => voice.cancel());
  app.once("before-quit", () => {
    stopped = true;
    voice.cancel();
    if (accelerator) globalShortcut.unregister(accelerator);
    unsubscribe();
    unsubscribeHelper?.();
  });
  return () => status;
}
