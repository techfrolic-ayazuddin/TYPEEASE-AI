/** Per-operation guidance only. A hint never grants native access. */
import { MAX_CHARS, MIN_CHARS, MIN_WORDS, validateLength } from "./popup/types";

export type EditorCapability =
  | "capture-available" | "capture-unavailable" | "read-only-action" | "replace-recheck"
  | "record-eligible" | "insert-recheck" | "copy-only" | "restricted"
  | "unknown" | "target-changed" | "failed" | "write-uncertain";

const reasons = {
  selected: ["capture-available", "Selection captured. Choose an action. Apply checks the selection again."],
  empty: ["capture-unavailable", "Select text in your editor, then use the shortcut."],
  short: ["capture-unavailable", `Select at least ${MIN_WORDS} words and ${MIN_CHARS} characters for writing.`],
  long: ["capture-unavailable", `Select up to ${MAX_CHARS.toLocaleString("en-US")} characters.`],
  reading: ["read-only-action", "This action leaves the selection unchanged. You can copy the result."],
  review: ["replace-recheck", "Review the result. Apply checks the original selection again."],
  recording: ["record-eligible", "Editor verified. Preparing microphone…"],
  inserting: ["insert-recheck", "Checking the original caret…"],
  disabled: ["copy-only", "Automatic insertion is off. Review or copy your transcript."],
  handsFree: ["copy-only", "Hands-free uses Copy only. Review your transcript before pasting."],
  caret: ["copy-only", "TypeEase could not verify the caret. Copy the transcript and paste it into your editor."],
  copy: ["copy-only", "Apply is unavailable here. Copy the result and paste it yourself."],
  protected: ["restricted", "This field is protected. Choose an ordinary text field."],
  excluded: ["restricted", "This app is excluded. Review your app settings."],
  restricted: ["restricted", "TypeEase is restricted here. Choose another editor."],
  unknown: ["unknown", "TypeEase could not verify this field. Click inside an editable text box."],
  unsupported: ["capture-unavailable", "This control does not support capture. Select text in another editor."],
  readOnly: ["capture-unavailable", "This field is read-only. Choose a writable text field."],
  selection: ["target-changed", "The selection is no longer available. Select the text again."],
  changed: ["target-changed", "The editor changed. Return to the original editor and select the text again."],
  lost: ["target-changed", "Apply unavailable. The original selection needs to be checked again. Copy the result or reselect the text."],
  shortcut: ["capture-unavailable", "Release the other keys, then try your capture shortcut."],
  clipboard: ["failed", "The clipboard is unavailable. Check it before trying again."],
  restore: ["failed", "The clipboard could not be restored. Check its contents before pasting."],
  busy: ["failed", "Another operation is active. Finish or cancel it first."],
  permission: ["failed", "Microphone permission denied. Check Windows privacy settings."],
  interrupted: ["failed", "Recording was interrupted. Check your microphone and start again."],
  uncertain: ["write-uncertain", "The write could not be confirmed. Check the original editor and clipboard before copying or pasting."],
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
