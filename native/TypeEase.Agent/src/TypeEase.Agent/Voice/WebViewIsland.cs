// WinUI 3 apps such as WhatsApp Desktop show WebView2 in a composition island. Windows then reports the
// island's outer pane as the focused element, and the text field belongs to the app's own WebView2 process
// while the native focus window belongs to the app. This finds the real field only inside that exact chain.
using System.Runtime.InteropServices;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Conditions;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using TypeEase.Agent.Apps;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace TypeEase.Agent.Voice;

internal static class WebViewIsland
{
    internal const string Host = "WinUIDesktopWin32WindowClass", Bridge = "Microsoft.UI.Content.DesktopChildSiteBridge",
        Input = "Chrome_WidgetWin_0", Runtime = "msedgewebview2.exe", Renderer = "Chrome_RenderWidgetHostHWND";

    // Every link must hold: WinUI window, its island, the island's input window, one owning process.
    internal static bool Chain(string host, string bridge, string input, bool insideHost, uint hostPid,
        uint bridgePid, uint inputPid) => host == Host && bridge == Bridge && input == Input && insideHost &&
        hostPid != 0 && bridgePid == hostPid && inputPid == hostPid;

    // The field's process must be the WebView2 runtime that this app started itself.
    internal static bool OwnRuntime(string? process, uint parentPid, uint hostPid) => hostPid != 0 &&
        parentPid == hostPid && string.Equals(process, Runtime, StringComparison.OrdinalIgnoreCase);

    internal static bool IsInput(AppIdentity app, nint focus)
    {
        if (focus == 0 || focus == app.Hwnd) return false;
        var bridge = GetParent(focus);
        return bridge != 0 && Chain(WordVoiceEditor.WindowClass(app.Hwnd), WordVoiceEditor.WindowClass(bridge),
            WordVoiceEditor.WindowClass(focus),
            PInvoke.GetAncestor((HWND)focus, GET_ANCESTOR_FLAGS.GA_ROOT) == (HWND)app.Hwnd, app.ProcessId,
            AppIdentity.GetWindowProcessId((HWND)bridge), AppIdentity.GetWindowProcessId((HWND)focus));
    }

    internal static bool Owns(uint editorPid, AppIdentity app, nint window) => editorPid != 0 && editorPid != app.ProcessId &&
        IsInput(app, window) && OwnRuntime(AppIdentity.ProcessNameOf(editorPid), ParentPid(editorPid), app.ProcessId);

    /// <summary>The window belongs to the editor's process, or to the app whose island shows that editor.</summary>
    internal static bool Hosts(uint editorPid, AppIdentity app, nint window) =>
        HostedContent.IsHostedIn(editorPid, app, window) || Owns(editorPid, app, window);

    /// <summary>The nearest window above a field in UI Automation. In an island that is the runtime's own renderer
    /// window, which Win32 does not nest in the app. Focused() found the field below the app's focus window.</summary>
    internal static bool Anchors(uint editorPid, AppIdentity app, nint anchor) =>
        HostedContent.IsHostedIn(editorPid, app, anchor) ||
        anchor != 0 && AppIdentity.GetWindowProcessId((HWND)anchor) == editorPid &&
            WordVoiceEditor.WindowClass(anchor) == Renderer && Owns(editorPid, app, VoiceTarget.Focus(app));

    /// <summary>Windows' focused element, or the focused field inside this app's island. Reads no text or names.
    /// A field already found is reused while it still reports keyboard focus.</summary>
    internal static AutomationElement? Focused(UIA3Automation automation, AppIdentity app, AutomationElement? known = null)
    {
        var reported = automation.FocusedElement();
        if (reported is null || reported.Properties.ControlType.ValueOrDefault != ControlType.Pane ||
            reported.Properties.ClassName.ValueOrDefault != Bridge) return reported;
        var focus = VoiceTarget.Focus(app);
        if (!IsInput(app, focus) || reported.Properties.NativeWindowHandle.ValueOrDefault != GetParent(focus)) return reported;
        try
        {
            if (known is not null && known.Properties.HasKeyboardFocus.Value &&
                Owns((uint)known.Properties.ProcessId.Value, app, focus)) return known;
        }
        catch { /* The earlier field is gone. Look again. */ }
        var properties = automation.PropertyLibrary.Element;
        var field = automation.FromHandle(focus)?.FindFirst(TreeScope.Descendants, new AndCondition(
            new PropertyCondition(properties.HasKeyboardFocus, true), new PropertyCondition(properties.FrameworkId, "Chrome")));
        return field is not null && Owns((uint)field.Properties.ProcessId.Value, app, focus) &&
            VoiceTarget.Focus(app) == focus ? field : reported;
    }

    private static uint ParentPid(uint pid)
    {
        var process = OpenProcess(0x1000, false, pid); // PROCESS_QUERY_LIMITED_INFORMATION
        if (process == 0) return 0;
        try
        {
            var data = new nint[6]; // PROCESS_BASIC_INFORMATION; the last field is the parent's process id.
            return NtQueryInformationProcess(process, 0, data, data.Length * nint.Size, out _) == 0 ? (uint)data[5] : 0;
        }
        finally { CloseHandle(process); }
    }

    [DllImport("user32.dll", ExactSpelling = true)] private static extern nint GetParent(nint window);
    [DllImport("kernel32.dll")] private static extern nint OpenProcess(uint access, bool inherit, uint pid);
    [DllImport("kernel32.dll")] private static extern bool CloseHandle(nint handle);
    [DllImport("ntdll.dll")] private static extern int NtQueryInformationProcess(nint process, int kind, nint[] data, int size, out int needed);
}
