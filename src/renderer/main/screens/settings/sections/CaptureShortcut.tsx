import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import {
  DEFAULT_CAPTURE_SHORTCUT,
  recordedCaptureShortcut,
  validateCaptureShortcut,
} from "../../../../../shared/capture-shortcut";
import { Button } from "../../../../../shared/ui/Button";
import { KeyCombo } from "../../../../../shared/ui/Kbd";
import { useSettingsStore } from "../../../stores/settingsStore";
import { SettingRow } from "../SettingsPrimitives";

export function CaptureShortcut({ status }: { status: ReactNode }) {
  const saved = useSettingsStore((s) => s.settings.selection.captureShortcut);
  const voice = useSettingsStore((s) => s.settings.voice);
  const [draft, setDraft] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const editButton = useRef<HTMLButtonElement>(null);
  const recordButton = useRef<HTMLButtonElement>(null);
  const id = useId();
  const editing = draft !== null;

  useEffect(() => {
    if (editing) recordButton.current?.focus();
  }, [editing]);

  function close() {
    setDraft(null);
    setRecording(false);
    setError("");
    editButton.current?.focus();
  }

  async function save() {
    const shortcut = validateCaptureShortcut(draft, voice.shortcut, voice.handsFreeShortcut);
    if (!shortcut.ok) {
      setError(shortcut.message);
      return;
    }
    setSaving(true);
    setRecording(false);
    setError("");
    try {
      const result = await window.electronAPI.settings.setCaptureShortcut(shortcut.accelerator);
      if (result.ok) close();
      else setError(result.error ?? "The capture shortcut could not be saved.");
    } catch {
      setError("The capture shortcut could not be saved. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div>
      <SettingRow
        className="min-h-12 py-2.5"
        title="Capture selected text"
        description={status}
        control={
          <Button
            ref={editButton}
            size="sm"
            variant="ghost"
            aria-label={`Edit Capture selected text shortcut, ${saved.split("+").join(" plus ")}`}
            aria-expanded={editing}
            aria-controls={editing ? id : undefined}
            aria-disabled={saving}
            onClick={() => {
              if (saving) return;
              if (editing) close();
              else {
                setDraft(saved);
                setRecording(true);
              }
            }}
          >
            <KeyCombo keys={saved.split("+")} />
          </Button>
        }
      />
      {editing && (
        <div
          id={id}
          role="group"
          aria-label="Capture selected text shortcut editor"
          className="space-y-3 border-t border-line-subtle bg-surface-2 px-5 py-3"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || saving) return;
            event.preventDefault();
            event.stopPropagation();
            close();
          }}
        >
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-small text-fg-muted">
              Shortcut
              <input
                className="w-44 rounded-md border border-line bg-surface px-2 py-1.5 text-small text-fg focus-visible:ring-2 focus-visible:ring-accent"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value);
                  setError("");
                }}
                disabled={saving}
                maxLength={64}
                spellCheck={false}
              />
            </label>
            <Button
              ref={recordButton}
              size="sm"
              variant="secondary"
              disabled={saving}
              onClick={() => { setRecording(true); setError(""); }}
              onBlur={() => setRecording(false)}
              onKeyDown={(event) => {
                if (!recording || event.key === "Escape" ||
                    (event.key === "Tab" && !event.ctrlKey && !event.altKey && !event.metaKey)) return;
                event.preventDefault();
                event.stopPropagation();
                if (event.repeat || ["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(event.key)) return;
                const shortcut = recordedCaptureShortcut(event, voice.shortcut, voice.handsFreeShortcut);
                if (!shortcut.ok) {
                  setError(shortcut.message);
                  return;
                }
                setDraft(shortcut.accelerator);
                setRecording(false);
                setError("");
              }}
            >
              {recording ? "Press your shortcut" : "Record shortcut"}
            </Button>
          </div>
          <p className="text-small text-fg-muted">If a shortcut is intercepted, type it here to check it.</p>
          {error && <p role="alert" className="text-small text-danger">{error}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={saving} onClick={() => void save()}>{saving ? "Saving…" : "Save"}</Button>
            <Button size="sm" variant="secondary" disabled={saving} onClick={close}>Cancel</Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={saving}
              onClick={() => { setDraft(DEFAULT_CAPTURE_SHORTCUT); setError(""); }}
            >
              Reset to Default
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
