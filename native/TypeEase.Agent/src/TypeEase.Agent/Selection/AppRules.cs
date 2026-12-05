namespace TypeEase.Agent.Selection;

/// <summary>Per-application detection mode (see docs/ipc-protocol.md).</summary>
internal enum AppMode
{
    /// <summary>Show the Improve button for selections read with UI Automation. Never uses the clipboard.</summary>
    UiaAuto,

    /// <summary>UI Automation first, then the protected clipboard fallback. Only for explicitly listed apps.</summary>
    ClipboardAuto,

    /// <summary>No automatic button; Ctrl+Alt+Space still works.</summary>
    HotkeyOnly,

    /// <summary>TypeEase AI does nothing in this app (no button, no hotkey capture, no reading).</summary>
    Disabled,
}

/// <param name="IsKnown">False when the app has no rule and the default applies.</param>
/// <param name="BlockedReason">Set when the security filter blocks the app regardless of rules.</param>
internal sealed record AppDecision(AppMode Mode, bool IsKnown, string? BlockedReason)
{
    /// <summary>Clipboard copying is allowed only in apps explicitly configured for it, never for unknown apps.</summary>
    public bool ClipboardAllowed => Mode == AppMode.ClipboardAuto && IsKnown && BlockedReason is null;

    public bool AutoDetect => Mode is AppMode.UiaAuto or AppMode.ClipboardAuto && BlockedReason is null;
}

/// <summary>Resolved rules pushed by Electron (defaults + user overrides). Process names are lower-case.</summary>
internal sealed class AppRuleSet(AppMode defaultMode, IReadOnlyDictionary<string, AppMode> rules)
{
    /// <summary>Safe default before Electron sends its rules: UIA only, no clipboard anywhere.</summary>
    public static readonly AppRuleSet SafeDefault = new(AppMode.UiaAuto, new Dictionary<string, AppMode>());

    public AppMode DefaultMode { get; } = defaultMode == AppMode.ClipboardAuto ? AppMode.UiaAuto : defaultMode;

    public int Count => rules.Count;

    public AppDecision Resolve(string processName)
    {
        var name = processName.ToLowerInvariant();
        if (SecurityFilter.BlockedProcessReason(name) is { } blocked)
        {
            return new AppDecision(AppMode.Disabled, true, blocked);
        }

        return rules.TryGetValue(name, out var mode)
            ? new AppDecision(mode, true, null)
            : new AppDecision(DefaultMode, false, null);
    }
}
