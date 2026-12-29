import { useEffect, useState } from "react";
import { Bug, FolderOpen, Power, RotateCcw } from "lucide-react";
import { Button } from "../../../../../shared/ui/Button";
import { Disclosure } from "../../../../../shared/ui/Disclosure";
import { useToast } from "../../../../../shared/ui/Toast";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup } from "../SettingsPrimitives";
import { CompatibilityLab } from "./CompatibilityLab";

export function AdvancedSection() {
  const reset = useSettingsStore((s) => s.reset);
  const { toast } = useToast();
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (!confirming) return;
    const timer = window.setTimeout(() => setConfirming(false), 4000);
    return () => window.clearTimeout(timer);
  }, [confirming]);

  const openLogs = async () => {
    const result = await window.electronAPI.app.openLogsFolder();
    if (!result.ok)
      toast({ variant: "danger", title: "The log folder could not be opened", description: result.error });
  };

  const onReset = async () => {
    if (!confirming) return setConfirming(true);
    setConfirming(false);
    const ok = await reset();
    toast(
      ok
        ? {
            variant: "success",
            title: "Settings restored",
            description: "Writing history and its settings were kept.",
          }
        : { variant: "danger", title: "Reset failed", description: "Your settings were not changed." },
    );
  };

  return (
    <div className="space-y-7">
      <SectionIntro title="Advanced" description="Help with problems, reset and quit." />

      <SettingsGroup title="Troubleshooting">
        <SettingRow
          icon={<FolderOpen />}
          title="Log files"
          description="Useful when you report a problem. Check them for personal information before you share them."
          control={
            <Button variant="secondary" size="sm" onClick={() => void openLogs()}>
              Open folder
            </Button>
          }
        />
        {import.meta.env.DEV ? (
          <SettingRow
            icon={<Bug />}
            title="Developer tools"
            description="Development builds only. Shortcut: F12."
            control={
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void window.electronAPI.dev.toggleDevTools()}
              >
                Toggle DevTools
              </Button>
            }
          />
        ) : null}
      </SettingsGroup>


      <Disclosure title="Text detection log" description="The last 20 times TypeEase AI looked for selected text, and what happened.">
        <CompatibilityLab />
      </Disclosure>

      <SettingsGroup title="Reset and exit">
        <SettingRow
          icon={<RotateCcw />}
          title="Reset settings"
          description="Back to the original settings. Your history, history settings and API keys are kept."
          control={
            <Button variant={confirming ? "danger" : "secondary"} size="sm" onClick={() => void onReset()}>
              {confirming ? "Click again to confirm" : "Reset settings"}
            </Button>
          }
        />
        <SettingRow
          icon={<Power />}
          title="Quit TypeEase AI"
          description="Close the window and remove the tray icon."
          control={
            <Button variant="danger" size="sm" onClick={() => void window.electronAPI.app.quit()}>
              Quit
            </Button>
          }
        />
      </SettingsGroup>
    </div>
  );
}
