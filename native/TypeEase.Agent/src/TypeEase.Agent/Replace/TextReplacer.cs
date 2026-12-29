using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Selection;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Replace;

/// <summary>Stable Apply outcomes sent to Electron (see docs/ipc-protocol.md).</summary>
internal static class ReplaceOutcome
{
    public const string Applied = "applied";
    public const string SelectionChanged = "selection-changed";
    public const string TargetChanged = "target-changed";
    public const string ElevatedTarget = "elevated-target";
    public const string Unsupported = "unsupported";
    public const string Failed = "failed";
    public const string Cancelled = "cancelled";
}

internal static class ReplaceMethod
{
    public const string Paste = "paste";
    public const string Typing = "typing";
}

/// <summary>
/// Replaces the originally captured selection with the AI result, safely. Runs on the capture worker (STA),
/// never on the message loop. The flow is fail-closed: it verifies the target window, the focused element,
/// and (where possible) the selected text before any input is simulated, and never guesses a target.
///
/// Replacement uses normal editing (clipboard paste, or a bounded Unicode-typing fallback) so the target
/// app keeps its own undo history — never UIA ValuePattern.SetValue, which would overwrite the whole control.
/// The user's clipboard is snapshotted first and restored only if the user did not copy something new during
/// Apply (sequence-number guard). Selected text is never logged.
/// </summary>
internal sealed class TextReplacer(UiaSelectionProvider uia, ClipboardSelectionProvider clipboard, ClipboardVault vault,
    Func<AppIdentity, bool>? appAllowed = null)
{
    private static readonly TimeSpan VerifyUiaTimeout = TimeSpan.FromMilliseconds(1200);
    private static readonly TimeSpan PostPasteUiaTimeout = TimeSpan.FromMilliseconds(900);
    private static readonly bool SelfElevated = AppIdentity.IsCurrentProcessElevated();

    public TextReplaceResult Replace(TextReplaceParams request)
    {
        var target = (HWND)request.TargetWindow;

        // Step 1: the original target window must still be in the foreground.
        if (PInvoke.GetForegroundWindow() != target || !PInvoke.IsWindow(target))
        {
            return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.FocusChanged);
        }

        var app = AppIdentity.FromWindow(target);
        if (app is null || app.ProcessId != request.TargetPid || appAllowed?.Invoke(app) == false || SecurityFilter.BlockedProcessReason(app.ProcessName.ToLowerInvariant()) is not null)
        {
            return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.NoForegroundWindow);
        }

        // Step 4 (safety): elevated/admin target we cannot drive without elevation.
        if (IsElevatedTarget(app))
        {
            return Result(ReplaceOutcome.ElevatedTarget, reason: FailureCodes.ElevatedTarget);
        }

        // Steps 2 + 3: focused-element identity and selection re-verification.
        var verification = Verify(request, app);
        if (verification is not null)
        {
            return verification;
        }

        // Replacement: clipboard paste first; bounded Unicode typing only if paste did not land.
        return ReplaceByPaste(request, app);
    }

    /// <summary>Returns a failing result when the target/element/selection is not safe, or null when safe to replace.</summary>
    private TextReplaceResult? Verify(TextReplaceParams request, AppIdentity app)
    {
        if (appAllowed?.Invoke(app) == false) return Result(ReplaceOutcome.Cancelled, reason: FailureCodes.UnsupportedApplication);
        if (string.IsNullOrEmpty(request.RuntimeId) || !TargetMatches(request))
            return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.FocusChanged);

        if (request.Method == SelectionMethod.Uia)
        {
            var read = uia.Read(app, VerifyUiaTimeout);
            switch (read.Status)
            {
                case UiaStatus.PasswordField:
                    return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.PasswordField);
                case UiaStatus.ReadOnly:
                    return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.ReadOnly);
                case UiaStatus.NoFocusedElement:
                case UiaStatus.FocusMismatch:
                    return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.UnsupportedApplication);
                case UiaStatus.Timeout:
                    return Result(ReplaceOutcome.Failed, reason: FailureCodes.UiaTimeout);
                case UiaStatus.NoTextPattern:
                    return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.UnsupportedApplication);
            }

            if (read.IsEnabled == false)
            {
                return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.DisabledControl);
            }

            // Focused element must be the same one we captured from (UIA runtime identity, when known).
            if (read.Status != UiaStatus.Success || read.IsEditable != true || read.IsPassword != false ||
                !string.Equals(request.RuntimeId, read.RuntimeId, StringComparison.Ordinal))
            {
                return Result(ReplaceOutcome.SelectionChanged, reason: FailureCodes.FocusChanged);
            }

            // The current selection must still equal what we captured, or we would paste over the wrong text.
            if (!SelectionMatches(read.Text, request.Expected))
            {
                return Result(ReplaceOutcome.SelectionChanged, reason: FailureCodes.SelectionChanged);
            }

            return null;
        }

        // Clipboard-based session (e.g. Word 2010: no UIA TextPattern). Strongest safe check available:
        // the focused element must be a non-password, enabled text control in the same process, and a fresh
        // clipboard copy of the current selection must still equal the captured text. Fail closed otherwise.
        var guard = uia.Read(app, VerifyUiaTimeout);
        if (guard.Status == UiaStatus.PasswordField || guard.IsPassword == true)
        {
            return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.PasswordField);
        }

        if (guard.Status is UiaStatus.NoFocusedElement or UiaStatus.FocusMismatch)
        {
            return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.UnsupportedApplication);
        }

        if (guard.IsEnabled == false)
        {
            return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.DisabledControl);
        }

        if (!SafeClipboardFocus(guard, request)) return Result(ReplaceOutcome.Unsupported, reason: FailureCodes.UnsupportedApplication);
        var reCopy = clipboard.Capture(app, () => TargetMatches(request) && SafeClipboardFocus(uia.Read(app, VerifyUiaTimeout), request));
        if (reCopy.Text is null)
        {
            // Could not confirm the selection: never guess.
            return Result(ReplaceOutcome.SelectionChanged, reason: reCopy.Failure?.Code ?? FailureCodes.SelectionChanged);
        }

        if (!SelectionMatches(reCopy.Text, request.Expected))
        {
            return Result(ReplaceOutcome.SelectionChanged, reason: FailureCodes.SelectionChanged);
        }

        return null;
    }

    private bool TargetMatches(TextReplaceParams request)
        => PInvoke.GetForegroundWindow() == (HWND)request.TargetWindow &&
           AppIdentity.GetWindowProcessId((HWND)request.TargetWindow) == request.TargetPid &&
           (appAllowed is null || (AppIdentity.FromWindow((HWND)request.TargetWindow) is { } app && appAllowed(app)));

    private static bool SafeClipboardFocus(UiaReadResult read, TextReplaceParams request)
        => read.IsEnabled == true && read.IsEditable == true && read.IsPassword == false &&
           read.RuntimeId == request.RuntimeId && (read.Status == UiaStatus.Success || read.ClipboardFallbackSafe);

    private TextReplaceResult ReplaceByPaste(TextReplaceParams request, AppIdentity app)
    {
        if (!InputSimulator.ReleaseModifiers())
        {
            return Result(ReplaceOutcome.Failed, reason: FailureCodes.ModifiersHeld);
        }

        var check = Verify(request, app);
        if (check is not null) return check;
        // Snapshot the user's clipboard so we can restore it after the paste.
        ClipboardSnapshot snapshot;
        try
        {
            snapshot = vault.Snapshot();
        }
        catch (ClipboardException ex)
        {
            return Result(ReplaceOutcome.Failed, reason: ex.Code);
        }

        uint ourSequence;
        try
        {
            if (ClipboardVault.SequenceNumber != snapshot.SequenceNumber) return Result(ReplaceOutcome.Cancelled);
            ourSequence = vault.WriteReplacementText(request.Replacement, snapshot);
        }
        catch (ClipboardException ex)
        {
            return Result(ReplaceOutcome.Failed, reason: ex.Code);
        }

        string restore;
        TextReplaceResult result;
        try
        {
            // Before the final check, so nothing slow stands between that check and the paste.
            result = ClipboardVault.WaitUntilFree()
                ? InsertVerified(request, app, ourSequence)
                : Result(ReplaceOutcome.Failed, reason: FailureCodes.ClipboardBusy);
        }
        finally
        {
            restore = RestoreClipboard(snapshot, ourSequence);
        }
        return result with { ClipboardRestore = restore };
    }

    /// <summary>
    /// Read again for a short time when a busy editor has not shown the paste yet. Reading only: the paste is never
    /// repeated. The staged clipboard text also stays in place meanwhile, so a late paste cannot pick up older content.
    /// </summary>
    internal static bool Confirm(Func<bool> applied, Func<bool> sameTarget, Action<TimeSpan> wait, Func<TimeSpan> elapsed)
    {
        while (!applied())
        {
            // Bounded by time, not by count: slow reads must not outlast the app's own request timeout.
            if (elapsed() >= ConfirmBudget || !sameTarget()) return false;
            wait(ConfirmPause);
        }
        return true;
    }

    internal static readonly TimeSpan ConfirmBudget = TimeSpan.FromMilliseconds(700);
    internal static readonly TimeSpan ConfirmPause = TimeSpan.FromMilliseconds(100);

    internal static bool SelectionReadyForPaste(UiaReadResult read, TextReplaceParams request) =>
        !string.IsNullOrEmpty(request.RuntimeId) && read.Status == UiaStatus.Success &&
        SafeClipboardFocus(read, request) && SelectionMatches(read.Text, request.Expected);

    private TextReplaceResult InsertVerified(TextReplaceParams request, AppIdentity app, uint sequence)
    {
        // Clipboard re-copy would overwrite the staged replacement. Require fresh UIA evidence here.
        var current = uia.Read(app, VerifyUiaTimeout);
        if (!SelectionReadyForPaste(current, request) || ClipboardVault.SequenceNumber != sequence ||
            !TargetMatches(request))
            return Result(ReplaceOutcome.SelectionChanged, reason: FailureCodes.SelectionChanged);

        var pasted = InputSimulator.Paste();
        InputSimulator.Wait(TimeSpan.FromMilliseconds(request.PasteDelayMs));
        var clock = System.Diagnostics.Stopwatch.StartNew();
        if (pasted && Confirm(() => VerifyApplied(request, app), () => TargetMatches(request), InputSimulator.Wait, () => clock.Elapsed))
            return Result(ReplaceOutcome.Applied, method: ReplaceMethod.Paste);

        // A delayed paste can still land. Never follow it with a second write.
        return Result(ReplaceOutcome.Failed, reason: pasted ? FailureCodes.ReplaceNotApplied : FailureCodes.InputBlocked);
    }

    private string RestoreClipboard(ClipboardSnapshot snapshot, uint ourSequence)
    {
        // Clipboard race: restore only if the clipboard still holds our replacement text. If the user pressed
        // Ctrl+C during Apply, the sequence number moved and we leave their new content untouched.
        try
        {
            return vault.Restore(snapshot, expectedSequence: ourSequence) switch
            {
                RestoreOutcome.Restored => "restored",
                RestoreOutcome.SkippedUserChanged => "skipped-user-changed",
                _ => "failed",
            };
        }
        catch (ClipboardException)
        {
            return "failed";
        }
    }

    /// <summary>True when UIA can read the caret context and it now contains the replacement (so paste landed).</summary>
    private bool VerifyApplied(TextReplaceParams request, AppIdentity app)
    {
        var tail = Tail(request.Replacement, 24);
        var read = uia.Read(app, PostPasteUiaTimeout, contextChars: Math.Max(tail.Length + 8, 32));
        if (!TargetMatches(request) || read.RuntimeId != request.RuntimeId ||
            read.Status != UiaStatus.EmptySelection || read.IsEditable != true || read.IsPassword != false) return false;
        return tail.Length > 0 && Normalize(read.TextBeforeSelection ?? string.Empty).TrimEnd()
            .EndsWith(Normalize(tail), StringComparison.Ordinal);
    }

    private static bool SelectionMatches(string? current, string expected) =>
        current is not null && Normalize(current) == Normalize(expected);

    private static string Normalize(string text) =>
        text.Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n');

    private static string Tail(string text, int count)
    {
        var trimmed = text.TrimEnd();
        return trimmed.Length <= count ? trimmed : trimmed[^count..];
    }

    private static bool IsElevatedTarget(AppIdentity app) =>
        !SelfElevated && (app.IsElevated == true || (app.IsElevated is null && app.ExecutablePath is null));

    private static TextReplaceResult Result(string outcome, string? method = null, string? restore = null, string? reason = null) =>
        new(outcome, method, restore, reason);
}
