/**
 * TypeEase AI - Screen and settings-section definitions plus in-app shortcut mapping.
 * Pure module (no React) so it can be unit tested.
 */
import {
  Blocks,
  Brain,
  History,
  Info,
  Keyboard,
  Languages,
  LayoutDashboard,
  Palette,
  PenLine,
  ScanText,
  Settings2,
  ShieldCheck,
  SlidersHorizontal,
  SwatchBook,
  Wrench,
  type LucideIcon,
} from "lucide-react";

export type ScreenId = "dashboard" | "history" | "settings" | "design-preview" | "selection-debug";

export interface NavItem {
  id: ScreenId;
  label: string;
  description: string;
  icon: LucideIcon;
  shortcut?: string[];
  devOnly?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  {
    id: "dashboard",
    label: "Dashboard",
    description: "Overview and status",
    icon: LayoutDashboard,
    shortcut: ["Ctrl", "1"],
  },
  {
    id: "history",
    label: "History",
    description: "Your past improvements",
    icon: History,
    shortcut: ["Ctrl", "2"],
  },
  {
    id: "settings",
    label: "Settings",
    description: "Preferences",
    icon: Settings2,
    shortcut: ["Ctrl", "3"],
  },
  {
    id: "selection-debug",
    label: "Selection Debug",
    description: "Text detection, development only",
    icon: ScanText,
    devOnly: true,
  },
  {
    id: "design-preview",
    label: "Design Preview",
    description: "Component library",
    icon: SwatchBook,
    devOnly: true,
  },
];

export function visibleNavItems(isDev: boolean): NavItem[] {
  return NAV_ITEMS.filter((item) => isDev || !item.devOnly);
}

export type SettingsSectionId =
  "general" | "language" | "ai" | "writing-style" | "shortcuts" | "apps" | "appearance" | "privacy" | "advanced" | "about";

export interface SettingsSection {
  id: SettingsSectionId;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Shown as "Soon" in the settings navigation. */
  upcoming?: boolean;
}

export const SETTINGS_SECTIONS: SettingsSection[] = [
  { id: "general", label: "General", description: "Startup and window behavior", icon: SlidersHorizontal },
  { id: "language", label: "Language", description: "Interface and writing languages", icon: Languages },
  { id: "ai", label: "AI", description: "Writing providers, keys and models", icon: Brain },
  { id: "writing-style", label: "Writing Style", description: "Personal writing preferences", icon: PenLine },
  { id: "shortcuts", label: "Shortcuts", description: "Keyboard shortcuts", icon: Keyboard },
  { id: "apps", label: "Apps", description: "Where TypeEase AI appears", icon: Blocks },
  { id: "appearance", label: "Appearance", description: "Theme, scale and motion", icon: Palette },
  { id: "privacy", label: "Privacy", description: "Your data and history", icon: ShieldCheck },
  { id: "advanced", label: "Advanced", description: "Troubleshooting and reset", icon: Wrench },
  { id: "about", label: "About", description: "Version and information", icon: Info },
];

export function isSettingsSectionId(value: unknown): value is SettingsSectionId {
  return SETTINGS_SECTIONS.some((s) => s.id === value);
}

export type ShortcutAction =
  { type: "navigate"; screen: ScreenId } | { type: "toggle-sidebar" } | { type: "focus-search" };

interface KeyLike {
  key: string;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
  metaKey: boolean;
}

/** Window-local shortcuts (not global hotkeys). */
export function resolveShortcut(event: KeyLike): ShortcutAction | null {
  if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return null;
  switch (event.key) {
    case "1":
      return { type: "navigate", screen: "dashboard" };
    case "2":
      return { type: "navigate", screen: "history" };
    case "3":
    case ",":
      return { type: "navigate", screen: "settings" };
    case "b":
    case "B":
      return { type: "toggle-sidebar" };
    case "f":
    case "F":
    case "k":
    case "K":
      return { type: "focus-search" };
    default:
      return null;
  }
}

export const IN_APP_SHORTCUTS: Array<{ keys: string[]; label: string }> = [
  { keys: ["Ctrl", "1"], label: "Go to Dashboard" },
  { keys: ["Ctrl", "2"], label: "Go to History" },
  { keys: ["Ctrl", "3"], label: "Go to Settings" },
  { keys: ["Ctrl", ","], label: "Open Settings" },
  { keys: ["Ctrl", "K"], label: "Search history" },
  { keys: ["Ctrl", "B"], label: "Collapse or expand the sidebar" },
];
