/**
 * TypeEase AI - Per-application policy (Stage 3). Pure: defaults + user overrides → effective mode.
 *
 * The native helper enforces the same rules (it receives them via config.update) and additionally
 * hard-blocks terminals and password managers; this engine is the single place that builds them.
 */
import type { AppMode, AppRuleRow } from "../../shared/types/helper";
import { DEFAULT_APP_RULES, type DefaultAppRule, UNKNOWN_APP_MODE } from "./app-rules.default";

export interface KnownApp {
  process: string;
  name: string;
  lastSeen: number;
}

export interface PolicyDecision {
  mode: AppMode;
  source: "default" | "user" | "unknown";
  locked: boolean;
}

const UNTESTED_NOTE = "Not tested yet. TypeEase never uses the clipboard by itself here.";
const DEFAULTS = new Map<string, DefaultAppRule>(DEFAULT_APP_RULES.map((rule) => [rule.process, rule]));

export function normalizeProcess(process: string): string {
  return process.trim().toLowerCase();
}

export class PolicyEngine {
  constructor(
    private readonly overrides: () => Record<string, AppMode>,
    private readonly restriction: () => { restrictToSelected: boolean; selectedApps: string[] } = () => ({
      restrictToSelected: false,
      selectedApps: [],
    }),
  ) {}

  resolve(process: string): PolicyDecision {
    const name = normalizeProcess(process);
    const rule = DEFAULTS.get(name);
    if (rule?.locked) return { mode: rule.mode, source: "default", locked: true };
    const restriction = this.restriction();
    if (restriction.restrictToSelected && !restriction.selectedApps.includes(name))
      return { mode: "disabled", source: "user", locked: false };
    const override = this.overrides()[name];
    if (override) return { mode: override, source: "user", locked: false };
    if (rule) return { mode: rule.mode, source: "default", locked: false };
    return { mode: UNKNOWN_APP_MODE, source: "unknown", locked: false };
  }

  /** Whether the Improve button may be shown automatically in this app. */
  allowsAutoDetection(process: string): boolean {
    const { mode } = this.resolve(process);
    return mode === "uia-auto" || mode === "clipboard-auto";
  }

  /** Throws if the rule cannot be changed (security-locked). */
  static assertEditable(process: string): void {
    if (DEFAULTS.get(normalizeProcess(process))?.locked) {
      throw new Error(`${process} is excluded for safety and cannot be enabled`);
    }
  }

  /** Effective rules for the native helper (defaults + overrides; unknown apps use the default mode). */
  helperApps(): { defaultMode: AppMode; rules: Array<{ process: string; mode: AppMode }> } {
    const rules = new Map<string, AppMode>();
    for (const rule of DEFAULT_APP_RULES) rules.set(rule.process, rule.mode);
    for (const [process, mode] of Object.entries(this.overrides())) {
      if (!DEFAULTS.get(process)?.locked) rules.set(process, mode);
    }
    const restriction = this.restriction();
    if (restriction.restrictToSelected) {
      for (const process of restriction.selectedApps) rules.set(process, this.resolve(process).mode);
      for (const process of rules.keys()) rules.set(process, this.resolve(process).mode);
    }
    return {
      defaultMode: restriction.restrictToSelected ? "disabled" : UNKNOWN_APP_MODE,
      rules: [...rules].map(([process, mode]) => ({ process, mode })),
    };
  }

  /** Rows for Settings → Apps: recently detected apps first, then the remaining rules A→Z. */
  rows(knownApps: readonly KnownApp[]): AppRuleRow[] {
    const seen = new Map(knownApps.map((app) => [normalizeProcess(app.process), app]));
    const processes = new Set<string>([
      ...seen.keys(),
      ...DEFAULT_APP_RULES.map((r) => r.process),
      ...Object.keys(this.overrides()),
    ]);
    const listed = [...processes].filter((process) => !DEFAULTS.get(process)?.sameAppAs);
    const rows = listed.map((process): AppRuleRow => {
      const rule = DEFAULTS.get(process);
      const also = DEFAULT_APP_RULES.filter((r) => r.sameAppAs === process).map((r) => r.process);
      const lastSeen = Math.max(0, ...[process, ...also].map((p) => seen.get(p)?.lastSeen ?? 0)) || null;
      // Show the setting of the program that is really in use.
      const decision = this.resolve([process, ...also].find((p) => lastSeen && seen.get(p)?.lastSeen === lastSeen) ?? process);
      return {
        process,
        also,
        name: seen.get(process)?.name || rule?.name || process.replace(/\.exe$/, ""),
        mode: decision.mode,
        defaultMode: rule?.mode ?? UNKNOWN_APP_MODE,
        source: decision.source,
        locked: decision.locked,
        lockReason: rule?.lockReason ?? null,
        note: rule?.note ?? (rule ? null : UNTESTED_NOTE),
        lastSeen,
      };
    });
    return rows.sort((a, b) => (b.lastSeen ?? 0) - (a.lastSeen ?? 0) || a.name.localeCompare(b.name));
  }
}
