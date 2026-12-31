/**
 * TypeEase AI - Renderer utility helpers.
 */
export { cn } from "../../../shared/ui/cn";

/** Format a number with compact notation (1.2k, 3M). */
export function formatCompactNumber(num: number): string {
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1).replace(/\.0$/, "") + "M";
  if (num >= 1_000) return (num / 1_000).toFixed(1).replace(/\.0$/, "") + "k";
  return num.toString();
}

/** Time-of-day greeting for the dashboard. */
export function greetingFor(date: Date): string {
  const hour = date.getHours();
  if (hour < 5) return "Good evening";
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** "Control+Space" as the key names printed on a keyboard. */
export const shortcutKeys = (shortcut: string): string[] =>
  shortcut.replace("Control", "Ctrl").split("+").filter(Boolean);
