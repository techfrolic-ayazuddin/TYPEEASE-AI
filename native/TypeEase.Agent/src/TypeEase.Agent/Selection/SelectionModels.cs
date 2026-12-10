using TypeEase.Agent.Apps;

namespace TypeEase.Agent.Selection;

internal enum SelectionMethod
{
    Uia,
    Clipboard,
}

/// <summary>Stable failure codes sent to Electron (see docs/ipc-protocol.md).</summary>
internal static class FailureCodes
{
    public const string NoForegroundWindow = "no-foreground-window";
    public const string ElevatedTarget = "elevated-target";
    public const string NoSelection = "no-selection";
    public const string PasswordField = "password-field";
    public const string ReadOnly = "read-only";
    public const string UnsupportedApplication = "unsupported-application";
    public const string UiaTimeout = "uia-timeout";
    public const string UiaError = "uia-error";
    public const string ClipboardNotAllowed = "clipboard-not-allowed";
    public const string ModifiersHeld = "modifiers-held";
    public const string FocusChanged = "focus-changed";
    public const string InputBlocked = "input-blocked";
    public const string ClipboardNoChange = "clipboard-no-change";
    public const string ClipboardNoText = "clipboard-no-text";
    public const string ClipboardBusy = "clipboard-busy";
    public const string ClipboardTooLarge = "clipboard-too-large";
    public const string ClipboardTimeout = "clipboard-timeout";
    public const string ClipboardRestoreFailed = "clipboard-restore-failed";
    public const string SelectionTooLong = "selection-too-long";
    public const string SelectionTooShort = "selection-too-short";
    public const string DisabledControl = "disabled-control";
    public const string UnsupportedControl = "unsupported-control";
    public const string AppDisabled = "app-disabled";
    public const string HotkeyOnlyApp = "hotkey-only-app";
    public const string BlockedTerminal = "blocked-terminal";
    public const string BlockedPasswordManager = "blocked-password-manager";
    public const string NonTextGesture = "non-text-gesture";
    public const string GestureNotOnSelection = "gesture-not-on-selection";
    public const string SelectionNotVisible = "selection-not-visible";
    public const string Duplicate = "duplicate";
    public const string Busy = "busy";
    public const string InternalError = "internal-error";

    // Stage 6: Apply / text replacement
    public const string SelectionChanged = "selection-changed";
    public const string ReplaceNotApplied = "replace-not-applied";

    public static string Describe(string code) => code switch
    {
        NoForegroundWindow => "No application window is in the foreground.",
        ElevatedTarget => "The application runs as administrator; TypeEase AI cannot read it without elevation.",
        NoSelection => "No text is selected.",
        PasswordField => "Password fields are never captured.",
        ReadOnly => "The selected text is not editable.",
        UnsupportedApplication => "This application does not expose its selection and is not enabled for the clipboard fallback.",
        UiaTimeout => "The application did not answer UI Automation in time.",
        UiaError => "UI Automation could not read the focused element.",
        ClipboardNotAllowed => "The clipboard fallback is not enabled for this application.",
        ModifiersHeld => "Keys were still held down; release the shortcut and try again.",
        FocusChanged => "The foreground window changed during capture.",
        InputBlocked => "Windows blocked the copy command (the target may be elevated).",
        ClipboardNoChange => "The application did not copy anything (nothing selected, or copy is blocked).",
        ClipboardNoText => "The copied content contains no text.",
        ClipboardBusy => "Another application is holding the clipboard.",
        ClipboardTooLarge => "The clipboard content is too large to preserve safely.",
        ClipboardTimeout => "The clipboard owner did not respond in time.",
        ClipboardRestoreFailed => "The original clipboard content could not be restored.",
        SelectionTooLong => "The selection is longer than 4,000 characters.",
        SelectionTooShort => "The selection is shorter than the minimum length.",
        DisabledControl => "The text control is disabled.",
        UnsupportedControl => "This control is not an editable text field.",
        AppDisabled => "TypeEase AI is turned off for this app (Settings → Apps).",
        HotkeyOnlyApp => "This app is set to shortcut only. Use your capture shortcut.",
        BlockedTerminal => "Terminals and shells are always excluded for safety.",
        BlockedPasswordManager => "Password managers and credential prompts are always excluded.",
        NonTextGesture => "The gesture started on a title bar, scrollbar or border.",
        GestureNotOnSelection => "The pointer was released away from the selected text.",
        SelectionNotVisible => "The selected text is not visible on screen (e.g. scrolled away).",
        Duplicate => "Same selection as a moment ago.",
        Busy => "A capture is already in progress.",
        SelectionChanged => "The selection changed in the app.",
        ReplaceNotApplied => "The text could not be replaced in the app.",
        _ => "Unexpected error.",
    };
}

internal sealed record SelectionFailure(string Code, string Message)
{
    public static SelectionFailure Of(string code) => new(code, FailureCodes.Describe(code));
}

internal sealed record SelectionRect(int X, int Y, int Width, int Height);

internal sealed record ClipboardInfo(string RestoreStatus, int PreservedFormats, int SkippedFormats);

/// <summary>Payload of <c>selection.detected</c> and the <c>selection.capture</c> result.</summary>
internal sealed record SelectionDetectedParams
{
    public required long CaptureId { get; init; }
    public required string Status { get; init; } // "ok" | "failed"
    public required string Trigger { get; init; } // "hotkey" | "button" | "debug"
    public string? Text { get; init; }
    public int? TextLength { get; init; }
    public SelectionMethod? Method { get; init; }
    public AppIdentity? App { get; init; }
    public SelectionRect? Rect { get; init; }
    public bool? IsEditable { get; init; }
    /// <summary>UI Automation runtime id of the focused element (Stage 6: re-verified before Apply). Not a secret.</summary>
    public string? RuntimeId { get; init; }
    public SelectionFailure? Failure { get; init; }
    public ClipboardInfo? Clipboard { get; init; }
    public required long LatencyMs { get; init; }
    public required string Timestamp { get; init; }
}

/// <summary>Payload of <c>selection.available</c>: a selection was made with the mouse. Never contains text.</summary>
internal sealed record SelectionAvailableParams(
    long ProbeId,
    string Gesture,
    AppIdentity App,
    SelectionRect? Rect,
    PointerPoint Anchor,
    string Confidence, // "confirmed" (UIA saw a selection) | "likely" (clipboard-auto app, cannot confirm)
    int? TextLength,
    long LatencyMs,
    string Fingerprint, // hash of window + text; lets Electron de-duplicate without seeing the text
    AppMode Mode);

/// <summary>
/// Payload of <c>selection.probe</c>: one automatic-detection attempt, for the Compatibility Lab.
/// <see cref="Preview"/> (≤ 40 chars) is included only when Electron enables previews (development builds).
/// </summary>
internal sealed record SelectionProbeParams(
    long ProbeId,
    string Gesture,
    AppIdentity? App,
    AppMode? Mode,
    string Result, // "shown" | "rejected" | "duplicate"
    string? Reason,
    SelectionMethod? Method,
    int? TextLength,
    bool? IsEditable,
    long LatencyMs,
    string? Preview,
    string Timestamp);

internal sealed record ForegroundChangedParams(string WindowHandle, uint ProcessId);

internal sealed record PointerPoint(int X, int Y);
