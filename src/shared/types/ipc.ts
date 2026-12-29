/**
 * TypeEase AI - Shared IPC types and payload schemas.
 *
 * The single source of truth for the API exposed to the renderer through the preload.
 * Main validates every renderer payload with the schemas below.
 */
import { z } from "zod";
import type { Settings, SettingsUpdate } from "../settings/settings";
import type { AIState, ModelCatalog, ProviderStatus, SaveKeyResult } from "../ai/providers";
import type {
  AppMode,
  AppRuleRow,
  CaptureStrategy,
  DetectionAttempt,
  HelperStatus,
  SelectionDebugState,
  SelectionDetected,
} from "./helper";

export { IpcChannels, type IpcChannel } from "./channels";
export type {
  HistoryEntry,
  HistoryListParams,
  HistoryListResult,
  RetentionPeriod,
  DashboardStats,
  DashboardRecentActivity,
  RecentActivityItem,
} from "./history";
export {
  HistoryListParamsSchema,
  HistoryDeleteParamsSchema,
  HistoryCopyParamsSchema,
  HistoryGetParamsSchema,
  HistorySetEnabledSchema,
  HistorySetRetentionSchema,
  RetentionPeriodSchema,
  RETENTION_LABELS,
} from "./history";
export {
  SettingsSchema,
  SettingsUpdateSchema,
  DEFAULT_SETTINGS,
  type Settings,
  type SettingsUpdate,
} from "../settings/settings";

/** State pushed to the floating selection button. */
export type SelectionButtonState =
  { kind: "idle" } | { kind: "busy" } | { kind: "done" } | { kind: "error"; message: string };

/** API exposed on `window.typeEaseButton` by src/preload/selection-button.ts. */
export interface SelectionButtonAPI {
  onState: (callback: (state: SelectionButtonState) => void) => () => void;
  activate: () => void;
  setHover: (hovering: boolean) => void;
  /** Report the pill width (CSS px) so the window always matches it exactly. */
  resize: (width: number) => void;
}

export interface AppInfo {
  name: string;
  version: string;
  electronVersion: string;
  chromeVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  isPackaged: boolean;
  /** Development build: developer-only panels (Design Preview, Selection Debug) are available. */
  devTools: boolean;
}

/** Selection assistance: active, automatic detection paused, or fully disabled. */
export type AssistantStatus = "active" | "paused" | "disabled";

export interface AppStatus {
  status: AssistantStatus;
  pauseMode: "none" | "timed" | "manual";
  /** Epoch ms when a timed pause ends. */
  pausedUntil: number | null;
}

export type PauseAction = "15m" | "1h" | "manual" | "resume";

export const PauseActionSchema = z.enum(["15m", "1h", "manual", "resume"]);

export const SetAppModeSchema = z
  .object({
    process: z
      .string()
      .min(5)
      .max(128)
      .regex(/^[^\\/:*?"<>|]+\.exe$/i),
    mode: z.enum(["uia-auto", "clipboard-auto", "hotkey-only", "disabled"]).nullable(),
  })
  .strict();

export interface NavigateRequest {
  screen: "dashboard" | "history" | "settings";
  section?: string;
}

export const LogLevelSchema = z.enum(["info", "warn", "error"]);

/** Renderer log entries. Never include user-authored text in `message` or `meta`. */
export const LogEntrySchema = z
  .object({
    level: LogLevelSchema,
    message: z.string().min(1).max(500),
    meta: z.record(z.string(), z.union([z.string().max(500), z.number(), z.boolean(), z.null()])).optional(),
  })
  .strict();

export type LogEntry = z.infer<typeof LogEntrySchema>;

export interface OperationResult {
  ok: boolean;
  error?: string;
}

/** API exposed on `window.electronAPI` by src/preload/main.ts. */
const ProviderIdSchema = z.string().min(1).max(32);
export const SaveAiKeySchema = z.object({ providerId: ProviderIdSchema, key: z.string().max(512) }).strict();
export const AiProviderSchema = z.object({ providerId: ProviderIdSchema }).strict();
export const AiSetModelSchema = z
  .object({ providerId: ProviderIdSchema, modelId: z.string().max(200) })
  .strict();
export const AiSetConfigSchema = z
  .object({ providerId: ProviderIdSchema, field: z.string().max(32), value: z.string().max(2048) })
  .strict();
export const AiListModelsSchema = z
  .object({ providerId: ProviderIdSchema, force: z.boolean().optional() })
  .strict();

export type SetConfigResult = { ok: boolean; error?: string; status: ProviderStatus };

export interface ElectronAPI {
  distribution: {
    startupStatus(): Promise<import("../distribution").StartupStatus>;
    updateState(): Promise<import("../distribution").UpdateState>;
    updateAction(action: import("../distribution").UpdateAction): Promise<import("../distribution").UpdateState>;
    onUpdate(callback: (state: import("../distribution").UpdateState) => void): () => void;
  };
  voice: import("../voice").VoiceAPI;
  app: {
    getInfo: () => Promise<AppInfo>;
    getStatus: () => Promise<AppStatus>;
    hideToTray: () => Promise<void>;
    quit: () => Promise<void>;
    openLogsFolder: () => Promise<OperationResult>;
    setPause: (action: PauseAction) => Promise<AppStatus>;
    onStatus: (callback: (status: AppStatus) => void) => () => void;
    onNavigate: (callback: (request: NavigateRequest) => void) => () => void;
  };
  apps: {
    getRules: () => Promise<AppRuleRow[]>;
    /** mode null = reset to the default rule. */
    setMode: (process: string, mode: AppMode | null) => Promise<AppRuleRow[]>;
  };
  diagnostics: {
    getAttempts: () => Promise<DetectionAttempt[]>;
    clear: () => Promise<void>;
    onChange: (callback: (attempts: DetectionAttempt[]) => void) => () => void;
  };
  /** Stage 7 multi-provider. Keys go in once (saveKey) and never come back: only a masked form. */
  ai: {
    getState: () => Promise<AIState>;
    saveKey: (providerId: string, key: string) => Promise<SaveKeyResult>;
    removeKey: (providerId: string) => Promise<ProviderStatus>;
    test: (providerId: string) => Promise<ProviderStatus>;
    setActive: (providerId: string) => Promise<ProviderStatus>;
    setModel: (providerId: string, modelId: string) => Promise<ProviderStatus>;
    setConfig: (providerId: string, field: string, value: string) => Promise<SetConfigResult>;
    listModels: (providerId: string, force?: boolean) => Promise<ModelCatalog>;
    onState: (callback: (state: AIState) => void) => () => void;
  };
  /** Stage 15K.1C, development only. Says "not available" in every public build. */
  chatgpt: import("../chatgpt").ChatGptAPI;
  settings: {
    get: () => Promise<Settings>;
    set: (update: SettingsUpdate) => Promise<Settings>;
    setCaptureShortcut: (accelerator: string) => Promise<OperationResult>;
    reset: () => Promise<Settings>;
    /** Returns an unsubscribe function. */
    onChange: (callback: (settings: Settings) => void) => () => void;
  };
  helper: {
    getStatus: () => Promise<HelperStatus>;
    onStatus: (callback: (status: HelperStatus) => void) => () => void;
    restart: () => Promise<void>;
  };
  /** Selection debug panel API. Rejects in packaged builds. */
  selection: {
    getDebug: () => Promise<SelectionDebugState>;
    onDetected: (callback: (capture: SelectionDetected & { receivedAt: number }) => void) => () => void;
    clear: () => Promise<void>;
    /** Development builds only. */
    copy: () => Promise<boolean>;
    setStrategy: (strategy: CaptureStrategy) => Promise<void>;
  };
  /** Stage 9: Writing history and usage analytics. */
  history: {
    list: (params: import("./history").HistoryListParams) => Promise<import("./history").HistoryListResult>;
    get: (id: string) => Promise<import("./history").HistoryEntry | null>;
    delete: (id: string) => Promise<boolean>;
    /** Copy a stored text through the native helper. False when nothing was copied. */
    copy: (id: string, field: "original" | "result") => Promise<boolean>;
    clear: () => Promise<void>;
    stats: () => Promise<{ count: number; distinctApps: Array<{ app_id: string; app_name: string }>; distinctModes: string[]; distinctLanguages: string[] }>;
  };
  dashboard: {
    getStats: () => Promise<import("./history").DashboardStats>;
    getRecent: (historyEnabled?: boolean) => Promise<import("./history").DashboardRecentActivity>;
  };
  log: {
    write: (entry: LogEntry) => Promise<void>;
  };
  dev: {
    toggleDevTools: () => Promise<void>;
  };
}
