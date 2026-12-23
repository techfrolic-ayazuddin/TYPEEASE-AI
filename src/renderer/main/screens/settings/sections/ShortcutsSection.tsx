import { ProcessingRoute } from "../../../voice/ProcessingRoute";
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
      <SectionIntro title="Shortcuts" description="Move around TypeEase AI quickly with the keyboard." />

      <SettingsGroup
        title="In this window"
        description="Available whenever the TypeEase AI window is focused."
      >
        {IN_APP_SHORTCUTS.map((shortcut) => (
          <SettingRow
            key={shortcut.label}
            className="min-h-12 py-2.5"
            title={shortcut.label}
            control={<KeyCombo keys={shortcut.keys} />}
          />
        ))}
      </SettingsGroup>

      <SettingsGroup
        title="Global shortcuts"
        description="Shortcut availability depends on app permissions and the focused field."
      >
        <CaptureShortcut status={<GlobalHotkeyStatus />} />
        <VoiceShortcut />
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
    void window.electronAPI.voice.shortcutStatus().then(setStatus).catch(() => setStatus("Unavailable"));
  }, [voice.enabled, voice.shortcut, voice.handsFreeShortcut]);
  const save = async () => {
    if (!editing || saving || invalid) return;
    setSaving(true);
    if (await update({ path: "voice", value: { ...voice, [editing]: draft } })) setEditing(undefined);
    setSaving(false);
  };
  return (
    <>
      <div className="px-5 py-3"><ProcessingRoute voice={voice} /></div>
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
                ? "Press once to start. Press again while Listening to transcribe, or during preparation to cancel."
                : "Hold to record. Release to send the audio for transcription."}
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
                    setInvalid(next ? "" : "Unsupported combination. Choose a shortcut from the list or try another.");
                    if (next) setDraft(next);
                  }}>
                  {key ? <KeyCombo keys={key.replace("Control", "Ctrl").split("+")} /> : "Set shortcut"}
                </Button>
              }
            />
            {active && (
              <div className="space-y-2 px-5 pb-4 text-small text-muted">
                <p>With the shortcut button focused, press Ctrl + Space, Ctrl + F9–F11 or Ctrl + Shift + a letter except I, V or Z.</p>
                <div className="flex flex-wrap items-center gap-2">
                  <select aria-label={title + " preset"} value={draft}
                    className="rounded-md border border-line bg-surface-2 px-2 py-1.5 text-fg"
                    onChange={(e) => { setDraft(e.target.value); setInvalid(""); }}>
                    <option value="">Disabled</option>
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
      <div className="border-t border-line p-4">
        <VoiceLanguageFields
          settings={voice}
          save={(patch) => void update({ path: "voice", value: { ...voice, ...patch } })}
        />
      </div>
      <SettingRow
        title="Push-to-Talk hold time"
        description="Short taps cancel without uploading. Extra keys cancel the active hold. Global application conflicts cannot all be detected."
        control={
          <select
            aria-label="Voice hold threshold"
            value={voice.holdMs}
            className="rounded-md border border-line bg-surface-2 px-2 py-1.5 text-small text-fg focus-visible:ring-2 focus-visible:ring-accent"
            onChange={(event) =>
              void update({ path: "voice", value: { ...voice, holdMs: Number(event.target.value) } })
            }
          >
            {[200, 250, 300, 350].map((ms) => (
              <option key={ms} value={ms}>
                {ms} ms
              </option>
            ))}
          </select>
        }
      />
      <SettingRow
        title="Automatic insertion for both voice shortcuts"
        description={voice.autoInsert
          ? "On · Keep the cursor in place. TypeEase checks the field again before inserting. Some apps use a temporary clipboard paste. If the check fails, your text stays available to copy."
          : "Off · Both shortcuts open your transcript for review and Copy. Turn on to insert directly into supported fields."}
        control={
          <Toggle
            aria-label="Insert automatically after dictation"
            checked={voice.autoInsert}
            onCheckedChange={(autoInsert) => void update({ path: "voice", value: { ...voice, autoInsert } })}
          />
        }
      />
      <SettingRow
        title="Keep floating indicator while processing"
        description="The recording indicator is always visible while the microphone is active. Results and errors remain visible."
        control={
          <Toggle
            aria-label="Keep floating indicator while processing"
            checked={voice.showOverlay}
            onCheckedChange={(showOverlay) =>
              void update({ path: "voice", value: { ...voice, showOverlay } })
            }
          />
        }
      />
      <SettingRow
        title="Recording feedback sound"
        description="Play a quiet tone when recording stops."
        control={
          <Toggle
            aria-label="Recording feedback sound"
            checked={voice.feedbackSound}
            onCheckedChange={(feedbackSound) =>
              void update({ path: "voice", value: { ...voice, feedbackSound } })
            }
          />
        }
      />
    </>
  );
}

function GlobalHotkeyStatus() {
  const status = useHelperStore((s) => s.status);
  const hotkey = status?.hotkey;
  if (!status || status.state !== "connected" || !hotkey) {
    return <>Available while the TypeEase AI helper is running.</>;
  }
  if (!hotkey.enabled) return <>Turned off in Settings → General.</>;
  if (!hotkey.registered)
    return <span className="text-danger">{hotkey.error ?? "Could not register the shortcut."}</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Badge variant="success" size="sm" dot>
        Active
      </Badge>
      Select text in a supported field, then press the shortcut.
    </span>
  );
}
