import { contextBridge } from "electron";
import { DEFAULT_SETTINGS, applySettingsUpdate } from "../../src/shared/settings/settings";
import { PolicyEngine } from "../../src/main/selection/policy-engine";
import { PROVIDER_LIST, toDescriptor } from "../../src/main/ai/providers/registry";
let settings = structuredClone(DEFAULT_SETTINGS);
const ai = {
  activeProvider: "openai",
  encryptionAvailable: true,
  providerMode: "normal",
  providers: PROVIDER_LIST.map(toDescriptor),
  statuses: PROVIDER_LIST.map((p) => ({
    id: p.id,
    configured: false,
    maskedKey: null,
    connection: "not-configured",
    message: null,
    checkedAt: null,
    selectedModel: p.id === "openai" ? "gpt-4.1-mini" : null,
    config: {},
  })),
};
if (location.search === "?returning")
  Object.assign(ai.statuses[0], { configured: true, connection: "untested" });
const listen = () => () => {},
  current = () => ai.statuses.find((s) => s.id === ai.activeProvider),
  events = [];
const listeners = new Set(),
  send = () => listeners.forEach((fn) => fn(ai));
const stats = {
  totalImprovements: 0,
  thisWeek: 0,
  wordsImproved: 0,
  topLanguage: null,
  languageBreakdown: [],
};
if (location.search === "?returning") Object.assign(stats, { totalImprovements: 3, wordsImproved: 42 });
const empty = { items: [], historyEnabled: false };
const status = { status: "active", pauseMode: "none", pausedUntil: null };
contextBridge.exposeInMainWorld("fixture", {
  events: () => events,
  settings: () => settings,
  returning: () => {
    Object.assign(current(), { configured: true, maskedKey: "••••demo", connection: "untested" });
    stats.totalImprovements = 3;
    stats.wordsImproved = 42;
    send();
  },
  state: (value) => {
    Object.assign(current(), value);
    send();
  },
});
contextBridge.exposeInMainWorld("electronAPI", {
  log: {
    write: () => {
      events.push("renderer error");
    },
  },
  app: {
    getInfo: async () => ({ version: "1.0.0" }),
    getStatus: async () => status,
    onStatus: listen,
    onNavigate: listen,
  },
  helper: { getStatus: async () => ({ state: "connected" }), onStatus: listen },
  apps: { getRules: async () => new PolicyEngine(() => ({})).rows([]) },
  dashboard: { getStats: async () => stats, getRecent: async () => empty },
  settings: {
    get: async () => settings,
    onChange: listen,
    set: async (update) => {
      events.push(update.path);
      settings = applySettingsUpdate(settings, update);
      return settings;
    },
  },
  voice: { onOpen: listen, shortcutStatus: async () => "Paused", arm: async () => events.push("mic") },
  ai: {
    getState: async () => ai,
    onState: (fn) => {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    listModels: async (id) => {
      events.push("models");
      return {
        providerId: id,
        models: [{ id: "sample-model", name: "Sample model", vendor: "Example", pricing: "unknown" }],
        loading: false,
        refreshedAt: null,
        error: null,
      };
    },
    setModel: async (id, value) => {
      events.push("select");
      current().selectedModel = value;
      send();
      return current();
    },
    saveKey: async (id) => {
      events.push("save");
      const s = ai.statuses.find((v) => v.id === id);
      Object.assign(s, { configured: true, maskedKey: "••••demo", connection: "untested" });
      send();
      return { ok: true, status: s };
    },
    test: async () => {
      events.push("test");
      current().connection = "connected";
      send();
      return current();
    },
  },
});
