using System.Text.Json;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Windowing;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Tests;

public class FocusMoverTests
{
    private const nint Popup = 0x10;
    private const nint Editor = 0x20;
    private const nint Other = 0x30;
    private const uint Ours = 100;

    /// <summary>Windows on paper: nothing on the real desktop is touched.</summary>
    private sealed class Desk : IFocusWindows
    {
        public readonly Dictionary<nint, uint> Owners = new() { [Popup] = Ours, [Editor] = 200, [Other] = 300 };
        public readonly List<nint> Activated = [];
        public string? BlockedReason;
        public nint BlockedAsked;
        public TimeSpan KeyUpAt = TimeSpan.Zero;
        public Action<Desk>? OnWait;
        public bool Refuse;

        public nint Foreground { get; set; } = Popup;
        public TimeSpan Elapsed { get; private set; } = TimeSpan.Zero;
        public bool StartKeyDown => Elapsed < KeyUpAt;
        public uint VisibleOwner(nint window) => Owners.GetValueOrDefault(window);

        public string? Blocked(nint window)
        {
            BlockedAsked = window;
            return BlockedReason;
        }

        public void Activate(nint window)
        {
            Assert.False(StartKeyDown, "Focus must never move while one of these keys is down.");
            Activated.Add(window);
            if (!Refuse) Foreground = window;
        }

        public void Wait(TimeSpan delay)
        {
            Elapsed += delay;
            OnWait?.Invoke(this);
        }
    }

    private static WindowFocusResult Move(Desk desk, nint from, nint to, uint pid) =>
        new FocusMover((int)Ours, desk).Move(new WindowFocusParams(from, to, pid));

    [Fact]
    public void MovesFromPopupToEditorAndBack()
    {
        var desk = new Desk();
        Assert.True(Move(desk, Popup, Editor, 200).Moved);
        Assert.Equal(Editor, desk.BlockedAsked);
        Assert.True(Move(desk, Editor, Popup, Ours).Moved);
        Assert.Equal(Editor, desk.BlockedAsked);
        Assert.Equal([Editor, Popup], desk.Activated);
    }

    [Fact]
    public void WaitsUntilTheKeyIsReleased()
    {
        var desk = new Desk { KeyUpAt = TimeSpan.FromMilliseconds(400) };
        Assert.True(Move(desk, Popup, Editor, 200).Moved);
        Assert.True(desk.Elapsed >= desk.KeyUpAt);
    }

    [Fact]
    public void AHeldKeyKeepsFocusWhereItIs()
    {
        var desk = new Desk { KeyUpAt = TimeSpan.FromSeconds(30) };
        Assert.Equal(new WindowFocusResult(false, FailureCodes.ModifiersHeld), Move(desk, Popup, Editor, 200));
        Assert.Empty(desk.Activated);
    }

    [Fact]
    public void WaitsForTheKeysThatStartAMoveAndOnlyForThose()
    {
        // Enter, Space and Escape act on the next window when they repeat there; Ctrl, Alt, Shift and Win change what it reads.
        var keys = FocusMover.StartKeys(VIRTUAL_KEY.VK_K).ToHashSet();
        Assert.Superset(new HashSet<VIRTUAL_KEY>
        {
            VIRTUAL_KEY.VK_RETURN, VIRTUAL_KEY.VK_SPACE, VIRTUAL_KEY.VK_ESCAPE, VIRTUAL_KEY.VK_TAB,
            VIRTUAL_KEY.VK_CONTROL, VIRTUAL_KEY.VK_MENU, VIRTUAL_KEY.VK_SHIFT, VIRTUAL_KEY.VK_LWIN, VIRTUAL_KEY.VK_RWIN,
            VIRTUAL_KEY.VK_K, // The main key of the user's own shortcut.
        }, keys);

        // A letter that Windows wrongly reports as held must not block the keyboard for good.
        Assert.DoesNotContain(VIRTUAL_KEY.VK_W, keys);
        Assert.DoesNotContain(VIRTUAL_KEY.VK_K, FocusMover.StartKeys(null));
    }

    [Fact]
    public void RefusesWhenAnotherWindowTookOver()
    {
        var desk = new Desk { Foreground = Other };
        Assert.Equal(FailureCodes.FocusChanged, Move(desk, Popup, Editor, 200).Reason);

        var later = new Desk { KeyUpAt = TimeSpan.FromMilliseconds(100), OnWait = d => d.Foreground = Other };
        Assert.Equal(FailureCodes.FocusChanged, Move(later, Popup, Editor, 200).Reason);
        Assert.Empty(desk.Activated);
        Assert.Empty(later.Activated);
    }

    [Fact]
    public void RefusesAReplacedOrClosedWindow()
    {
        var desk = new Desk();
        Assert.False(Move(desk, Popup, Editor, 999).Moved); // The handle now belongs to another process.
        desk.Owners.Remove(Editor);
        Assert.False(Move(desk, Popup, Editor, 200).Moved);
        Assert.False(Move(desk, Popup, Popup, Ours).Moved);
        Assert.Empty(desk.Activated);
    }

    [Fact]
    public void NeverMovesFocusBetweenTwoOtherApps()
    {
        var desk = new Desk { Foreground = Editor };
        Assert.Equal(FailureCodes.UnsupportedApplication, Move(desk, Editor, Other, 300).Reason);
        desk.Owners[Other] = Ours;
        desk.Foreground = Popup;
        Assert.Equal(FailureCodes.UnsupportedApplication, Move(desk, Popup, Other, Ours).Reason);
        Assert.Empty(desk.Activated);
    }

    [Theory]
    [InlineData(FailureCodes.AppDisabled)]
    [InlineData(FailureCodes.BlockedPasswordManager)]
    [InlineData(FailureCodes.ElevatedTarget)]
    public void ExcludedAppsStayExcluded(string reason)
    {
        var desk = new Desk { BlockedReason = reason };
        Assert.Equal(reason, Move(desk, Popup, Editor, 200).Reason);
        Assert.Empty(desk.Activated);
    }

    [Fact]
    public void ReportsWhenWindowsRefusesOrFocusBouncesAway()
    {
        var refused = new Desk { Refuse = true };
        Assert.Equal(FailureCodes.FocusChanged, Move(refused, Popup, Editor, 200).Reason);
        Assert.Single(refused.Activated); // One attempt, never a loop.

        var bounced = new Desk { OnWait = d => d.Foreground = Other };
        Assert.False(Move(bounced, Popup, Editor, 200).Moved);
    }

    [Theory]
    [InlineData("""{"from":"0x10","to":"0x20","toPid":5}""", true)]
    [InlineData("""{"from":"0x10","to":"0x20"}""", false)]
    [InlineData("""{"from":"0x0","to":"0x20","toPid":5}""", false)]
    [InlineData("""{"from":"16","to":"0x20","toPid":5}""", false)]
    [InlineData("""{"from":"0x10","to":"0x20","toPid":0}""", false)]
    [InlineData("""{"from":"0x10","to":"0x20","toPid":5,"force":true}""", false)]
    public void ReadsStrictParameters(string json, bool valid)
    {
        var element = JsonDocument.Parse(json).RootElement;
        if (valid) Assert.Equal(new WindowFocusParams(Popup, Editor, 5), ParamsReader.ReadWindowFocus(element));
        else Assert.Throws<JsonRpcException>(() => ParamsReader.ReadWindowFocus(element));
    }
}
