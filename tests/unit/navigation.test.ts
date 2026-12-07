import { describe, expect, it } from "vitest";
import {
  NAV_ITEMS,
  SETTINGS_SECTIONS,
  isSettingsSectionId,
  resolveShortcut,
  visibleNavItems,
} from "../../src/renderer/main/navigation";

const key = (
  k: string,
  mods: Partial<Record<"ctrlKey" | "shiftKey" | "altKey" | "metaKey", boolean>> = {},
) => ({
  key: k,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  metaKey: false,
  ...mods,
});

describe("navigation", () => {
  it("exposes Dashboard, History and Settings, and hides developer screens outside development", () => {
    expect(visibleNavItems(false).map((i) => i.id)).toEqual(["dashboard", "history", "settings"]);
    expect(visibleNavItems(true).map((i) => i.id)).toContain("design-preview");
    expect(visibleNavItems(true).map((i) => i.id)).toContain("selection-debug");
    expect(NAV_ITEMS.find((i) => i.id === "selection-debug")?.devOnly).toBe(true);
    expect(NAV_ITEMS.find((i) => i.id === "design-preview")?.devOnly).toBe(true);
  });

  it("has all ten settings sections in order", () => {
    expect(SETTINGS_SECTIONS.map((s) => s.id)).toEqual([
      "general",
      "language",
      "ai",
      "writing-style",
      "shortcuts",
      "apps",
      "appearance",
      "privacy",
      "advanced",
      "about",
    ]);
    expect(isSettingsSectionId("privacy")).toBe(true);
    expect(isSettingsSectionId("billing")).toBe(false);
  });
});

describe("resolveShortcut", () => {
  it("maps Ctrl+1/2/3 and Ctrl+, to screens", () => {
    expect(resolveShortcut(key("1", { ctrlKey: true }))).toEqual({ type: "navigate", screen: "dashboard" });
    expect(resolveShortcut(key("2", { ctrlKey: true }))).toEqual({ type: "navigate", screen: "history" });
    expect(resolveShortcut(key("3", { ctrlKey: true }))).toEqual({ type: "navigate", screen: "settings" });
    expect(resolveShortcut(key(",", { ctrlKey: true }))).toEqual({ type: "navigate", screen: "settings" });
  });

  it("maps Ctrl+B and Ctrl+K", () => {
    expect(resolveShortcut(key("b", { ctrlKey: true }))).toEqual({ type: "toggle-sidebar" });
    expect(resolveShortcut(key("K", { ctrlKey: true }))).toEqual({ type: "focus-search" });
  });

  it("ignores keys without Ctrl or with extra modifiers", () => {
    expect(resolveShortcut(key("1"))).toBeNull();
    expect(resolveShortcut(key("1", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(resolveShortcut(key("1", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(resolveShortcut(key("x", { ctrlKey: true }))).toBeNull();
  });
});
