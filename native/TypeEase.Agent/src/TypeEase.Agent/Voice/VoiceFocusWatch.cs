using System.Runtime.InteropServices;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent.Voice;

/// <summary>Session-only foreground notifications, independent of the optional mouse-selection hook.</summary>
internal sealed class VoiceFocusWatch : IDisposable
{
    private readonly MessageWindow _window;
    private readonly Callback _callback;
    private nint _hook;
    private int _disposed;
    private delegate void Callback(nint hook, uint eventType, nint hwnd, int obj, int child, uint thread, uint time);
    internal VoiceFocusWatch(MessageWindow window, nint target, Action changed)
    {
        _window = window;
        _callback = (_, _, hwnd, _, _, _, _) => { if (Volatile.Read(ref _disposed) == 0 && hwnd != target) changed(); };
        try
        {
            var hook = window.Invoke(() => Volatile.Read(ref _disposed) != 0 ? 0 :
                (_hook = SetWinEventHook(3, 3, 0, _callback, 0, 0, 0)), TimeSpan.FromMilliseconds(500));
            if (hook == 0) throw new InvalidOperationException("Foreground monitoring unavailable");
        }
        catch { Dispose(); throw; }
    }
    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _window.Post(() =>
        {
            var hook = Interlocked.Exchange(ref _hook, 0);
            if (hook != 0) UnhookWinEvent(hook);
            GC.KeepAlive(_callback);
        });
    }
    [DllImport("user32.dll")] private static extern nint SetWinEventHook(uint first, uint last, nint module, Callback callback, uint process, uint thread, uint flags);
    [DllImport("user32.dll")] private static extern bool UnhookWinEvent(nint hook);
}
