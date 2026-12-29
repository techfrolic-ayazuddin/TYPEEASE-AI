using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Hooks;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent.Selection;

/// <summary>Detection limits pushed by Electron (<c>config.update.detection</c>).</summary>
internal sealed record DetectionSettings(int MinLength, int MaxLength, int SettleDelayMs, bool IncludePreview)
{
    public static readonly DetectionSettings Default = new(SecurityFilter.DefaultMinLength, SecurityFilter.DefaultMaxLength, 250, false);
}

/// <summary>
/// The single selection pipeline used by every trigger (Stage 2 + 3):
///   foreground app → per-app rule → security filter (app, element) → UI Automation →
///   clipboard fallback (clipboard-auto apps only) → text limits.
/// Probes (automatic mouse detection) never touch the clipboard; they add gesture checks and duplicate filtering.
/// Never logs or persists the selected text.
/// </summary>
internal sealed class SelectionReader(UiaSelectionProvider uia, ClipboardSelectionProvider clipboard, int parentProcessId)
{
    public static readonly TimeSpan CaptureUiaTimeout = TimeSpan.FromMilliseconds(1500);
    public static readonly TimeSpan ProbeUiaTimeout = TimeSpan.FromMilliseconds(800);

    private static readonly bool SelfElevated = AppIdentity.IsCurrentProcessElevated();
    private readonly DuplicateFilter _duplicates = new(DuplicateFilter.DefaultWindow);
    private readonly HashSet<uint> _warmBrowsers = [];
    private long _captureId;
    private long _probeId;

    public CaptureStrategy Strategy { get; set; } = CaptureStrategy.Auto;

    public AppRuleSet Rules { get; set; } = AppRuleSet.SafeDefault;

    public DetectionSettings Detection { get; set; } = DetectionSettings.Default;

    // ---------------------------------------------------------------- capture (hotkey / button)

    public SelectionDetectedParams Capture(string trigger)
    {
        var started = DateTimeOffset.UtcNow.ToString("O");
        return CaptureCore(trigger) with { Timestamp = started };
    }

    private SelectionDetectedParams CaptureCore(string trigger)
    {
        var sw = Stopwatch.StartNew();
        var id = Interlocked.Increment(ref _captureId);

        var app = AppIdentity.FromForegroundWindow();
        if (app is null)
        {
            return Failed(id, trigger, sw, null, FailureCodes.NoForegroundWindow);
        }

        var decision = Rules.Resolve(app.ProcessName);
        if (decision.BlockedReason is { } blocked)
        {
            return Failed(id, trigger, sw, app, blocked);
        }

        if (decision.Mode == AppMode.Disabled)
        {
            return Failed(id, trigger, sw, app, FailureCodes.AppDisabled);
        }

        if (IsElevatedTarget(app))
        {
            return Failed(id, trigger, sw, app, FailureCodes.ElevatedTarget);
        }

        var allowReadOnly = trigger == "hotkey";
        // One process needs this once. After that, a missing text pattern is a real answer and is reported at once.
        var cold = ColdBrowser.IsChromium(app.WindowClass) && _warmBrowsers.Add(app.ProcessId);
        var result = ColdBrowser.Read(cold, () => uia.Read(app, CaptureUiaTimeout, allowReadOnly: allowReadOnly),
            () => AppIdentity.FromForegroundWindow() is { } now && now.Hwnd == app.Hwnd && now.ProcessId == app.ProcessId, Thread.Sleep);
        switch (result.Status)
        {
            case UiaStatus.PasswordField:
                return Failed(id, trigger, sw, app, FailureCodes.PasswordField);
            case UiaStatus.Timeout:
                return Failed(id, trigger, sw, app, FailureCodes.UiaTimeout);
            case UiaStatus.Success or UiaStatus.EmptySelection or UiaStatus.ReadOnly when SecurityFilter.CheckElement(result, allowReadOnly) is { } elementFailure:
                return Failed(id, trigger, sw, app, elementFailure, result.IsEditable);
            case UiaStatus.Success when Strategy != CaptureStrategy.ClipboardOnly:
                return Accept(id, trigger, sw, app, result.Text, SelectionMethod.Uia, result.Rect, result.IsEditable, null,
                    runtimeId: result.RuntimeId);
            case UiaStatus.EmptySelection when Strategy != CaptureStrategy.ClipboardOnly:
                return Failed(id, trigger, sw, app, FailureCodes.NoSelection, result.IsEditable);
        }

        // Read-only capture never enters the clipboard path, including ClipboardOnly diagnostics.
        if (result.IsEditable == false) return Failed(id, trigger, sw, app, FailureCodes.ReadOnly, false);

        // Clipboard fallback: only in apps explicitly set to clipboard-auto (never unknown apps), and only
        // when UI Automation proved the focused control is an enabled, non-password text control.
        if (Strategy == CaptureStrategy.UiaOnly)
        {
            return Failed(id, trigger, sw, app, UiaFailureCode(result));
        }

        if (!decision.ClipboardAllowed)
        {
            return Failed(id, trigger, sw, app,
                result.Status == UiaStatus.NoTextPattern ? FailureCodes.ClipboardNotAllowed : UiaFailureCode(result));
        }

        var safe = result.IsPassword == false && result.IsEnabled != false &&
                   (Strategy == CaptureStrategy.ClipboardOnly
                       ? result.Status is UiaStatus.Success or UiaStatus.EmptySelection or UiaStatus.NoTextPattern
                       : result.ClipboardFallbackSafe);
        if (!safe)
        {
            return Failed(id, trigger, sw, app, UiaFailureCode(result));
        }

        var clip = clipboard.Capture(app);
        if (clip.Text is null)
        {
            return Failed(id, trigger, sw, app, clip.Failure?.Code ?? FailureCodes.ClipboardNoText, result.IsEditable, clip.Info);
        }

        return Accept(id, trigger, sw, app, clip.Text, SelectionMethod.Clipboard, null, result.IsEditable ?? true, clip.Info, clip.Failure,
            runtimeId: result.RuntimeId);
    }

    // ---------------------------------------------------------------- probe (automatic mouse detection)

    /// <summary>
    /// After a mouse gesture (and the settle delay): decide whether to offer the Improve button.
    /// UI Automation only; never the clipboard. Returns the availability event (or null) and a diagnostic
    /// record (or null for gestures over TypeEase AI itself).
    /// </summary>
    public (SelectionAvailableParams? Available, SelectionProbeParams? Record) Probe(SelectionGesture gesture)
    {
        var sw = Stopwatch.StartNew();
        var id = Interlocked.Increment(ref _probeId);
        var kind = GestureTracker.Describe(gesture.Kind);
        var anchor = new PointerPoint(gesture.X, gesture.Y);

        var app = AppIdentity.FromForegroundWindow();
        if (app is null || app.ProcessId == parentProcessId || app.ProcessId == Environment.ProcessId)
        {
            return (null, null);
        }

        SelectionProbeParams Record(string result, string? reason, AppMode? mode, SelectionMethod? method = null,
            int? length = null, bool? editable = null, string? text = null) =>
            new(id, kind, app, mode, result, reason, method, length, editable, sw.ElapsedMilliseconds,
                Detection.IncludePreview && text is not null ? SelectionHeuristics.Preview(text) : null,
                DateTimeOffset.UtcNow.ToString("O"));

        var decision = Rules.Resolve(app.ProcessName);
        if (decision.BlockedReason is { } blocked)
        {
            return (null, Record("rejected", blocked, AppMode.Disabled));
        }

        if (decision.Mode == AppMode.Disabled)
        {
            return (null, Record("rejected", FailureCodes.AppDisabled, decision.Mode));
        }

        if (decision.Mode == AppMode.HotkeyOnly)
        {
            return (null, Record("rejected", FailureCodes.HotkeyOnlyApp, decision.Mode));
        }

        if (IsElevatedTarget(app))
        {
            return (null, Record("rejected", FailureCodes.ElevatedTarget, decision.Mode));
        }

        // Window moves and resizes: the window under the pointer changed its rectangle during the gesture.
        // Scrollbars and borders: the drag started on a non-client part (the window did not move, so the
        // original point is still valid). Neither is a text selection.
        if (gesture.Kind == SelectionGestureKind.Drag &&
            (WindowMovedDuring(gesture) ||
             NonClientHitTest.At(gesture.DownX, gesture.DownY) is { } hit && NonClientHitTest.IsNonClient(hit)))
        {
            return (null, Record("rejected", FailureCodes.NonTextGesture, decision.Mode));
        }

        var result = uia.Read(app, ProbeUiaTimeout);
        switch (result.Status)
        {
            case UiaStatus.PasswordField:
                return (null, Record("rejected", FailureCodes.PasswordField, decision.Mode)); // never read further
            case UiaStatus.Timeout:
                return (null, Record("rejected", FailureCodes.UiaTimeout, decision.Mode));
            case UiaStatus.Success or UiaStatus.EmptySelection or UiaStatus.ReadOnly when SecurityFilter.CheckElement(result) is { } elementFailure:
                return (null, Record("rejected", elementFailure, decision.Mode, SelectionMethod.Uia, editable: result.IsEditable));
            case UiaStatus.Success:
            {
                var (text, textFailure) = SecurityFilter.CheckText(result.Text, Detection.MinLength, Detection.MaxLength);
                if (text is null)
                {
                    return (null, Record("rejected", textFailure, decision.Mode, SelectionMethod.Uia, result.Text?.Length, result.IsEditable));
                }

                // A selection with no visible rectangle (e.g. scrolled out of view by a scrollbar drag) is not offered.
                if (result.Rect is null)
                {
                    return (null, Record("rejected", FailureCodes.SelectionNotVisible, decision.Mode, SelectionMethod.Uia, text.Length, true, text));
                }

                if (!SelectionHeuristics.IsAnchorNearSelection(anchor, result.Rect))
                {
                    return (null, Record("rejected", FailureCodes.GestureNotOnSelection, decision.Mode, SelectionMethod.Uia, text.Length, true, text));
                }

                var fingerprint = SelectionHeuristics.Fingerprint(app.Hwnd, text);
                if (!_duplicates.ShouldEmit(app.Hwnd, fingerprint, Environment.TickCount64))
                {
                    return (null, Record("duplicate", FailureCodes.Duplicate, decision.Mode, SelectionMethod.Uia, text.Length, true, text));
                }

                var available = new SelectionAvailableParams(id, kind, app, result.Rect, anchor, "confirmed", text.Length,
                    sw.ElapsedMilliseconds, fingerprint, decision.Mode);
                return (available, Record("shown", null, decision.Mode, SelectionMethod.Uia, text.Length, true, text));
            }

            // No TextPattern (e.g. Word 2010): only clipboard-auto apps get the button, and nothing is read now.
            case UiaStatus.NoTextPattern when decision.ClipboardAllowed && Strategy != CaptureStrategy.UiaOnly &&
                                              result.ClipboardFallbackSafe && result.IsEnabled != false:
            {
                var fingerprint = $"likely-{gesture.X / 16}-{gesture.Y / 16}";
                if (!_duplicates.ShouldEmit(app.Hwnd, fingerprint, Environment.TickCount64))
                {
                    return (null, Record("duplicate", FailureCodes.Duplicate, decision.Mode, SelectionMethod.Clipboard));
                }

                var available = new SelectionAvailableParams(id, kind, app, null, anchor, "likely", null, sw.ElapsedMilliseconds,
                    fingerprint, decision.Mode);
                return (available, Record("shown", null, decision.Mode, SelectionMethod.Clipboard, editable: result.IsEditable));
            }

            default:
                return (null, Record("rejected", ProbeFailureCode(result, decision), decision.Mode, editable: result.IsEditable));
        }
    }

    private static bool WindowMovedDuring(SelectionGesture gesture) =>
        gesture.DownWindow != 0 &&
        Windows.Win32.PInvoke.IsWindow((Windows.Win32.Foundation.HWND)gesture.DownWindow) &&
        MouseSelectionWatcher.WindowRect((Windows.Win32.Foundation.HWND)gesture.DownWindow) != gesture.DownWindowRect;

    /// <summary>A capture or a new selection elsewhere means the next identical selection should be offered again.</summary>
    public void ResetDuplicates() => _duplicates.Reset();

    private static bool IsElevatedTarget(AppIdentity app) =>
        !SelfElevated && (app.IsElevated == true || (app.IsElevated is null && app.ExecutablePath is null));

    private static string ProbeFailureCode(UiaReadResult result, AppDecision decision) => result.Status switch
    {
        UiaStatus.EmptySelection => FailureCodes.NoSelection,
        UiaStatus.NoTextPattern when decision.Mode == AppMode.UiaAuto => FailureCodes.UnsupportedApplication,
        _ => UiaFailureCode(result),
    };

    private static string UiaFailureCode(UiaReadResult result) => result.Status switch
    {
        UiaStatus.NoTextPattern or UiaStatus.NoFocusedElement or UiaStatus.FocusMismatch => FailureCodes.UnsupportedApplication,
        UiaStatus.EmptySelection => FailureCodes.NoSelection,
        UiaStatus.ReadOnly => FailureCodes.ReadOnly,
        _ => FailureCodes.UiaError,
    };

    private SelectionDetectedParams Accept(long id, string trigger, Stopwatch sw, AppIdentity app, string? text,
        SelectionMethod method, SelectionRect? rect, bool? isEditable, ClipboardInfo? clipboardInfo, SelectionFailure? warning = null,
        string? runtimeId = null)
    {
        // The user asked for this capture, so one word is enough. Detection.MinLength is only for the Improve button.
        var (cleaned, failure) = SecurityFilter.CheckText(text, 1, Detection.MaxLength);
        if (cleaned is null)
        {
            return Failed(id, trigger, sw, app, failure!, isEditable, clipboardInfo);
        }

        _duplicates.Reset();
        return new SelectionDetectedParams
        {
            CaptureId = id,
            Status = "ok",
            Trigger = trigger,
            Text = cleaned,
            TextLength = cleaned.Length,
            Method = method,
            App = app,
            Rect = rect,
            IsEditable = isEditable,
            RuntimeId = runtimeId,
            Clipboard = clipboardInfo,
            Failure = warning, // e.g. clipboard-restore-failed alongside a successful capture
            LatencyMs = sw.ElapsedMilliseconds,
            Timestamp = DateTimeOffset.UtcNow.ToString("O"),
        };
    }

    private static SelectionDetectedParams Failed(long id, string trigger, Stopwatch sw, AppIdentity? app, string code,
        bool? isEditable = null, ClipboardInfo? clipboardInfo = null) => new()
    {
        CaptureId = id,
        Status = "failed",
        Trigger = trigger,
        App = app,
        IsEditable = isEditable,
        Failure = SelectionFailure.Of(code),
        Clipboard = clipboardInfo,
        LatencyMs = sw.ElapsedMilliseconds,
        Timestamp = DateTimeOffset.UtcNow.ToString("O"),
    };

    public static SelectionDetectedParams Busy(string trigger) => new()
    {
        CaptureId = 0,
        Status = "failed",
        Trigger = trigger,
        Failure = SelectionFailure.Of(FailureCodes.Busy),
        LatencyMs = 0,
        Timestamp = DateTimeOffset.UtcNow.ToString("O"),
    };
}
