using TypeEase.Agent.Hooks;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Tests;

public class HotkeyParserTests
{
    [Fact]
    public void ParsesDefaultShortcut()
    {
        Assert.True(HotkeyParser.TryParse("Ctrl+Alt+Space", out var definition, out _));
        Assert.Equal(HOT_KEY_MODIFIERS.MOD_CONTROL | HOT_KEY_MODIFIERS.MOD_ALT, definition!.Modifiers);
        Assert.Equal(VIRTUAL_KEY.VK_SPACE, definition.Key);
        Assert.Equal("Ctrl+Alt+Space", definition.Display);
    }

    [Theory]
    [InlineData("control + shift + k", "Ctrl+Shift+K", (int)VIRTUAL_KEY.VK_K)]
    [InlineData("Alt+F9", "Alt+F9", (int)VIRTUAL_KEY.VK_F9)]
    [InlineData("Win+Alt+1", "Alt+Win+1", (int)VIRTUAL_KEY.VK_1)]
    public void NormalisesAccelerators(string input, string display, int key)
    {
        Assert.True(HotkeyParser.TryParse(input, out var definition, out _));
        Assert.Equal(display, definition!.Display);
        Assert.Equal(key, (int)definition.Key);
    }

    [Theory]
    [InlineData("")]
    [InlineData("Space")]
    [InlineData("Shift+A")]
    [InlineData("Ctrl+Alt")]
    [InlineData("Ctrl+A+B")]
    [InlineData("Ctrl+Banana")]
    [InlineData("Ctrl+F25")]
    public void RejectsInvalidAccelerators(string input)
    {
        Assert.False(HotkeyParser.TryParse(input, out var definition, out var error));
        Assert.Null(definition);
        Assert.False(string.IsNullOrEmpty(error));
    }
}
