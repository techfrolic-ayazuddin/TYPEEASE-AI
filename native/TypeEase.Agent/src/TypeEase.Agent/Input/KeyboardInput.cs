using System.Diagnostics;
using Windows.Win32;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Input;

/// <summary>Synthesised keyboard input for the clipboard fallback (SendInput, no hooks).</summary>
internal static class KeyboardInput
{
    private static readonly VIRTUAL_KEY[] Modifiers =
    [
        VIRTUAL_KEY.VK_CONTROL, VIRTUAL_KEY.VK_MENU, VIRTUAL_KEY.VK_SHIFT, VIRTUAL_KEY.VK_LWIN, VIRTUAL_KEY.VK_RWIN,
    ];

    /// <summary>Wait until Ctrl/Alt/Shift/Win are physically released (the hotkey's modifiers).</summary>
    public static bool WaitForModifiersReleased(TimeSpan timeout)
    {
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed < timeout)
        {
            if (!Modifiers.Any(IsDown))
            {
                return true;
            }

            Thread.Sleep(15);
        }

        return false;
    }

    private static bool IsDown(VIRTUAL_KEY key) => (PInvoke.GetAsyncKeyState((int)key) & 0x8000) != 0;

    public static bool IsAltDown() => IsDown(VIRTUAL_KEY.VK_MENU);

    public static bool IsAnyDown(IEnumerable<VIRTUAL_KEY> keys) => keys.Any(IsDown);

    /// <summary>A mouse event without movement, button or wheel. Used only to satisfy the Windows foreground rule.</summary>
    public static unsafe bool SendEmptyMouseEvent()
    {
        var input = new INPUT { type = INPUT_TYPE.INPUT_MOUSE };
        return PInvoke.SendInput(1, &input, sizeof(INPUT)) == 1;
    }

    /// <summary>Press and release one key code that Windows leaves unassigned. It produces no character.</summary>
    public static unsafe bool SendUnassignedKey()
    {
        const VIRTUAL_KEY unassigned = (VIRTUAL_KEY)0xE8;
        Span<INPUT> inputs = [Key(unassigned, up: false), Key(unassigned, up: true)];
        fixed (INPUT* ptr = inputs)
        {
            return PInvoke.SendInput((uint)inputs.Length, ptr, sizeof(INPUT)) == inputs.Length;
        }
    }

    /// <summary>Send Ctrl+C to the foreground window. Returns false if input was blocked (e.g. UIPI).</summary>
    public static unsafe bool SendCopy()
    {
        Span<INPUT> inputs =
        [
            Key(VIRTUAL_KEY.VK_CONTROL, up: false),
            Key(VIRTUAL_KEY.VK_C, up: false),
            Key(VIRTUAL_KEY.VK_C, up: true),
            Key(VIRTUAL_KEY.VK_CONTROL, up: true),
        ];

        fixed (INPUT* ptr = inputs)
        {
            return PInvoke.SendInput((uint)inputs.Length, ptr, sizeof(INPUT)) == inputs.Length;
        }
    }

    /// <summary>Send Ctrl+V to the foreground window. Returns false if input was blocked.</summary>
    public static unsafe bool SendPaste(nuint tag = 0)
    {
        Span<INPUT> inputs =
        [
            Key(VIRTUAL_KEY.VK_CONTROL, up: false),
            Key(VIRTUAL_KEY.VK_V, up: false),
            Key(VIRTUAL_KEY.VK_V, up: true),
            Key(VIRTUAL_KEY.VK_CONTROL, up: true),
        ];

        foreach (ref var input in inputs) input.Anonymous.ki.dwExtraInfo = tag;
        fixed (INPUT* ptr = inputs)
        {
            return PInvoke.SendInput((uint)inputs.Length, ptr, sizeof(INPUT)) == inputs.Length;
        }
    }

    /// <summary>UTF-16 units per guarded step. Windows delivers a long batch over seconds, and each remaining
    /// key goes to whichever window has focus at that moment.</summary>
    internal const int GuardedUnits = 16;

    /// <summary>
    /// Type text as Unicode input (KEYEVENTF_UNICODE), one UTF-16 code unit per key event so surrogate
    /// pairs (emoji, rare scripts) are sent correctly. Control characters are refused before any input. Returns
    /// false if input was blocked. With <paramref name="ready"/>, the target is checked before every short step
    /// and typing stops at the first failed check.
    /// </summary>
    public static bool TypeUnicode(string text, nuint tag = 0, Func<bool>? ready = null) =>
        TypeSteps(text, ready, step => SendUnicode(step, tag));

    internal static bool TypeSteps(string text, Func<bool>? ready, Func<string, bool> send)
    {
        if (text.Any(char.IsControl)) return false;
        if (ready is null) return send(text);
        for (var start = 0; start < text.Length;)
        {
            var end = Math.Min(text.Length, start + GuardedUnits);
            if (end < text.Length && char.IsHighSurrogate(text[end - 1])) end--;
            if (!ready() || !send(text[start..end])) return false;
            start = end;
        }
        return true;
    }

    private static unsafe bool SendUnicode(string text, nuint tag)
    {
        var array = new INPUT[text.Length * 2];
        for (var i = 0; i < text.Length; i++)
        {
            array[i * 2] = UnicodeKey(text[i], up: false);
            array[i * 2 + 1] = UnicodeKey(text[i], up: true);
        }

        foreach (ref var input in array.AsSpan()) input.Anonymous.ki.dwExtraInfo = tag;
        fixed (INPUT* ptr = array)
        {
            return PInvoke.SendInput((uint)array.Length, ptr, sizeof(INPUT)) == array.Length;
        }
    }

    private static INPUT UnicodeKey(char codeUnit, bool up) => new()
    {
        type = INPUT_TYPE.INPUT_KEYBOARD,
        Anonymous = new INPUT._Anonymous_e__Union
        {
            ki = new KEYBDINPUT
            {
                wVk = 0,
                wScan = codeUnit,
                dwFlags = KEYBD_EVENT_FLAGS.KEYEVENTF_UNICODE | (up ? KEYBD_EVENT_FLAGS.KEYEVENTF_KEYUP : 0),
            },
        },
    };

    private static INPUT Key(VIRTUAL_KEY key, bool up) => new()
    {
        type = INPUT_TYPE.INPUT_KEYBOARD,
        Anonymous = new INPUT._Anonymous_e__Union
        {
            ki = new KEYBDINPUT
            {
                wVk = key,
                dwFlags = up ? KEYBD_EVENT_FLAGS.KEYEVENTF_KEYUP : 0,
            },
        },
    };
}
