namespace TypeEase.Agent.Selection;

/// <summary>
/// Chromium builds its accessibility tree only after the first client asks for it. The first capture after a browser
/// starts therefore finds no text pattern, although the same field works a moment later. An explicit capture asks again
/// for a short, bounded time. Reading only: no clipboard, no input, and it stops when the window changes.
/// </summary>
internal static class ColdBrowser
{
    public const int ExtraReads = 3;
    public static readonly TimeSpan Pause = TimeSpan.FromMilliseconds(300);

    public static bool IsChromium(string? windowClass) =>
        windowClass?.StartsWith("Chrome_WidgetWin", StringComparison.Ordinal) == true;

    public static UiaReadResult Read(bool cold, Func<UiaReadResult> read, Func<bool> sameWindow, Action<TimeSpan> pause)
    {
        var result = read();
        for (var attempt = 0; cold && attempt < ExtraReads && result.Status == UiaStatus.NoTextPattern; attempt++)
        {
            pause(Pause);
            if (!sameWindow()) break;
            result = read();
        }
        return result;
    }
}
