import { EyeOff, Pause, Play } from "lucide-react";
import { useEffect, useState } from "react";
import type { StartupStatus } from "../../../../../shared/distribution";
import { Button } from "../../../../../shared/ui/Button";
import { SegmentedControl } from "../../../../../shared/ui/SegmentedControl";
import { useSettingsStore } from "../../../stores/settingsStore";
import { useHelperStore } from "../../../stores/helperStore";
import { statusDetail, useAppStore } from "../../../stores/appStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";

/** Shortest selection (in characters) that brings up the Improve button. The shortcut works with a single word. */
const BUTTON_FROM = [
  { value: 2, label: "Any word" },
  { value: 12, label: "Phrases" },
  { value: 30, label: "Sentences" },
];
const buttonChoice = (minLength: number) =>
  BUTTON_FROM.reduce((chosen, option) => (minLength >= option.value ? option.value : chosen), BUTTON_FROM[0].value);

export function GeneralSection() {
  const general = useSettingsStore((s) => s.settings.general);
  const selection = useSettingsStore((s) => s.settings.selection);
  const update = useSettingsStore((s) => s.update);
  const [startup, setStartup] = useState<StartupStatus | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = () => void window.electronAPI.distribution.startupStatus().then((value) => {
      if (active) setStartup(value);
    }).catch(() => {
      if (active) setStartup({ supported: false, enabled: false, message: "Could not read Windows startup status." });
    });
    refresh();
    window.addEventListener("focus", refresh);
    return () => { active = false; window.removeEventListener("focus", refresh); };
  }, [general.launchAtStartup]);

  return (
    <div className="space-y-7">
      <SectionIntro
        title="General"
        description="How TypeEase AI starts and works on your PC."
      />

      <SettingsGroup title="Startup">
        <ToggleRow
          title="Launch at startup"
          description={startup?.message ?? "Checking your Windows startup setting…"}
          disabled={!startup?.supported}
          checked={general.launchAtStartup}
          onCheckedChange={(value) => void update({ path: "general.launchAtStartup", value })}
        />
      </SettingsGroup>

      <SettingsGroup title="Window">
        <ToggleRow
          title="Keep running when the window is closed"
          description="Closing hides TypeEase AI next to the clock. When off, closing quits the app."
          checked={general.closeToTray}
          onCheckedChange={(value) => void update({ path: "general.closeToTray", value })}
        />
        <ToggleRow
          title="Minimize to tray"
          description="Minimizing also removes the window from the taskbar."
          checked={general.minimizeToTray}
          onCheckedChange={(value) => void update({ path: "general.minimizeToTray", value })}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Text selection"
        description="TypeEase AI notices selected text on this PC. It sends the text to your AI provider only when you open the writing window."
      >
        <ToggleRow
          title="Help with selected text"
          description="When off, TypeEase AI ignores selected text and the capture shortcut in every app."
          checked={selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.enabled", value })}
        />
        <PauseRow />
        <ToggleRow
          title="Show the Improve button"
          description="A small button appears next to text you select with the mouse. Click it to improve the text."
          checked={selection.showButton}
          disabled={!selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.showButton", value })}
        />
        {selection.enabled && selection.showButton && (
          <SettingRow
            title="Show the button for"
            description="The capture shortcut always works, even with a single word."
            className="max-[960px]:flex-col max-[960px]:items-start"
            control={
              <SegmentedControl<number>
                aria-label="Show the button for"
                value={buttonChoice(selection.minLength)}
                onChange={(value) => void update({ path: "selection.minLength", value })}
                options={BUTTON_FROM}
              />
            }
          />
        )}
        <ToggleRow
          title={`Capture shortcut: ${selection.captureShortcut}`}
          description={<HotkeyDescription />}
          checked={selection.hotkeyEnabled}
          disabled={!selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.hotkeyEnabled", value })}
        />
      </SettingsGroup>

      <SettingsGroup title="System tray">
        <SettingRow
          title="Icon next to the clock"
          description="Click it to open TypeEase AI. Right-click it for more choices."
          control={
            <Button variant="secondary" size="sm" onClick={() => void window.electronAPI.app.hideToTray()}>
              <EyeOff />
              Hide to tray
            </Button>
          }
        />
      </SettingsGroup>
    </div>
  );
}

/** Explains the shortcut and reports registration problems honestly. */
function HotkeyDescription() {
  const hotkey = useHelperStore((s) => s.status?.hotkey);
  if (hotkey?.enabled && !hotkey.registered && hotkey.error) {
    return <span className="text-danger">{hotkey.error}</span>;
  }
  return (
    <>
      Opens the writing window for the selected text. Press it again to use that window with the keyboard.
    </>
  );
}

/** Pause automatic detection while keeping manual capture available. */
function PauseRow() {
  const status = useAppStore((s) => s.status);
  const pause = useAppStore((s) => s.pause);
  const disabled = status.status === "disabled";
  return (
    <SettingRow
      title="Pause automatic detection"
      description={
        status.status === "paused" ? (
          <span className="text-warning">{statusDetail(status)}. You can still use the capture shortcut.</span>
        ) : (
          "Stop the Improve button for a while. The shortcut keeps working."
        )
      }
      control={
        status.status === "paused" ? (
          <Button variant="secondary" size="sm" onClick={() => void pause("resume")}>
            <Play />
            Resume now
          </Button>
        ) : (
          <div className="flex items-center gap-1.5" role="group" aria-label="Pause automatic detection">
            <Pause className="mr-1 size-4 text-fg-subtle" aria-hidden="true" />
            <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void pause("15m")}>
              15 min
            </Button>
            <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void pause("1h")}>
              1 hour
            </Button>
            <Button variant="secondary" size="sm" disabled={disabled} onClick={() => void pause("manual")}>
              Until resumed
            </Button>
          </div>
        )
      }
    />
  );
}
