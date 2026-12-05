using TypeEase.Agent.Hooks;

namespace TypeEase.Agent.Tests;

public class GestureTrackerTests
{
    // Typical Windows defaults: 500 ms double-click time, 4x4 px double-click rectangle.
    private static GestureTracker Create() => new(new GestureSettings(6, 120, 500, 4, 4));

    [Fact]
    public void DragOfAtLeast6PxAnd120MsIsAGesture()
    {
        var t = Create();
        t.OnLeftDown(100, 100, 1000);
        var gesture = t.OnLeftUp(180, 104, 1300);
        Assert.Equal(SelectionGestureKind.Drag, gesture!.Kind);
        Assert.Equal((180, 104, 100, 100, 300u), (gesture.X, gesture.Y, gesture.DownX, gesture.DownY, gesture.DurationMs));
    }

    [Fact]
    public void ShortMovesAreNotDrags()
    {
        var t = Create();
        t.OnLeftDown(100, 100, 1000);
        Assert.Null(t.OnLeftUp(104, 103, 1400)); // 5 px: below the 6 px threshold, and not a double click.
    }

    [Fact]
    public void QuickFlicksAreNotDrags()
    {
        var t = Create();
        t.OnLeftDown(100, 100, 1000);
        Assert.Null(t.OnLeftUp(300, 100, 1080)); // 80 ms
        t.OnLeftDown(100, 100, 2000);
        Assert.NotNull(t.OnLeftUp(300, 100, 2120)); // exactly 120 ms
    }

    [Fact]
    public void SingleClickIsNotAGesture()
    {
        var t = Create();
        t.OnLeftDown(100, 100, 1000);
        Assert.Null(t.OnLeftUp(101, 101, 1080));
    }

    [Fact]
    public void DetectsDoubleAndTripleClicksWithinTheSystemRectangle()
    {
        var t = Create();
        t.OnLeftDown(50, 50, 1000);
        Assert.Null(t.OnLeftUp(50, 50, 1050));
        t.OnLeftDown(52, 49, 1200); // within ±2 px (4x4 rectangle)
        Assert.Equal(SelectionGestureKind.DoubleClick, t.OnLeftUp(52, 49, 1250)!.Kind);
        t.OnLeftDown(51, 51, 1400);
        Assert.Equal(SelectionGestureKind.TripleClick, t.OnLeftUp(51, 51, 1450)!.Kind);
    }

    [Fact]
    public void SecondClickOutsideRectangleOrTooLateStartsOver()
    {
        var t = Create();
        t.OnLeftDown(50, 50, 1000);
        t.OnLeftUp(50, 50, 1050);
        t.OnLeftDown(50, 50, 1600); // 600 ms > 500 ms
        Assert.Null(t.OnLeftUp(50, 50, 1650));
        t.OnLeftDown(53, 50, 1700); // 3 px > 2 px half-width
        Assert.Null(t.OnLeftUp(53, 50, 1750));
    }

    [Fact]
    public void UpWithoutDownIsIgnored() => Assert.Null(Create().OnLeftUp(10, 10, 5));

    [Fact]
    public void HandlesTickCountWraparound()
    {
        var t = Create();
        t.OnLeftDown(5, 5, uint.MaxValue - 100);
        t.OnLeftUp(5, 5, uint.MaxValue - 50);
        t.OnLeftDown(5, 5, 100);
        Assert.Equal(SelectionGestureKind.DoubleClick, t.OnLeftUp(5, 5, 150)!.Kind);
    }
}
