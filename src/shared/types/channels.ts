/**
 * TypeEase AI - IPC channel names.
 *
 * Kept free of runtime dependencies so the sandboxed preload bundle stays tiny.
 * Every channel listed here has a handler in src/main/ipc.ts (or is a main -> renderer event).
 */
export const IpcChannels = {
  STARTUP_STATUS: "startup:status",
  UPDATE_STATE: "update:state",
  UPDATE_ACTION: "update:action",
  UPDATE_CHANGED: "update:changed",
  VOICE_ARM: "voice:arm",
  VOICE_TRANSCRIBE: "voice:transcribe",
  VOICE_RETRY: "voice:retry",
  VOICE_RECOVERY: "voice:recovery",
  VOICE_IMPROVE: "voice:improve",
  VOICE_CANCEL: "voice:cancel",
  VOICE_COPY: "voice:copy",
  VOICE_SHORTCUT_STATUS: "voice:shortcut-status",
  VOICE_OPEN: "voice:open",
  VOICE_SUSPEND: "voice:suspend",
  // Application
  APP_GET_INFO: "app:get-info",
  APP_GET_STATUS: "app:get-status",
  APP_HIDE_TO_TRAY: "app:hide-to-tray",
  APP_QUIT: "app:quit",
  APP_OPEN_LOGS_FOLDER: "app:open-logs-folder",
  /** Stage 3: pause/resume automatic detection. */
  APP_SET_PAUSE: "app:set-pause",
  /** main -> renderer event: Active / Paused / Disabled changed */
  APP_STATUS_CHANGED: "app:status-changed",
  /** main -> renderer event: open a screen (e.g. tray → Settings) */
  APP_NAVIGATE: "app:navigate",

  // Per-app rules (Stage 3)
  APPS_GET_RULES: "apps:get-rules",
  APPS_SET_MODE: "apps:set-mode",

  // Compatibility Lab (Stage 3): recent detection attempts, metadata + optional dev-only preview
  DIAGNOSTICS_GET_ATTEMPTS: "diagnostics:get-attempts",
  DIAGNOSTICS_CLEAR: "diagnostics:clear",
  /** main -> renderer event */
  DIAGNOSTICS_CHANGED: "diagnostics:changed",

  // AI (Stage 5): OpenAI key (write-only from the renderer), connection status, test
  // AI (Stage 7): multi-provider. Keys are write-only from the renderer; status/state is masked.
  AI_GET_STATE: "ai:get-state",
  AI_SAVE_KEY: "ai:save-key",
  AI_REMOVE_KEY: "ai:remove-key",
  AI_TEST: "ai:test",
  AI_SET_ACTIVE: "ai:set-active",
  AI_SET_MODEL: "ai:set-model",
  AI_SET_CONFIG: "ai:set-config",
  AI_LIST_MODELS: "ai:list-models",
  /** main -> renderer event */
  AI_STATE_CHANGED: "ai:state-changed",

  // Sign in with ChatGPT (Stage 15K.1C): development only, see src/main/chatgpt/flag.ts.
  // Every answer is a ChatGptState. No channel returns or accepts a token.
  PLAN_COMMAND: "plan:command",
  PLAN_EVENT: "plan:event",
  CHATGPT_GET_STATE: "chatgpt:get-state",
  CHATGPT_CONNECT: "chatgpt:connect",
  CHATGPT_CANCEL: "chatgpt:cancel",
  CHATGPT_REFRESH: "chatgpt:refresh",
  CHATGPT_DISCONNECT: "chatgpt:disconnect",
  CHATGPT_FORGET: "chatgpt:forget",
  /** main -> renderer event */
  CHATGPT_STATE_CHANGED: "chatgpt:state-changed",

  // Settings
  SETTINGS_GET: "settings:get",
  SETTINGS_SET: "settings:set",
  SETTINGS_SET_CAPTURE_SHORTCUT: "settings:set-capture-shortcut",
  SETTINGS_RESET: "settings:reset",
  /** main -> renderer event */
  SETTINGS_CHANGED: "settings:changed",

  // Native helper (Stage 2)
  HELPER_GET_STATUS: "helper:get-status",
  /** main -> renderer event */
  HELPER_STATUS_CHANGED: "helper:status-changed",
  HELPER_RESTART: "helper:restart",

  // Selection debugging (development builds only; text stays in memory)
  SELECTION_GET_DEBUG: "selection:get-debug",
  /** main -> renderer event (development builds only) */
  SELECTION_DETECTED: "selection:detected",
  SELECTION_CLEAR: "selection:clear",
  SELECTION_COPY: "selection:copy",
  SELECTION_SET_STRATEGY: "selection:set-strategy",

  // Floating selection button window (its own preload)
  /** main -> button event */
  SELECTION_BUTTON_STATE: "selection-button:state",
  SELECTION_BUTTON_ACTIVATE: "selection-button:activate",
  SELECTION_BUTTON_HOVER: "selection-button:hover",
  SELECTION_BUTTON_RESIZE: "selection-button:resize",

  // History (Stage 9)
  HISTORY_LIST: "history:list",
  HISTORY_SEARCH: "history:search",
  HISTORY_GET: "history:get",
  HISTORY_DELETE: "history:delete",
  HISTORY_COPY: "history:copy",
  HISTORY_CLEAR: "history:clear",
  HISTORY_STATS: "history:stats",
  // Dashboard (Stage 9)
  DASHBOARD_GET_STATS: "dashboard:get-stats",
  DASHBOARD_GET_RECENT: "dashboard:get-recent",

  // Logging (renderer -> main)
  LOG_WRITE: "log:write",

  // Development only
  PTT_STATE: "voice-ptt:state",
  PTT_REPORT: "voice-ptt:report",
  PTT_RECOVER: "voice-ptt:recover",
  PTT_REVEAL: "voice-ptt:reveal",
  PTT_COPY_ORIGINAL: "voice-ptt:copy-original",
  PTT_COPY: "voice-ptt:copy",
  PTT_LOCK: "voice-ptt:lock",
  PTT_STOP: "voice-ptt:stop",
  PTT_CANCEL: "voice-ptt:cancel",
  DEV_TOGGLE_DEVTOOLS: "dev:toggle-devtools",
} as const;

export type IpcChannel = (typeof IpcChannels)[keyof typeof IpcChannels];
