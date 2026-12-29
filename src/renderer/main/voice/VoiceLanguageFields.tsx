import { useId } from "react";
import { Button } from "../../../shared/ui/Button";
import type { VoiceSettings } from "../../../shared/voice";
import {
  VoiceSpokenSchema,
  VoiceOutputSchema,
  VOICE_SPOKEN_LABELS,
  VOICE_OUTPUT_LABELS,
  VOICE_LANGUAGE_DEFAULTS,
} from "../../../shared/voice-languages";

const control =
  "w-full min-w-0 rounded-md border border-line bg-surface-2 p-2 text-body text-fg focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-45";

/** Same catalog, descriptions and saved values in the drawer and shortcut settings. */
export function VoiceLanguageFields({
  settings,
  save,
  disabled = false,
}: {
  settings: VoiceSettings;
  save: (patch: Partial<VoiceSettings>) => void;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <fieldset disabled={disabled} className="min-w-0 space-y-4">
      <legend className="mb-3 text-small font-medium text-fg">Languages</legend>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${id}-spoken`} className="text-small text-fg-muted">
            Spoken language
          </label>
          <select
            id={`${id}-spoken`}
            aria-describedby={`${id}-spoken-help`}
            className={control}
            value={settings.language}
            onChange={(event) => save({ language: VoiceSpokenSchema.parse(event.target.value) })}
          >
            <optgroup label="Common choices">
              {VoiceSpokenSchema.options.slice(0, 5).map((key) => (
                <option key={key} value={key}>
                  {VOICE_SPOKEN_LABELS[key]}
                </option>
              ))}
            </optgroup>
            <optgroup label="More languages">
              {VoiceSpokenSchema.options.slice(5).map((key) => (
                <option key={key} value={key}>
                  {VOICE_SPOKEN_LABELS[key]}
                </option>
              ))}
            </optgroup>
          </select>
          <p id={`${id}-spoken-help`} className="text-caption text-fg-subtle">
            The language you speak. Auto detect also works when you mix languages.
          </p>
        </div>
        <div className="min-w-0 space-y-1.5">
          <label htmlFor={`${id}-output`} className="text-small text-fg-muted">
            Language of the text
          </label>
          <select
            id={`${id}-output`}
            aria-describedby={`${id}-output-help`}
            className={control}
            value={settings.output}
            onChange={(event) => save({ output: VoiceOutputSchema.parse(event.target.value) })}
          >
            <optgroup label="Common choices">
              {VoiceOutputSchema.options.slice(0, 5).map((key) => (
                <option key={key} value={key}>
                  {VOICE_OUTPUT_LABELS[key]}
                </option>
              ))}
            </optgroup>
            <optgroup label="More languages">
              {VoiceOutputSchema.options.slice(5).map((key) => (
                <option key={key} value={key}>
                  {VOICE_OUTPUT_LABELS[key]}
                </option>
              ))}
            </optgroup>
          </select>
          <p id={`${id}-output-help`} className="text-caption text-fg-subtle">
            Any choice other than Keep original sends the text to your writing AI, which may cost extra.
          </p>
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-caption text-fg-subtle">
          Used for the voice typing panel and both voice shortcuts.
        </p>
        <Button type="button" size="sm" variant="ghost" onClick={() => save(VOICE_LANGUAGE_DEFAULTS)}>
          Reset languages
        </Button>
      </div>
    </fieldset>
  );
}
