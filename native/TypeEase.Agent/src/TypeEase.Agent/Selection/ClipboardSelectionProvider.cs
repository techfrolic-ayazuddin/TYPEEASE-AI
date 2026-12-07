using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Input;
using Windows.Win32;

namespace TypeEase.Agent.Selection;

internal sealed record ClipboardCaptureResult(string? Text, SelectionFailure? Failure, ClipboardInfo? Info);

/// <summary>
/// Clipboard fallback: snapshot → Ctrl+C → verify the sequence number moved → read text → restore.
/// Fails closed: never returns text that was already on the clipboard, never overwrites content the user
/// copied during the operation, and refuses if the clipboard cannot be preserved.
/// </summary>
internal sealed class ClipboardSelectionProvider(ClipboardVault vault)
{
    private static readonly TimeSpan SnapshotTimeout = TimeSpan.FromMilliseconds(1500);
    private static readonly TimeSpan CopyTimeout = TimeSpan.FromMilliseconds(900);
    private static readonly TimeSpan SettleTime = TimeSpan.FromMilliseconds(60);

    public ClipboardCaptureResult Capture(AppIdentity target, Func<bool>? verifyFocus = null)
    {
        if (!KeyboardInput.WaitForModifiersReleased(TimeSpan.FromMilliseconds(1500)))
        {
            return Fail(FailureCodes.ModifiersHeld);
        }

        if (PInvoke.GetForegroundWindow() != (Windows.Win32.Foundation.HWND)target.Hwnd)
        {
            return Fail(FailureCodes.FocusChanged);
        }

        // 1. Snapshot (bounded: delayed-rendering owners can block GetClipboardData).
        ClipboardSnapshot snapshot;
        try
        {
            var snapshotTask = Task.Run(() => vault.Snapshot());
            if (!snapshotTask.Wait(SnapshotTimeout))
            {
                return Fail(FailureCodes.ClipboardTimeout);
            }

            snapshot = snapshotTask.Result;
        }
        catch (AggregateException ex) when (ex.InnerException is ClipboardException ce)
        {
            return Fail(ce.Code is "clipboard-too-large" ? FailureCodes.ClipboardTooLarge : FailureCodes.ClipboardBusy);
        }

        // 2. Copy.
        var before = ClipboardVault.SequenceNumber;
        if (verifyFocus?.Invoke() == false || PInvoke.GetForegroundWindow() != (Windows.Win32.Foundation.HWND)target.Hwnd) return Fail(FailureCodes.FocusChanged);
        if (!KeyboardInput.SendCopy())
        {
            return Fail(FailureCodes.InputBlocked);
        }

        // 3. The sequence number must move; otherwise nothing was copied and the clipboard is untouched.
        var sw = Stopwatch.StartNew();
        var current = before;
        while (sw.Elapsed < CopyTimeout && !ClipboardPolicy.CopyChangedClipboard(before, current = ClipboardVault.SequenceNumber))
        {
            Thread.Sleep(10);
        }

        if (!ClipboardPolicy.CopyChangedClipboard(before, current))
        {
            return Fail(FailureCodes.ClipboardNoChange);
        }

        // Let multi-step writers (Office, browsers) finish: wait until the number is stable.
        var stableSince = Stopwatch.StartNew();
        var settleLimit = Stopwatch.StartNew();
        while (stableSince.Elapsed < SettleTime && settleLimit.ElapsedMilliseconds < 400)
        {
            Thread.Sleep(10);
            var next = ClipboardVault.SequenceNumber;
            if (next != current)
            {
                current = next;
                stableSince.Restart();
            }
        }

        // 4. Read.
        string? text;
        try
        {
            text = vault.ReadUnicodeText();
        }
        catch (ClipboardException)
        {
            text = null;
        }

        // 5. Restore — only if nobody changed the clipboard after our copy.
        var restore = RestoreOutcome.Failed;
        try
        {
            restore = vault.Restore(snapshot, expectedSequence: current);
        }
        catch (ClipboardException)
        {
            // Busy: reported below as restore failure.
        }

        var info = new ClipboardInfo(
            restore switch
            {
                RestoreOutcome.Restored => "restored",
                RestoreOutcome.SkippedUserChanged => "skipped-user-changed",
                _ => "failed",
            },
            snapshot.Items.Count,
            snapshot.SkippedFormats.Count);

        if (string.IsNullOrEmpty(text))
        {
            return new ClipboardCaptureResult(null, SelectionFailure.Of(FailureCodes.ClipboardNoText), info);
        }

        return new ClipboardCaptureResult(text, restore == RestoreOutcome.Failed ? SelectionFailure.Of(FailureCodes.ClipboardRestoreFailed) : null, info);
    }

    private static ClipboardCaptureResult Fail(string code) => new(null, SelectionFailure.Of(code), null);
}
