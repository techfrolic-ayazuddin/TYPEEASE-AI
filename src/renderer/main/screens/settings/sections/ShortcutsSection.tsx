import { Badge } from "../../../../../shared/ui/Badge";
import { useHelperStore } from "../../../stores/helperStore";
import { KeyCombo } from "../../../../../shared/ui/Kbd";
import { IN_APP_SHORTCUTS } from "../../../navigation";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";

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
        <SettingRow
          className="min-h-12 py-2.5"
          title="Capture selected text"
          description={<GlobalHotkeyStatus />}
          control={<KeyCombo keys={["Ctrl", "Alt", "Space"]} />}
        />
      </SettingsGroup>
    </div>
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
