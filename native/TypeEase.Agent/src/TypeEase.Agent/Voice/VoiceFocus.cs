// Resolves the currently focused editor without searching children, reading text or changing focus.
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using TypeEase.Agent.Apps;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal static class VoiceFocus
{
    internal static string? OwnershipFailure(uint editorPid, uint hostPid, nint anchor, bool insideHost,
        uint anchorPid, string? processName) =>
        anchor == 0 ? "editor-anchor-missing" :
        !insideHost ? "editor-anchor-outside-host" :
        editorPid == 0 || anchorPid != editorPid ? "editor-anchor-process-mismatch" :
        !HostedContent.Accept(editorPid, hostPid, insideHost, anchorPid, processName)
            ? "editor-process-unverified" : null;

    internal static string? OwnershipFailure(AutomationElement editor, AppIdentity app, nint anchor)
    {
        var pid = (uint)editor.Properties.ProcessId.ValueOrDefault;
        if (pid != app.ProcessId && WebViewIsland.Anchors(pid, app, anchor)) return null;
        var hwnd = (HWND)anchor;
        return OwnershipFailure(pid, app.ProcessId, anchor,
            anchor != 0 && PInvoke.GetAncestor(hwnd, Windows.Win32.UI.WindowsAndMessaging.GET_ANCESTOR_FLAGS.GA_ROOT) == (HWND)app.Hwnd,
            AppIdentity.GetWindowProcessId(hwnd),
            pid == app.ProcessId ? app.ProcessName : AppIdentity.ProcessNameOf(pid));
    }

    // Deep or initializing web editors can publish their owning HWND late. Retry
    // once, with the same focused element. Never substitute an arbitrary HWND.
    internal static bool MayRetryAnchor(string? failure, uint pid, uint owner, uint host) =>
        pid != 0 && host != 0 && (failure == "editor-anchor-missing" ||
            failure == "editor-anchor-process-mismatch" && owner == host);

    internal static AutomationElement? RecheckAnchor(UIA3Automation automation, AppIdentity app,
        AutomationElement editor, nint anchor, string failure, nint focus, Func<bool>? stillHeld)
    {
        if (stillHeld is null) return null;
        try
        {
            var pid = (uint)editor.Properties.ProcessId.Value;
            if (!MayRetryAnchor(failure, pid, AppIdentity.GetWindowProcessId((HWND)anchor), app.ProcessId) ||
                !SameForeground(app, focus) || !stillHeld() || !editor.Properties.HasKeyboardFocus.Value ||
                editor.Properties.IsPassword.Value || !editor.Properties.IsEnabled.Value) return null;
            var id = UiaVoiceEditor.Id(editor);
            var next = automation.FocusedElement();
            return next is not null && (uint)next.Properties.ProcessId.Value == pid &&
                UiaVoiceEditor.Id(next) == id && next.Properties.ControlType.Value == editor.Properties.ControlType.Value &&
                OwnershipFailure(next, app, UiaVoiceEditor.Anchor(automation, next, 64)) is null &&
                SameForeground(app, focus) && stillHeld() ? next : null;
        }
        catch { return null; }
    }

    internal static bool SameForeground(AppIdentity app, nint focus) =>
        focus != 0 && (nint)PInvoke.GetForegroundWindow() == app.Hwnd &&
        AppIdentity.GetWindowProcessId((HWND)app.Hwnd) == app.ProcessId && VoiceTarget.Focus(app) == focus;

    // Some accessibility providers return their native surface on first contact and publish the
    // already-focused windowless editor only after that query. The surface is never an editor.
    internal static AutomationElement? Recover(UIA3Automation automation, AppIdentity app,
        AutomationElement surface, nint focus, Func<bool>? stillHeld)
    {
        if (stillHeld is null) return null;
        try
        {
            if (surface.Properties.ControlType.Value != ControlType.Pane ||
                !surface.Properties.IsEnabled.Value || surface.Properties.IsPassword.Value ||
                surface.Properties.HasKeyboardFocus.Value || surface.Properties.IsKeyboardFocusable.Value ||
                surface.Patterns.Text.IsSupported || surface.Patterns.Value.IsSupported)
                return null;

            var pid = (uint)surface.Properties.ProcessId.Value;
            var surfaceId = UiaVoiceEditor.Id(surface);
            // The placeholder can itself be windowless. Its nearest HWND must be the
            // current native focus; the recovered element must descend from this exact Pane.
            if (UiaVoiceEditor.Anchor(automation, surface) != focus ||
                !HostedContent.IsHostedIn(pid, app, focus) || !SameForeground(app, focus) || !stillHeld())
                return null;

            var editor = automation.FocusedElement();
            if (editor is null || !editor.Properties.HasKeyboardFocus.Value ||
                (uint)editor.Properties.ProcessId.Value != pid ||
                UiaVoiceEditor.Id(editor) == surfaceId ||
                OwnershipFailure(editor, app, UiaVoiceEditor.Anchor(automation, editor)) is not null)
                return null;

            var walker = automation.TreeWalkerFactory.GetRawViewWalker();
            return DescendsFrom(editor, surfaceId, UiaVoiceEditor.Id, walker.GetParent) &&
                SameForeground(app, focus) && stillHeld() ? editor : null;
        }
        catch { return null; }
    }

    internal static bool DescendsFrom<T>(T element, string ancestorId, Func<T, string> id, Func<T, T?> parent)
        where T : class
    {
        var seen = new HashSet<string> { id(element) };
        var node = parent(element);
        for (var depth = 0; depth < 32 && node is not null; depth++, node = parent(node))
        {
            var current = id(node);
            if (string.IsNullOrEmpty(current) || !seen.Add(current)) return false;
            if (current == ancestorId) return true;
        }
        return false;
    }
}
