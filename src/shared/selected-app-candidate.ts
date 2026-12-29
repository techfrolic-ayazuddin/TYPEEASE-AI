/** Selected-list validation never treats exclusion by the list itself as a permanent safety block. */
import { ProcessNameSchema } from "./settings/settings";
import type { AppMode, AppRuleRow } from "./types/helper";

export function selectedAppCandidate(
  input: string,
  selected: readonly string[],
  rows: readonly AppRuleRow[],
  overrides: Record<string, AppMode>,
): { process: string; allowed: boolean; reason: string } {
  const parsed = ProcessNameSchema.safeParse(input);
  if (
    !parsed.success ||
    Array.from(input).some((char) => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)
  )
    return { process: "", allowed: false, reason: "Choose an app or type its program name." };
  const process = parsed.data;
  const row = rows.find((item) => item.process === process);
  const reason = row?.locked
    ? "Blocked for safety."
    : overrides[process] === "disabled"
      ? "This app is set to Off below. Turn it on first."
      : selected.includes(process)
        ? "Already in the list."
        : selected.length >= 100
          ? "The list is full."
          : "";
  return { process, allowed: !reason, reason };
}
