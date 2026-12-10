using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Hooks;

/// <summary>A parsed, normalised accelerator such as "Ctrl+Alt+Space".</summary>
internal sealed record HotkeyDefinition(HOT_KEY_MODIFIERS Modifiers, VIRTUAL_KEY Key, string Display);

/// <summary>Parses accelerator strings for RegisterHotKey. Pure and unit tested.</summary>
internal static class HotkeyParser
{
    public static bool TryParse(string? accelerator, out HotkeyDefinition? definition, out string? error)
    {
        definition = null;
        error = null;
        if (string.IsNullOrWhiteSpace(accelerator))
        {
            error = "Accelerator is empty";
            return false;
        }

        HOT_KEY_MODIFIERS modifiers = 0;
        VIRTUAL_KEY? key = null;
        string? keyName = null;

        foreach (var raw in accelerator.Split('+'))
        {
            var token = raw.Trim();
            switch (token.ToLowerInvariant())
            {
                case "ctrl" or "control":
                    modifiers |= HOT_KEY_MODIFIERS.MOD_CONTROL;
                    continue;
                case "alt":
                    modifiers |= HOT_KEY_MODIFIERS.MOD_ALT;
                    continue;
                case "shift":
                    modifiers |= HOT_KEY_MODIFIERS.MOD_SHIFT;
                    continue;
                case "win" or "windows" or "super":
                    modifiers |= HOT_KEY_MODIFIERS.MOD_WIN;
                    continue;
            }

            if (key is not null)
            {
                error = "Only one non-modifier key is allowed";
                return false;
            }

            if (!TryParseKey(token, out var vk, out keyName))
            {
                error = $"Unsupported key '{token}'";
                return false;
            }

            key = vk;
        }

        if (key is null)
        {
            error = "Accelerator needs a key";
            return false;
        }

        if ((modifiers & (HOT_KEY_MODIFIERS.MOD_CONTROL | HOT_KEY_MODIFIERS.MOD_ALT | HOT_KEY_MODIFIERS.MOD_WIN)) == 0)
        {
            error = "Accelerator needs Ctrl, Alt or Win";
            return false;
        }

        var parts = new List<string>();
        if (modifiers.HasFlag(HOT_KEY_MODIFIERS.MOD_CONTROL)) parts.Add("Ctrl");
        if (modifiers.HasFlag(HOT_KEY_MODIFIERS.MOD_ALT)) parts.Add("Alt");
        if (modifiers.HasFlag(HOT_KEY_MODIFIERS.MOD_SHIFT)) parts.Add("Shift");
        if (modifiers.HasFlag(HOT_KEY_MODIFIERS.MOD_WIN)) parts.Add("Win");
        parts.Add(keyName!);

        definition = new HotkeyDefinition(modifiers, key.Value, string.Join('+', parts));
        return true;
    }

    private static bool TryParseKey(string token, out VIRTUAL_KEY vk, out string? name)
    {
        vk = 0;
        name = null;
        if (token.Equals("space", StringComparison.OrdinalIgnoreCase))
        {
            vk = VIRTUAL_KEY.VK_SPACE;
            name = "Space";
            return true;
        }

        if (token.Length == 1 && char.IsAsciiLetterOrDigit(token[0]))
        {
            var c = char.ToUpperInvariant(token[0]);
            vk = (VIRTUAL_KEY)c; // VK_A..VK_Z and VK_0..VK_9 equal their ASCII codes.
            name = c.ToString();
            return true;
        }

        if (token.Length > 1 && (token[0] is 'F' or 'f') && int.TryParse(token.AsSpan(1), out var n) && n is >= 1 and <= 24)
        {
            vk = (VIRTUAL_KEY)((int)VIRTUAL_KEY.VK_F1 + n - 1);
            name = $"F{n}";
            return true;
        }

        return false;
    }
}
