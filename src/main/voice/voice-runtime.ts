/** Foreground-only microphone permission and conflict-aware voice shortcut, with foreground configuration pause. */
import { app, globalShortcut, type BrowserWindow } from "electron";
import { IpcChannels } from "../../shared/types/channels";
import type { Settings } from "../../shared/settings/settings";
import { grantMicrophone } from "../windows/session-permissions";
import type { VoiceSuspendReason } from "../../shared/voice";
import type { VoiceSession } from "./voice-session";
import type { VoiceDiagnosticTrace } from "./hold-diagnostics";

export function installVoiceRuntime(
  window: BrowserWindow,
  voice: VoiceSession,
  getSettings: () => Settings,
  subscribe: (cb: (s: Settings) => void) => () => void,
  pushToTalk: (callback?: number, handsFree?: boolean) => void,
  isQuitting: () => boolean = () => false,
  helper?: { ready: () => boolean; subscribe: (cb: () => void) => () => void },
  trace?: VoiceDiagnosticTrace,
): () => string {
  let stopped = false;
  const registered = new Map<string, { handsFree: boolean }>();
  let status = "Off";
  let callbacks = 0;
  let lastEnabled: boolean | undefined;
  let lastInactive: string | undefined;
  const trusted = (url: string) =>
    !window.isDestroyed() &&
    window.isFocused() &&
    window.isVisible() &&
    url === window.webContents.getURL() &&
    voice.permissionArmed() &&
    getSettings().voice.enabled;
  grantMicrophone(window.webContents, trusted);
  const configure = () => {
    if (stopped || isQuitting()) return;
    const next = getSettings().voice;
    const paused = next.enabled && window.isFocused();
    const waiting = next.enabled && helper && !helper.ready();
    const inactiveStatus = waiting ? "Starting…" : paused ? "Paused while you use this window" : "Off";
    const desired = new Map<string, boolean>();
    if (next.enabled && !paused && !waiting) {
      if (next.shortcut) desired.set(next.shortcut, false);
      if (next.handsFreeShortcut && next.handsFreeShortcut !== next.shortcut) desired.set(next.handsFreeShortcut, true);
    }
    if (trace && lastEnabled !== next.enabled) {
      trace("voice-enabled", next.enabled ? "enabled" : "disabled");
      lastEnabled = next.enabled;
    }
    const inactive = desired.size ? undefined : waiting ? "waiting-for-helper" : paused ? "paused" : "disabled";
    if (inactive && lastInactive !== inactive) trace?.("shortcut-registration", inactive);
    lastInactive = inactive;
    status = inactiveStatus;
    for (const [key, binding] of registered) {
      if (desired.get(key) === binding.handsFree && globalShortcut.isRegistered(key)) continue;
      registered.delete(key);
      globalShortcut.unregister(key);
      trace?.("shortcut-registration", "unregistered");
    }
    if (desired.size) status = "Active";
    for (const [key, handsFree] of desired) {
      if (registered.has(key)) continue;
      const binding = { handsFree };
      try {
        const ok = globalShortcut.register(key, () => {
          const callback = trace ? ++callbacks : undefined;
          const context = { callback };
          trace?.("shortcut-callback", undefined, context);
          const blocked = stopped ? "stopped" : isQuitting() ? "quitting" : window.isDestroyed() ? "window-destroyed" :
            window.isFocused() ? "window-focused" : registered.get(key) !== binding ? "stale-registration" :
              helper && !helper.ready() ? "helper-not-ready" : null;
          trace?.("activation-guard", blocked ?? "allowed", context);
          if (blocked) return;
          try {
            if (handsFree) pushToTalk(callback, true);
            else pushToTalk(callback);
          } catch (error) {
            trace?.("activation-dispatch-failed", undefined, context);
            throw error;
          }
        });
        if (ok) registered.set(key, binding);
        else status = (handsFree ? "Hands-free: " : "") + "Another program already uses this shortcut. Choose another one.";
        trace?.("shortcut-registration", ok ? "registered" : "unavailable");
      } catch {
        status = "Windows did not accept this shortcut. Choose another one.";
        trace?.("shortcut-registration", "register-error");
      }
    }
    if (!next.enabled) voice.cancel();
  };
  configure();
  const unsubscribe = subscribe(configure);
  const unsubscribeHelper = helper?.subscribe(configure);
  const send = (reason: VoiceSuspendReason) => {
    if (!window.isDestroyed()) window.webContents.send(IpcChannels.VOICE_SUSPEND, reason);
  };
  // Leaving the window ends capture. The recorded part waits in memory; lock, sleep and quit wipe it.
  const interrupt = () => {
    voice.interrupt();
    send("focus");
  };
  const discard = () => {
    voice.suspend();
    send("discard");
  };
  window.on("focus", configure);
  window.on("blur", () => {
    interrupt();
    configure();
  });
  window.on("hide", interrupt);
  window.webContents.on("render-process-gone", () => voice.cancel());
  window.webContents.on("did-start-navigation", () => voice.cancel());
  app.once("before-quit", () => {
    stopped = true;
    discard();
    voice.cancel();
    for (const key of registered.keys()) globalShortcut.unregister(key);
    registered.clear();
    unsubscribe();
    unsubscribeHelper?.();
  });
  return () => status;
}
