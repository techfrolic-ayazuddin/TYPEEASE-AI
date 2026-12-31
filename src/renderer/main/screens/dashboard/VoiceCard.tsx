/** Voice typing at a glance: what to hold, which languages, and where the text goes. */
import { Mic } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "../../../../shared/ui/Button";
import { Card } from "../../../../shared/ui/Card";
import { KeyCombo } from "../../../../shared/ui/Kbd";
import { cn } from "../../../../shared/ui/cn";
import type { VoiceSettings } from "../../../../shared/voice";
import { VOICE_OUTPUT_LABELS, VOICE_SPOKEN_LABELS } from "../../../../shared/voice-languages";
import { shortcutKeys } from "../../components/utils";
import { useSettingsStore } from "../../stores/settingsStore";
import { useStore } from "../../stores/uiStore";
import { useAIState } from "../../voice/useAIState";

const spoken = (v: VoiceSettings) => VOICE_SPOKEN_LABELS[v.language].split(" (")[0];
const languages = (v: VoiceSettings) =>
  v.output === "preserve" ? `${spoken(v)}, kept as spoken` : `${spoken(v)} to ${VOICE_OUTPUT_LABELS[v.output].split(/ — | \(/)[0]}`;

// The shortcut always rests while this window is in front, so these answers need no attention.
const calm = new Set(["", "Active", "Off", "Starting…", "Paused while you use this window"]);

export function VoiceCard() {
  const voice = useSettingsStore((s) => s.settings.voice);
  const openSettings = useStore((s) => s.openSettings);
  const setVoiceOpen = useStore((s) => s.setVoiceOpen);
  const speech = useAIState()?.statuses.find((s) => s.id === voice.provider);
  const [shortcut, setShortcut] = useState("");
  useEffect(() => {
    let active = true;
    void window.electronAPI.voice
      .shortcutStatus()
      .then((value) => active && setShortcut(value))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [voice.enabled, voice.shortcut, voice.handsFreeShortcut]);

  const provider = voice.provider === "groq" ? "Groq" : "OpenAI";
  const needsKey = voice.enabled && !!speech && !speech.configured;
  const problem = needsKey
    ? `Add your ${provider} key. TypeEase needs it to turn speech into text.`
    : voice.enabled && !calm.has(shortcut)
      ? shortcut
      : "";
  return (
    <Card padding="md" role="region" aria-labelledby="voice-heading">
      <div className="flex flex-wrap items-center gap-4">
        <span
          className={cn(
            "flex size-10 shrink-0 items-center justify-center rounded-lg",
            voice.enabled ? "bg-accent-soft text-accent-fg" : "bg-overlay-strong text-fg-subtle",
          )}
        >
          <Mic className="size-5" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1 basis-72">
          <h2 id="voice-heading" className="text-heading font-semibold text-fg">
            {voice.enabled ? "Speak instead of typing" : "Voice typing is off"}
          </h2>
          {voice.enabled && voice.shortcut ? (
            <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-small text-fg-muted">
              Click in a text box, hold <KeyCombo keys={shortcutKeys(voice.shortcut)} /> and speak. Let go to finish.
            </p>
          ) : (
            <p className="mt-1 text-small text-fg-muted">
              {voice.enabled ? "Choose a shortcut to start." : "Turn it on to speak into the apps you write in."}
            </p>
          )}
          {voice.enabled && (
            <p className="mt-1.5 text-label text-fg-subtle">
              {languages(voice)} · {voice.autoInsert ? "Typed for you where possible" : "You copy the text"}
              {voice.handsFreeShortcut && ` · Hands-free: ${shortcutKeys(voice.handsFreeShortcut).join("\u00a0+\u00a0")}`}
            </p>
          )}
          {problem && (
            <p role="status" className="mt-1.5 text-small text-warning">
              {problem}
            </p>
          )}
        </div>
        <Button
          variant={voice.enabled && !needsKey ? "secondary" : "primary"}
          size="sm"
          onClick={() => (needsKey ? openSettings("ai") : setVoiceOpen(true))}
        >
          {needsKey ? "Add key" : voice.enabled ? "Voice options" : "Set up voice typing"}
        </Button>
      </div>
    </Card>
  );
}
