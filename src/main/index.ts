/**
 * TypeEase AI - Main process entry point.
 */
import { completedPractice } from "../shared/first-writing";
import { PlanPreferences, disabledRoutes, unavailablePlan } from "./ai/plan-preferences";
import {
  app,
  shell,
  dialog,
  globalShortcut,
  Menu,
  net,
  nativeTheme,
  powerMonitor,
  safeStorage,
} from "electron";
import { createMainWindow, applyInterfaceScale } from "./windows/main-window";
import { SelectionButtonWindow } from "./windows/selection-button-window";
import { initializeAppLifecycle, setMainWindow, showMainWindow, getMainWindow, markAppQuitting, isAppQuitting } from "./app/lifecycle";
import { StartupRegistration, isStartupLaunch } from "./app/startup";
import { Shutdown } from "./app/shutdown";
import { UpdateService } from "./updates/update-service";
import { createUpdateTransport } from "./updates/electron-updates";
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
import { FileTranscriber } from "./voice/transcription";
import { developmentVoiceFixture } from "./voice/development-fixture";
import { VoiceSession } from "./voice/voice-session";
import { installVoiceRuntime } from "./voice/voice-runtime";
import { createVoiceDiagnostics } from "./voice/hold-diagnostics";
import { PttController } from "./voice/ptt-controller";
import { VoiceOverlay } from "./voice/overlay-window";
import { AIManager, type ManagerSettings } from "./ai/ai-manager";
import { MODELS } from "./ai/config/models";
import { chatGptSignInEnabled } from "./chatgpt/flag";
import { SecretStore } from "./storage/secret-store";
import { electronSecretPersistence } from "./storage/secret-persistence";
import { warmUpDetector } from "./language/detector";
import { IpcChannels } from "../shared/types/channels";
import type { Settings } from "../shared/settings/settings";
import { initDb, closeDb } from "./storage/db";
import { emptyProfile, readHistoryProfile } from "./storage/history-profile";
import { HistoryRepository } from "./storage/history-repo";
import { UsageRepository } from "./storage/usage-repo";

const APP_ID = "com.typeease.ai";
const KNOWN_APPS_LIMIT = 40;

// Development/E2E only: isolate profile (settings, logs, single-instance lock) in another folder.
if (!app.isPackaged && process.env.TYPEEASE_USER_DATA_DIR) {
  app.setPath("userData", process.env.TYPEEASE_USER_DATA_DIR);
}

const wasEmpty = emptyProfile(app.getPath("userData"));

if (!initializeSingleInstance()) {
  // Another instance owns the lock; it receives "second-instance" and focuses itself.
  app.quit();
} else {
  app.setAppUserModelId(APP_ID);
  initializeAppLifecycle();

  let helper: HelperSupervisor | null = null;
  let shutdown: Shutdown | null = null;
  let cancelUpdates = () => {};

  // Stage 9: shared DB handles (null until async init completes).
  let historyRepo: HistoryRepository | null = null;
  let usageRepo: UsageRepository | null = null;

  app.whenReady().then(async () => {
    if (isAppQuitting()) return;
    const insertionFixture = developmentVoiceFixture(app.isPackaged, process.env.TYPEEASE_VOICE_FIXTURE);
    const traceVoice = createVoiceDiagnostics(process.env, {
      packaged: app.isPackaged, fixture: !!insertionFixture, electron: process.versions.electron,
    });
    traceVoice?.("app-ready");
    logStartupInfo();
    const profile = readHistoryProfile(app.getPath("userData"), wasEmpty);
    const settings = initializeSettings(profile.settings);
    const startup = new StartupRegistration(app, app.isPackaged && process.platform === "win32", process.execPath);

    // Stage 9: initialize SQLite database asynchronously; app continues if DB fails (graceful degradation).
    const databaseReady = initDb(app.getPath("userData"))
      .then((db) => {
        historyRepo = new HistoryRepository(db);
        usageRepo = new UsageRepository(db);
        // Apply retention on startup.
        if (profile.expire) historyRepo.applyRetention(settings.privacy.historyRetention);
        logger.info("Database ready");
      })
      .catch((err: unknown) => {
        logger.warn("Database init failed — history and analytics disabled", { error: String(err) });
      });

    // No application menu: removes default reload/devtools accelerators from production.
    Menu.setApplicationMenu(null);

    const mainWindow = createMainWindow(isStartupLaunch(process.argv));
    setMainWindow(mainWindow);

    // ---- Stage 2/3: native helper, per-app policy, pause state, selection coordination ----
    const policy = new PolicyEngine(() => getSettings().selection.appRules, () => getSettings().apps);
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
    const secrets = new SecretStore(safeStorage, electronSecretPersistence);
    const aiManager = new AIManager({
      secrets,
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
    let popup: PopupController | null = null;
    const integration = import.meta.env.DEV && !useMock && chatGptSignInEnabled(app.isPackaged, process.env)
      ? (await import("./chatgpt/electron")).createDevelopmentPlan(() => popup?.close(false))
      : null;
    const chatgpt = integration?.account ?? null;
    const plan = integration?.plan;
    const saved = !integration && !useMock ? new PlanPreferences(app.getPath("userData")) : null;
    const guard =
      saved && (saved.value.writing || saved.value.formatting)
        ? disabledRoutes(saved, () => popup?.close(false))
        : undefined;
    const makeService = (format: boolean) => {
      const active = () =>
        format ? (plan?.formatting ?? saved?.value.formatting) : (plan?.writing ?? saved?.value.writing);
      return new AIService({
        provider: () =>
          active() ? (plan ?? unavailablePlan) : useMock ? mockProvider : aiManager.provider(),
        activeProviderId: () =>
          active() ? (plan?.id ?? unavailablePlan.id) : useMock ? "mock" : aiManager.activeId,
        modelId: () => (active() ? (plan?.model ?? "") : useMock ? "mock" : aiManager.modelId()),
        logger,
        online: () => net.isOnline(),
        beginWritingCheck: () => (active() ? () => {} : aiManager.beginWritingCheck()),
      });
    };
    const aiService = makeService(false);
    const voiceService = plan || guard ? makeService(true) : aiService;
    aiManager.on("key-changed", (id) => {
      aiService.clearAuthBlock(id);
      if (voiceService !== aiService) voiceService.clearAuthBlock(id);
    });
    logger.info("AI manager", {
      activeProvider: aiManager.activeId,
      model: aiManager.modelId(),
      mode: useMock ? "mock" : "normal",
    });

    // Stage 6: Apply (safe text replacement through the native helper).
    const applyFlow = new ApplyFlow(supervisor, logger);

    // Stage 4: floating assistant (non-activating popup).
    const popupWindow = new PopupWindow(
      (action) => { if (!isAppQuitting()) popup?.handleAction(action); },
      (active) => popup?.handleFocus(active),
    );
    popup = new PopupController(popupWindow, aiService, {
      writingStyle: () => getSettings().writingStyle,
      defaultMode: (process) =>
        getSettings().apps.defaultWritingModes[process] ?? getSettings().apps.globalWritingMode,
      now: () => Date.now(),
      displays: physicalDisplays,
      cursorPhysical,
      reduceMotion: () => getSettings().appearance.reduceMotion,
      activeRoute: () =>
        useMock
          ? { providerId: "mock", providerName: "the test provider", modelId: "mock" }
          : plan?.writing
            ? plan.route
            : saved?.value.writing
              ? { providerId: unavailablePlan.id, providerName: "ChatGPT", modelId: "" }
              : aiManager.activeRoute(),
      copyText: (text) =>
        supervisor.copyText(text).catch((error: unknown) => {
          logger.warn("Popup copy failed", { error: String(error) });
          return false;
        }),
      applyText: (capture, replacement) =>
        getSettings().selection.enabled &&
        capture.app &&
        policy.resolve(capture.app.processName).mode !== "disabled"
          ? applyFlow.apply(capture, replacement)
          : Promise.resolve({ outcome: "unsupported", reason: "application-disabled" }),
      moveFocus: (from, to, toPid) => supervisor.moveFocus(from, to, toPid ?? process.pid),
      openMainApp: () => showMainWindow(),
      planUsage: () => (plan?.writing ? "active" : saved?.value.writing ? "disabled" : undefined),
      openUsage: () => {
        if (plan?.writing) void shell.openExternal("https://chatgpt.com/settings/usage").catch(() => {});
      },
      openSettings: () => {
        showMainWindow();
        mainWindow.webContents.send(IpcChannels.APP_NAVIGATE, { screen: "settings", section: "ai" });
      },
      setTimer: (callback, ms) => setTimeout(callback, ms),
      clearTimer: (handle) => clearTimeout(handle as NodeJS.Timeout),
      // Stage 9: record history and usage events on successful Copy/Apply.
      recordAction: (params) => {
        if (completedPractice(params)) aiManager.completePractice();
        historyRepo?.recordEdit(params, getSettings().privacy.keepHistory);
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

    const voice: VoiceSession = new VoiceSession(getSettings,
      new FileTranscriber(id => secrets.read(id), (input, init) => net.fetch(input instanceof URL ? input.toString() : input, init)),
      voiceService, text => supervisor.copyText(text).catch(() => false), () => backgroundVoice.isActive);
    const backgroundVoice = new VoiceSession(getSettings,
      insertionFixture ??
        new FileTranscriber(id => secrets.read(id), (input, init) => net.fetch(input instanceof URL ? input.toString() : input, init)),
      insertionFixture ? mockProvider : voiceService, text => supervisor.copyText(text, true).catch(() => false), () => voice.isActive);
    let voiceShortcutStatus = () => "Starting";
    let updates = new UpdateService(null, app.getVersion(), () => false, async () => undefined, () => undefined);
    setupIpcHandlers(mainWindow, {
      startupStatus: () => startup.read(),
      updateState: () => updates.state,
      updateAction: (action) => updates.action(action),
      voice,
      extendedManual: () =>
        getSettings().voice.minutes > 2 ? ptt.manual(mainWindow.getBounds()) : undefined,
      voiceShortcutStatus: () => voiceShortcutStatus(),
      helper: supervisor,
      selection,
      detection,
      policy,
      reconfigureHelper,
      ai: aiManager,
      chatgpt,
      planPanel: integration?.panel,
      guard,
      getHistoryRepo: () => historyRepo,
      getUsageRepo: () => usageRepo,
    });
    initializeTray({
      openVoice: () => { showMainWindow(); mainWindow.webContents.send(IpcChannels.VOICE_OPEN); },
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
    // Writing windows load on demand. Keep voice ready for the first shortcut.
    const voiceOverlay = new VoiceOverlay();
    const ptt = new PttController(backgroundVoice, supervisor, getSettings, () => nativeTheme.shouldUseDarkColors, voiceOverlay, reconfigureHelper, traceVoice);
    shutdown = new Shutdown(() => {
      markAppQuitting(true);
      globalShortcut.unregisterAll();
      voice.cancel();
      mainWindow.webContents.send(IpcChannels.VOICE_SUSPEND, "discard");
      ptt.cancel(false, "", "shutdown");
      backgroundVoice.cancel();
      popup?.close();
      button.hide();
      detection.dispose();
    }, async () => { await chatgpt?.stop(); await supervisor.stop(); await databaseReady; }, () => {
      closeDb(); historyRepo = null; usageRepo = null;
    });
    const stopForUpdate = async () => {
      try { await shutdown!.run(); }
      catch (error) { markAppQuitting(false); throw error; }
    };
    updates = new UpdateService(await createUpdateTransport(), app.getVersion(), () => {
      const state = popup?.current;
      return voice.isActive || backgroundVoice.isActive || !!voice.recovery || !!ptt.state.recovery || supervisor.writing ||
        ["preparing", "listening", "stopping", "transcribing", "improving", "inserting"].includes(ptt.state.phase) ||
        !!state && (["loading", "streaming"].includes(state.phase) || state.alternativesStatus === "loading" || state.applyStatus === "applying");
    }, stopForUpdate, state => {
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IpcChannels.UPDATE_CHANGED, state);
    });
    cancelUpdates = () => updates.dispose();
    if (isAppQuitting()) return;
    // Keep first-hold readiness for enabled users. Don't create an unthrottled
    // renderer for someone who has never enabled voice in this run.
    let overlayStarted = false;
    const prepareOverlay = (enabled: boolean) => {
      if (!enabled || overlayStarted || isAppQuitting()) return;
      voiceOverlay.create(ptt, traceVoice);
      overlayStarted = true;
    };
    prepareOverlay(getSettings().voice.enabled);
    mainWindow.on("blur", () => ptt.manualBlur());
    mainWindow.webContents.on("before-input-event", (event, input) => {
      if (ptt.state.manual && input.type === "keyDown" && input.key === "Escape" && !input.isAutoRepeat &&
          ["preparing", "listening"].includes(ptt.state.phase)) {
        event.preventDefault();
        ptt.cancel(false, "", "overlay-cancel");
      }
    });
    supervisor.on("voice-phase", event => ptt.nativeEvent(event));
    const pauseRecording = (reason: "lock" | "sleep") => {
      ptt.pause(reason);
      voice.suspend();
      if (!mainWindow.isDestroyed()) mainWindow.webContents.send(IpcChannels.VOICE_SUSPEND, "discard");
    };
    powerMonitor.on("lock-screen", () => pauseRecording("lock"));
    powerMonitor.on("unlock-screen", () => ptt.resume("lock"));
    powerMonitor.on("suspend", () => pauseRecording("sleep"));
    powerMonitor.on("resume", () => ptt.resume("sleep"));
    let voicePreferences = JSON.stringify(getSettings().voice);
    const unsubscribeVoice = subscribeToSettings(next => {
      prepareOverlay(next.voice.enabled);
      const value = JSON.stringify(next.voice);
      if (value !== voicePreferences) { voicePreferences = value; ptt.cancel(false, "", "settings-changed"); }
    });
    app.once("before-quit", () => { ptt.pause("shutdown"); unsubscribeVoice(); });
    traceVoice?.("helper-readiness", supervisor.status.state === "connected" ? "connected" : "not-connected");
    voiceShortcutStatus = installVoiceRuntime(mainWindow, voice, getSettings, subscribeToSettings, (callback, handsFree) => {
      void ptt.begin(callback, handsFree);
    }, isAppQuitting, {
      ready: () => supervisor.status.state === "connected",
      subscribe: refresh => {
        let ready = supervisor.status.state === "connected";
        const changed = () => {
          const connected = supervisor.status.state === "connected";
          if (connected === ready) return;
          ready = connected;
          traceVoice?.("helper-readiness", ready ? "connected" : "not-connected");
          if (!ready) ptt.helperDisconnected();
          refresh();
        };
        supervisor.on("status", changed);
        return () => { supervisor.off("status", changed); };
      },
    }, traceVoice);
    traceVoice?.("runtime-ready");
    supervisor.start();
    // Let the helper handshake begin before building local language tables.
    setImmediate(warmUpDetector);

    let previous = settings;
    subscribeToSettings((next) => {
      if (isAppQuitting()) return;
      if (plan && !plan.writing && (next.ai.activeProvider !== previous.ai.activeProvider ||
        next.ai.modelTier !== previous.ai.modelTier || next.ai.models[next.ai.activeProvider] !== previous.ai.models[previous.ai.activeProvider])) popup?.close(false);
      if (JSON.stringify(next.writingStyle) !== JSON.stringify(previous.writingStyle)) popup?.writingStyleChanged();
      if (next.general.launchAtStartup !== previous.general.launchAtStartup) startup.apply(next.general.launchAtStartup);
      const window = getMainWindow();
      if (window && next.appearance.interfaceScale !== previous.appearance.interfaceScale) {
        applyInterfaceScale(window);
      }
      detection.refresh();
      if (helperRelevantChange(previous, next)) {
        ptt.cancel(false, "", "settings-changed");
        popup?.close();
        selection.invalidatePolicy();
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
    if (shutdown && !shutdown.complete) {
      event.preventDefault();
      cancelUpdates();
      void shutdown.run().then(() => app.quit()).catch(() => {
        markAppQuitting(false);
        dialog.showErrorBox("History could not be saved", "Free disk space or check folder permissions, then try exiting again.");
      });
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
    return JSON.stringify([rest, s.apps.restrictToSelected, s.apps.selectedApps]);
  };
  return pick(a) !== pick(b);
}
