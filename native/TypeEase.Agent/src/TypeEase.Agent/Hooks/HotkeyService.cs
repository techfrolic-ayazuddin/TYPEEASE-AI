using System.Runtime.InteropServices;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Windowing;
using Windows.Win32;
using Windows.Win32.UI.Input.KeyboardAndMouse;

namespace TypeEase.Agent.Hooks;

/// <summary>
/// Global hotkey via RegisterHotKey (no keyboard hook). Registration runs on the message-window thread,
/// which receives WM_HOTKEY. Failures (e.g. the combination is owned by another app) are reported, never hidden.
/// </summary>
internal sealed class HotkeyService : IDisposable
{
    private const int HotkeyId = 0x7E01;
    private const int ErrorHotkeyAlreadyRegistered = 1409;

    private readonly MessageWindow _window;
    private bool _registered;

    public HotkeyStatus Status { get; private set; } = new(false, "Ctrl+Alt+Space", false, null, null);

    public event Action? Pressed;

    public HotkeyService(MessageWindow window)
    {
        _window = window;
        _window.HotkeyPressed += id =>
        {
            if (id == HotkeyId)
            {
                Pressed?.Invoke();
            }
        };
    }

    /// <summary>Apply a configuration. Thread-safe; marshals to the window thread.</summary>
    public HotkeyStatus Apply(HotkeyConfig config) =>
        _window.Invoke(() => ApplyOnWindowThread(config), TimeSpan.FromSeconds(2));

    private HotkeyStatus ApplyOnWindowThread(HotkeyConfig config)
    {
        if (!config.Enabled)
        {
            Unregister();
            return Status = new HotkeyStatus(false, config.Accelerator, false, null, null);
        }

        // Validate before touching the current registration, so a bad value never removes a working hotkey.
        if (!HotkeyParser.TryParse(config.Accelerator, out var definition, out var parseError))
        {
            return new HotkeyStatus(true, config.Accelerator, false, "invalid-accelerator", parseError);
        }

        Unregister();

        var ok = PInvoke.RegisterHotKey(
            _window.Handle, HotkeyId, definition!.Modifiers | HOT_KEY_MODIFIERS.MOD_NOREPEAT, (uint)definition.Key);
        if (!ok)
        {
            var code = Marshal.GetLastPInvokeError();
            return Status = code == ErrorHotkeyAlreadyRegistered
                ? new HotkeyStatus(true, definition.Display, false, "already-registered",
                    $"{definition.Display} is already in use by another application.")
                : new HotkeyStatus(true, definition.Display, false, "register-failed",
                    $"RegisterHotKey failed with Windows error {code}.");
        }

        _registered = true;
        return Status = new HotkeyStatus(true, definition.Display, true, null, null);
    }

    private void Unregister()
    {
        if (_registered)
        {
            PInvoke.UnregisterHotKey(_window.Handle, HotkeyId);
            _registered = false;
        }
    }

    public void Dispose()
    {
        try
        {
            if (_window.IsOwnerThread)
            {
                Unregister();
            }
            else if (_registered)
            {
                _window.Invoke(() =>
                {
                    Unregister();
                    return true;
                }, TimeSpan.FromSeconds(1));
            }
        }
        catch (TimeoutException)
        {
            // Process exit releases the registration anyway.
        }
    }
}
