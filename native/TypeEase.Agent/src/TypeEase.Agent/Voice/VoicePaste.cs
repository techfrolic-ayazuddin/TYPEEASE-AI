using TypeEase.Agent.Clipboard;

namespace TypeEase.Agent.Voice;

internal sealed record VoiceInsertResult(bool Inserted, string Reason);

/// <summary>Transactional paste with bounded target checks and clipboard ownership. Delegates allow clipboard-free tests.</summary>
internal static class VoicePaste
{
    internal static bool CanRestore(ClipboardSnapshot snapshot) => snapshot.SkippedFormats.All(format =>
        format is 1 or 7 or 16 && snapshot.Items.Any(item => item.Format == 13)); // Unicode text synthesises ANSI/OEM/locale.

    internal static VoiceInsertResult Execute(Func<bool> valid, Func<ClipboardSnapshot> snapshotClipboard,
        Func<uint> sequenceNow, Func<ClipboardSnapshot, uint> write, Func<bool> clipboardFree,
        Func<ClipboardSnapshot, uint, RestoreOutcome> restore, Func<bool> pasteAndVerify)
    {
        ClipboardSnapshot? snapshot = null;
        uint? sequence = null;
        var inserted = false;
        var reason = "target-changed";
        try
        {
            if (!valid()) return new(false, reason);
            snapshot = snapshotClipboard();
            if (!CanRestore(snapshot)) return new(false, "clipboard-not-restorable");
            if (!valid()) return new(false, "target-changed");
            if (sequenceNow() != snapshot.SequenceNumber) return new(false, "clipboard-changed");
            sequence = write(snapshot);
            if (!clipboardFree()) return new(false, "clipboard-busy");
            // UIA/COM validation may take time. Recheck clipboard ownership after it returns too.
            if (sequenceNow() == sequence && valid() && sequenceNow() == sequence)
            {
                inserted = pasteAndVerify();
                reason = inserted ? "inserted" : "insertion-unverified-check-target";
            }
        }
        catch (ClipboardException error) when (error.Code == "clipboard-restore-failed") { reason = "clipboard-restore-failed"; }
        catch { reason = "insertion-unverified-check-target"; }
        finally
        {
            if (snapshot is not null && sequence is not null)
            {
                try { if (restore(snapshot, sequence.Value) == RestoreOutcome.Failed) reason = "clipboard-restore-failed"; }
                catch { reason = "clipboard-restore-failed"; }
            }
        }
        return new(inserted, reason);
    }
}
