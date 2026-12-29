import { ProcessingRoute } from "../../../voice/ProcessingRoute";
import { Disclosure } from "../../../../../shared/ui/Disclosure";
import { VoiceLanguageFields } from "../../../voice/VoiceLanguageFields";
/** Shortcut preferences and voice key capture; configuration never arms dictation. */
import { Button } from "../../../../../shared/ui/Button";
import {
  DEFAULT_VOICE_SHORTCUT,
  VOICE_SHORTCUTS,
  recordedVoiceShortcut,
} from "../../../../../shared/voice-shortcut";
import { Badge } from "../../../../../shared/ui/Badge";
import { useEffect, useState } from "react";
import { useSettingsStore } from "../../../stores/settingsStore";
import { Toggle } from "../../../../../shared/ui/Toggle";
import { useHelperStore } from "../../../stores/helperStore";
import { KeyCombo } from "../../../../../shared/ui/Kbd";
import { IN_APP_SHORTCUTS } from "../../../navigation";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";
import { CaptureShortcut } from "./CaptureShortcut";

export function ShortcutsSection() {
  return (
    <div className="space-y-7">
      <SectionIntro title="Shortcuts" description="Use TypeEase AI from the keyboard, in any app." />

      <SettingsGroup title="Improve selected text" description="Works in other apps while TypeEase AI is running.">
        <CaptureShortcut status={<GlobalHotkeyStatus />} />
      </SettingsGroup>

      <VoiceShortcut />

      <SettingsGroup title="In this window" description="Work while the TypeEase AI window is in front.">
        {IN_APP_SHORTCUTS.map((shortcut) => (
          <SettingRow
            key={shortcut.label}
            className="min-h-12 py-2.5"
            title={shortcut.label}
            control={<KeyCombo keys={shortcut.keys} />}
          />
        ))}
      </SettingsGroup>
    </div>
  );
}

function VoiceShortcut() {
  const voice = useSettingsStore((s) => s.settings.voice);
  const update = useSettingsStore((s) => s.update);
  const error = useSettingsStore((s) => s.error);
  const [status, setStatus] = useState("");
  const [editing, setEditing] = useState<"shortcut" | "handsFreeShortcut">();
  const [draft, setDraft] = useState("");
  const [invalid, setInvalid] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    void window.electronAPI.voice.shortcutStatus().then(setStatus).catch(() => setStatus("Status not known"));
  }, [voice.enabled, voice.shortcut, voice.handsFreeShortcut]);
  const save = async () => {
    if (!editing || saving || invalid) return;
    setSaving(true);
    if (await update({ path: "voice", value: { ...voice, [editing]: draft } })) setEditing(undefined);
    setSaving(false);
  };
  return (
    <div className="space-y-3">
    <SettingsGroup title="Voice typing" description="Speak instead of typing, in most text fields.">
      <SettingRow title="Voice typing shortcuts"
        description={status}
        control={<Toggle aria-label="Enable voice typing shortcuts" checked={voice.enabled}
          onCheckedChange={(enabled) => void update({ path: "voice", value: { ...voice, enabled } })} />}
      />
      {(["shortcut", "handsFreeShortcut"] as const).map((field) => {
        const toggle = field === "handsFreeShortcut";
        const title = toggle ? "Hands-free mode" : "Push-to-Talk";
        const active = editing === field;
        const key = active ? draft : voice[field];
        return (
          <div key={field}>
            <SettingRow
              title={title}
              description={toggle
                ? "Press once to start and again to stop."
                : "Hold while you speak, then release. Press the keys yourself: shortcuts sent by other programs do not start a recording."}
              control={
                <Button variant="secondary" disabled={saving} aria-label={active ? "Record " + title : "Edit " + title + " shortcut " + (key || "off")}
                  onClick={() => {
                    setEditing(field);
                    setDraft(voice[field] || "");
                    setInvalid("");
                  }}
                  onKeyDown={(event) => {
                    if (!active || event.key === "Tab") return;
                    event.preventDefault();
                    event.stopPropagation();
                    if (event.key === "Escape") return setEditing(undefined);
                    if (event.repeat || ["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
                    const next = recordedVoiceShortcut(event);
                    setInvalid(next ? "" : "This combination cannot be used. Try another one or choose from the list.");
                    if (next) setDraft(next);
                  }}>
                  {key ? <KeyCombo keys={key.replace("Control", "Ctrl").split("+")} /> : "Set shortcut"}
                </Button>
              }
            />
            {active && (
              <div className="space-y-2 px-5 pb-4 text-small text-muted">
                <p>Press the new keys now: Ctrl + Space, Ctrl + F9 to F11, or Ctrl + Shift + a letter (not I, V or Z).</p>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={title + " preset"} value={draft}
                    className="rounded-md border border-line bg-surface-2 px-2 py-1.5 text-fg"
                    onChange={(e) => { setDraft(e.target.value); setInvalid(""); }}>
                    <option value="">Off</option>
                    {[...new Set([...VOICE_SHORTCUTS, draft])].filter(Boolean).map((value) => (
                      <option value={value} key={value}>{value.replace("Control", "Ctrl").replaceAll("+", " + ")}</option>
                    ))}
                  </select>
                  <Button size="sm" disabled={saving || !!invalid} onClick={() => void save()}>Save</Button>
                  <Button size="sm" variant="secondary" disabled={saving} onClick={() => setEditing(undefined)}>Cancel</Button>
                  <Button size="sm" variant="ghost" disabled={saving}
                    onClick={() => { setDraft(toggle ? "" : DEFAULT_VOICE_SHORTCUT); setInvalid(""); }}>
                    Reset to default
                  </Button>
                </div>
                {invalid && <p role="alert">{invalid}</p>}
              </div>
            )}
          </div>
        );
      })}
      {error && <p role="alert" className="px-5 pb-3 text-small text-fg">{error}</p>}
      <SettingRow
        title="Insert the text automatically"
        description={voice.autoInsert
          ? "Keep your cursor in place. TypeEase checks the text field again first. In some apps it uses the clipboard for a moment. If the check fails, you can copy the text."
          : "You check the text first, then copy it yourself."}
        control={
          <Toggle
            aria-label="Insert automatically after dictation"
            checked={voice.autoInsert}
            onCheckedChange={(autoInsert) => void update({ path: "voice", value: { ...voice, autoInsert } })}
          />
        }
      />
    </SettingsGroup>
    <Disclosure title="More voice options" description="Languages, hold time, recording window and sound">
      <div className="p-5">
        <VoiceLanguageFields
          settings={voice}
          save={(patch) => void update({ path: "voice", value: { ...voice, ...patch } })}
        />
      </div>
      <SettingRow
        title="Push-to-Talk hold time"
        description="How long to hold the keys before recording starts. Shorter presses are ignored and nothing is sent."
        control={
          <select
            aria-label="Push-to-Talk hold time"
            value={voice.holdMs}
            className="rounded-md border border-line bg-surface-2 px-2 py-1.5 text-small text-fg focus-visible:ring-2 focus-visible:ring-accent"
            onChange={(event) =>
              void update({ path: "voice", value: { ...voice, holdMs: Number(event.target.value) } })
            }
          >
            {[200, 250, 300, 350].map((ms) => (
              <option key={ms} value={ms}>
                {ms / 1000} seconds
              </option>
            ))}
          </select>
        }
      />
      <SettingRow
        title="Show the recording window while the text is prepared"
        description="It is always shown while the microphone is on, and for results and errors."
        control={
          <Toggle
            aria-label="Show the recording window while the text is prepared"
            checked={voice.showOverlay}
            onCheckedChange={(showOverlay) =>
              void update({ path: "voice", value: { ...voice, showOverlay } })
            }
          />
        }
      />
      <SettingRow
        title="Sound when recording stops"
        description="Plays a quiet tone."
        control={
          <Toggle
            aria-label="Sound when recording stops"
            checked={voice.feedbackSound}
            onCheckedChange={(feedbackSound) =>
              void update({ path: "voice", value: { ...voice, feedbackSound } })
            }
          />
        }
      />
      <div className="px-5 py-3.5"><ProcessingRoute voice={voice} /></div>
    </Disclosure>
    </div>
  );
}

function GlobalHotkeyStatus() {
  const status = useHelperStore((s) => s.status);
  const hotkey = status?.hotkey;
  if (!status || status.state !== "connected" || !hotkey) {
    return <>TypeEase AI is starting. The shortcut works in a moment.</>;
  }
  if (!hotkey.enabled) return <>Turned off in Settings → General.</>;
  if (!hotkey.registered)
    return <span className="text-danger">{hotkey.error ?? "Could not register the shortcut."}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Badge variant="success" size="sm" dot>
        Active
      </Badge>
      Select text, then press the shortcut. Press it again to use the window with the keyboard.
    </span>
  );
}
