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
internal sealed class TextReplacer(UiaSelectionProvider uia, ClipboardSelectionProvider clipboard, ClipboardVault vault)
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
        if (app is null)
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
            if (request.RuntimeId is { Length: > 0 } && read.RuntimeId is { Length: > 0 } &&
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

        var reCopy = clipboard.Capture(app);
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

    private TextReplaceResult ReplaceByPaste(TextReplaceParams request, AppIdentity app)
    {
        if (!InputSimulator.ReleaseModifiers())
        {
            return Result(ReplaceOutcome.Failed, reason: FailureCodes.ModifiersHeld);
        }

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
            ourSequence = vault.WriteReplacementText(request.Replacement);
        }
        catch (ClipboardException ex)
        {
            return Result(ReplaceOutcome.Failed, reason: ex.Code);
        }

        // The target must still be in front with our clipboard in place.
        if (PInvoke.GetForegroundWindow() != (HWND)request.TargetWindow)
        {
            RestoreClipboard(snapshot, ourSequence);
            return Result(ReplaceOutcome.TargetChanged, reason: FailureCodes.FocusChanged);
        }

        var pasted = InputSimulator.Paste();
        InputSimulator.Wait(TimeSpan.FromMilliseconds(request.PasteDelayMs));

        // Best-effort confirmation (only when UIA can see the caret context): did the replacement land?
        var method = ReplaceMethod.Paste;
        var landed = pasted && VerifyApplied(request, app);

        if (!landed && request.AllowTyping && request.Replacement.Length <= InputSimulator.MaxTypingLength &&
            request.Method == SelectionMethod.Uia)
        {
            // Paste was blocked or did not change the text: try the Unicode typing fallback once.
            // The original selection is still highlighted, so typing overwrites it.
            if (InputSimulator.Type(request.Replacement))
            {
                InputSimulator.Wait(TimeSpan.FromMilliseconds(120));
                method = ReplaceMethod.Typing;
                landed = VerifyApplied(request, app) || VerifyUnavailable(request);
            }
        }

        var restore = RestoreClipboard(snapshot, ourSequence);

        // When we could verify and the text did not change, report an honest failure (Electron copies instead).
        if (pasted == false && method == ReplaceMethod.Paste)
        {
            return Result(ReplaceOutcome.Failed, method: null, restore: restore, reason: FailureCodes.InputBlocked);
        }

        if (!landed && VerifyAvailable(request))
        {
            return Result(ReplaceOutcome.Failed, method: null, restore: restore, reason: FailureCodes.ReplaceNotApplied);
        }

        return Result(ReplaceOutcome.Applied, method: method, restore: restore);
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
        if (!VerifyAvailable(request))
        {
            return true; // Cannot verify (e.g. clipboard-only app): trust the normal paste.
        }

        var tail = Tail(request.Replacement, 24);
        var read = uia.Read(app, PostPasteUiaTimeout, contextChars: Math.Max(tail.Length + 8, 32));
        if (read.Status is UiaStatus.Timeout or UiaStatus.Error)
        {
            return true; // Inconclusive: do not type on top of a possibly-good paste.
        }

        var context = Normalize(read.TextBeforeSelection ?? read.Text ?? string.Empty);
        return context.Contains(Normalize(tail), StringComparison.Ordinal);
    }

    /// <summary>Only UIA sessions can be confirmed after the fact; clipboard sessions cannot.</summary>
    private static bool VerifyAvailable(TextReplaceParams request) => request.Method == SelectionMethod.Uia;

    /// <summary>After typing: true when the original selection is no longer present (it was overwritten).</summary>
    private bool VerifyUnavailable(TextReplaceParams request) => !VerifyAvailable(request);

    private static bool SelectionMatches(string? current, string expected) =>
        current is not null && Normalize(current) == Normalize(expected);

    private static string Normalize(string text) =>
        text.Replace("\r\n", "\n", StringComparison.Ordinal).Replace('\r', '\n').Trim();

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
