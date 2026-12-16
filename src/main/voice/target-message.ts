/** Explain the native veto without exposing target text or offering an unsafe retry. */
export function voiceTargetMessage(reason: string): string {
  switch (reason) {
    case "keys-not-held":
    case "primary-state-unconfirmed":
    case "modifier-state-unconfirmed":
      return "Windows could not confirm the shortcut. Release both keys and try again.";
    case "foreground-changed":
      return "The active window changed. Return to your editor.";
    case "editor-changed-during-setup":
    case "native-focus-changed":
      return "The focused control changed. Click your text field and try again.";
    case "editor-focus-unverified":
    case "foreground-check-failed":
      return "Windows could not verify the focused editor. Click inside the text box.";
    case "injected-input":
    case "extra-key-down":
    case "extra-modifier":
      return "Other input interrupted the shortcut. Release the keys and try again.";
    case "password-field":
      return "Voice typing is blocked in password fields. Focus an ordinary editable field, then hold your shortcut again.";
    case "password-status-unverified":
      return "Windows could not verify whether this field is a password field. Click inside the text box, then hold your shortcut again.";
    case "read-only-field":
      return "This field is read-only. Focus a writable field, then hold your shortcut again.";
    case "editable-range-unverified":
      return "This app did not expose a verified writable text range. Focus an editable field and hold your shortcut again, or use manual Voice typing.";
    case "accessibility-timeout":
      return "The app did not respond to the accessibility check. Wait for it to respond, then hold your shortcut again.";
    case "adapter-timeout":
      return "The editor timed out while verifying its document. Check that the document is responsive.";
    case "busy":
      return "Another operation is active. Finish or cancel it before starting a recording.";
    case "app-policy":
      return "Recording is restricted here. Check your app settings or choose another editor.";
    case "target-or-monitor-unavailable":
      return "TypeEase could not monitor the shortcut and editor safely. Release the shortcut and check the focused editor.";
    case "word-protected-read-only-or-inactive":
      return "Word did not report an active, writable document. Click inside an editable document.";
    case "target-changed":
      return "TypeEase could not verify that the focused text box belongs to the active window. Click inside the text box, then hold your shortcut again.";
    case "released-or-target-changed":
      return "Focus changed or the shortcut was released during validation. Focus your text field, then hold the shortcut again.";
    default:
      return "This target is unavailable or unsafe for voice typing. Focus a supported editable field, then hold your shortcut again.";
  }
}
