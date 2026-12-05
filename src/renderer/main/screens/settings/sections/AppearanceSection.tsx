import { Moon, Monitor, Sun } from "lucide-react";
import { INTERFACE_SCALES, type InterfaceScale } from "../../../../../shared/settings/settings";
import { SegmentedControl } from "../../../../../shared/ui/SegmentedControl";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";

export function AppearanceSection() {
  const appearance = useSettingsStore((s) => s.settings.appearance);
  const update = useSettingsStore((s) => s.update);

  return (
    <div className="space-y-7">
      <SectionIntro title="Appearance" description="Adjust how TypeEase AI looks and moves." />

      <SettingsGroup title="Display">
        <SettingRow
          title="Theme"
          description="Light and system themes are on the way."
          control={
            <SegmentedControl
              aria-label="Theme"
              value={appearance.theme}
              onChange={() => undefined}
              options={[
                {
                  value: "dark",
                  label: (
                    <>
                      <Moon className="size-3.5" />
                      Dark
                    </>
                  ),
                },
                {
                  value: "light",
                  label: (
                    <>
                      <Sun className="size-3.5" />
                      Light
                    </>
                  ),
                  disabled: true,
                  hint: "Coming soon",
                },
                {
                  value: "system",
                  label: (
                    <>
                      <Monitor className="size-3.5" />
                      System
                    </>
                  ),
                  disabled: true,
                  hint: "Coming soon",
                },
              ]}
            />
          }
        />
        <SettingRow
          title="Interface scale"
          description="Make text and controls smaller or larger."
          control={
            <SegmentedControl<InterfaceScale>
              aria-label="Interface scale"
              value={appearance.interfaceScale}
              onChange={(value) => void update({ path: "appearance.interfaceScale", value })}
              options={INTERFACE_SCALES.map((scale) => ({ value: scale, label: `${scale}%` }))}
            />
          }
        />
      </SettingsGroup>

      <SettingsGroup title="Motion">
        <ToggleRow
          title="Reduce motion"
          description="Turn off transitions and animations across the app."
          checked={appearance.reduceMotion}
          onCheckedChange={(value) => void update({ path: "appearance.reduceMotion", value })}
        />
      </SettingsGroup>
    </div>
  );
}
