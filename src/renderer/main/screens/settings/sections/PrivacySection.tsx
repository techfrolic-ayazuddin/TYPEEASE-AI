import { BarChart3, FileText, History, Settings2 } from "lucide-react";
import { Badge } from "../../../../../shared/ui/Badge";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";

export function PrivacySection() {
  const keepHistory = useSettingsStore((s) => s.settings.privacy.keepHistory);
  const update = useSettingsStore((s) => s.update);

  return (
    <div className="space-y-7">
      <SectionIntro
        title="Privacy"
        description="Your writing is yours. Here's exactly what TypeEase AI keeps."
      />

      <SettingsGroup title="Writing history">
        <ToggleRow
          title="Keep a local writing history"
          description="When history becomes available, improvements will be saved on this device only. Nothing is recorded yet."
          checked={keepHistory}
          onCheckedChange={(value) => void update({ path: "privacy.keepHistory", value })}
        />
      </SettingsGroup>

      <SettingsGroup
        title="What's stored today"
        description="A complete list for this version of TypeEase AI."
      >
        <SettingRow
          icon={<Settings2 />}
          title="Your preferences"
          description="Settings like these, saved in your Windows user profile."
          control={<Badge variant="neutral">On this device</Badge>}
        />
        <SettingRow
          icon={<FileText />}
          title="App logs"
          description="Technical events such as startup and errors. Never the text you write."
          control={<Badge variant="neutral">On this device</Badge>}
        />
        <SettingRow
          icon={<History />}
          title="Writing history"
          description="Not recorded in this version."
          control={<Badge variant="outline">None</Badge>}
        />
        <SettingRow
          icon={<BarChart3 />}
          title="Usage analytics"
          description="TypeEase AI does not send telemetry or usage data."
          control={<Badge variant="success">Off</Badge>}
        />
      </SettingsGroup>
    </div>
  );
}
