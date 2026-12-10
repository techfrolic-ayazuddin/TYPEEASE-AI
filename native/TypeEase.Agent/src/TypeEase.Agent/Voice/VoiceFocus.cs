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
        var hwnd = (HWND)anchor;
        return OwnershipFailure(pid, app.ProcessId, anchor,
            anchor != 0 && PInvoke.GetAncestor(hwnd, Windows.Win32.UI.WindowsAndMessaging.GET_ANCESTOR_FLAGS.GA_ROOT) == (HWND)app.Hwnd,
            AppIdentity.GetWindowProcessId(hwnd),
            pid == app.ProcessId ? app.ProcessName : AppIdentity.ProcessNameOf(pid));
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
