/**
 * TypeEase AI - Main process entry point.
 */
import { app, dialog, Menu, net, safeStorage } from "electron";
import { createMainWindow, applyInterfaceScale } from "./windows/main-window";
import { SelectionButtonWindow } from "./windows/selection-button-window";
import { initializeAppLifecycle, setMainWindow, showMainWindow, getMainWindow } from "./app/lifecycle";
import { initializeSingleInstance } from "./app/single-instance";
import { initializeTray, destroyTray, updateTray } from "./app/tray";
import { setupIpcHandlers } from "./ipc";
import { logger, logShutdown, logStartupInfo } from "./utils/logging";
import { getSettings, initializeSettings, subscribeToSettings, updateInternal } from "./utils/settings";
import { HelperSupervisor } from "./helper/helper-supervisor";
import { SelectionCoordinator } from "./selection/selection-coordinator";
import { PolicyEngine, normalizeProcess } from "./selection/policy-engine";
import { DetectionController } from "./selection/detection-controller";
import { buildHelperConfig } from "./selection/helper-config";
import { PopupWindow, cursorPhysical, physicalDisplays } from "./windows/popup-window";
import { PopupController } from "./popup/popup-controller";
import { ApplyFlow } from "./selection/apply-flow";
import { MockAIProvider, DEFAULT_TIMING } from "./ai/providers/mock-provider";
import { AIService } from "./ai/ai-service";
import { AIManager, type ManagerSettings } from "./ai/ai-manager";
import { MODELS } from "./ai/config/models";
import { SecretStore } from "./storage/secret-store";
import { electronSecretPersistence } from "./storage/secret-persistence";
import { warmUpDetector } from "./language/detector";
import { IpcChannels } from "../shared/types/channels";
import type { Settings } from "../shared/settings/settings";
import { initDb, closeDb } from "./storage/db";
import { HistoryRepository } from "./storage/history-repo";
import { UsageRepository } from "./storage/usage-repo";

const APP_ID = "com.typeease.ai";
const KNOWN_APPS_LIMIT = 40;

// Development/E2E only: isolate profile (settings, logs, single-instance lock) in another folder.
if (!app.isPackaged && process.env.TYPEEASE_USER_DATA_DIR) {
  app.setPath("userData", process.env.TYPEEASE_USER_DATA_DIR);
}

/** Register/unregister launch at Windows sign-in. Skipped in development to avoid registering electron.exe. */
function applyLoginItem(settings: Settings): void {
  if (!app.isPackaged) {
    logger.debug("Launch at startup not applied in development");
    return;
  }
  app.setLoginItemSettings({ openAtLogin: settings.general.launchAtStartup });
}

if (!initializeSingleInstance()) {
  // Another instance owns the lock; it receives "second-instance" and focuses itself.
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  initializeAppLifecycle();

  let helper: HelperSupervisor | null = null;
  let helperStopped = false;

  // Stage 9: shared DB handles (null until async init completes).
  let historyRepo: HistoryRepository | null = null;
  let usageRepo: UsageRepository | null = null;

  app.whenReady().then(() => {
    logStartupInfo();
    const settings = initializeSettings();
    applyLoginItem(settings);

    // Stage 9: initialize SQLite database asynchronously; app continues if DB fails (graceful degradation).
    void initDb(app.getPath("userData"))
      .then((db) => {
        historyRepo = new HistoryRepository(db);
        usageRepo = new UsageRepository(db);
        // Apply retention on startup.
        historyRepo.applyRetention(getSettings().privacy.historyRetention);
        logger.info("Database ready");
      })
      .catch((err: unknown) => {
        logger.warn("Database init failed — history and analytics disabled", { error: String(err) });
      });

    // No application menu: removes default reload/devtools accelerators from production.
    Menu.setApplicationMenu(null);

    const mainWindow = createMainWindow();
    setMainWindow(mainWindow);

    // ---- Stage 2/3: native helper, per-app policy, pause state, selection coordination ----
    const policy = new PolicyEngine(() => getSettings().selection.appRules);
    const detection = new DetectionController(getSettings, updateInternal);
    detection.initialize();

    let coordinator: SelectionCoordinator | null = null;
    const helperConfigNow = () =>
      buildHelperConfig(getSettings(), policy, coordinator?.captureStrategy ?? "auto", {
        includePreview: !app.isPackaged, // ≤ 40-char previews for the Compatibility Lab: development only
        now: Date.now(),
      });

    const supervisor = new HelperSupervisor(helperConfigNow());
    helper = supervisor;
    const button = new SelectionButtonWindow(() => void coordinator?.activateButton());

    // ---- Stage 5: AI engine (OpenAI Responses API, BYOK key encrypted with Windows) ----
    // Development/E2E only (packaged builds always use api.openai.com with the Responses API):
    //   TYPEEASE_AI_PROVIDER=mock         → the local mock provider (no network).
    //   TYPEEASE_AI_PROVIDER=compatible   → an OpenAI-compatible Chat Completions endpoint (OpenRouter,
    //                                        RunCrate, local servers), with TYPEEASE_OPENAI_BASE_URL and
    //                                        TYPEEASE_AI_MODEL. The key is still entered in Settings → AI.
    //   TYPEEASE_OPENAI_BASE_URL          → point the SDK at a test/BYO server.
    //   TYPEEASE_AI_PROVIDER=mock         → the local mock provider (no network).
    //   TYPEEASE_AI_PROVIDER=compatible   → pre-selects the "custom" provider from TYPEEASE_OPENAI_BASE_URL +
    //                                        TYPEEASE_AI_MODEL (key entered in Settings → AI → Custom).
    //   TYPEEASE_OPENAI_BASE_URL          → also points the OpenAI client at a Responses-API test server.
    const envProvider = !app.isPackaged ? process.env.TYPEEASE_AI_PROVIDER : undefined;
    const useMock = envProvider === "mock";
    const managerSettings: ManagerSettings = {
      getActiveProvider: () => getSettings().ai.activeProvider,
      getModel: (id) => getSettings().ai.models[id],
      getConfig: (id) => getSettings().ai.config[id] ?? {},
      setActiveProvider: (id) => updateInternal((d) => void (d.ai.activeProvider = id), "ai active provider"),
      setModel: (id, modelId) =>
        updateInternal((d) => void (d.ai.models = { ...d.ai.models, [id]: modelId }), "ai model"),
      setConfig: (id, config) =>
        updateInternal((d) => void (d.ai.config = { ...d.ai.config, [id]: config }), "ai config"),
    };
    const aiManager = new AIManager({
      secrets: new SecretStore(safeStorage, electronSecretPersistence),
      settings: managerSettings,
      online: () => net.isOnline(),
      logger,
      fetchFn: (input, init) => net.fetch(input instanceof URL ? input.toString() : input, init),
      allowLocalHttp: !app.isPackaged,
      openAiModel: () => MODELS[getSettings().ai.modelTier],
      providerMode: useMock ? "mock" : envProvider === "compatible" ? "compatible" : "normal",
      devOpenAiBaseURL: !app.isPackaged ? process.env.TYPEEASE_OPENAI_BASE_URL || undefined : undefined,
    });
    // Dev: pre-select the custom provider from env (the BYO OpenAI-compatible flow).
    if (envProvider === "compatible") {
      const base = process.env.TYPEEASE_OPENAI_BASE_URL;
      const model = process.env.TYPEEASE_AI_MODEL;
      if (base) managerSettings.setConfig("custom", { baseURL: base, displayName: "BYO (dev)" });
      if (model) managerSettings.setModel("custom", model);
      managerSettings.setActiveProvider("custom");
    }
    const mockProvider = new MockAIProvider(DEFAULT_TIMING, !app.isPackaged);
    const aiService = new AIService({
      provider: () => (useMock ? mockProvider : aiManager.provider()),
      activeProviderId: () => (useMock ? "mock" : aiManager.activeId),
      modelId: () => (useMock ? "mock" : aiManager.modelId()),
      logger,
      online: () => net.isOnline(),
      onAuthFailed: () => aiManager.markAuthFailed(),
      onSuccess: () => aiManager.markConnected(),
    });
    // A key change or a successful connection test lifts the auth block for THAT provider only.
    aiManager.on("key-changed", (id) => aiService.clearAuthBlock(id));
    warmUpDetector();
    logger.info("AI manager", {
      activeProvider: aiManager.activeId,
      model: aiManager.modelId(),
      mode: useMock ? "mock" : "normal",
    });

    // Stage 6: Apply (safe text replacement through the native helper).
    const applyFlow = new ApplyFlow(supervisor, logger);

    // Stage 4: floating assistant (non-activating popup).
    let popup: PopupController | null = null;
    const popupWindow = new PopupWindow((action) => popup?.handleAction(action));
    popup = new PopupController(popupWindow, aiService, {
      writingStyle: () => getSettings().writingStyle,
      defaultMode: (process) => getSettings().apps.defaultWritingModes[process] ?? getSettings().apps.globalWritingMode,
      now: () => Date.now(),
      displays: physicalDisplays,
      cursorPhysical,
      reduceMotion: () => getSettings().appearance.reduceMotion,
      activeRoute: () =>
        useMock
          ? { providerId: "mock", providerName: "the test provider", modelId: "mock" }
          : aiManager.activeRoute(),
      copyText: (text) =>
        supervisor.copyText(text).catch((error: unknown) => {
          logger.warn("Popup copy failed", { error: String(error) });
          return false;
        }),
      applyText: (capture, replacement) => getSettings().selection.enabled && capture.app && policy.resolve(capture.app.processName).mode !== "disabled"
        ? applyFlow.apply(capture, replacement)
        : Promise.resolve({ outcome: "unsupported", reason: "application-disabled" }),
      openMainApp: () => showMainWindow(),
      openSettings: () => {
        showMainWindow();
        mainWindow.webContents.send(IpcChannels.APP_NAVIGATE, { screen: "settings", section: "ai" });
      },
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
      // Stage 9: record history and usage events on successful Copy/Apply.
      recordAction: (params) => {
        const keepHistory = getSettings().privacy.keepHistory;
        if (keepHistory && params.storeText !== false && historyRepo) {
          historyRepo.insert({
            created_at: Date.now(),
            app_id: params.appId,
            app_name: params.appName,
            mode: params.mode,
            variation_label: params.variationLabel,
            input_language: params.inputLanguage,
            output_language: params.outputLanguage,
            original_text: params.original,
            result_text: params.result,
            action: params.action,
          });
        }
        usageRepo?.record({
          created_at: Date.now(),
          app_id: params.appId,
          mode: params.mode,
          input_language: params.inputLanguage,
          action: params.action,
          word_count: params.wordCount,
        });
      },
      recordShown: (params) => {
        usageRepo?.record({
          created_at: Date.now(),
          app_id: params.appId,
          mode: params.mode,
          input_language: params.inputLanguage,
          action: "shown",
          word_count: params.wordCount,
        });
      },
    });

    coordinator = new SelectionCoordinator({
      helper: supervisor,
      button,
      policy,
      getSettings,
      onAppSeen: rememberApp,
      popup,
    });
    coordinator.attachWindow(mainWindow);
    const selection = coordinator;
    const reconfigureHelper = () => supervisor.configure(helperConfigNow());

    setupIpcHandlers(mainWindow, {
      helper: supervisor,
      selection,
      detection,
      policy,
      reconfigureHelper,
      ai: aiManager,
      getHistoryRepo: () => historyRepo,
      getUsageRepo: () => usageRepo,
    });
    initializeTray({
      getStatus: () => detection.status,
      pause: (action) => detection.pause(action),
      setEnabled: (enabled) => detection.setEnabled(enabled),
      openSettings: () => {
        showMainWindow();
        mainWindow.webContents.send(IpcChannels.APP_NAVIGATE, { screen: "settings", section: "general" });
      },
    });
    const floating = popup;
    detection.on("status", (status) => {
      updateTray();
      selection.onStateChanged();
      if (status.status === "disabled") floating.close();
      logger.info("Detection status", { status: status.status, pauseMode: status.pauseMode });
    });
    button.create();
    popupWindow.create(); // Pre-warmed (hidden) so it appears instantly.
    supervisor.start();

    let previous = settings;
    subscribeToSettings((next) => {
      if (JSON.stringify(next.writingStyle) !== JSON.stringify(previous.writingStyle)) popup?.writingStyleChanged();
      if (next.general.launchAtStartup !== previous.general.launchAtStartup) applyLoginItem(next);
      const window = getMainWindow();
      if (window && next.appearance.interfaceScale !== previous.appearance.interfaceScale) {
        applyInterfaceScale(window);
      }
      detection.refresh();
      if (helperRelevantChange(previous, next)) {
        selection.onStateChanged();
        void reconfigureHelper().catch((error: unknown) =>
          logger.warn("Reconfiguring the helper failed", { error: String(error) }),
        );
      }
      previous = next;
    });

    app.on("activate", () => showMainWindow());
  });

  app.on("before-quit", (event) => {
    try {
      closeDb();
      historyRepo = null;
      usageRepo = null;
    } catch {
      event.preventDefault();
      dialog.showErrorBox("History could not be saved", "Free disk space or check folder permissions, then try exiting again.");
      return;
    }
    // Stop the native helper before exiting so it never outlives the app.
    if (helper && !helperStopped) {
      event.preventDefault();
      helperStopped = true;
      void helper.stop().finally(() => app.quit());
      return;
    }

    logShutdown();
    destroyTray();
  });

  // Last resort (e.g. process.exit): never leave the helper behind.
  process.on("exit", () => helper?.killNow());

  process.on("uncaughtException", (error) => {
    logger.error("Uncaught exception", { error: error.stack ?? String(error) });
  });
  process.on("unhandledRejection", (reason) => {
    logger.error("Unhandled rejection", { reason: String(reason) });
  });
}

/** Remember applications seen by detection (names only) for Settings → Apps; persisted at most every 30 s per app. */
function rememberApp(processName: string, name: string): void {
  const process = normalizeProcess(processName);
  const known = getSettings().selection.knownApps;
  const existing = known.find((a) => a.process === process);
  if (existing && Date.now() - existing.lastSeen < 30_000) return;
  updateInternal((draft) => {
    const others = draft.selection.knownApps.filter((a) => a.process !== process);
    draft.selection.knownApps = [
      { process, name: name.slice(0, 260), lastSeen: Date.now() },
      ...others,
    ].slice(0, KNOWN_APPS_LIMIT);
  }, "app seen");
}

/** Settings that change what the helper does (knownApps updates are bookkeeping only). */
function helperRelevantChange(a: Settings, b: Settings): boolean {
  const pick = (s: Settings) => {
    const { knownApps: _knownApps, ...rest } = s.selection;
    return JSON.stringify(rest);
  };
  return pick(a) !== pick(b);
}
