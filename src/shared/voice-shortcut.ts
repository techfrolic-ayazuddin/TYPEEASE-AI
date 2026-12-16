/** Voice bindings; legacy three-key settings remain readable for explicit migration. */
export const DEFAULT_VOICE_SHORTCUT = "Control+Space";
export const VOICE_SHORTCUTS = [DEFAULT_VOICE_SHORTCUT, "Control+F9", "Control+F10", "Control+F11"] as const;
export function approvedVoiceShortcut(value: string): boolean {
  return /^Control\+Shift\+[A-HJ-UW-Y]$/.test(value) || (VOICE_SHORTCUTS as readonly string[]).includes(value);
}
export function recordedVoiceShortcut(event: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  if (!event.ctrlKey || event.altKey || event.metaKey) return null;
  if (event.shiftKey && !/^Key[A-Z]$/.test(event.code)) return null;
  const value = event.shiftKey ? "Control+Shift+" + event.code.slice(-1) : `Control+${event.code}`;
  return approvedVoiceShortcut(value) ? value : null;
}
