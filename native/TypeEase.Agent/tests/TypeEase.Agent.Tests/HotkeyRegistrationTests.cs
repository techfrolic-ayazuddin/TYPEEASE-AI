using TypeEase.Agent.Hooks;
using TypeEase.Agent.Ipc;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Tests;

public sealed class HotkeyRegistrationTests
{
    [Theory]
    [InlineData("Ctrl+Alt+Space", true, 1)] // Alt still held: the app must not read it as a lone Alt.
    [InlineData("Alt+Shift+K", true, 1)]
    [InlineData("Ctrl+Alt+Space", false, 0)] // Alt already released: too late, so send nothing.
    [InlineData("Ctrl+Shift+Space", true, 0)] // Not an Alt shortcut: Alt belongs to someone else.
    [InlineData("Ctrl+Space", false, 0)]
    public void OnlyOurOwnHeldAltShortcutMasksTheMenuBar(string accelerator, bool altDown, int expected)
    {
        var registration = new HotkeyRegistration((_, _) => 0, _ => true);
        Assert.True(registration.Apply(new HotkeyConfig(true, accelerator), false).Registered);
        var sent = 0;
        MenuMask.Apply(registration.ActiveModifiers, () => altDown, () => { sent++; return true; });
        Assert.Equal(expected, sent);
    }

    [Fact]
    public void AReleasedOrRejectedShortcutNeverMasks()
    {
        var registration = new HotkeyRegistration((_, definition) => definition.Display == "Alt+F9" ? 1409 : 0, _ => true);
        Assert.False(registration.Apply(new HotkeyConfig(true, "Alt+F9"), false).Registered);
        Assert.False(MenuMask.Apply(registration.ActiveModifiers, () => true, () => true));
        registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+Space"), false);
        registration.Apply(new HotkeyConfig(true, "Ctrl+Shift+Space"), false);
        Assert.False(MenuMask.Apply(registration.ActiveModifiers, () => true, () => true));
        registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+Space"), false);
        Assert.Equal(VIRTUAL_KEY.VK_SPACE, registration.ActiveKey);
        registration.Release();
        Assert.Null(registration.ActiveKey);
        Assert.False(MenuMask.Apply(registration.ActiveModifiers, () => true, () => true));
    }

    [Fact]
    public void ConflictKeepsThePreviousBindingAndItsStatus()
    {
        var active = new Dictionary<int, string>();
        var registration = new HotkeyRegistration((id, definition) =>
        {
            if (definition.Display == "Ctrl+Alt+Q") return 1409;
            active.Add(id, definition.Display);
            return 0;
        }, active.Remove);

        var previous = registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+Space"), false);
        var previousId = registration.ActiveId;
        var rejected = registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+Q"), false);

        Assert.True(previous.Registered);
        Assert.False(rejected.Registered);
        Assert.Equal("already-registered", rejected.ErrorCode);
        Assert.Equal(previous, registration.Status);
        Assert.Equal(previousId, registration.ActiveId);
        Assert.Equal("Ctrl+Alt+Space", Assert.Single(active).Value);
    }

    [Fact]
    public void SuccessfulSwitchRegistersBeforeReleasingAndReapplyKeepsTheBinding()
    {
        var operations = new List<string>();
        var active = new Dictionary<int, string>();
        var registration = new HotkeyRegistration((id, definition) =>
        {
            operations.Add($"register {definition.Display}");
            active.Add(id, definition.Display);
            return 0;
        }, id =>
        {
            operations.Add($"release {active[id]}");
            return active.Remove(id);
        });

        registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+Space"), false);
        registration.Apply(new HotkeyConfig(true, "Alt+Ctrl+G"), false);
        registration.Apply(new HotkeyConfig(true, "Control+Alt+G"), false);

        Assert.Equal(new[] { "register Ctrl+Alt+Space", "register Ctrl+Alt+G", "release Ctrl+Alt+Space" }, operations);
        Assert.Equal("Ctrl+Alt+G", Assert.Single(active).Value);
    }

    [Fact]
    public void DisabledProbeDoesNotLeaveARegisteredShortcut()
    {
        var active = new HashSet<int>();
        var registration = new HotkeyRegistration((id, _) =>
        {
            active.Add(id);
            return 0;
        }, active.Remove);

        var probe = registration.Apply(new HotkeyConfig(true, "Ctrl+Alt+G"), true);

        Assert.True(probe.Registered);
        Assert.False(registration.Status.Registered);
        Assert.Null(registration.ActiveId);
        Assert.Empty(active);
    }
}
