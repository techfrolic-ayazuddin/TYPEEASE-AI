/**
 * TypeEase AI - Short labels for detection rejection / failure reasons (Compatibility Lab, Selection Debug).
 * Full codes: docs/ipc-protocol.md.
 */
export const REASON_LABEL: Record<string, string> = {
  "no-selection": "No selection",
  "selection-too-short": "Too short",
  "selection-too-long": "Over 4,000 characters",
  "password-field": "Password field",
  "read-only": "Read-only text",
  "disabled-control": "Field is turned off",
  "unsupported-control": "Not a text field",
  "unsupported-application": "App does not share its text",
  "app-disabled": "App set to Off",
  "hotkey-only-app": "App set to Shortcut only",
  "blocked-terminal": "Terminal (blocked)",
  "blocked-password-manager": "Password manager (blocked)",
  "elevated-target": "App runs as administrator",
  "non-text-gesture": "Window or scroll bar was dragged",
  "gesture-not-on-selection": "Mouse released away from the text",
  "selection-not-visible": "Selection not visible",
  "uia-timeout": "App did not answer in time",
  "uia-error": "App could not be read",
  "clipboard-not-allowed": "Clipboard not used in this app",
  "clipboard-no-change": "Nothing copied",
  duplicate: "Same selection as before",
  "same-session": "Button already shown",
  paused: "Paused",
  "assistant-disabled": "Help with selected text is off",
  "button-off": "Button turned off",
};
