using TypeEase.Agent.Apps;

namespace TypeEase.Agent.Tests;

public class HostedContentTests
{
    private const uint Teams = 17132;
    private const uint WebView = 12624;

    [Fact]
    public void AcceptsFocusInTheTargetProcessAndRejectsUnknownPid()
    {
        Assert.True(HostedContent.Accept(Teams, Teams, true, Teams, "ms-teams.exe"));
        Assert.False(HostedContent.Accept(0, Teams, true, 0, null));
    }

    [Fact]
    public void AcceptsARendererProcessWhoseWindowIsInsideTheTargetWindow()
    {
        // New Teams: the composer lives in msedgewebview2.exe, whose Chrome_RenderWidgetHostHWND is a child of ms-teams.exe's window.
        Assert.True(HostedContent.Accept(WebView, Teams, true, WebView, "msedgewebview2.exe"));
    }

    [Fact]
    public void RejectsFocusInAProcessWithNoWindowInsideTheTarget()
    {
        Assert.False(HostedContent.Accept(WebView, Teams, false, WebView, "msedgewebview2.exe"));
        Assert.False(HostedContent.Accept(WebView, Teams, true, Teams, "msedgewebview2.exe"));
    }

    [Theory]
    [InlineData("KeePassXC.exe")]
    [InlineData("cmd.exe")]
    [InlineData("OpenConsole.exe")]
    public void NeverAcceptsAnEmbeddedTerminalOrPasswordManager(string process)
    {
        Assert.False(HostedContent.Accept(WebView, Teams, true, WebView, process));
    }

    [Fact]
    public void RejectsWhenTheFocusedProcessNameCannotBeRead()
    {
        Assert.False(HostedContent.Accept(WebView, Teams, true, WebView, null));
    }
}
