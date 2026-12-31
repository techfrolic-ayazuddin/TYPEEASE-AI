/** Per-operation guidance only. A hint never grants native access. */
import { MAX_CHARS, validateLength } from "./popup/types";

export type EditorCapability =
  | "capture-available" | "capture-unavailable" | "read-only-action" | "replace-recheck"
  | "record-eligible" | "insert-recheck" | "copy-only" | "restricted"
  | "unknown" | "target-changed" | "failed" | "write-uncertain";

const reasons = {
  selected: ["capture-available", "Your text is selected. Choose what to do with it."],
  empty: ["capture-unavailable", "Select text in your editor, then use the shortcut."],
  short: ["capture-unavailable", "Select at least one word. Numbers and symbols alone cannot be improved."],
  long: ["capture-unavailable", `Select up to ${MAX_CHARS.toLocaleString("en-US")} characters.`],
  reading: ["read-only-action", "Your original text stays as it is. You can copy this result."],
  review: ["replace-recheck", "Check the result. Apply replaces your selected text."],
  recording: ["record-eligible", "Text field found. Starting the microphone…"],
  reviewing: ["copy-only", "Starting the microphone… You can copy the text when it is ready."],
  inserting: ["insert-recheck", "Checking the text field…"],
  disabled: ["copy-only", "Automatic insert is off. Check your text, then copy it."],
  handsFree: ["copy-only", "Hands-free recordings are not inserted automatically. Check your text, then copy it."],
  caret: ["copy-only", "TypeEase could not confirm where to insert the text. Copy it and paste it yourself."],
  copy: ["copy-only", "TypeEase cannot replace text here. Copy the result and paste it yourself."],
  protected: ["restricted", "This is a protected field, such as a password. TypeEase does not read it."],
  excluded: ["restricted", "TypeEase is turned off for this app. You can change this in Settings → Apps."],
  restricted: ["restricted", "TypeEase does not work in this app, to protect your information."],
  unknown: ["unknown", "TypeEase could not find a text field here. Click inside a text box and try again."],
  unsupported: ["capture-unavailable", "TypeEase cannot read text from here. Try another text field."],
  readOnly: ["capture-unavailable", "This field is read-only. Choose a text field you can type in."],
  selection: ["target-changed", "Your text is no longer selected. Select it again."],
  changed: ["target-changed", "You moved to another window. Go back and select the text again."],
  lost: ["target-changed", "Your selection changed, so Apply is off. Copy the result, or select the text again."],
  shortcut: ["capture-unavailable", "Release the other keys, then try your capture shortcut."],
  clipboard: ["failed", "The Windows clipboard could not be used. Try again in a moment."],
  restore: ["failed", "Your earlier clipboard content could not be put back. Check it before you paste."],
  busy: ["failed", "TypeEase is still busy with something else. Finish or cancel it first."],
  permission: ["failed", "Windows is blocking the microphone. Check Windows privacy settings."],
  interrupted: ["failed", "Recording was interrupted. Check your microphone and start again."],
  uncertain: ["write-uncertain", "TypeEase could not confirm whether your text changed. Check your document before you paste anything."],
} as const satisfies Record<string, readonly [EditorCapability, string]>;

export type EditorReason = keyof typeof reasons;
export function feedback(reason: EditorReason) {
  const [kind, message] = reasons[reason];
  return { kind, reason, message };
}

export function writingFeedback(text: string, readOnlyAction = false) {
  const length = validateLength(text);
  if (length !== "ok") return feedback(length === "too-short" ? "short" : "long");
  return feedback(readOnlyAction ? "reading" : "selected");
}

export function captureFeedback(code?: string) {
  switch (code) {
    case "no-selection": return feedback("empty");
    case "password-field": return feedback("protected");
    case "app-disabled": return feedback("excluded");
    case "blocked-password-manager":
    case "blocked-terminal": return feedback("restricted");
    case "read-only": return feedback("readOnly");
    case "unsupported-control":
    case "unsupported-application":
    case "disabled-control": return feedback("unsupported");
    case "modifiers-held": return feedback("shortcut");
    case "clipboard-no-change":
    case "clipboard-no-text":
    case "selection-not-visible": return feedback("selection");
    case "clipboard-timeout":
    case "clipboard-too-large":
    case "clipboard-busy": return feedback("clipboard");
    case "clipboard-restore-failed": return feedback("restore");
    case "selection-too-short": return feedback("short");
    case "selection-too-long": return feedback("long");
    case "focus-changed": return feedback("changed");
    case "selection-changed": return feedback("selection");
    case "busy": return feedback("busy");
    default: return feedback("unknown");
  }
}

export function refusalFeedback(reason?: string) {
  switch (reason) {
    case "selection-changed":
    case "target-changed": return feedback("lost");
    case "clipboard-busy": return feedback("clipboard");
    case "copy-only":
    case "unsupported":
    case "cancelled":
    case "elevated-target":
    case "uia-timeout":
    case "invalid-session":
    case "helper-unavailable":
    case "modifiers-held": return feedback("copy");
    default: return feedback("uncertain");
  }
}
