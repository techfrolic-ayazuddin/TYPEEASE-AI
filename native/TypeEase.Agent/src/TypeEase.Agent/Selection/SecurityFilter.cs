namespace TypeEase.Agent.Selection;

/// <summary>
/// Security and validity checks applied before a selection is offered (Improve button) or captured.
/// Pure and unit tested. Blocked processes cannot be re-enabled by user rules.
/// </summary>
internal static class SecurityFilter
{
    public const int DefaultMinLength = 2;
    public const int DefaultMaxLength = 4_000;

    /// <summary>Terminals and shells: selections there are commands/output, and copying can be dangerous.</summary>
    private static readonly HashSet<string> Terminals =
    [
        "windowsterminal.exe", "wt.exe", "openconsole.exe", "conhost.exe", "cmd.exe", "powershell.exe", "pwsh.exe",
        "powershell_ise.exe", "wsl.exe", "bash.exe", "mintty.exe", "putty.exe", "alacritty.exe", "wezterm-gui.exe",
    ];

    /// <summary>Password managers and Windows credential/secure prompts.</summary>
    private static readonly HashSet<string> SecretHandlers =
    [
        "1password.exe", "keepass.exe", "keepassxc.exe", "bitwarden.exe", "lastpass.exe", "dashlane.exe", "enpass.exe",
        "nordpass.exe", "roboform.exe", "keeper.exe", "keeperpasswordmanager.exe", "protonpass.exe", "passwordsafe.exe",
        "credentialuibroker.exe", "consent.exe", "logonui.exe", "lockapp.exe",
    ];

    public static string? BlockedProcessReason(string processName) => processName switch
    {
        _ when Terminals.Contains(processName) => FailureCodes.BlockedTerminal,
        _ when SecretHandlers.Contains(processName) => FailureCodes.BlockedPasswordManager,
        _ => null,
    };

    /// <summary>Element-level checks from UI Automation properties. Returns a failure code or null.</summary>
    public static string? CheckElement(UiaReadResult r, bool allowReadOnly = false)
    {
        if (r.IsPassword == true)
        {
            return FailureCodes.PasswordField;
        }

        if (r.IsEnabled == false)
        {
            return FailureCodes.DisabledControl;
        }

        if (r.Status == UiaStatus.ReadOnly || r.IsEditable == false)
        {
            // Explicit UIA capture only. Replacement and automatic probes use the default false.
            if (!allowReadOnly || r.Status != UiaStatus.Success || r.IsPassword != false ||
                r.IsEnabled != true || r.IsKeyboardFocusable != true ||
                r.ControlType is not ("Edit" or "Document")) return FailureCodes.ReadOnly;
        }

        if (r.IsKeyboardFocusable == false)
        {
            return FailureCodes.UnsupportedControl;
        }

        // Text controls are Edit/Document; anything else must positively report it is editable.
        if (r.ControlType is not ("Edit" or "Document") && r.IsEditable != true)
        {
            return FailureCodes.UnsupportedControl;
        }

        return null;
    }

    /// <summary>Text-level checks. Returns the cleaned text or a failure code.</summary>
    public static (string? Text, string? Failure) CheckText(string? text, int minLength, int maxLength)
    {
        var verdict = SelectionFilter.Evaluate(text, isPassword: false, isReadOnly: false, minLength, maxLength);
        return verdict.Accepted ? (verdict.Text, null) : (null, verdict.FailureCode);
    }
}
