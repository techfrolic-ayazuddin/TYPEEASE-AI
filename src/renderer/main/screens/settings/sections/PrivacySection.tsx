/** Local history controls and the boundaries of provider processing. */
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "../../../../../shared/ui/Button";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SectionIntro, SettingRow, SettingsGroup, ToggleRow } from "../SettingsPrimitives";
import { RETENTION_LABELS, type RetentionPeriod } from "../../../../../shared/types/history";
import type { SettingsUpdate } from "../../../../../shared/settings/settings";
import { HistoryConfirmation } from "../../history/HistoryConfirmation";
import { useAIState } from "../../../voice/useAIState";
import { writingDestination, voiceRoute } from "../../../voice/processing-route";

const periods: RetentionPeriod[] = ["7d", "30d", "90d", "forever"];

export function PrivacySection({ guide = false }: { guide?: boolean } = {}) {
  const { keepHistory, historyRetention, reviewRequired } = useSettingsStore((s) => s.settings.privacy);
  const voice = useSettingsStore((s) => s.settings.voice);
  const update = useSettingsStore((s) => s.update);
  const ai = useAIState();
  const [pending, setPending] = useState<RetentionPeriod | "clear" | "review" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(change: SettingsUpdate, success: string) {
    setBusy(true);
    setMessage((await update(change)) ? success : "Could not save this change.");
    setBusy(false);
  }
  function retention(value: RetentionPeriod) {
    void save({ path: "privacy.historyRetention", value }, "Retention saved. " + RETENTION_LABELS[value]);
  }
  async function finish(confirmed: boolean) {
    setPending(null);
    if (!confirmed || !pending) return;
    if (pending === "review") {
      await save({ path: "privacy.confirmHistory", value: true }, "History choices confirmed.");
    } else if (pending === "clear") {
      setBusy(true);
      try {
        await window.electronAPI.history.clear();
        setMessage("Writing history cleared.");
      } catch {
        setMessage("Could not clear history. Try again.");
      } finally {
        setBusy(false);
      }
    } else retention(pending);
  }
  return (
    <div className="space-y-7 [overflow-wrap:anywhere]">
      {!guide && <>
      <SectionIntro title="Privacy" description="Choose what to keep in your Windows profile." />
      <SettingsGroup
        title="AI processing"
        description="Providers set their own processing, retention and billing terms. Clearing local history cannot delete their copies."
      >
        <SettingRow
          title="Writing and translation"
          description={
            <>
              {writingDestination(ai)}
              <br />
              New requests send selected text, instructions and applicable preferences, including the full
              dictionary when enabled.
            </>
          }
        />
        <SettingRow title="Voice typing" description={voiceRoute(voice, ai)} />
      </SettingsGroup>
      </>}
      <SettingsGroup title="Local writing history">
        <ToggleRow
          title="Save original and edited text"
          disabled={busy}
          checked={keepHistory}
          description="Eligible popup edits are saved without encryption after Copy or Apply. Read-only results, Smart Reply, Summarize, Explain and voice are excluded. Turning this off stops new saves and keeps existing entries subject to retention."
          onCheckedChange={(value) =>
            void save(
              { path: "privacy.keepHistory", value },
              value ? "History on." : "History off. Existing entries kept.",
            )
          }
        />
      </SettingsGroup>
      {(!guide || keepHistory || reviewRequired) && <SettingsGroup title="History retention">
        <SettingRow
          title="Keep history for"
          description={
            reviewRequired
              ? "Automatic deletion is paused. Some settings could not be recovered. Check the saving switch and retention period."
              : "At startup, entries older than this period expire even when saving is off. Forever keeps them until you delete them."
          }
          control={
            <select
              aria-label="Keep history for"
              disabled={busy}
              value={historyRetention}
              onChange={(e) => {
                const value = e.target.value as RetentionPeriod;
                if (periods.indexOf(value) < periods.indexOf(historyRetention)) setPending(value);
                else retention(value);
              }}
              className="rounded-md border border-line bg-surface-2 px-3 py-1.5 text-body text-fg focus-visible:ring-2 focus-visible:ring-accent"
            >
              {periods.map((value) => (
                <option key={value} value={value}>
                  {RETENTION_LABELS[value]}
                </option>
              ))}
            </select>
          }
        />
        {reviewRequired && (
          <div className="p-4">
            <Button size="sm" disabled={busy} onClick={() => setPending("review")}>
              Review history choices
            </Button>
          </div>
        )}
      </SettingsGroup>}
      {!guide && <>
      <SettingsGroup title="Local usage statistics">
        <SettingRow
          title="Dashboard activity"
          description="App, time, action, writing mode, language and word counts can be recorded without the text, even with history off. These events are separate from writing history."
        />
      </SettingsGroup>
      <SettingsGroup title="Stored credentials">
        <SettingRow
          title="API keys"
          description="Windows encrypts saved keys. TypeEase uses them to authenticate with your configured endpoints. Replace or remove keys in Settings → AI. Ordinary settings, including writing preferences, are stored separately without encryption."
        />
      </SettingsGroup>
      <SettingsGroup title="Data management">
        <SettingRow
          title="Windows clipboard"
          description="Copy puts text on the clipboard. Windows clipboard history and other apps may retain it. TypeEase may also use the clipboard temporarily for supported apps."
        />
        <SettingRow
          title="Delete saved entries"
          description="Clears the local writing history. Usage events, cached results and clipboard contents are separate."
          control={
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPending("clear")}>
              <Trash2 />
              Clear history
            </Button>
          }
        />
      </SettingsGroup>
      </>}
      <p role="status" aria-atomic="true" className="text-small text-fg-muted">
        {message}
      </p>
      {pending && (
        <HistoryConfirmation
          close={(value) => void finish(value)}
          title={
            pending === "clear"
              ? "Clear all writing history?"
              : pending === "review"
                ? "Confirm history choices?"
                : "Shorten retention?"
          }
          detail={
            pending === "clear"
              ? "All saved writing entries will be removed from this history. You cannot undo this."
              : "Saving " +
                (keepHistory ? "on" : "off") +
                ". Retention will be " +
                RETENTION_LABELS[pending === "review" ? historyRetention : pending] +
                ". " +
                (pending === "review" && historyRetention === "forever"
                  ? "Entries will stay until deleted."
                  : "When retention is active, startup permanently removes older entries, even with saving off.")
          }
          confirm={pending === "clear" ? "Confirm clear" : "Confirm retention"}
        />
      )}
    </div>
  );
}
