import { usePlan } from "./usePlan";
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
  const { plan } = usePlan();
  const [pending, setPending] = useState<RetentionPeriod | "clear" | "review" | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function save(change: SettingsUpdate, success: string) {
    setBusy(true);
    setMessage((await update(change)) ? success : "Could not save this change.");
    setBusy(false);
  }
  function retention(value: RetentionPeriod) {
    void save({ path: "privacy.historyRetention", value }, "Saved. " + RETENTION_LABELS[value]);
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
      {!guide && (
        <>
          <SectionIntro
            title="Privacy"
            description="What stays on this PC, and what is sent to your AI provider."
          />
          <SettingsGroup
            title="Sent to your AI provider"
            description="Your provider has its own rules for storing data and for prices. Clearing your history here does not delete anything there."
          >
            <SettingRow
              title="Writing and translation"
              description={
                <>
                  Your selected text, instructions, writing style and personal dictionary (when it is on) go
                  to {plan.writing ? "your ChatGPT plan" : writingDestination(ai)}.
                </>
              }
            />
            <SettingRow title="Voice typing" description={voiceRoute(voice, ai, plan.formatting)} />
          </SettingsGroup>
        </>
      )}
      <SettingsGroup title="Writing history on this PC">
        <ToggleRow
          title="Save original and edited text"
          disabled={busy}
          checked={keepHistory}
          description="Saved after you use Copy or Apply. The history is not encrypted. Smart Reply, Summarize, Explain and voice typing are never saved. If you turn this off, entries you already have stay until they expire."
          onCheckedChange={(value) =>
            void save(
              { path: "privacy.keepHistory", value },
              value ? "History on." : "History off. Existing entries kept.",
            )
          }
        />
      </SettingsGroup>
      {(!guide || keepHistory || reviewRequired) && (
        <SettingsGroup title="Delete old history">
          <SettingRow
            title="Keep history for"
            description={
              reviewRequired
                ? "Nothing is deleted right now, because some settings could not be read. Check both choices here and confirm them."
                : "Older entries are deleted when TypeEase AI starts, even if saving is off. With Forever, they stay until you delete them."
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
        </SettingsGroup>
      )}
      {!guide && (
        <>
          <SettingsGroup title="Also on this PC">
            <SettingRow
              title="Dashboard activity"
              description="The Dashboard counts what you do: app, time, action, language and number of words. Your text is never part of it. This also happens when history is off."
            />
            <SettingRow
              title="API keys"
              description="Windows encrypts your keys. They are sent only to the provider they belong to. Other settings, such as your writing style and dictionary, are not encrypted."
            />
            <SettingRow
              title="Windows clipboard"
              description="Copy places text on the clipboard. Windows clipboard history and other apps may keep it. In some apps, TypeEase AI also uses the clipboard for a moment."
            />
            <SettingRow
              title="Delete writing history"
              description="Removes all saved entries. The Dashboard numbers and your clipboard stay as they are."
              control={
                <Button size="sm" variant="secondary" disabled={busy} onClick={() => setPending("clear")}>
                  <Trash2 />
                  Clear history
                </Button>
              }
            />
          </SettingsGroup>
        </>
      )}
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
                : "Keep history for a shorter time?"
          }
          detail={
            pending === "clear"
              ? "All saved entries will be deleted. You cannot undo this."
              : "Saving is " +
                (keepHistory ? "on" : "off") +
                ". Keep history for: " +
                RETENTION_LABELS[pending === "review" ? historyRetention : pending] +
                ". " +
                (pending === "review" && historyRetention === "forever"
                  ? "Entries stay until you delete them."
                  : "Older entries are deleted for good when TypeEase AI starts.")
          }
          confirm={pending === "clear" ? "Clear history" : "Confirm"}
        />
      )}
    </div>
  );
}
