using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Input;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Selection;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Windowing;

/// <summary>The Windows calls behind <see cref="FocusMover"/>, so its rules can be tested without real windows.</summary>
internal interface IFocusWindows
{
    nint Foreground { get; }

    /// <summary>Owning process of a visible window, or 0 when the window is gone or hidden.</summary>
    uint VisibleOwner(nint window);

    /// <summary>Null when TypeEase may work in this window's app; otherwise a stable failure code.</summary>
    string? Blocked(nint window);

    /// <summary>True while a key from <see cref="FocusMover.StartKeys"/> is held.</summary>
    bool StartKeyDown { get; }

    void Activate(nint window);

    TimeSpan Elapsed { get; }

    void Wait(TimeSpan delay);
}

/// <summary>
/// Keyboard use of the writing popup: moves keyboard focus between the popup and the editor that owns the captured
/// selection, and nowhere else. It never sends a key and never picks a window itself. Both windows are named by the
/// caller, one of them must belong to TypeEase AI, and the move is refused when anything differs from that.
/// </summary>
internal sealed class FocusMover(int parentProcessId, IFocusWindows windows)
{
    /// <summary>Time for the user to let go of the key that started the move.</summary>
    internal static readonly TimeSpan ReleaseBudget = TimeSpan.FromMilliseconds(1200);
    internal static readonly TimeSpan ActivateBudget = TimeSpan.FromMilliseconds(500);
    /// <summary>The app puts the caret back in its own field after it becomes active.</summary>
    internal static readonly TimeSpan Settle = TimeSpan.FromMilliseconds(60);
    private static readonly TimeSpan Poll = TimeSpan.FromMilliseconds(15);

    /// <summary>
    /// The keys that can start a move, or that act on the other window when they repeat there: the capture shortcut,
    /// the keys that press a button or close the popup, and the keys that move the caret. Other keys are left out on
    /// purpose. Windows can report a letter as held long after it was released, and one such key would block every move.
    /// </summary>
    internal static IEnumerable<VIRTUAL_KEY> StartKeys(VIRTUAL_KEY? shortcut)
    {
        VIRTUAL_KEY[] keys =
        [
            VIRTUAL_KEY.VK_CONTROL, VIRTUAL_KEY.VK_MENU, VIRTUAL_KEY.VK_SHIFT, VIRTUAL_KEY.VK_LWIN, VIRTUAL_KEY.VK_RWIN,
            VIRTUAL_KEY.VK_RETURN, VIRTUAL_KEY.VK_SPACE, VIRTUAL_KEY.VK_ESCAPE, VIRTUAL_KEY.VK_TAB,
            VIRTUAL_KEY.VK_BACK, VIRTUAL_KEY.VK_DELETE,
            VIRTUAL_KEY.VK_LEFT, VIRTUAL_KEY.VK_RIGHT, VIRTUAL_KEY.VK_UP, VIRTUAL_KEY.VK_DOWN,
            VIRTUAL_KEY.VK_HOME, VIRTUAL_KEY.VK_END, VIRTUAL_KEY.VK_PRIOR, VIRTUAL_KEY.VK_NEXT,
        ];
        return shortcut is { } key ? keys.Append(key) : keys;
    }

    public WindowFocusResult Move(WindowFocusParams request)
    {
        if (Refusal(request) is { } refused) return new WindowFocusResult(false, refused);

        // A key that is still down would repeat in the other window: a held Enter could send a chat message.
        var deadline = windows.Elapsed + ReleaseBudget;
        while (windows.StartKeyDown)
        {
            if (windows.Elapsed >= deadline) return new WindowFocusResult(false, FailureCodes.ModifiersHeld);
            windows.Wait(Poll);
        }

        // The user can switch windows, or an app can close, while the keys are being released.
        if (Refusal(request) is { } changed) return new WindowFocusResult(false, changed);

        windows.Activate(request.To);
        deadline = windows.Elapsed + ActivateBudget;
        while (windows.Foreground != request.To)
        {
            if (windows.Elapsed >= deadline) return new WindowFocusResult(false, FailureCodes.FocusChanged);
            windows.Wait(Poll);
        }

        windows.Wait(Settle);
        return windows.Foreground == request.To
            ? new WindowFocusResult(true, null)
            : new WindowFocusResult(false, FailureCodes.FocusChanged);
    }

    private string? Refusal(WindowFocusParams request)
    {
        if (request.From == request.To || windows.Foreground != request.From) return FailureCodes.FocusChanged;
        var from = windows.VisibleOwner(request.From);
        var to = windows.VisibleOwner(request.To);
        if (from == 0 || to == 0 || to != request.ToPid) return FailureCodes.FocusChanged;

        // Exactly one side is TypeEase AI. Focus can never be moved between two other apps.
        var fromOurs = from == parentProcessId;
        if (fromOurs == (to == parentProcessId)) return FailureCodes.UnsupportedApplication;
        return windows.Blocked(fromOurs ? request.To : request.From);
    }
}

internal sealed class FocusWindows(Func<AppRuleSet> rules, Func<VIRTUAL_KEY?> shortcut) : IFocusWindows
{
    private static readonly bool SelfElevated = AppIdentity.IsCurrentProcessElevated();
    private readonly Stopwatch _clock = Stopwatch.StartNew();

    public nint Foreground => PInvoke.GetForegroundWindow();

    public uint VisibleOwner(nint window)
    {
        var hwnd = (HWND)window;
        return PInvoke.IsWindow(hwnd) && PInvoke.IsWindowVisible(hwnd) ? AppIdentity.GetWindowProcessId(hwnd) : 0;
    }

    public string? Blocked(nint window)
    {
        if (AppIdentity.FromWindow((HWND)window) is not { } app) return FailureCodes.NoForegroundWindow;
        var decision = rules().Resolve(app.ProcessName);
        if (decision.BlockedReason is { } blocked) return blocked;
        if (decision.Mode == AppMode.Disabled) return FailureCodes.AppDisabled;
        return !SelfElevated && (app.IsElevated == true || (app.IsElevated is null && app.ExecutablePath is null))
            ? FailureCodes.ElevatedTarget
            : null;
    }

    public bool StartKeyDown => KeyboardInput.IsAnyDown(FocusMover.StartKeys(shortcut()));

    public void Activate(nint window)
    {
        var hwnd = (HWND)window;
        if (PInvoke.SetForegroundWindow(hwnd) && PInvoke.GetForegroundWindow() == hwnd) return;
        // Windows only lets the process with the latest input activate a window. An empty mouse event (no movement,
        // no button) gives the helper that right. No key is ever sent here.
        KeyboardInput.SendEmptyMouseEvent();
        PInvoke.SetForegroundWindow(hwnd);
    }

    public TimeSpan Elapsed => _clock.Elapsed;

    public void Wait(TimeSpan delay) => Thread.Sleep(delay);
}
