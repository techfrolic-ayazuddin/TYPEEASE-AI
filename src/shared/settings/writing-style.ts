/** Explicit local writing preferences; never learned from history or the clipboard. */
import { z } from "zod";
import { OutputLanguageSchema } from "../ai/types";

export const INSTRUCTION_LIMIT = 2000;
export const CustomInstructionSchema = z.string().max(INSTRUCTION_LIMIT).trim().min(1);
export const PersonalToneSchema = z.enum([
  "match",
  "natural",
  "professional",
  "friendly",
  "formal",
  "casual",
  "confident",
  "polite",
]);
export const WritingLengthSchema = z.enum(["match", "concise", "balanced", "detailed"]);
export const DictionaryEntrySchema = z
  .string()
  .max(80)
  .trim()
  .min(1)
  .refine(
    (v) => Array.from(v).every((char) => char.charCodeAt(0) >= 32 && char.charCodeAt(0) !== 127),
    "Use one word or phrase",
  );
export const DictionarySchema = z
  .array(DictionaryEntrySchema)
  .max(100)
  .refine(
    (entries) => new Set(entries.map((v) => v.toLocaleLowerCase("en-US"))).size === entries.length,
    "That word or phrase already exists",
  );
export const WritingStyleSchema = z
  .object({
    enabled: z.boolean(),
    tone: PersonalToneSchema,
    length: WritingLengthSchema,
    language: OutputLanguageSchema,
    simpleVocabulary: z.boolean(),
    avoidRobotic: z.boolean(),
    preserveTechnical: z.boolean(),
    preserveNamesNumbers: z.boolean(),
    avoidEmojis: z.boolean(),
    avoidFiller: z.boolean(),
    instructions: z.string().max(INSTRUCTION_LIMIT),
    dictionary: DictionarySchema,
  })
  .strict();
export type WritingStyle = z.infer<typeof WritingStyleSchema>;
export const DEFAULT_WRITING_STYLE: WritingStyle = {
  enabled: false,
  tone: "match",
  length: "match",
  language: "same",
  simpleVocabulary: false,
  avoidRobotic: false,
  preserveTechnical: true,
  preserveNamesNumbers: true,
  avoidEmojis: false,
  avoidFiller: false,
  instructions: "",
  dictionary: [],
};

/** Recover individual preference fields without discarding unrelated settings. */
export function normalizeWritingStyle(input: unknown): WritingStyle {
  const raw =
    input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const result = { ...DEFAULT_WRITING_STYLE, dictionary: [] as string[] };
  for (const key of Object.keys(WritingStyleSchema.shape) as Array<keyof WritingStyle>) {
    const parsed = WritingStyleSchema.shape[key].safeParse(raw[key]);
    if (parsed.success) Object.assign(result, { [key]: parsed.data });
  }
  return result;
}
