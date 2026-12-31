using System.Runtime.InteropServices;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent.Voice;

/// <summary>Monotonic session flags only; never retains a key history or text.</summary>
internal sealed class VoiceKeyState(int[] keys, bool handsFree = false)
{
    // Serialize the one-way handoff with release/veto observation. No OS calls under this gate.
    private readonly object _transition = new();
    private int[]? _stopKeys;
    internal bool TryLatch(int[] stopKeys)
    {
        lock (_transition)
        {
            if (handsFree || Released || Invalidated || _missing != null || _stopKeys != null) return false;
            _stopKeys = stopKeys;
            return true;
        }
    }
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
        if (handsFree || _stopKeys != null) return null;
        if (Release is { } release) return release;
        foreach (var key in keys)
            if (!down(key)) return Release ?? (key == keys[^1] ? "primary-state-unconfirmed" : "modifier-state-unconfirmed");
        return Veto ?? Release;
    }

    private string? _missing;
    // Tick is serialized by VoiceHold. Give the key hook one polling interval
    // to corroborate a missing sample. Never infer release from polling.
    internal string? PollRelease(Func<int, bool> down)
    {
        var sample = Check(down);
        lock (_transition)
        {
            // A toggle survives its activating key-up. Extra keys and injected input still veto.
            if (Invalidated || handsFree || _stopKeys != null) return Veto;
            if (Released) return Release;
            if (_missing != null) return _missing;
            if (sample is "primary-state-unconfirmed" or "modifier-state-unconfirmed")
            {
                _missing = sample;
                return null;
            }
            return sample;
        }
    }

    // Hands-free keeps this hook through delivery. Recognize only the helper's own
    // one-shot batch, never unrelated injected input or a physical gesture.
    private nuint _deliveryTag;
    internal nuint BeginDelivery()
    {
        lock (_transition)
        {
            if (Invalidated || _deliveryTag != 0) return 0;
            var bytes = System.Security.Cryptography.RandomNumberGenerator.GetBytes(IntPtr.Size);
            _deliveryTag = MemoryMarshal.Read<nuint>(bytes) | 1;
            return _deliveryTag;
        }
    }

    internal void Observe(nuint message, int key, int flags, nuint extraInfo = 0)
    {
        if (message is not (0x100 or 0x104 or 0x101 or 0x105)) return;
        lock (_transition)
        {
            if ((flags & 0x10) != 0 && _deliveryTag != 0 && extraInfo == _deliveryTag &&
                key is 0xE7 or 0x11 or 0xA2 or 0x56) return; // VK_PACKET, Ctrl, V
            ObserveKey(message, key, flags);
        }
    }

    private void ObserveKey(nuint message, int key, int flags)
    {
        var related = VoiceKeyWatch.Related(key, keys) ||
            (_stopKeys != null && VoiceKeyWatch.Related(key, _stopKeys));
        if ((flags & 0x10) != 0)
            Interlocked.CompareExchange(ref _veto, "injected-input", null);
        else if (message is 0x100 or 0x104 && !related)
            Interlocked.CompareExchange(ref _veto, (handsFree || _stopKeys != null) && key == 0x1B ? "hands-free-discard" : "extra-key-down", null);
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
                // KBDLLHOOKSTRUCT.dwExtraInfo follows four DWORDs.
                state.Observe(message, key, flags, (nuint)Marshal.ReadIntPtr(data, 16));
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
