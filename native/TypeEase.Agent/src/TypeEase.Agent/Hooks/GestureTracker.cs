namespace TypeEase.Agent.Hooks;

internal enum SelectionGestureKind
{
    Drag,
    DoubleClick,
    TripleClick,
}

/// <param name="X">Pointer position at button release (physical pixels).</param>
/// <param name="DownX">Pointer position at button press; used to hit-test where the gesture started.</param>
internal sealed record SelectionGesture(SelectionGestureKind Kind, int X, int Y, int DownX, int DownY, uint DurationMs)
{
    /// <summary>Top-level window under the pointer at button press (0 if unknown).</summary>
    public nint DownWindow { get; init; }

    /// <summary>That window's rectangle at button press; if it differs later, the gesture moved or resized it.</summary>
    public (int Left, int Top, int Right, int Bottom) DownWindowRect { get; init; }
}

/// <summary>Thresholds for gesture detection. <see cref="FromSystem"/> reads the Windows settings.</summary>
internal sealed record GestureSettings(int DragThresholdPx, uint MinDragMs, uint DoubleClickMs, int DoubleClickWidth, int DoubleClickHeight)
{
    /// <summary>A drag must move at least 6 px (or the system drag threshold, if larger).</summary>
    public const int MinDragPx = 6;

    /// <summary>A drag must last at least 120 ms; quicker flicks are not selections.</summary>
    public const uint MinDragDurationMs = 120;
}

/// <summary>
/// Turns left-button down/up events into selection gestures: a drag (≥ 6 px and ≥ 120 ms) or a
/// double/triple click within the system double-click time and rectangle. Pure (no Win32) and unit tested.
/// </summary>
internal sealed class GestureTracker(GestureSettings settings)
{
    private int _downX, _downY;
    private uint _downTime;
    private bool _down;
    private int _lastDownX, _lastDownY;
    private uint _lastDownTime;
    private int _clickCount;

    public void OnLeftDown(int x, int y, uint time)
    {
        var isRepeat = _clickCount > 0 &&
                       unchecked(time - _lastDownTime) <= settings.DoubleClickMs &&
                       Math.Abs(x - _lastDownX) <= settings.DoubleClickWidth / 2 &&
                       Math.Abs(y - _lastDownY) <= settings.DoubleClickHeight / 2;
        _clickCount = isRepeat ? _clickCount + 1 : 1;
        (_downX, _downY, _downTime, _down) = (x, y, time, true);
        (_lastDownX, _lastDownY, _lastDownTime) = (x, y, time);
    }

    public SelectionGesture? OnLeftUp(int x, int y, uint time)
    {
        if (!_down)
        {
            return null;
        }

        _down = false;
        var duration = unchecked(time - _downTime);
        var dx = x - _downX;
        var dy = y - _downY;
        if (dx * dx + dy * dy >= settings.DragThresholdPx * settings.DragThresholdPx)
        {
            _clickCount = 0; // A drag resets click counting.
            return duration >= settings.MinDragMs
                ? new SelectionGesture(SelectionGestureKind.Drag, x, y, _downX, _downY, duration)
                : null; // Too quick to be a text selection (flick, accidental move).
        }

        return _clickCount switch
        {
            2 => new SelectionGesture(SelectionGestureKind.DoubleClick, x, y, _downX, _downY, duration),
            >= 3 => new SelectionGesture(SelectionGestureKind.TripleClick, x, y, _downX, _downY, duration),
            _ => null,
        };
    }

    public static string Describe(SelectionGestureKind kind) => kind switch
    {
        SelectionGestureKind.Drag => "drag",
        SelectionGestureKind.DoubleClick => "double-click",
        _ => "triple-click",
    };
}
