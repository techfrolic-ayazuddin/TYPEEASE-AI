import { useState } from "react";
import { BarChart3, FileText, Settings2, Trash2 } from "lucide-react";
import { Badge } from "../../../../../shared/ui/Badge";
import { Button } from "../../../../../shared/ui/Button";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";
import { RETENTION_LABELS, type RetentionPeriod } from "../../../../../shared/types/history";
import { useToast } from "../../../../../shared/ui/Toast";

const RETENTION_OPTIONS: { value: RetentionPeriod; label: string }[] = [
  { value: "7d", label: RETENTION_LABELS["7d"] },
  { value: "30d", label: RETENTION_LABELS["30d"] },
  { value: "90d", label: RETENTION_LABELS["90d"] },
  { value: "forever", label: RETENTION_LABELS["forever"] },
];

export function PrivacySection() {
  const keepHistory = useSettingsStore((s) => s.settings.privacy.keepHistory);
  const historyRetention = useSettingsStore((s) => s.settings.privacy.historyRetention);
  const update = useSettingsStore((s) => s.update);
  const { toast } = useToast();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  async function handleClearHistory() {
    if (!confirmingClear) {
      setConfirmingClear(true);
      return;
    }
    setClearing(true);
    setConfirmingClear(false);
    try {
      await window.electronAPI.history.clear();
      toast({ title: "Writing history cleared.", variant: "success" });
    } catch {
      toast({ title: "Could not clear history. Try again.", variant: "danger" });
    } finally {
      setClearing(false);
    }
  }

  return (
    <div className="space-y-7">
      <SectionIntro
        title="Privacy"
        description="Your writing is yours. Here's exactly what TypeEase AI keeps."
      />

      <SettingsGroup title="Writing history">
        <ToggleRow
          title="Keep a local writing history"
          description={
            keepHistory
              ? "Improvements are saved on this device only. Nothing leaves your computer."
              : "History is off — text from your improvements is not saved anywhere."
          }
          checked={keepHistory}
          onCheckedChange={(value) => void update({ path: "privacy.keepHistory", value })}
        />

        {keepHistory && (
          <SettingRow
            title="Keep history for"
            description="Entries older than this are automatically deleted on startup."
            control={
              <select
                value={historyRetention}
                onChange={(e) =>
                  void update({
                    path: "privacy.historyRetention",
                    value: e.target.value as RetentionPeriod,
                  })
                }
                className="rounded-md border border-line bg-surface-2 px-3 py-1.5 text-body text-fg outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 focus-visible:ring-offset-bg"
              >
                {RETENTION_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            }
          />
        )}

        <SettingRow
          title="Clear all history"
          description={
            confirmingClear
              ? "This will permanently delete all saved improvements. Click again to confirm."
              : "Permanently delete all saved improvements from this device."
          }
          control={
            <Button
              variant={confirmingClear ? "danger" : "secondary"}
              size="sm"
              onClick={() => void handleClearHistory()}
              loading={clearing}
            >
              <Trash2 />
              {confirmingClear ? "Confirm clear" : "Clear history"}
            </Button>
          }
        />
      </SettingsGroup>

      <SettingsGroup
        title="What's stored"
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
          icon={<FileText />}
          title="Writing history"
          description={
            keepHistory
              ? "Original and improved text, app name, mode, language. Local only."
              : "Not recorded — history is turned off above."
          }
          control={<Badge variant={keepHistory ? "neutral" : "outline"}>{keepHistory ? "On this device" : "None"}</Badge>}
        />
        <SettingRow
          icon={<BarChart3 />}
          title="Usage analytics"
          description="Anonymous counts (improvements, word counts, languages). No text. Local only."
          control={<Badge variant="neutral">On this device</Badge>}
        />
      </SettingsGroup>
    </div>
  );
}
