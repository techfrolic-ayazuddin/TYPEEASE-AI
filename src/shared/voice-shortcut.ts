/** Approved two-key bindings; legacy three-key settings remain readable for explicit migration. */
export const DEFAULT_VOICE_SHORTCUT = "Control+Space";
export const VOICE_SHORTCUTS = [DEFAULT_VOICE_SHORTCUT, "Control+F9", "Control+F10", "Control+F11"] as const;
export function approvedVoiceShortcut(value: string): boolean {
  return (VOICE_SHORTCUTS as readonly string[]).includes(value);
}
export function recordedVoiceShortcut(event: {
  code: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
}): string | null {
  if (!event.ctrlKey || event.altKey || event.shiftKey || event.metaKey) return null;
  const value = `Control+${event.code}`;
  return approvedVoiceShortcut(value) ? value : null;
}
