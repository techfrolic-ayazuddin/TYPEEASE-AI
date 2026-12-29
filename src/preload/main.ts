/**
 * TypeEase AI - Preload script for the main window.
 *
 * Runs sandboxed with context isolation. Exposes a narrow, typed API through
 * contextBridge. Raw ipcRenderer, Node.js and filesystem access are never exposed.
 */
import { contextBridge, ipcRenderer, type IpcRendererEvent } from "electron";
import { IpcChannels } from "../shared/types/channels";
import type { ElectronAPI } from "../shared/types/ipc";

/** Subscribe to a main -> renderer event; returns an unsubscribe function. */
function subscribe<T>(channel: string, callback: (payload: T) => void): () => void {
  const listener = (_event: IpcRendererEvent, payload: T) => callback(payload);
  ipcRenderer.on(channel, listener);
  return () => {
    ipcRenderer.removeListener(channel, listener);
  };
}

const electronAPI: ElectronAPI = {
  distribution: {
    startupStatus: () => ipcRenderer.invoke(IpcChannels.STARTUP_STATUS),
    updateState: () => ipcRenderer.invoke(IpcChannels.UPDATE_STATE),
    updateAction: action => ipcRenderer.invoke(IpcChannels.UPDATE_ACTION, action),
    onUpdate: callback => subscribe(IpcChannels.UPDATE_CHANGED, callback),
  },
  voice: {
    arm: () => ipcRenderer.invoke(IpcChannels.VOICE_ARM),
    transcribe: (payload) => ipcRenderer.invoke(IpcChannels.VOICE_TRANSCRIBE, payload),
    retry: (payload) => ipcRenderer.invoke(IpcChannels.VOICE_RETRY, payload),
    recovery: () => ipcRenderer.invoke(IpcChannels.VOICE_RECOVERY),
    improve: (payload) => ipcRenderer.invoke(IpcChannels.VOICE_IMPROVE, payload),
    cancel: () => ipcRenderer.invoke(IpcChannels.VOICE_CANCEL),
    copy: (which) => ipcRenderer.invoke(IpcChannels.VOICE_COPY, which),
    shortcutStatus: () => ipcRenderer.invoke(IpcChannels.VOICE_SHORTCUT_STATUS),
    onOpen: (callback) => subscribe(IpcChannels.VOICE_OPEN, callback),
    onSuspend: (callback) => subscribe(IpcChannels.VOICE_SUSPEND, callback),
  },
  app: {
    getInfo: () => ipcRenderer.invoke(IpcChannels.APP_GET_INFO),
    getStatus: () => ipcRenderer.invoke(IpcChannels.APP_GET_STATUS),
    hideToTray: () => ipcRenderer.invoke(IpcChannels.APP_HIDE_TO_TRAY),
    quit: () => ipcRenderer.invoke(IpcChannels.APP_QUIT),
    openLogsFolder: () => ipcRenderer.invoke(IpcChannels.APP_OPEN_LOGS_FOLDER),
    setPause: (action) => ipcRenderer.invoke(IpcChannels.APP_SET_PAUSE, action),
    onStatus: (callback) => subscribe(IpcChannels.APP_STATUS_CHANGED, callback),
    onNavigate: (callback) => subscribe(IpcChannels.APP_NAVIGATE, callback),
  },
  apps: {
    getRules: () => ipcRenderer.invoke(IpcChannels.APPS_GET_RULES),
    setMode: (process, mode) => ipcRenderer.invoke(IpcChannels.APPS_SET_MODE, { process, mode }),
  },
  diagnostics: {
    getAttempts: () => ipcRenderer.invoke(IpcChannels.DIAGNOSTICS_GET_ATTEMPTS),
    clear: () => ipcRenderer.invoke(IpcChannels.DIAGNOSTICS_CLEAR),
    onChange: (callback) => subscribe(IpcChannels.DIAGNOSTICS_CHANGED, callback),
  },
  ai: {
    getState: () => ipcRenderer.invoke(IpcChannels.AI_GET_STATE),
    saveKey: (providerId, key) => ipcRenderer.invoke(IpcChannels.AI_SAVE_KEY, { providerId, key }),
    removeKey: (providerId) => ipcRenderer.invoke(IpcChannels.AI_REMOVE_KEY, { providerId }),
    test: (providerId) => ipcRenderer.invoke(IpcChannels.AI_TEST, { providerId }),
    setActive: (providerId) => ipcRenderer.invoke(IpcChannels.AI_SET_ACTIVE, { providerId }),
    setModel: (providerId, modelId) => ipcRenderer.invoke(IpcChannels.AI_SET_MODEL, { providerId, modelId }),
    setConfig: (providerId, field, value) =>
      ipcRenderer.invoke(IpcChannels.AI_SET_CONFIG, { providerId, field, value }),
    listModels: (providerId, force) => ipcRenderer.invoke(IpcChannels.AI_LIST_MODELS, { providerId, force }),
    onState: (callback) => subscribe(IpcChannels.AI_STATE_CHANGED, callback),
  },
  chatgpt: {
    plan: (command) => {
      if (!["state","cancel"].includes(command.type) && !navigator.userActivation.isActive)
        return Promise.reject(new Error("Use a visible control."));
      return ipcRenderer.invoke(IpcChannels.PLAN_COMMAND, command);
    },
    onPlan: (callback) => subscribe(IpcChannels.PLAN_EVENT, callback),
    getState: () => ipcRenderer.invoke(IpcChannels.CHATGPT_GET_STATE),
    // Only a click or key press may open the browser.
    connect: () =>
      ipcRenderer.invoke(navigator.userActivation.isActive ? IpcChannels.CHATGPT_CONNECT : IpcChannels.CHATGPT_GET_STATE),
    cancel: (attempt) => ipcRenderer.invoke(IpcChannels.CHATGPT_CANCEL, attempt),
    refresh: () => ipcRenderer.invoke(IpcChannels.CHATGPT_REFRESH),
    disconnect: () => ipcRenderer.invoke(IpcChannels.CHATGPT_DISCONNECT),
    forget: () => ipcRenderer.invoke(IpcChannels.CHATGPT_FORGET),
    onState: (callback) => subscribe(IpcChannels.CHATGPT_STATE_CHANGED, callback),
  },
  settings: {
    get: () => ipcRenderer.invoke(IpcChannels.SETTINGS_GET),
    set: (update) => ipcRenderer.invoke(IpcChannels.SETTINGS_SET, update),
    setCaptureShortcut: (accelerator) => ipcRenderer.invoke(IpcChannels.SETTINGS_SET_CAPTURE_SHORTCUT, accelerator),
    reset: () => ipcRenderer.invoke(IpcChannels.SETTINGS_RESET),
    onChange: (callback) => subscribe(IpcChannels.SETTINGS_CHANGED, callback),
  },
  helper: {
    getStatus: () => ipcRenderer.invoke(IpcChannels.HELPER_GET_STATUS),
    onStatus: (callback) => subscribe(IpcChannels.HELPER_STATUS_CHANGED, callback),
    restart: () => ipcRenderer.invoke(IpcChannels.HELPER_RESTART),
  },
  selection: {
    getDebug: () => ipcRenderer.invoke(IpcChannels.SELECTION_GET_DEBUG),
    onDetected: (callback) => subscribe(IpcChannels.SELECTION_DETECTED, callback),
    clear: () => ipcRenderer.invoke(IpcChannels.SELECTION_CLEAR),
    copy: () =>
      navigator.userActivation.isActive ? ipcRenderer.invoke(IpcChannels.SELECTION_COPY) : Promise.resolve(false),
    setStrategy: (strategy) => ipcRenderer.invoke(IpcChannels.SELECTION_SET_STRATEGY, strategy),
  },
  history: {
    list: (params) => ipcRenderer.invoke(IpcChannels.HISTORY_LIST, params),
    get: (id) => ipcRenderer.invoke(IpcChannels.HISTORY_GET, { id }),
    delete: (id) => ipcRenderer.invoke(IpcChannels.HISTORY_DELETE, { id }),
    // Only a click or key press may write to the clipboard.
    copy: (id, field) =>
      navigator.userActivation.isActive ? ipcRenderer.invoke(IpcChannels.HISTORY_COPY, { id, field }) : Promise.resolve(false),
    clear: () => ipcRenderer.invoke(IpcChannels.HISTORY_CLEAR),
    stats: () => ipcRenderer.invoke(IpcChannels.HISTORY_STATS),
  },
  dashboard: {
    getStats: () => ipcRenderer.invoke(IpcChannels.DASHBOARD_GET_STATS),
    getRecent: (historyEnabled) => ipcRenderer.invoke(IpcChannels.DASHBOARD_GET_RECENT, { historyEnabled }),
  },
  log: {
    write: (entry) => ipcRenderer.invoke(IpcChannels.LOG_WRITE, entry),
  },
  dev: {
    toggleDevTools: () => ipcRenderer.invoke(IpcChannels.DEV_TOGGLE_DEVTOOLS),
  },
};

contextBridge.exposeInMainWorld("electronAPI", electronAPI);
