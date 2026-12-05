/**
 * TypeEase AI - Short labels for detection rejection / failure reasons (Compatibility Lab, Selection Debug).
 * Full codes: docs/ipc-protocol.md.
 */
export const REASON_LABEL: Record<string, string> = {
  "no-selection": "No selection",
  "selection-too-short": "Too short",
  "selection-too-long": "Over 4,000 chars",
  "password-field": "Password field",
  "read-only": "Read-only text",
  "disabled-control": "Disabled control",
  "unsupported-control": "Not a text field",
  "unsupported-application": "No UI Automation text",
  "app-disabled": "App set to Off",
  "hotkey-only-app": "App set to Shortcut",
  "blocked-terminal": "Terminal (blocked)",
  "blocked-password-manager": "Password manager (blocked)",
  "elevated-target": "Admin app",
  "non-text-gesture": "Title bar / scrollbar drag",
  "gesture-not-on-selection": "Released away from text",
  "selection-not-visible": "Selection not visible",
  "uia-timeout": "UIA timeout",
  "uia-error": "UIA error",
  "clipboard-not-allowed": "Clipboard not allowed",
  "clipboard-no-change": "Nothing copied",
  duplicate: "Duplicate",
  "same-session": "Button already shown",
  paused: "Paused",
  "assistant-disabled": "Assistant off",
  "button-off": "Button turned off",
};
