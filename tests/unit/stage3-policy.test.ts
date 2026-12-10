import { describe, expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../../src/shared/settings/settings";
import type { AppMode } from "../../src/shared/types/helper";
import { DEFAULT_APP_RULES } from "../../src/main/selection/app-rules.default";
import { PolicyEngine } from "../../src/main/selection/policy-engine";
import { detectionStatus, effectivePause, pauseFor } from "../../src/main/selection/detection-state";
import { buildHelperConfig } from "../../src/main/selection/helper-config";
import { DUPLICATE_WINDOW_MS, SessionTracker } from "../../src/main/selection/selection-session";

const engine = (overrides: Record<string, AppMode> = {}) => new PolicyEngine(() => overrides);

describe("default app rules", () => {
  it("match the Stage 3 table (Word uses clipboard-auto, documented deviation)", () => {
    const mode = (p: string) => DEFAULT_APP_RULES.find((r) => r.process === p)?.mode;
    expect(mode("notepad.exe")).toBe("uia-auto");
    expect(mode("chrome.exe")).toBe("uia-auto");
    expect(mode("msedge.exe")).toBe("uia-auto");
    expect(mode("outlook.exe")).toBe("uia-auto");
    expect(mode("ms-teams.exe")).toBe("uia-auto");
    expect(mode("whatsapp.exe")).toBe("uia-auto");
    expect(mode("winword.exe")).toBe("clipboard-auto");
    expect(mode("code.exe")).toBe("disabled");
    expect(mode("excel.exe")).toBe("disabled");
    for (const p of [
      "windowsterminal.exe",
      "cmd.exe",
      "powershell.exe",
      "pwsh.exe",
      "1password.exe",
      "bitwarden.exe",
    ]) {
      expect(DEFAULT_APP_RULES.find((r) => r.process === p)).toMatchObject({
        mode: "disabled",
        locked: true,
      });
    }
  });

  it("lists every process once, lower-case", () => {
    const names = DEFAULT_APP_RULES.map((r) => r.process);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toBe(n.toLowerCase());
  });
});

describe("PolicyEngine", () => {
  it("resolves defaults, user overrides and unknown apps", () => {
    const p = engine({ "code.exe": "uia-auto", "slack.exe": "hotkey-only" });
    expect(p.resolve("NOTEPAD.EXE")).toEqual({ mode: "uia-auto", source: "default", locked: false });
    expect(p.resolve("code.exe")).toEqual({ mode: "uia-auto", source: "user", locked: false });
    expect(p.resolve("slack.exe").mode).toBe("hotkey-only");
    expect(p.resolve("unknown-editor.exe")).toEqual({ mode: "uia-auto", source: "unknown", locked: false });
    expect(p.allowsAutoDetection("slack.exe")).toBe(false);
    expect(p.allowsAutoDetection("excel.exe")).toBe(false);
    expect(p.allowsAutoDetection("winword.exe")).toBe(true);
  });

  it("never lets an override unlock a security-blocked app", () => {
    const p = engine({ "cmd.exe": "clipboard-auto" });
    expect(p.resolve("cmd.exe")).toEqual({ mode: "disabled", source: "default", locked: true });
    expect(() => PolicyEngine.assertEditable("CMD.EXE")).toThrow();
    expect(() => PolicyEngine.assertEditable("excel.exe")).not.toThrow();
    expect(p.helperApps().rules).toContainEqual({ process: "cmd.exe", mode: "disabled" });
  });

  it("sends unknown apps as uia-auto (never clipboard) to the helper", () => {
    const apps = engine({ "slack.exe": "clipboard-auto" }).helperApps();
    expect(apps.defaultMode).toBe("uia-auto");
    expect(apps.rules).toContainEqual({ process: "slack.exe", mode: "clipboard-auto" });
    expect(apps.rules).toContainEqual({ process: "winword.exe", mode: "clipboard-auto" });
  });

  it("orders recently detected apps first and marks unknown ones", () => {
    const rows = engine().rows([
      { process: "mytool.exe", name: "My Tool", lastSeen: 2000 },
      { process: "notepad.exe", name: "Notepad", lastSeen: 1000 },
    ]);
    expect(rows[0]).toMatchObject({
      process: "mytool.exe",
      name: "My Tool",
      mode: "uia-auto",
      source: "unknown",
    });
    expect(rows[1]).toMatchObject({ process: "notepad.exe", lastSeen: 1000 });
    expect(rows.find((r) => r.process === "cmd.exe")).toMatchObject({ locked: true });
  });
});

describe("detection state (pause / resume / disable)", () => {
  const now = 1_000_000;
  it("pauses for 15 minutes, 1 hour or until resumed", () => {
    expect(pauseFor("15m", now)).toEqual({ mode: "timed", until: now + 15 * 60_000 });
    expect(pauseFor("1h", now)).toEqual({ mode: "timed", until: now + 60 * 60_000 });
    expect(pauseFor("manual", now)).toEqual({ mode: "manual", until: null });
    expect(pauseFor("resume", now)).toEqual({ mode: "none", until: null });
  });

  it("resumes automatically when a timed pause runs out (also after a restart)", () => {
    const pause = pauseFor("15m", now);
    expect(detectionStatus({ enabled: true, pause }, now + 60_000).status).toBe("paused");
    expect(detectionStatus({ enabled: true, pause }, now + 15 * 60_000).status).toBe("active");
    expect(effectivePause(pause, now + 16 * 60_000)).toEqual({ mode: "none", until: null });
  });

  it("keeps a manual pause until resumed and lets disable win over everything", () => {
    expect(detectionStatus({ enabled: true, pause: pauseFor("manual", now) }, now + 1e10).status).toBe(
      "paused",
    );
    expect(detectionStatus({ enabled: false, pause: pauseFor("manual", now) }, now)).toEqual({
      status: "disabled",
      pauseMode: "none",
      pausedUntil: null,
    });
  });
});

describe("buildHelperConfig", () => {
  const settings = structuredClone(DEFAULT_SETTINGS);
  const build = (s = settings) => buildHelperConfig(s, engine(), "auto", { includePreview: false, now: 5 });

  it("enables auto-detect and the hotkey when active, with Stage 3 limits", () => {
    const config = build();
    expect(config.autoDetect.enabled).toBe(true);
    expect(config.hotkey).toEqual({ enabled: true, accelerator: "Ctrl+Alt+Space" });
    expect(config.detection).toEqual({
      minLength: 2,
      maxLength: 4000,
      settleDelayMs: 250,
      includePreview: false,
    });
  });

  it("turns off automatic detection while paused but keeps the shortcut", () => {
    const paused = structuredClone(settings);
    paused.selection.pause = { mode: "manual", until: null };
    expect(build(paused).autoDetect.enabled).toBe(false);
    expect(build(paused).hotkey.enabled).toBe(true);
  });

  it("turns off both when selection assistance is disabled", () => {
    const off = structuredClone(settings);
    off.selection.enabled = false;
    expect(build(off).autoDetect.enabled).toBe(false);
    expect(build(off).hotkey.enabled).toBe(false);
  });

  it("uses the saved capture shortcut when the helper starts or reconnects", () => {
    const customized = structuredClone(settings);
    customized.selection.captureShortcut = "Ctrl+Alt+F10";
    expect(build(customized).hotkey).toEqual({ enabled: true, accelerator: "Ctrl+Alt+F10" });
  });
});

describe("SessionTracker", () => {
  const event = { windowHandle: "0x10", processId: 7, fingerprint: "abc" };

  it("shows a new selection once and ignores repeats within 2 seconds", () => {
    const t = new SessionTracker();
    expect(t.offer(event, 1000, false)).toBe("show");
    expect(t.offer(event, 1500, true)).toBe("same-session");
    t.end();
    expect(t.offer(event, 2000, false)).toBe("duplicate");
    expect(t.offer(event, 2000 + DUPLICATE_WINDOW_MS + 1, false)).toBe("show");
  });

  it("updates the session for a different selection and detects stale sessions", () => {
    const t = new SessionTracker();
    t.offer(event, 0, false);
    expect(t.offer({ ...event, fingerprint: "other" }, 10, true)).toBe("show");
    expect(t.current?.fingerprint).toBe("other");
    expect(t.isStaleFor("0x10")).toBe(false);
    expect(t.isStaleFor("0x99")).toBe(true);
    t.forget();
    expect(t.offer({ ...event, fingerprint: "other" }, 20, false)).toBe("show");
  });
});
