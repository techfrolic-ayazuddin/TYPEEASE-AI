import { EyeOff, Pause, Play } from "lucide-react";
import { Button } from "../../../../../shared/ui/Button";
import { useSettingsStore } from "../../../stores/settingsStore";
import { useHelperStore } from "../../../stores/helperStore";
import { statusDetail, useAppStore } from "../../../stores/appStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";

export function GeneralSection() {
  const general = useSettingsStore((s) => s.settings.general);
  const selection = useSettingsStore((s) => s.settings.selection);
  const update = useSettingsStore((s) => s.update);

  return (
    <div className="space-y-7">
      <SectionIntro
        title="General"
        description="Control how TypeEase AI starts and behaves on your desktop."
      />

      <SettingsGroup title="Startup">
        <ToggleRow
          title="Launch at startup"
          description={
            import.meta.env.DEV
              ? "Start in the system tray when you sign in to Windows. Applies to the installed app, not development builds."
              : "Start in the system tray when you sign in to Windows."
          }
          checked={general.launchAtStartup}
          onCheckedChange={(value) => void update({ path: "general.launchAtStartup", value })}
        />
      </SettingsGroup>

      <SettingsGroup title="Window">
        <ToggleRow
          title="Keep running when the window is closed"
          description="Closing the window hides TypeEase AI to the system tray. Turn off to exit completely instead."
          checked={general.closeToTray}
          onCheckedChange={(value) => void update({ path: "general.closeToTray", value })}
        />
        <ToggleRow
          title="Minimize to tray"
          description="Hide the window from the taskbar when you minimize it."
          checked={general.minimizeToTray}
          onCheckedChange={(value) => void update({ path: "general.minimizeToTray", value })}
        />
      </SettingsGroup>

      <SettingsGroup
        title="Text selection"
        description="How you send selected text from other apps to TypeEase AI."
      >
        <ToggleRow
          title="Selection assistance"
          description="Master switch. When off, TypeEase AI ignores selections and the shortcut in every app."
          checked={selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.enabled", value })}
        />
        <PauseRow />
        <ToggleRow
          title="Show the Improve button"
          description="After you select text with the mouse, a small Improve button appears next to it. Nothing happens until you click it."
          checked={selection.showButton}
          disabled={!selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.showButton", value })}
        />
        <ToggleRow
          title="Ctrl+Alt+Space shortcut"
          description={<HotkeyDescription />}
          checked={selection.hotkeyEnabled}
          disabled={!selection.enabled}
          onCheckedChange={(value) => void update({ path: "selection.hotkeyEnabled", value })}
        />
      </SettingsGroup>

      <SettingsGroup title="System tray">
        <SettingRow
          title="Tray icon"
          description="Left-click the tray icon to open TypeEase AI. Right-click for Open, Pause and Exit."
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
      Captures the selection in apps where the Improve button doesn&apos;t appear (for example keyboard
      selections).
    </>
  );
}

/** Pause automatic detection for a while; Ctrl+Alt+Space keeps working. */
function PauseRow() {
  const status = useAppStore((s) => s.status);
  const pause = useAppStore((s) => s.pause);
  const disabled = status.status === "disabled";
  return (
    <SettingRow
      title="Pause automatic detection"
      description={
        status.status === "paused" ? (
          <span className="text-warning">{statusDetail(status)}. Ctrl+Alt+Space still works.</span>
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
