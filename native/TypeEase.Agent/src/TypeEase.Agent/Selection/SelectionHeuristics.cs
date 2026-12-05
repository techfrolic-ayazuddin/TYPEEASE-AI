using System.Security.Cryptography;
using System.Text;

namespace TypeEase.Agent.Selection;

/// <summary>Drops repeated selection events for the same window and text within a time window. Thread-safe.</summary>
internal sealed class DuplicateFilter(TimeSpan window)
{
    private readonly object _gate = new();
    private string? _lastKey;
    private long _lastAtMs = long.MinValue;

    public static readonly TimeSpan DefaultWindow = TimeSpan.FromSeconds(2);

    /// <returns>True if the event is new and should be emitted.</returns>
    public bool ShouldEmit(nint hwnd, string fingerprint, long nowMs)
    {
        var key = $"{hwnd:X}:{fingerprint}";
        lock (_gate)
        {
            var duplicate = key == _lastKey && nowMs - _lastAtMs < window.TotalMilliseconds;
            _lastKey = key;
            _lastAtMs = nowMs;
            return !duplicate;
        }
    }

    public void Reset()
    {
        lock (_gate)
        {
            _lastKey = null;
        }
    }
}

/// <summary>Pure helpers for the auto-detection probe (unit tested).</summary>
internal static class SelectionHeuristics
{
    /// <summary>Tolerance between the pointer release point and the selection rectangle.</summary>
    public const int AnchorTolerancePx = 48;

    /// <summary>
    /// A real selection gesture ends on (or right next to) the selected text. A scrollbar or window drag
    /// usually ends far from an existing selection, so it is not offered again.
    /// </summary>
    public static bool IsAnchorNearSelection(PointerPoint anchor, SelectionRect? rect, int tolerance = AnchorTolerancePx)
    {
        if (rect is null)
        {
            return true; // Unknown geometry: rely on the other checks.
        }

        return anchor.X >= rect.X - tolerance && anchor.X <= rect.X + rect.Width + tolerance &&
               anchor.Y >= rect.Y - tolerance && anchor.Y <= rect.Y + rect.Height + tolerance;
    }

    /// <summary>Stable, non-reversible identifier of a selection (window + text). Never contains the text.</summary>
    public static string Fingerprint(nint hwnd, string text)
    {
        var bytes = SHA256.HashData(Encoding.UTF8.GetBytes($"{hwnd:X}\n{text}"));
        return Convert.ToHexString(bytes, 0, 8).ToLowerInvariant();
    }

    /// <summary>At most 40 characters, single line, for the developer Compatibility Lab only.</summary>
    public static string Preview(string text, int max = 40)
    {
        var oneLine = string.Join(' ', text.Split((char[])['\r', '\n', '\t'], StringSplitOptions.RemoveEmptyEntries)).Trim();
        return oneLine.Length <= max ? oneLine : oneLine[..(max - 1)] + "…";
    }
}
