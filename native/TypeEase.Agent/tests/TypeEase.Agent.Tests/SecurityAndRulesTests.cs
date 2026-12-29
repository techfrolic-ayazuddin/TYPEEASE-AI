using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Tests;

public class SecurityFilterTests
{
    private static UiaReadResult Ok(string type = "Edit") =>
        new(UiaStatus.Success, "hello", null, IsEditable: true, IsPassword: false, ControlType: type, IsEnabled: true, IsKeyboardFocusable: true);

    [Theory]
    [InlineData("WindowsTerminal.exe", FailureCodes.BlockedTerminal)]
    [InlineData("cmd.exe", FailureCodes.BlockedTerminal)]
    [InlineData("powershell.exe", FailureCodes.BlockedTerminal)]
    [InlineData("pwsh.exe", FailureCodes.BlockedTerminal)]
    [InlineData("conhost.exe", FailureCodes.BlockedTerminal)]
    [InlineData("1password.exe", FailureCodes.BlockedPasswordManager)]
    [InlineData("KeePassXC.exe", FailureCodes.BlockedPasswordManager)]
    [InlineData("Bitwarden.exe", FailureCodes.BlockedPasswordManager)]
    [InlineData("CredentialUIBroker.exe", FailureCodes.BlockedPasswordManager)]
    public void BlocksTerminalsAndPasswordManagersEvenIfRulesAllowThem(string process, string reason)
    {
        var rules = new AppRuleSet(AppMode.UiaAuto, new Dictionary<string, AppMode> { [process.ToLowerInvariant()] = AppMode.ClipboardAuto });
        var decision = rules.Resolve(process);
        Assert.Equal(AppMode.Disabled, decision.Mode);
        Assert.Equal(reason, decision.BlockedReason);
        Assert.False(decision.ClipboardAllowed);
        Assert.False(decision.AutoDetect);
    }

    [Fact]
    public void AcceptsEditableTextControls()
    {
        Assert.Null(SecurityFilter.CheckElement(Ok("Edit")));
        Assert.Null(SecurityFilter.CheckElement(Ok("Document")));
    }

    [Fact]
    public void RejectsUnsafeOrUnsuitableElements()
    {
        Assert.Equal(FailureCodes.PasswordField, SecurityFilter.CheckElement(Ok() with { IsPassword = true }));
        Assert.Equal(FailureCodes.DisabledControl, SecurityFilter.CheckElement(Ok() with { IsEnabled = false }));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Ok() with { IsEditable = false }));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Ok() with { Status = UiaStatus.ReadOnly }));
        Assert.Equal(FailureCodes.UnsupportedControl, SecurityFilter.CheckElement(Ok() with { IsKeyboardFocusable = false }));
        Assert.Equal(FailureCodes.UnsupportedControl, SecurityFilter.CheckElement(Ok("Text") with { IsEditable = null }));
    }

    [Fact]
    public void PasswordWinsOverEverythingElse()
    {
        var r = Ok() with { IsPassword = true, IsEnabled = false, IsEditable = false };
        Assert.Equal(FailureCodes.PasswordField, SecurityFilter.CheckElement(r));
    }

    [Theory]
    [InlineData("", FailureCodes.NoSelection)]
    [InlineData("a", FailureCodes.SelectionTooShort)]
    [InlineData(" b ", FailureCodes.SelectionTooShort)]
    public void EnforcesMinimumLength(string text, string code) =>
        Assert.Equal(code, SecurityFilter.CheckText(text, 2, 4000).Failure);

    [Fact]
    public void EnforcesThe4000CharacterLimit()
    {
        Assert.Equal(4000, SecurityFilter.DefaultMaxLength);
        Assert.Equal(new string('x', 4000), SecurityFilter.CheckText(new string('x', 4000), 2, 4000).Text);
        Assert.Equal(FailureCodes.SelectionTooLong, SecurityFilter.CheckText(new string('x', 4001), 2, 4000).Failure);
        Assert.Equal("a", SecurityFilter.CheckText("a", 1, 4000).Text); // A capture the user asked for accepts one letter.
    }
}

public class AppRulesTests
{
    private static readonly AppRuleSet Rules = new(AppMode.UiaAuto, new Dictionary<string, AppMode>
    {
        ["notepad.exe"] = AppMode.UiaAuto,
        ["winword.exe"] = AppMode.ClipboardAuto,
        ["excel.exe"] = AppMode.Disabled,
        ["slack.exe"] = AppMode.HotkeyOnly,
    });

    [Fact]
    public void ResolvesKnownAppsCaseInsensitively()
    {
        Assert.Equal(AppMode.ClipboardAuto, Rules.Resolve("WINWORD.EXE").Mode);
        Assert.True(Rules.Resolve("WINWORD.EXE").ClipboardAllowed);
        Assert.Equal(AppMode.Disabled, Rules.Resolve("Excel.exe").Mode);
        Assert.False(Rules.Resolve("slack.exe").AutoDetect);
    }

    [Fact]
    public void UnknownAppsAreUiaOnlyAndNeverUseTheClipboard()
    {
        var unknown = Rules.Resolve("someeditor.exe");
        Assert.Equal(AppMode.UiaAuto, unknown.Mode);
        Assert.False(unknown.IsKnown);
        Assert.False(unknown.ClipboardAllowed);

        // Even if the default were misconfigured as clipboard-auto, unknown apps stay UIA-only.
        var risky = new AppRuleSet(AppMode.ClipboardAuto, new Dictionary<string, AppMode>());
        Assert.Equal(AppMode.UiaAuto, risky.Resolve("someeditor.exe").Mode);
        Assert.False(risky.Resolve("someeditor.exe").ClipboardAllowed);
    }

    [Fact]
    public void SafeDefaultHasNoClipboardApps()
    {
        Assert.False(AppRuleSet.SafeDefault.Resolve("winword.exe").ClipboardAllowed);
    }
}

public class SelectionHeuristicsTests
{
    [Fact]
    public void DuplicateFilterIgnoresSameWindowAndTextWithin2Seconds()
    {
        var filter = new DuplicateFilter(TimeSpan.FromSeconds(2));
        Assert.True(filter.ShouldEmit(0x10, "abc", 1000));
        Assert.False(filter.ShouldEmit(0x10, "abc", 2500));  // 1.5 s later
        Assert.True(filter.ShouldEmit(0x10, "abc", 5000));   // > 2 s after the last event
        Assert.True(filter.ShouldEmit(0x10, "other", 5100)); // different text
        Assert.True(filter.ShouldEmit(0x20, "other", 5200)); // different window
        filter.Reset();
        Assert.True(filter.ShouldEmit(0x20, "other", 5300));
    }

    [Fact]
    public void FingerprintIsStableAndDoesNotContainTheText()
    {
        var a = SelectionHeuristics.Fingerprint(0x10, "secret text");
        Assert.Equal(a, SelectionHeuristics.Fingerprint(0x10, "secret text"));
        Assert.NotEqual(a, SelectionHeuristics.Fingerprint(0x11, "secret text"));
        Assert.Equal(16, a.Length);
        Assert.DoesNotContain("secret", a);
    }

    [Fact]
    public void AnchorMustBeNearTheSelection()
    {
        var rect = new SelectionRect(100, 100, 300, 20);
        Assert.True(SelectionHeuristics.IsAnchorNearSelection(new PointerPoint(390, 110), rect));
        Assert.True(SelectionHeuristics.IsAnchorNearSelection(new PointerPoint(440, 160), rect)); // within 48 px
        Assert.False(SelectionHeuristics.IsAnchorNearSelection(new PointerPoint(900, 110), rect)); // e.g. scrollbar
        Assert.True(SelectionHeuristics.IsAnchorNearSelection(new PointerPoint(900, 110), null));
    }

    [Fact]
    public void PreviewIsSingleLineAndAtMost40Characters()
    {
        Assert.Equal("short text", SelectionHeuristics.Preview("short\r\ntext"));
        var preview = SelectionHeuristics.Preview(new string('a', 100));
        Assert.Equal(40, preview.Length);
        Assert.EndsWith("…", preview);
    }
}
