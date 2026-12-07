using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Tests;

public class ReadOnlyCaptureTests
{
    private static UiaReadResult Readable => new(UiaStatus.Success, "Selected document text", null,
        IsEditable: false, IsPassword: false, ControlType: "Document", IsEnabled: true, IsKeyboardFocusable: true);

    [Fact]
    public void ExplicitCaptureCanReadButReplacementAndProbeRemainBlocked()
    {
        Assert.Null(SecurityFilter.CheckElement(Readable, allowReadOnly: true));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable));
    }

    [Theory]
    [InlineData("Edit")]
    [InlineData("Document")]
    public void RequiresSupportedTextControl(string type) =>
        Assert.Null(SecurityFilter.CheckElement(Readable with { ControlType = type }, allowReadOnly: true));

    [Fact]
    public void PasswordAndDisabledProtectionStillWin()
    {
        Assert.Equal(FailureCodes.PasswordField, SecurityFilter.CheckElement(Readable with { IsPassword = true }, true));
        Assert.Equal(FailureCodes.DisabledControl, SecurityFilter.CheckElement(Readable with { IsEnabled = false }, true));
    }

    [Fact]
    public void UnknownSecurityPropertiesFailClosed()
    {
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { IsPassword = null }, true));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { IsEnabled = null }, true));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { IsKeyboardFocusable = null }, true));
    }

    [Theory]
    [InlineData("ReadOnly")]
    [InlineData("NoTextPattern")]
    [InlineData("Timeout")]
    public void RequiresSuccessfulUiaRead(string status) =>
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { Status = Enum.Parse<UiaStatus>(status) }, true));

    [Fact]
    public void UnknownOrNonFocusableControlRemainsBlocked()
    {
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { ControlType = "Text" }, true));
        Assert.Equal(FailureCodes.ReadOnly, SecurityFilter.CheckElement(Readable with { IsKeyboardFocusable = false }, true));
    }
}
