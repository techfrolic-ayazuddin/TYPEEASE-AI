import { z } from "zod";

export const CONTENT_ACTIONS = {
  "smart-reply": [
    ["professional", "Professional Reply"],
    ["friendly", "Friendly Reply"],
    ["short", "Short Reply"],
    ["polite", "Polite Reply"],
    ["custom", "Custom Reply"],
  ],
  summarize: [
    ["short", "Short Summary"],
    ["detailed", "Detailed Summary"],
    ["key-points", "Key Points"],
  ],
  explain: [
    ["simple", "Explain Simply"],
    ["detailed", "Detailed Explanation"],
  ],
} as const;
export type ContentAction = keyof typeof CONTENT_ACTIONS;
export const ContentSubtypeSchema = z.enum([
  "professional",
  "friendly",
  "short",
  "polite",
  "custom",
  "detailed",
  "key-points",
  "simple",
]);
export type ContentSubtype = z.infer<typeof ContentSubtypeSchema>;
export function isContentAction(mode: string | null): mode is ContentAction {
  return mode !== null && Object.hasOwn(CONTENT_ACTIONS, mode);
}
export function validContentSubtype(mode: ContentAction, subtype: ContentSubtype): boolean {
  return CONTENT_ACTIONS[mode].some(([id]) => id === subtype);
}
export function contentLabel(mode: ContentAction, subtype: ContentSubtype | null): string {
  return (
    CONTENT_ACTIONS[mode].find(([id]) => id === subtype)?.[1] ??
    { "smart-reply": "Smart Reply", summarize: "Summarize", explain: "Explain" }[mode]
  );
}
