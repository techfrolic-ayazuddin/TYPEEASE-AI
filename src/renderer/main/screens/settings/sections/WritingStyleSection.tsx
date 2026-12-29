/** Explicit local writing preferences and protected vocabulary; no automatic learning. */
import { useState } from "react";
import { OUTPUT_LANGUAGES } from "../../../../../shared/ai/types";
import {
  DEFAULT_WRITING_STYLE,
  WritingStyleSchema,
  PersonalToneSchema,
  WritingLengthSchema,
  type WritingStyle,
} from "../../../../../shared/settings/writing-style";
import { Button } from "../../../../../shared/ui/Button";
import { Disclosure } from "../../../../../shared/ui/Disclosure";
import { Input } from "../../../../../shared/ui/Input";
import { Textarea } from "../../../../../shared/ui/Textarea";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingsGroup, SettingRow, ToggleRow } from "../SettingsPrimitives";

const FLAGS = [
  ["simpleVocabulary", "Use simple vocabulary"],
  ["avoidRobotic", "Avoid robotic wording"],
  ["preserveTechnical", "Keep technical terms"],
  ["preserveNamesNumbers", "Keep names and numbers"],
  ["avoidEmojis", "Avoid emojis"],
  ["avoidFiller", "Avoid filler words"],
] as const;
const selectClass =
  "max-w-44 rounded-md border border-line bg-surface-2 p-2 text-small text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-50";

export function WritingStyleSection() {
  const style = useSettingsStore((s) => s.settings.writingStyle);
  const update = useSettingsStore((s) => s.update);
  const [instructions, setInstructions] = useState(style.instructions);
  const [term, setTerm] = useState("");
  const [editing, setEditing] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState<"dictionary" | "style" | null>(null);
  async function save(next: WritingStyle) {
    const parsed = WritingStyleSchema.safeParse(next);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Check these preferences.");
      return false;
    }
    setBusy(true);
    setError("");
    try {
      const ok = await update({ path: "writingStyle", value: parsed.data });
      if (!ok) setError("These preferences could not be saved.");
      return ok;
    } finally {
      setBusy(false);
    }
  }
  const canSaveTerm = !busy && !!term.trim() && (editing !== null || style.dictionary.length < 100);
  async function saveTerm() {
    const dictionary = [...style.dictionary];
    if (editing === null) dictionary.push(term);
    else dictionary[editing] = term;
    if (await save({ ...style, dictionary })) {
      setTerm("");
      setEditing(null);
    }
  }
  async function reset(target: "dictionary" | "style") {
    if (confirm !== target) {
      setConfirm(target);
      return;
    }
    if (
      await save(
        target === "style" ? { ...DEFAULT_WRITING_STYLE, dictionary: [] } : { ...style, dictionary: [] },
      )
    ) {
      setConfirm(null);
      setEditing(null);
      setTerm("");
      if (target === "style") setInstructions("");
    }
  }
  return (
    <div className="space-y-7">
      <SectionIntro
        title="Writing Style"
        description="Tell TypeEase AI how you like to write. It does not learn from your texts."
      />
      {error && (
        <p role="alert" className="text-small text-danger">
          {error}
        </p>
      )}
      <SettingsGroup
        title="My style"
        description="Saved on this PC without encryption. When on, your style and dictionary go to your AI provider with each request. Do not enter secrets."
      >
        <ToggleRow
          title="Use my style"
          description="When off, your choices stay saved but are not used."
          checked={style.enabled}
          disabled={busy}
          onCheckedChange={(enabled) => void save({ ...style, enabled })}
        />
        <SettingRow
          title="Preferred tone"
          control={
            <select
              aria-label="Preferred tone"
              className={selectClass}
              disabled={busy}
              value={style.tone}
              onChange={(e) => void save({ ...style, tone: PersonalToneSchema.parse(e.target.value) })}
            >
              {PersonalToneSchema.options.map((v) => (
                <option key={v} value={v}>
                  {v === "match" ? "Match original" : v.charAt(0).toUpperCase() + v.slice(1)}
                </option>
              ))}
            </select>
          }
        />
        <SettingRow
          title="Preferred length"
          control={
            <select
              aria-label="Preferred length"
              className={selectClass}
              disabled={busy}
              value={style.length}
              onChange={(e) => void save({ ...style, length: WritingLengthSchema.parse(e.target.value) })}
            >
              {WritingLengthSchema.options.map((v) => (
                <option key={v} value={v}>
                  {v === "match" ? "Match original" : v.charAt(0).toUpperCase() + v.slice(1)}
                </option>
              ))}
            </select>
          }
        />
        <SettingRow
          title="Preferred language"
          description="Offered as one click in the writing window. Nothing is translated by itself."
          control={
            <select
              aria-label="Preferred language"
              className={selectClass}
              disabled={busy}
              value={style.language}
              onChange={(e) =>
                void save({ ...style, language: WritingStyleSchema.shape.language.parse(e.target.value) })
              }
            >
              {OUTPUT_LANGUAGES.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.label}
                </option>
              ))}
            </select>
          }
        />
      </SettingsGroup>
      <Disclosure title="More style choices" description="Vocabulary, emojis, names and technical terms.">
        {FLAGS.map(([key, title]) => (
          <ToggleRow
            key={key}
            title={title}
            checked={style[key]}
            disabled={busy}
            onCheckedChange={(value) => void save({ ...style, [key]: value })}
          />
        ))}
      </Disclosure>
      <SettingsGroup
        title="Personal instructions"
        description="Used for every action except Fix Grammar, which only corrects mistakes."
      >
        <div className="space-y-2 p-5">
          <label htmlFor="personal-instructions" className="text-small text-fg-muted">
            In your own words
          </label>
          <Textarea
            id="personal-instructions"
            rows={4}
            maxLength={2000}
            value={instructions}
            onChange={(e) => setInstructions(e.target.value)}
            aria-describedby="personal-count"
          />
          <div className="flex items-center justify-between gap-2">
            <p id="personal-count" className="text-caption text-fg-subtle">
              {instructions.length}/2000
            </p>
            <Button
              size="sm"
              disabled={busy || instructions === style.instructions}
              onClick={() => void save({ ...style, instructions })}
            >
              Save instructions
            </Button>
          </div>
        </div>
      </SettingsGroup>
      <SettingsGroup
        title="Personal dictionary"
        description="Names and terms that TypeEase AI should not change, up to 100. When your style is on, the whole list goes to your AI provider with each request."
      >
        <form
          className="space-y-3 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            if (canSaveTerm) void saveTerm();
          }}
        >
          <label htmlFor="dictionary-term" className="text-small text-fg-muted">
            {editing === null ? "Add a word or phrase" : "Edit word or phrase"}
          </label>
          <div className="flex flex-wrap gap-2">
            <Input
              id="dictionary-term"
              maxLength={80}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              containerClassName="min-w-0 flex-1"
            />
            <Button type="submit" size="sm" disabled={!canSaveTerm}>
              {editing === null ? "Add" : "Save"}
            </Button>
            {editing !== null && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditing(null);
                  setTerm("");
                }}
              >
                Cancel
              </Button>
            )}
          </div>
          <p className="text-caption text-fg-subtle">
            {style.dictionary.length} of 100 terms
          </p>
          <ul className="space-y-2">
            {style.dictionary.map((value, index) => (
              <li key={value} className="flex items-center gap-2">
                <span className="min-w-0 flex-1 break-words text-small">{value}</span>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Edit ${value}`}
                  onClick={() => {
                    setEditing(index);
                    setTerm(value);
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={busy}
                  aria-label={`Delete ${value}`}
                  onClick={() => {
                    void save({ ...style, dictionary: style.dictionary.filter((_, i) => i !== index) });
                    setEditing(null);
                    setTerm("");
                  }}
                >
                  Delete
                </Button>
              </li>
            ))}
          </ul>
          <Button
            size="sm"
            variant="secondary"
            disabled={busy || !style.dictionary.length}
            onClick={() => void reset("dictionary")}
          >
            {confirm === "dictionary" ? "Yes, clear the dictionary" : "Clear dictionary"}
          </Button>
        </form>
      </SettingsGroup>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" disabled={busy} onClick={() => void reset("style")}>
          {confirm === "style" ? "Yes, reset my style" : "Reset my style"}
        </Button>
        {confirm && (
          <Button variant="secondary" onClick={() => setConfirm(null)}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}
