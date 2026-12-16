using System.Runtime.InteropServices;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent.Voice;

/// <summary>Monotonic session flags only; never retains a key history or text.</summary>
internal sealed class VoiceKeyState(int[] keys, bool handsFree = false)
{
    private string? _release;
    private string? _veto;
    internal string? Release => Volatile.Read(ref _release);
    internal string? Veto => Volatile.Read(ref _veto);
    internal bool Released => Release is not null;
    internal bool Invalidated => Veto is not null;

    // A missing asynchronous sample is not evidence of a physical key-up.
    internal string? Check(Func<int, bool> down)
    {
        if (Veto is { } veto) return veto;
        // Begin checks the full physical chord before installing this latch. Vetoes stay live.
        if (handsFree) return null;
        if (Release is { } release) return release;
        foreach (var key in keys)
            if (!down(key)) return Release ?? (key == keys[^1] ? "primary-state-unconfirmed" : "modifier-state-unconfirmed");
        return Veto ?? Release;
    }

    internal void Observe(nuint message, int key, int flags)
    {
        if (message is not (0x100 or 0x104 or 0x101 or 0x105)) return;
        var related = VoiceKeyWatch.Related(key, keys);
        if ((flags & 0x10) != 0)
            Interlocked.CompareExchange(ref _veto, "injected-input", null);
        else if (message is 0x100 or 0x104 && !related)
            Interlocked.CompareExchange(ref _veto, handsFree && key == 0x1B ? "hands-free-discard" : "extra-key-down", null);
        else if (message is 0x101 or 0x105 && related)
            Interlocked.CompareExchange(ref _release, key == keys[^1] ? "primary-released" : "modifier-released", null);
    }
}

/// <summary>Active-hold-only veto for extra keys. Always passes input through; retains no unrelated key state.</summary>
internal sealed class VoiceKeyWatch : IDisposable
{
    private readonly MessageWindow _window;
    private readonly Callback _callback;
    private nint _hook;
    private int _disposed;
    private delegate nint Callback(int code, nuint message, nint data);
    internal static bool Related(int key, int[] keys) => keys.Contains(key) ||
        (keys.Contains(0x10) && key is 0xA0 or 0xA1) ||
        (keys.Contains(0x11) && key is 0xA2 or 0xA3) || (keys.Contains(0x12) && key is 0xA4 or 0xA5);
    internal VoiceKeyWatch(MessageWindow window, VoiceKeyState state)
    {
        _window = window;
        _callback = (code, message, data) =>
        {
            if (code >= 0 && Volatile.Read(ref _disposed) == 0 && message is 0x100 or 0x104 or 0x101 or 0x105)
            {
                var key = Marshal.ReadInt32(data);
                // Injected input is not an intentional dictation hold. No key value escapes this callback.
                var flags = Marshal.ReadInt32(data, 8);
                state.Observe(message, key, flags);
            }
            return CallNextHookEx(0, code, message, data);
        };
        try
        {
            var hook = window.Invoke(() => Volatile.Read(ref _disposed) != 0 ? 0 :
                (_hook = SetWindowsHookEx(13, _callback, 0, 0)), TimeSpan.FromMilliseconds(500));
            if (hook == 0) throw new InvalidOperationException("Shortcut veto unavailable");
        }
        catch { Dispose(); throw; }
    }
    public void Dispose()
    {
        if (Interlocked.Exchange(ref _disposed, 1) != 0) return;
        _window.Post(() =>
        {
            var hook = Interlocked.Exchange(ref _hook, 0);
            if (hook != 0) UnhookWindowsHookEx(hook);
            GC.KeepAlive(_callback);
        });
    }
    [DllImport("user32.dll", EntryPoint = "SetWindowsHookExW")] private static extern nint SetWindowsHookEx(int id, Callback callback, nint module, uint thread);
    [DllImport("user32.dll")] private static extern bool UnhookWindowsHookEx(nint hook);
    [DllImport("user32.dll")] private static extern nint CallNextHookEx(nint hook, int code, nuint message, nint data);
}
