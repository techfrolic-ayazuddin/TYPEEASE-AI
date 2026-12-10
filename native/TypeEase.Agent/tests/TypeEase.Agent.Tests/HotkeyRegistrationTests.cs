using TypeEase.Agent.Hooks;
using TypeEase.Agent.Ipc;

namespace TypeEase.Agent.Tests;

public sealed class HotkeyRegistrationTests
{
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
