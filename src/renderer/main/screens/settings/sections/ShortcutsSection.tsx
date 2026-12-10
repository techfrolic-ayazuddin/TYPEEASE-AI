import { VoiceLanguageFields } from "../../../voice/VoiceLanguageFields";
/** Shortcut preferences and approved two-key capture; configuration never arms dictation. */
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
        description="Work in any application while TypeEase AI is running."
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
  const [capturing, setCapturing] = useState(false);
  const [captureError, setCaptureError] = useState("");
  useEffect(() => {
    void window.electronAPI.voice
      .shortcutStatus()
      .then(setStatus)
      .catch(() => setStatus("Unavailable"));
  }, [voice.enabled, voice.shortcut]);
  return (
    <>
      <SettingRow
        title="Push-to-Talk Voice Typing"
        description={
          error ||
          `${status}. Hold and speak; release to transcribe. Saved shortcuts are retained. Choose a two-key preset to migrate.`
        }
        control={
          <div className="flex flex-wrap items-center gap-3">
            <Toggle
              aria-label="Enable voice typing shortcut"
              checked={voice.enabled && !!voice.shortcut}
              onCheckedChange={(enabled) =>
                void update({
                  path: "voice",
                  value: {
                    ...voice,
                    enabled,
                    shortcut: voice.shortcut || DEFAULT_VOICE_SHORTCUT,
                  },
                })
              }
            />
            <select
              aria-label="Voice typing shortcut"
              value={voice.shortcut}
              onChange={(e) => void update({ path: "voice", value: { ...voice, shortcut: e.target.value } })}
              className="rounded-md border border-line bg-surface-2 px-2 py-1.5 text-small text-fg focus-visible:ring-2 focus-visible:ring-accent"
            >
              <option value="">Disabled</option>
              {voice.shortcut && !VOICE_SHORTCUTS.some((key) => key === voice.shortcut) && (
                <option value={voice.shortcut}>Saved: {voice.shortcut.replaceAll("Control", "Ctrl")}</option>
              )}
              {VOICE_SHORTCUTS.map((key) => (
                <option key={key} value={key}>
                  {key.replace("Control", "Ctrl").replace("+", " + ")}
                </option>
              ))}
            </select>
          </div>
        }
      />
      <SettingRow
        className="flex-col items-stretch"
        title="Configure shortcut"
        description={
          captureError ||
          "Ctrl+Win and modifier pairs are unavailable: system/menu/layout conflicts cannot be safely excluded. Alt+Space, Shift+Caps Lock and long-press Tab are unsupported. Ctrl+Space may conflict with IME; choose a function-key preset if needed."
        }
        control={
          <div className="flex flex-wrap items-center gap-2">
            {voice.shortcut ? (
              <KeyCombo keys={voice.shortcut.replace("Control", "Ctrl").split("+")} />
            ) : (
              <span className="text-small text-muted">No shortcut selected</span>
            )}
            <Button
              size="sm"
              variant="secondary"
              onClick={() => {
                setCapturing(!capturing);
                setCaptureError("");
              }}
              onBlur={() => setCapturing(false)}
              onKeyDown={(event) => {
                if (!capturing) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.key === "Escape") {
                  setCapturing(false);
                  return;
                }
                if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return;
                const shortcut = recordedVoiceShortcut(event);
                if (!shortcut) {
                  setCaptureError("Use Ctrl+Space or Ctrl+F9 through Ctrl+F11. At most two keys.");
                  return;
                }
                setCapturing(false);
                setCaptureError("");
                void update({ path: "voice", value: { ...voice, shortcut } });
              }}
            >
              {capturing ? "Press shortcut (Esc cancels)" : "Record shortcut"}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                void update({ path: "voice", value: { ...voice, shortcut: DEFAULT_VOICE_SHORTCUT } })
              }
            >
              Reset
            </Button>
          </div>
        }
      />
      <div className="border-t border-line p-4">
        <VoiceLanguageFields
          settings={voice}
          save={(patch) => void update({ path: "voice", value: { ...voice, ...patch } })}
        />
      </div>
      <SettingRow
        title="Hold before recording"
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
        title="Insert automatically when I release the shortcut"
        description="Enabling this authorizes insertion into the original verified text field. Unsupported or changed targets offer Copy. Nothing is sent."
        control={
          <Toggle
            aria-label="Insert automatically when I release the shortcut"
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
      Select text in any app, then press the shortcut.
    </span>
  );
}
