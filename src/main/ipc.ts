/**
 * TypeEase AI - IPC handlers.
 *
 * Every handler checks that the call comes from the main window's top frame and the
 * expected origin, and validates renderer payloads with Zod before acting on them.
 */
import { app, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import {
  IpcChannels,
  LogEntrySchema,
  type AppInfo,
  type AppStatus,
  type OperationResult,
  type Settings,
} from "../shared/types/ipc";
import {
  type AppRuleRow,
  CaptureStrategySchema,
  type DetectionAttempt,
  type HelperStatus,
  type SelectionDebugState,
} from "../shared/types/helper";
import {
  AiListModelsSchema,
  AiProviderSchema,
  AiSetConfigSchema,
  AiSetModelSchema,
  PauseActionSchema,
  SaveAiKeySchema,
  SetAppModeSchema,
  type SetConfigResult,
  HistoryListParamsSchema,
  HistoryDeleteParamsSchema,
  HistoryGetParamsSchema,
} from "../shared/types/ipc";
import type { HistoryRepository } from "./storage/history-repo";
import type { UsageRepository } from "./storage/usage-repo";
import type { AIState, ModelCatalog, ProviderStatus, SaveKeyResult } from "../shared/ai/providers";
import type { AIManager } from "./ai/ai-manager";
import {
  getSettings,
  resetSettings,
  subscribeToSettings,
  updateInternal,
  updateSetting,
} from "./utils/settings";
import type { HelperSupervisor } from "./helper/helper-supervisor";
import type { SelectionCoordinator } from "./selection/selection-coordinator";
import type { DetectionController } from "./selection/detection-controller";
import { PolicyEngine, normalizeProcess } from "./selection/policy-engine";
import { hideMainWindow, quitApp } from "./app/lifecycle";
import { getLogsDirectory, logger } from "./utils/logging";

const CURRENT_STAGE = 9;

let mainWindowRef: BrowserWindow | null = null;

function isTrustedUrl(url: string): boolean {
  if (url.startsWith("file://")) return true;
  const devServer = process.env.ELECTRON_RENDERER_URL;
  if (app.isPackaged || !devServer) return false;
  try {
    return new URL(url).origin === new URL(devServer).origin;
  } catch {
    return false;
  }
}

function assertTrustedSender(event: IpcMainInvokeEvent): void {
  const window = mainWindowRef;
  const frame = event.senderFrame;
  if (
    !window ||
    window.isDestroyed() ||
    event.sender.id !== window.webContents.id ||
    !frame ||
    frame !== event.sender.mainFrame ||
    !isTrustedUrl(frame.url)
  ) {
    throw new Error("IPC request rejected");
  }
}

type Handler = (event: IpcMainInvokeEvent, payload: unknown) => unknown;

function handle(channel: string, handler: Handler): void {
  ipcMain.removeHandler(channel);
  ipcMain.handle(channel, async (event, payload: unknown) => {
    assertTrustedSender(event);
    try {
      return await handler(event, payload);
    } catch (error) {
      logger.warn("IPC handler failed", { channel, error: String(error) });
      throw error;
    }
  });
}

export interface IpcServices {
  helper: HelperSupervisor;
  selection: SelectionCoordinator;
  detection: DetectionController;
  policy: PolicyEngine;
  /** Re-send the current configuration to the helper (after a strategy change). */
  reconfigureHelper: () => Promise<void>;
  /** Stage 5: OpenAI key, status and connection test. */
  ai: AIManager;
  /** Stage 9: history and usage repos (null until async DB init completes). */
  getHistoryRepo: () => HistoryRepository | null;
  getUsageRepo: () => UsageRepository | null;
}

/** Developer-only endpoints refuse to run in packaged builds. */
function assertDevelopment(): void {
  if (app.isPackaged) throw new Error("Not available in this build");
}

export function setupIpcHandlers(window: BrowserWindow, services: IpcServices): void {
  mainWindowRef = window;

  // ---- AI (Stage 7): multi-provider -----------------------------------------
  // Keys travel renderer → main once; responses carry only the masked form. Never logged.
  const ai = services.ai;
  handle(IpcChannels.AI_GET_STATE, (): AIState => ai.state());
  handle(IpcChannels.AI_SAVE_KEY, (_event, payload): SaveKeyResult => {
    const parsed = SaveAiKeySchema.safeParse(payload);
    if (!parsed.success) {
      const providerId =
        payload && typeof payload === "object" && "providerId" in payload
          ? String(payload.providerId)
          : "openai";
      return { ok: false, error: "Enter an API key.", status: ai.statusOf(providerId) };
    }
    return ai.saveKey(parsed.data.providerId, parsed.data.key);
  });
  handle(IpcChannels.AI_REMOVE_KEY, (_event, payload): ProviderStatus => {
    return ai.removeKey(AiProviderSchema.parse(payload).providerId);
  });
  handle(IpcChannels.AI_TEST, (_event, payload): Promise<ProviderStatus> => {
    return ai.testConnection(AiProviderSchema.parse(payload).providerId);
  });
  handle(IpcChannels.AI_SET_ACTIVE, (_event, payload): ProviderStatus => {
    return ai.setActive(AiProviderSchema.parse(payload).providerId);
  });
  handle(IpcChannels.AI_SET_MODEL, (_event, payload): ProviderStatus => {
    const p = AiSetModelSchema.parse(payload);
    return ai.setModel(p.providerId, p.modelId);
  });
  handle(IpcChannels.AI_SET_CONFIG, (_event, payload): SetConfigResult => {
    const p = AiSetConfigSchema.parse(payload);
    return ai.setConfig(p.providerId, p.field, p.value);
  });
  handle(IpcChannels.AI_LIST_MODELS, (_event, payload): Promise<ModelCatalog> => {
    const p = AiListModelsSchema.parse(payload);
    return ai.discover(p.providerId, p.force ?? false);
  });
  ai.on("state", (state) => {
    if (!window.isDestroyed()) window.webContents.send(IpcChannels.AI_STATE_CHANGED, state);
  });

  // ---- Application -------------------------------------------------------
  handle(IpcChannels.APP_GET_INFO, (): AppInfo => ({
    name: "TypeEase AI",
    version: app.getVersion(),
    electronVersion: process.versions.electron,
    chromeVersion: process.versions.chrome,
    nodeVersion: process.versions.node,
    platform: process.platform,
    arch: process.arch,
    isPackaged: app.isPackaged,
    stage: CURRENT_STAGE,
    devTools: !app.isPackaged,
  }));

  // Stage 1: the assistant is always "active"; pausing arrives with the writing features.
  handle(IpcChannels.APP_GET_STATUS, (): AppStatus => services.detection.status);
  handle(IpcChannels.APP_SET_PAUSE, (_event, payload): AppStatus => {
    const parsed = PauseActionSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid pause action");
    return services.detection.pause(parsed.data);
  });
  services.detection.on("status", (status) => {
    if (mainWindowRef && !mainWindowRef.isDestroyed()) {
      mainWindowRef.webContents.send(IpcChannels.APP_STATUS_CHANGED, status);
    }
  });

  // ---- Per-app rules (Settings → Apps) ---------------------------------------
  const rows = (): AppRuleRow[] => services.policy.rows(getSettings().selection.knownApps);
  handle(IpcChannels.APPS_GET_RULES, rows);
  handle(IpcChannels.APPS_SET_MODE, (_event, payload): AppRuleRow[] => {
    const parsed = SetAppModeSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid app rule");
    const process = normalizeProcess(parsed.data.process);
    PolicyEngine.assertEditable(process);
    updateInternal((draft) => {
      const rules = { ...draft.selection.appRules };
      if (parsed.data.mode === null) delete rules[process];
      else rules[process] = parsed.data.mode;
      draft.selection.appRules = rules;
    }, "app rule changed");
    logger.info("App rule changed", { process, mode: parsed.data.mode ?? "default" });
    return rows();
  });

  // ---- Compatibility Lab ------------------------------------------------------
  handle(IpcChannels.DIAGNOSTICS_GET_ATTEMPTS, (): DetectionAttempt[] =>
    services.selection.detectionAttempts(),
  );
  handle(IpcChannels.DIAGNOSTICS_CLEAR, () => services.selection.clearAttempts());

  handle(IpcChannels.APP_HIDE_TO_TRAY, () => hideMainWindow());

  handle(IpcChannels.APP_QUIT, () => quitApp());

  handle(IpcChannels.APP_OPEN_LOGS_FOLDER, async (): Promise<OperationResult> => {
    const error = await shell.openPath(getLogsDirectory());
    return error ? { ok: false, error } : { ok: true };
  });

  // ---- Settings -----------------------------------------------------------
  handle(IpcChannels.SETTINGS_GET, (): Settings => getSettings());
  handle(IpcChannels.SETTINGS_SET, (_event, update): Settings => updateSetting(update));
  handle(IpcChannels.SETTINGS_RESET, (): Settings => resetSettings());

  subscribeToSettings((settings) => {
    if (mainWindowRef && !mainWindowRef.isDestroyed()) {
      mainWindowRef.webContents.send(IpcChannels.SETTINGS_CHANGED, settings);
    }
  });

  // ---- Native helper ------------------------------------------------------
  handle(IpcChannels.HELPER_GET_STATUS, (): HelperStatus => services.helper.status);
  handle(IpcChannels.HELPER_RESTART, () => services.helper.restart());
  services.helper.on("status", (status) => {
    if (mainWindowRef && !mainWindowRef.isDestroyed()) {
      mainWindowRef.webContents.send(IpcChannels.HELPER_STATUS_CHANGED, status);
    }
  });

  // ---- Selection debugging (development only) --------------------------------
  handle(IpcChannels.SELECTION_GET_DEBUG, (): SelectionDebugState => {
    assertDevelopment();
    return services.selection.debugState();
  });
  handle(IpcChannels.SELECTION_CLEAR, () => {
    assertDevelopment();
    services.selection.clear();
  });
  handle(IpcChannels.SELECTION_SET_STRATEGY, async (_event, payload) => {
    assertDevelopment();
    const parsed = CaptureStrategySchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid capture strategy");
    services.selection.setStrategy(parsed.data);
    await services.reconfigureHelper();
  });

  // ---- History (Stage 9) -------------------------------------------------
  // All text operations stay in main; renderer receives only serialized rows.
  handle(IpcChannels.HISTORY_LIST, (_event, payload) => {
    const repo = services.getHistoryRepo();
    if (!repo) return { entries: [], total: 0, hasMore: false };
    const parsed = HistoryListParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history list params");
    return repo.list(parsed.data);
  });

  handle(IpcChannels.HISTORY_GET, (_event, payload) => {
    const repo = services.getHistoryRepo();
    if (!repo) return null;
    const parsed = HistoryGetParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history get params");
    return repo.getById(parsed.data.id);
  });

  handle(IpcChannels.HISTORY_DELETE, (_event, payload) => {
    const repo = services.getHistoryRepo();
    if (!repo) return false;
    const parsed = HistoryDeleteParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history delete params");
    return repo.deleteById(parsed.data.id);
  });

  handle(IpcChannels.HISTORY_CLEAR, () => {
    const repo = services.getHistoryRepo();
    if (!repo) return;
    repo.clearAll();
  });

  handle(IpcChannels.HISTORY_STATS, () => {
    const repo = services.getHistoryRepo();
    if (!repo) return { count: 0, distinctApps: [], distinctModes: [], distinctLanguages: [] };
    return {
      count: repo.count(),
      distinctApps: repo.distinctApps(),
      distinctModes: repo.distinctModes(),
      distinctLanguages: repo.distinctLanguages(),
    };
  });

  // ---- Dashboard (Stage 9) -----------------------------------------------
  handle(IpcChannels.DASHBOARD_GET_STATS, () => {
    const repo = services.getUsageRepo();
    if (!repo) {
      return {
        totalImprovements: 0,
        thisWeek: 0,
        wordsImproved: 0,
        topLanguage: null,
        languageBreakdown: [],
      };
    }
    return repo.getStats();
  });

  handle(IpcChannels.DASHBOARD_GET_RECENT, (_event, payload) => {
    const usageRepo = services.getUsageRepo();
    const historyEnabled = getSettings().privacy.keepHistory && services.getHistoryRepo() !== null;
    const limit =
      payload && typeof payload === "object" && "limit" in payload && typeof payload.limit === "number"
        ? payload.limit
        : 10;
    if (!usageRepo) return { items: [], historyEnabled: false };
    return usageRepo.getRecentActivity(historyEnabled, limit);
  });

  // ---- Logging -----------------------------------------------------------
  handle(IpcChannels.LOG_WRITE, (_event, payload) => {
    const parsed = LogEntrySchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid log entry");
    const { level, message, meta } = parsed.data;
    logger[level](`[renderer] ${message}`, meta);
  });

  // ---- Development ---------------------------------------------------------
  handle(IpcChannels.DEV_TOGGLE_DEVTOOLS, () => {
    if (!app.isPackaged) mainWindowRef?.webContents.toggleDevTools();
  });

  logger.info("IPC handlers initialized");
}
