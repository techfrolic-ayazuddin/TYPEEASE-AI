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
    public static unsafe bool SendPaste()
    {
        Span<INPUT> inputs =
        [
            Key(VIRTUAL_KEY.VK_CONTROL, up: false),
            Key(VIRTUAL_KEY.VK_V, up: false),
            Key(VIRTUAL_KEY.VK_V, up: true),
            Key(VIRTUAL_KEY.VK_CONTROL, up: true),
        ];

        fixed (INPUT* ptr = inputs)
        {
            return PInvoke.SendInput((uint)inputs.Length, ptr, sizeof(INPUT)) == inputs.Length;
        }
    }

    /// <summary>
    /// Type text as Unicode input (KEYEVENTF_UNICODE), one UTF-16 code unit per key event so surrogate
    /// pairs (emoji, rare scripts) are sent correctly. Control characters are refused. Returns false if any batch
    /// was blocked. Used only as a bounded fallback when paste is refused (see TextReplacer).
    /// </summary>
    public static unsafe bool TypeUnicode(string text)
    {
        var inputs = new List<INPUT>(text.Length * 2);
        foreach (var ch in text)
        {
            if (char.IsControl(ch)) return false;
            inputs.Add(UnicodeKey(ch, up: false));
            inputs.Add(UnicodeKey(ch, up: true));
        }

        var array = inputs.ToArray();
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
