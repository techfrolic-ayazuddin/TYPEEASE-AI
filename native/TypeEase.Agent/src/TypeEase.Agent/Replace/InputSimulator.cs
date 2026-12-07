using System.Diagnostics;
using TypeEase.Agent.Input;

namespace TypeEase.Agent.Replace;

/// <summary>
/// Thin facade over <see cref="KeyboardInput"/> for the Apply replacement engine: paste and the bounded
/// Unicode-typing fallback. Keeps all SendInput plumbing in one place (no second input path). Every method
/// first waits for Ctrl/Alt/Shift/Win to be released so a held hotkey modifier cannot corrupt the input.
/// </summary>
internal static class InputSimulator
{
    private static readonly TimeSpan ModifierWait = TimeSpan.FromMilliseconds(1200);

    /// <summary>Longest text the Unicode typing fallback will attempt (product rule).</summary>
    public const int MaxTypingLength = 500;

    public static bool ReleaseModifiers() => KeyboardInput.WaitForModifiersReleased(ModifierWait);

    public static bool Paste()
    {
        return KeyboardInput.SendPaste();
    }

    public static bool SafeToType(string text) => text.Length <= MaxTypingLength && !text.Any(char.IsControl);

    public static bool Type(string text)
    {
        return SafeToType(text) && KeyboardInput.TypeUnicode(text);
    }

    /// <summary>Spin-wait so Apply stays on the capture thread (no async) while the target consumes the paste.</summary>
    public static void Wait(TimeSpan delay)
    {
        var sw = Stopwatch.StartNew();
        while (sw.Elapsed < delay)
        {
            Thread.Sleep(10);
        }
    }
}
