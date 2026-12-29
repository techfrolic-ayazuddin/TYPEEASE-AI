/** Readable names for the codes stored with history and activity. Older or unknown codes are shown as they are. */
import { contentLabel, isContentAction } from "./content-actions";
import { ALL_ACTIONS, LANGUAGE_LABEL, type WritingMode } from "./types";

export function languageName(code: string | null | undefined): string {
  if (!code || code === "unknown") return "Not detected";
  return (LANGUAGE_LABEL as Record<string, string>)[code] ?? code;
}

export function modeName(mode: string): string {
  if (mode === "transliterate") return "Hindi script";
  if (mode === "custom-instructions") return "Custom Instructions";
  if (isContentAction(mode as WritingMode)) return contentLabel(mode as "summarize", null);
  return ALL_ACTIONS.find((action) => action.id === mode)?.label ?? mode;
}

/** "Improve", "Improve · Concise", "Summarize · Key points". The detail is left out when it repeats the name. */
export function actionName(mode: string, detail: string | null | undefined): string {
  const name = modeName(mode);
  return detail && detail !== name ? `${name} · ${detail}` : name;
}
