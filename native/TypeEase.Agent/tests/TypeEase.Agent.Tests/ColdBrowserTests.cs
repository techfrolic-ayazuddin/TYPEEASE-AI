using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Tests;

/// <summary>B08 (independent QA): the first capture after a browser starts must not fail while it builds its tree.</summary>
public sealed class ColdBrowserTests
{
    private static UiaReadResult Result(UiaStatus status) => new(status);

    private static (UiaStatus Status, int Reads, int Pauses) Run(bool cold, Func<int, UiaStatus> answer, Func<int, bool>? same = null)
    {
        int reads = 0, pauses = 0;
        var result = ColdBrowser.Read(cold, () => Result(answer(++reads)), () => same?.Invoke(reads) ?? true, _ => pauses++);
        return (result.Status, reads, pauses);
    }

    [Theory]
    [InlineData(1, 1)]
    [InlineData(2, 2)]
    [InlineData(4, 4)]
    public void WaitsForTheTreeAndStopsAsSoonAsItAnswers(int readyAt, int reads) =>
        Assert.Equal((UiaStatus.Success, reads, reads - 1),
            Run(true, n => n >= readyAt ? UiaStatus.Success : UiaStatus.NoTextPattern));

    [Fact]
    public void IsBoundedWhenTheFieldHasNoTextPatternAtAll() =>
        Assert.Equal((UiaStatus.NoTextPattern, 1 + ColdBrowser.ExtraReads, ColdBrowser.ExtraReads), Run(true, _ => UiaStatus.NoTextPattern));

    [Theory]
    [InlineData(nameof(UiaStatus.PasswordField))]
    [InlineData(nameof(UiaStatus.ReadOnly))]
    [InlineData(nameof(UiaStatus.EmptySelection))]
    [InlineData(nameof(UiaStatus.Timeout))]
    [InlineData(nameof(UiaStatus.FocusMismatch))]
    public void NeverAsksAgainAfterARealAnswer(string name)
    {
        var status = Enum.Parse<UiaStatus>(name);
        Assert.Equal((status, 1, 0), Run(true, _ => status));
    }

    [Fact]
    public void ReadsOnceInAWarmBrowserAndInOtherApps() =>
        Assert.Equal((UiaStatus.NoTextPattern, 1, 0), Run(false, _ => UiaStatus.NoTextPattern));

    [Fact]
    public void StopsWhenTheWindowChanges() =>
        Assert.Equal((UiaStatus.NoTextPattern, 1, 1), Run(true, _ => UiaStatus.NoTextPattern, _ => false));

    [Theory]
    [InlineData("Chrome_WidgetWin_1", true)]
    [InlineData("Notepad", false)]
    [InlineData("MozillaWindowClass", false)]
    [InlineData(null, false)]
    public void AppliesToChromiumWindowsOnly(string? windowClass, bool expected) =>
        Assert.Equal(expected, ColdBrowser.IsChromium(windowClass));
}
