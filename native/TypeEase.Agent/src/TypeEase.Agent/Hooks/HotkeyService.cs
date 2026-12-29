using System.Runtime.InteropServices;
using TypeEase.Agent.Input;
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
    private readonly MessageWindow _window;
    private readonly HotkeyRegistration _registration;

    public HotkeyStatus Status => _registration.Status;

    /// <summary>The main key of the working shortcut, such as Space in Ctrl+Alt+Space.</summary>
    public VIRTUAL_KEY? ActiveKey => _registration.ActiveKey;

    public event Action? Pressed;

    public HotkeyService(MessageWindow window)
    {
        _window = window;
        _registration = new HotkeyRegistration(
            (id, definition) => PInvoke.RegisterHotKey(window.Handle, id,
                definition.Modifiers | HOT_KEY_MODIFIERS.MOD_NOREPEAT, (uint)definition.Key)
                ? 0 : Marshal.GetLastPInvokeError(),
            id => PInvoke.UnregisterHotKey(window.Handle, id));
        _window.HotkeyPressed += id =>
        {
            if (_registration.ActiveId == id)
            {
                MenuMask.Apply(_registration.ActiveModifiers, KeyboardInput.IsAltDown, KeyboardInput.SendUnassignedKey);
                Pressed?.Invoke();
            }
        };
    }

    /// <summary>Apply a configuration. Thread-safe; marshals to the window thread.</summary>
    public HotkeyStatus Apply(HotkeyConfig config, bool probe = false) =>
        _window.Invoke(() => _registration.Apply(config, probe), TimeSpan.FromSeconds(2));

    public void Dispose()
    {
        try
        {
            if (_window.IsOwnerThread)
            {
                _registration.Release();
            }
            else
            {
                _window.Invoke(() =>
                {
                    _registration.Release();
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

/// <summary>
/// Windows swallows the main key of a registered hotkey. The focused app then sees Alt go down and up alone and moves
/// focus to its menu bar, so the captured editor no longer matches and Apply refuses. One unassigned key while Alt is
/// still held tells the app that Alt belonged to a combination. Sent only for our own Alt shortcut, once per press.
/// Alt used for anything else is untouched, and the unassigned key types nothing.
/// </summary>
internal static class MenuMask
{
    internal static bool Apply(HOT_KEY_MODIFIERS modifiers, Func<bool> altDown, Func<bool> sendUnassignedKey) =>
        modifiers.HasFlag(HOT_KEY_MODIFIERS.MOD_ALT) && altDown() && sendUnassignedKey();
}

/// <summary>Registers a candidate before releasing the active binding. Called on the message-window thread.</summary>
internal sealed class HotkeyRegistration(Func<int, HotkeyDefinition, int> register, Func<int, bool> unregister)
{
    private const int FirstId = 0x7E01;
    private const int SecondId = 0x7E02;
    private const int ProbeId = 0x7E03;
    private const int ErrorHotkeyAlreadyRegistered = 1409;

    public int? ActiveId { get; private set; }
    public HOT_KEY_MODIFIERS ActiveModifiers { get; private set; }
    public VIRTUAL_KEY? ActiveKey { get; private set; }
    public HotkeyStatus Status { get; private set; } = new(false, "Ctrl+Alt+Space", false, null, null);

    public HotkeyStatus Apply(HotkeyConfig config, bool probe)
    {
        if (!config.Enabled && !probe)
        {
            if (!Release()) return Failure(config.Accelerator, "unregister-failed", "Windows could not release the capture shortcut.", probe);
            return Status = new HotkeyStatus(false, config.Accelerator, false, null, null);
        }

        if (!HotkeyParser.TryParse(config.Accelerator, out var definition, out var parseError))
            return Failure(config.Accelerator, "invalid-accelerator", parseError, probe);

        if (ActiveId is not null && definition!.Display == Status.Accelerator)
            return Status;

        var candidateId = probe ? ProbeId : ActiveId == FirstId ? SecondId : FirstId;
        var code = register(candidateId, definition!);
        if (code != 0)
        {
            return code == ErrorHotkeyAlreadyRegistered
                ? Failure(definition!.Display, "already-registered", $"{definition.Display} is already in use by Windows or another application.", probe)
                : Failure(definition!.Display, "register-failed", $"Windows could not register {definition.Display} (error {code}). Choose another shortcut.", probe);
        }

        var accepted = new HotkeyStatus(true, definition!.Display, true, null, null);
        if (probe)
        {
            return unregister(candidateId) ? accepted
                : Failure(definition.Display, "unregister-failed", "Windows could not release the shortcut after checking it.", probe);
        }
        if (!Release())
        {
            unregister(candidateId);
            return Failure(definition.Display, "unregister-failed", "Windows could not release the previous shortcut.", probe);
        }

        ActiveId = candidateId;
        ActiveModifiers = definition.Modifiers;
        ActiveKey = definition.Key;
        return Status = accepted;
    }

    public bool Release()
    {
        if (ActiveId is int id && !unregister(id)) return false;
        ActiveId = null;
        ActiveModifiers = 0;
        ActiveKey = null;
        return true;
    }

    private HotkeyStatus Failure(string accelerator, string code, string? message, bool probe)
    {
        var failure = new HotkeyStatus(true, accelerator, false, code, message);
        if (!probe && ActiveId is null) Status = failure;
        return failure;
    }
}
