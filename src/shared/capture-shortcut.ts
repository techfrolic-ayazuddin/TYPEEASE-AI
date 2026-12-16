export const DEFAULT_CAPTURE_SHORTCUT = "Ctrl+Alt+Space";

type ShortcutValidation = { ok: true; accelerator: string } | { ok: false; message: string };

const windowsShortcuts = new Set(["Alt+Space", "Alt+F4", "Alt+Esc", "Alt+Tab", "Alt+Shift+Tab",
  "Ctrl+Esc", "Ctrl+Shift+Esc", "Ctrl+Alt+Delete", "Ctrl+Alt+Tab"]);
const inAppShortcuts = new Set(["Ctrl+1", "Ctrl+2", "Ctrl+3", "Ctrl+,", "Ctrl+B", "Ctrl+F", "Ctrl+K", "Ctrl+R", "Ctrl+Shift+I"]);
const editingShortcuts = new Set(["Ctrl+A", "Ctrl+C", "Ctrl+V", "Ctrl+X", "Ctrl+Y", "Ctrl+Z", "Ctrl+Shift+V", "Ctrl+Shift+Z"]);
const displayKeys = new Map([["SPACE", "Space"], ["ESCAPE", "Esc"], ["ESC", "Esc"], ["TAB", "Tab"], ["DELETE", "Delete"]]);
const unsupported = "Use Ctrl or Alt with a letter, number, Space or function key. Shift is optional.";

export function validateCaptureShortcut(value: unknown, voiceShortcut = "", handsFree = ""): ShortcutValidation {
  if (typeof value !== "string" || value.length > 64) return { ok: false, message: unsupported };
  const parts = value.split("+").map((part) => part.trim().toUpperCase().replace(/^CONTROL$/, "CTRL"));
  const key = parts.pop() ?? "";
  const modifiers = new Set(parts);
  if (modifiers.has("WIN") || modifiers.has("META") || modifiers.has("WINDOWS") || key === "F12") {
    return { ok: false, message: "The Windows key and F12 are reserved by Windows. Choose another shortcut." };
  }
  if (modifiers.size !== parts.length || parts.some((part) => !["CTRL", "ALT", "SHIFT"].includes(part)) ||
      (!modifiers.has("CTRL") && !modifiers.has("ALT"))) {
    return { ok: false, message: unsupported };
  }
  const keyName = displayKeys.get(key) ?? key;
  const accelerator = [
    ...["Ctrl", "Alt", "Shift"].filter((part) => modifiers.has(part.toUpperCase())),
    keyName,
  ].join("+");
  if (windowsShortcuts.has(accelerator)) return { ok: false, message: `${accelerator} is reserved by Windows.` };
  if (inAppShortcuts.has(accelerator)) return { ok: false, message: `${accelerator} is already used in TypeEase AI.` };
  if (editingShortcuts.has(accelerator)) return { ok: false, message: `${accelerator} is used for text editing. Choose another shortcut.` };
  if (!/^(?:[A-Z0-9]|SPACE|F(?:[1-9]|1[0-9]|2[0-4]))$/.test(key)) {
    return { ok: false, message: unsupported };
  }
  if (captureConflictsWithVoice(accelerator, voiceShortcut)) {
    return { ok: false, message: `${accelerator} is assigned to Push-to-Talk. Choose another shortcut.` };
  }
  if (captureConflictsWithVoice(accelerator, handsFree)) {
    return { ok: false, message: `${accelerator} is assigned to Hands-free. Choose another shortcut.` };
  }
  return { ok: true, accelerator };
}

export function captureConflictsWithVoice(accelerator: string, voiceShortcut: string): boolean {
  return accelerator === voiceShortcut.replace(/^Control(?=\+)/, "Ctrl");
}

export function recordedCaptureShortcut(event: {
  key: string;
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  getModifierState: (key: "AltGraph") => boolean;
}, voiceShortcut: string, handsFree = ""): ShortcutValidation {
  if (event.getModifierState("AltGraph")) {
    return { ok: false, message: "AltGr is used for typing characters. Choose another shortcut." };
  }
  const key = event.key === " " ? "Space"
    : /^Digit[0-9]$/.test(event.code) && event.shiftKey ? event.code.slice(-1)
    : event.key;
  return validateCaptureShortcut([
    ...(event.ctrlKey ? ["Ctrl"] : []),
    ...(event.altKey ? ["Alt"] : []),
    ...(event.shiftKey ? ["Shift"] : []),
    ...(event.metaKey ? ["Win"] : []),
    key,
  ].join("+"), voiceShortcut, handsFree);
}
