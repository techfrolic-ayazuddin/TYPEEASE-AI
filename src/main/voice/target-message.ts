/** Explain the native veto without exposing target text or offering an unsafe retry. */
export function voiceTargetMessage(reason: string): string {
  switch (reason) {
    case "keys-not-held":
    case "primary-state-unconfirmed":
    case "modifier-state-unconfirmed":
      return "Windows could not confirm the shortcut. Release both keys and try again.";
    case "foreground-changed":
      return "You moved to another window. Go back to your text and try again.";
    case "editor-changed-during-setup":
    case "native-focus-changed":
      return "The text field changed. Click your text field and try again.";
    case "editor-focus-unverified":
    case "foreground-check-failed":
      return "TypeEase could not find your text field. Click inside it and try again.";
    case "injected-input":
    case "extra-key-down":
    case "extra-modifier":
      return "The shortcut works only with keys you press yourself, without any other key. Release all keys and try again. If this keeps happening, use the Voice typing button.";
    case "password-field":
      return "Voice typing is blocked in password fields. Click an ordinary text field, then hold your shortcut again.";
    case "password-status-unverified":
      return "TypeEase could not check whether this is a password field, so it does not record here. Click inside the text field, then hold your shortcut again.";
    case "read-only-field":
      return "This field is read-only. Click a field you can type in, then hold your shortcut again.";
    case "editable-range-unverified":
      return "TypeEase cannot insert text in this app. Click another text field and hold your shortcut again, or use the Voice typing button.";
    case "accessibility-timeout":
      return "The app did not answer in time. Wait a moment, then hold your shortcut again.";
    case "adapter-timeout":
      return "The document did not answer in time. Wait a moment and try again.";
    case "busy":
      return "TypeEase is still busy. Finish or cancel that first.";
    case "app-policy":
      return "TypeEase is turned off for this app. You can change this in Settings → Apps.";
    case "app-protected":
      return "TypeEase does not work in terminals and password managers, to protect your information.";
    case "app-elevated":
      return "This app runs as administrator, so Windows keeps TypeEase out of it. Open it normally and try again.";
    case "own-window":
      return "This is TypeEase’s own window. Click inside another app and try again.";
    case "target-or-monitor-unavailable":
      return "TypeEase could not follow your shortcut safely. Release the keys, click your text field and try again.";
    case "word-protected-read-only-or-inactive":
      return "Word has no open document that can be edited. Click inside your document and try again.";
    case "target-changed":
      return "We couldn’t tell which window is active. Click in a text field and use your shortcut again.";
    case "released-or-target-changed":
      return "The shortcut was released too early, or you moved to another field. Click your text field, then hold the shortcut again.";
    default:
      return "Voice typing is not available here. Click another text field, then hold your shortcut again.";
  }
}
