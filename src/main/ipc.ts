/**
 * TypeEase AI - IPC handlers.
 *
 * Every handler checks that the call comes from the main window's top frame and the
 * expected origin, and validates renderer payloads with Zod before acting on them.
 */
import { app, globalShortcut, ipcMain, shell, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { SettingsUpdateSchema } from "../shared/settings/settings";
import { z } from "zod";
import { DEFAULT_CAPTURE_SHORTCUT, validateCaptureShortcut } from "../shared/capture-shortcut";
import { VoiceAudioSchema, VoiceImproveSchema, VoiceRetrySchema } from "../shared/voice";
import type { VoiceSession } from "./voice/voice-session";
import { bindVoiceOverlay } from "./voice/overlay-ipc";
import type { PttController } from "./voice/ptt-controller";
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
  HistoryCopyParamsSchema,
  HistoryGetParamsSchema,
} from "../shared/types/ipc";
import type { HistoryRepository } from "./storage/history-repo";
import type { UsageRepository } from "./storage/usage-repo";
import type { AIState, ModelCatalog, ProviderStatus, SaveKeyResult } from "../shared/ai/providers";
import type { AIManager } from "./ai/ai-manager";
import type { ChatGptAccount } from "./chatgpt/account";
import { bindChatGptIpc } from "./chatgpt/ipc";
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
import { hideMainWindow, quitApp, isAppQuitting } from "./app/lifecycle";
import type { StartupStatus, UpdateState, UpdateAction } from "../shared/distribution";
import { getLogsDirectory, logger } from "./utils/logging";


export function setupVoiceOverlayIpc(window: BrowserWindow, url: string, controller: PttController): void {
  bindVoiceOverlay(window,url,controller,isAppQuitting);
}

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
    if (isAppQuitting() && channel !== IpcChannels.APP_QUIT) throw new Error("Application is closing");
    try {
      return await handler(event, payload);
    } catch (error) {
      logger.warn("IPC handler failed", { channel });
      throw error;
    }
  });
}

export interface IpcServices {
  startupStatus: () => StartupStatus;
  updateState: () => UpdateState;
  updateAction: (action: UpdateAction) => Promise<UpdateState>;
  voice: VoiceSession;
  extendedManual?: () => Promise<{ session: string; overlay: boolean }> | undefined;
  voiceShortcutStatus: () => string;
  helper: HelperSupervisor;
  selection: SelectionCoordinator;
  detection: DetectionController;
  policy: PolicyEngine;
  /** Re-send the current configuration to the helper (after a strategy change). */
  reconfigureHelper: () => Promise<void>;
  /** Stage 5: OpenAI key, status and connection test. */
  ai: AIManager;
  /** Stage 15K.1C, development only. Null when Sign in with ChatGPT is switched off. */
  chatgpt: ChatGptAccount | null;
  guard?: ReturnType<typeof import("./ai/plan-preferences").disabledRoutes>;
  planPanel?: import("./chatgpt/plan-panel").PlanPanel;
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
  handle(IpcChannels.STARTUP_STATUS, (_e, payload) => {
    z.undefined().parse(payload);
    return services.startupStatus();
  });
  handle(IpcChannels.UPDATE_STATE, (_e, payload) => {
    z.undefined().parse(payload);
    return services.updateState();
  });
  handle(IpcChannels.UPDATE_ACTION, (_e, payload) => {
    return services.updateAction(z.enum(["check", "download", "cancel", "install"]).parse(payload));
  });
  handle(IpcChannels.VOICE_ARM, () => {
    if (!window.isFocused() || !window.isVisible()) throw new Error("Open voice typing before recording.");
    return services.extendedManual?.() ?? services.voice.arm();
  });
  handle(IpcChannels.VOICE_TRANSCRIBE, (_e, payload) => {
    const parsed = VoiceAudioSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: "The recording could not be used. Record again." };
    // The user switched windows while the recorder was finishing. Hold the clip in memory; send nothing.
    if (!window.isFocused() || !window.isVisible()) return services.voice.keep(parsed.data);
    return services.voice.transcribe(parsed.data);
  });
  handle(IpcChannels.VOICE_RETRY, (_e, payload) => {
    const { session, confirmCharge } = VoiceRetrySchema.parse(payload);
    if (!window.isFocused() || !window.isVisible())
      return { ok: false, error: "Go back to the TypeEase AI window, then try again.", recovery: services.voice.recovery };
    return services.voice.retry(session, confirmCharge);
  });
  handle(IpcChannels.VOICE_RECOVERY, (_e, payload) => {
    z.undefined().parse(payload);
    return services.voice.recovery ?? null;
  });
  handle(IpcChannels.VOICE_IMPROVE, (_e, payload) => {
    const parsed = VoiceImproveSchema.safeParse(payload);
    if (!parsed.success) return { ok: false, error: "Check your custom instructions." };
    if (!window.isFocused() || !window.isVisible()) return { ok: false, error: "Go back to the TypeEase AI window, then try again." };
    return services.voice.improve(parsed.data);
  });
  handle(IpcChannels.VOICE_CANCEL, () => services.voice.cancel());
  handle(IpcChannels.VOICE_COPY, (_e, which) => {
    if (which !== "original" && which !== "result") return false;
    return services.voice.copy(which);
  });
  handle(IpcChannels.VOICE_SHORTCUT_STATUS, () => services.voiceShortcutStatus());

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
  bindChatGptIpc(
    handle,
    {
      inFront: () => window.isFocused() && window.isVisible(),
      send: (channel, state) => {
        if (!window.isDestroyed()) window.webContents.send(channel, state);
      },
    },
    services.chatgpt,
    !!services.guard,
  );
  const panel = services.planPanel;
  if (services.guard)
    handle(IpcChannels.PLAN_COMMAND, (_event, payload) =>
      services.guard?.(payload, window.isFocused() && window.isVisible()),
    );
  if (services.chatgpt && panel) {
    panel.subscribe(event => {
      if (!window.isDestroyed()) window.webContents.send(IpcChannels.PLAN_EVENT, event);
    });
    handle(IpcChannels.PLAN_COMMAND, (_event, payload) => panel.run(
      payload, window.isFocused() && window.isVisible(), () => shell.openExternal("https://chatgpt.com/settings/usage"),
    ));
  }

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
  handle(IpcChannels.SETTINGS_SET, (_event, update): Settings => {
    const parsed = SettingsUpdateSchema.safeParse(update);
    if (parsed.success && parsed.data.path === "voice") {
      // Global voice bindings are suspended in Settings. Probe availability before persisting.
      const previous = getSettings().voice;
      for (const field of ["shortcut", "handsFreeShortcut"] as const) {
        const key = parsed.data.value[field];
        if (!key || key === previous[field]) continue;
        try {
          if (!globalShortcut.register(key, () => {})) throw new Error();
          globalShortcut.unregister(key);
        } catch {
          throw new Error("Voice shortcut unavailable");
        }
      }
    }
    return updateSetting(update);
  });
  handle(IpcChannels.SETTINGS_SET_CAPTURE_SHORTCUT, async (_event, payload): Promise<OperationResult> => {
    const validate = () => validateCaptureShortcut(payload, getSettings().voice.shortcut, getSettings().voice.handsFreeShortcut);
    const shortcut = validate();
    if (!shortcut.ok) return { ok: false, error: shortcut.message };
    let validationError: string | undefined;
    const error = await services.helper.changeCaptureShortcut(shortcut.accelerator, () => {
      // Voice settings can change while the helper is checking Windows registration.
      const latest = validate();
      if (!latest.ok) {
        validationError = latest.message;
        throw new Error(latest.message);
      }
      updateInternal((draft) => {
        draft.selection.captureShortcut = shortcut.accelerator;
      }, "capture-shortcut");
    });
    return error ? { ok: false, error: validationError ?? error } : { ok: true };
  });
  handle(IpcChannels.SETTINGS_RESET, async (): Promise<Settings> => {
    if (getSettings().selection.captureShortcut === DEFAULT_CAPTURE_SHORTCUT) return resetSettings();
    const error = await services.helper.changeCaptureShortcut(DEFAULT_CAPTURE_SHORTCUT, resetSettings);
    if (error) throw new Error(error);
    return getSettings();
  });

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
  handle(IpcChannels.SELECTION_COPY, async (): Promise<boolean> => {
    assertDevelopment();
    const text = services.selection.debugState().latest?.text;
    return text ? services.helper.copyText(text).catch(() => false) : false;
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
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
    const parsed = HistoryListParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history list params");
    return repo.list(parsed.data);
  });

  handle(IpcChannels.HISTORY_GET, (_event, payload) => {
    const repo = services.getHistoryRepo();
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
    const parsed = HistoryGetParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history get params");
    return repo.getById(parsed.data.id);
  });

  handle(IpcChannels.HISTORY_DELETE, (_event, payload) => {
    const repo = services.getHistoryRepo();
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
    const parsed = HistoryDeleteParamsSchema.safeParse(payload);
    if (!parsed.success) throw new Error("Invalid history delete params");
    return repo.deleteById(parsed.data.id);
  });

  // Main looks the text up by entry, so the renderer can never choose what reaches the clipboard.
  handle(IpcChannels.HISTORY_COPY, async (_event, payload): Promise<boolean> => {
    const { id, field } = HistoryCopyParamsSchema.parse(payload);
    if (!window.isFocused() || !window.isVisible()) return false;
    const entry = services.getHistoryRepo()?.getById(id);
    const text = field === "original" ? entry?.original_text : entry?.result_text;
    return text ? services.helper.copyText(text).catch(() => false) : false;
  });

  handle(IpcChannels.HISTORY_CLEAR, () => {
    const repo = services.getHistoryRepo();
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
    repo.clearAll();
  });

  handle(IpcChannels.HISTORY_STATS, () => {
    const repo = services.getHistoryRepo();
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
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
    if (!repo) throw new Error("DATABASE_UNAVAILABLE");
    return repo.getStats();
  });

  handle(IpcChannels.DASHBOARD_GET_RECENT, (_event, payload) => {
    const usageRepo = services.getUsageRepo();
    const historyEnabled = getSettings().privacy.keepHistory && services.getHistoryRepo() !== null;
    const limit =
      payload && typeof payload === "object" && "limit" in payload && typeof payload.limit === "number"
        ? payload.limit
        : 10;
    if (!usageRepo || (getSettings().privacy.keepHistory && !historyEnabled)) throw new Error("DATABASE_UNAVAILABLE");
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
