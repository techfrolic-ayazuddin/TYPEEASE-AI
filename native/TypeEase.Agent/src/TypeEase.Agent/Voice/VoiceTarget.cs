using System.Runtime.InteropServices;
using System.Text;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Clipboard;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal enum VoiceEditKind { Edit, NotepadRichEdit }
internal sealed record NativeVoiceProbe(string Adapter, string Reason);

/// <summary>Bounded native caret snapshots for Edit and modern Notepad. No guessed UIA offsets.</summary>
internal sealed record VoiceTarget(AppIdentity App, string RuntimeId, nint Control, string Text, int Start, int End,
    VoiceEditKind Kind = VoiceEditKind.Edit)
{
    internal static VoiceEditKind? KindFor(string process, string windowClass) => windowClass switch
    {
        "Edit" => VoiceEditKind.Edit,
        "RichEditD2DPT" when process.Equals("notepad.exe", StringComparison.OrdinalIgnoreCase) => VoiceEditKind.NotepadRichEdit,
        _ => null
    };

    // Diagnostic capability only. Never read text/selection or authorize an insertion here.
    internal static NativeVoiceProbe ProbeAdapter(AppIdentity app)
    {
        var control = Focus(app);
        if (control == 0) return new("none", "native-focus-unverified");
        if (AppIdentity.GetWindowProcessId((HWND)control) != app.ProcessId)
            return new("none", "native-focus-process-mismatch");
        var name = new StringBuilder(80);
        if (GetClassName(control, name, name.Capacity) == 0) return new("none", "native-class-unavailable");
        var kind = KindFor(app.ProcessName, name.ToString());
        if (kind is null) return new("none", "unsupported-native-control");
        if ((GetWindowLong(control, -16) & (0x20 | 0x800)) != 0 || !IsWindowEnabled(control))
            return new("none", "native-control-protected-or-disabled");
        return new(kind == VoiceEditKind.Edit ? "native-edit" : "notepad-rich-edit", "candidate-requires-full-insertion-validation");
    }

    // WM_GETTEXT expands paragraph marks to CRLF, while RichEdit selection positions count one CR.
    // Keep both snapshots and inserted text in the control's UTF-16 coordinate space.
    internal static string ControlText(string text, VoiceEditKind kind) => kind == VoiceEditKind.NotepadRichEdit
        ? text.Replace("\r\n", "\r").Replace('\n', '\r') : ClipboardVault.NormalizeNewlines(text);

    internal static bool Safe(UiaReadResult read) => read.IsPassword == false && read.IsEditable == true &&
        read.IsEnabled == true && read.IsKeyboardFocusable == true && read.RuntimeId is { Length: > 0 } &&
        read.Status is UiaStatus.Success or UiaStatus.EmptySelection or UiaStatus.NoTextPattern;

    internal static VoiceTarget? Capture(AppIdentity app, UiaReadResult read)
    {
        if (!Safe(read)) return null;
        var control = Focus(app);
        var name = new StringBuilder(80);
        if (control == 0 || control != read.NativeFocus || !VoiceFocus.SameForeground(app, control) ||
            GetClassName(control, name, name.Capacity) == 0) return null;
        var kind = KindFor(app.ProcessName, name.ToString());
        if (kind is null) return null;
        // ES_PASSWORD, ES_READONLY: never inspect the text of such controls.
        if ((GetWindowLong(control, -16) & (0x20 | 0x800)) != 0 || !IsWindowEnabled(control)) return null;
        if (AppIdentity.GetWindowProcessId((HWND)control) != app.ProcessId) return null;
        if (!Message(control, 0x000E, 0, 0, out var length) || length > 16000) return null;
        var buffer = Marshal.AllocHGlobal(((int)length + 1) * 2);
        try
        {
            if (!Message(control, 0x000D, length + 1, buffer, out var count) || count != length) return null;
            var text = Marshal.PtrToStringUni(buffer, (int)count) ?? "";
            if (kind == VoiceEditKind.NotepadRichEdit) text = ControlText(text, kind.Value);
            if (!Message(control, 0x00B0, 0, 0, out var selection)) return null;
            var start = (int)(selection & 0xffff);
            var end = (int)((selection >> 16) & 0xffff);
            if (start > end || end > text.Length) return null;
            return new(app, read.RuntimeId!, control, text, start, end, kind.Value);
        }
        finally { Marshal.FreeHGlobal(buffer); }
    }

    internal bool Matches(VoiceTarget? other) => other is not null && App.Hwnd == other.App.Hwnd &&
        App.ProcessId == other.App.ProcessId && RuntimeId == other.RuntimeId && Control == other.Control &&
        Kind == other.Kind && Text == other.Text && Start == other.Start && End == other.End;

    internal bool Applied(VoiceTarget? after, string inserted)
    {
        var normalized = ControlText(inserted, Kind);
        return after is not null && App.Hwnd == after.App.Hwnd && App.ProcessId == after.App.ProcessId &&
            RuntimeId == after.RuntimeId && Control == after.Control && Kind == after.Kind &&
            after.Text == Text[..Start] + normalized + Text[End..] &&
            after.Start == Start + normalized.Length && after.End == after.Start;
    }

    internal static nint Focus(AppIdentity app)
    {
        var thread = GetWindowThreadProcessId(app.Hwnd, out _);
        var info = new GuiInfo { Size = (uint)Marshal.SizeOf<GuiInfo>() };
        return GetGUIThreadInfo(thread, ref info) && info.Active == app.Hwnd ? info.Focus : 0;
    }

    // A synchronous, bounded normal paste to the verified Edit HWND cannot be redirected into a new foreground app.
    // WM_PASTE preserves this control's native undo. No SetValue, Enter or keyboard synthesis.
    internal static bool Paste(nint control) => Message(control, 0x0302, 0, 0, out _);
    private static bool Message(nint h, uint m, nuint w, nint l, out nuint result) =>
        SendMessageTimeout(h, m, w, l, 0x0002 | 0x0020, 200, out result) != 0;
    [StructLayout(LayoutKind.Sequential)] private struct GuiInfo
    { public uint Size, Flags; public nint Active, Focus, Capture, Menu, MoveSize, Caret; public int Left, Top, Right, Bottom; }
    [DllImport("user32.dll")] private static extern bool GetGUIThreadInfo(uint thread, ref GuiInfo info);
    [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(nint h, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(nint h, StringBuilder s, int count);
    [DllImport("user32.dll", EntryPoint = "GetWindowLongW")] private static extern int GetWindowLong(nint h, int index);
    [DllImport("user32.dll")] private static extern bool IsWindowEnabled(nint h);
    [DllImport("user32.dll", EntryPoint = "SendMessageTimeoutW")] private static extern nint SendMessageTimeout(nint h, uint m, nuint w, nint l, uint flags, uint timeout, out nuint result);
}
