// Exact focused-element ranges; no ancestor document text and no UIA mutation methods.
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Selection;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal sealed class UiaVoiceEditor(AppIdentity app, string runtimeId) : IVoiceEditor
{
    private readonly UIA3Automation _automation = new() { ConnectionTimeout = TimeSpan.FromMilliseconds(500), TransactionTimeout = TimeSpan.FromMilliseconds(500) };
    private ITextRange? _original;
    private string? _identity;
    public bool Writable { get; private set; }
    public string Adapter { get; private set; } = "uia-text";
    public string Reason { get; private set; } = "uia-range-unverified";

    internal static string Id(AutomationElement e) => e.Properties.RuntimeId.Value is { Length: > 0 } id
        ? string.Join(".", id) : throw new InvalidOperationException();

    internal static nint Anchor(UIA3Automation automation, AutomationElement e)
    {
        AutomationElement? current = e;
        var walker = automation.TreeWalkerFactory.GetRawViewWalker();
        for (var i = 0; i < 32 && current is not null; i++, current = walker.GetParent(current))
            if (current.Properties.NativeWindowHandle.ValueOrDefault is var h && h != 0) return h;
        return 0;
    }

    // GetEnclosingElement may return a descendant of the text provider. Walk only from
    // that reported owner back to the exact editor; never search a page for an editor.
    internal static bool ScopeMatches<T>(T editor, T documentOwner, T selectionOwner,
        Func<T, bool> allowed, Func<T, string> identity, Func<T, T?> parent,
        Func<bool> contained, Func<bool> stable) where T : class
    {
        try
        {
            if (!stable() || !allowed(editor) || !allowed(documentOwner) || !allowed(selectionOwner)) return false;
            var editorId = identity(editor);
            if (string.IsNullOrEmpty(editorId) || identity(selectionOwner) != editorId) return false;
            var seen = new HashSet<string>();
            T? node = documentOwner;
            for (var hop = 0; hop <= 4 && node is not null; hop++)
            {
                if (!allowed(node)) return false;
                var id = identity(node);
                if (string.IsNullOrEmpty(id) || !seen.Add(id)) return false;
                if (id == editorId) return contained() && stable();
                if (hop == 4) break;
                node = parent(node);
            }
        }
        catch { /* Unknown provider state cannot establish a safe text boundary. */ }
        return false;
    }

    internal static bool VerifyScope(UIA3Automation automation, AppIdentity target, AutomationElement editor,
        ITextRange document, ITextRange selection, nint focus)
    {
        try
        {
            var editorId = Id(editor);
            var pid = (uint)editor.Properties.ProcessId.Value;
            bool Allowed(AutomationElement e) => (uint)e.Properties.ProcessId.Value == pid &&
                !e.Properties.IsPassword.Value && e.Properties.IsEnabled.Value;
            bool Stable()
            {
                if (!VoiceDiagnostics.SameTarget(AppIdentity.FromForegroundWindow(), target) || focus == 0 ||
                    VoiceTarget.Focus(target) != focus || AppIdentity.GetWindowProcessId((HWND)focus) != pid ||
                    !HostedContent.IsHostedIn(pid, target, focus)) return false;
                var current = automation.FocusedElement();
                return current is not null && Allowed(current) && Id(current) == editorId &&
                    current.Properties.HasKeyboardFocus.Value && current.Properties.IsKeyboardFocusable.Value &&
                    HostedContent.IsHostedIn(pid, target, Anchor(automation, current));
            }
            if (!Stable()) return false;
            return ScopeMatches(editor, document.GetEnclosingElement(), selection.GetEnclosingElement(),
                Allowed, Id, automation.TreeWalkerFactory.GetRawViewWalker().GetParent,
                () => selection.CompareEndpoints(TextPatternRangeEndpoint.Start, selection, TextPatternRangeEndpoint.End) == 0 &&
                    selection.CompareEndpoints(TextPatternRangeEndpoint.Start, document, TextPatternRangeEndpoint.Start) >= 0 &&
                    selection.CompareEndpoints(TextPatternRangeEndpoint.End, document, TextPatternRangeEndpoint.End) <= 0,
                Stable);
        }
        catch { return false; }
    }

    private (AutomationElement Element, ITextRange Range, string Identity, nint Focus, uint Pid)? Range()
    {
        Writable = false;
        var e = _automation.FocusedElement();
        if (e is null || e.Properties.IsPassword.Value || !e.Properties.IsEnabled.Value ||
            !e.Properties.IsKeyboardFocusable.Value || !e.Properties.HasKeyboardFocus.Value ||
            Id(e) != runtimeId) return null;
        var pid = (uint)e.Properties.ProcessId.Value;
        var anchor = Anchor(_automation, e);
        var focus = VoiceTarget.Focus(app);
        if (!HostedContent.IsHostedIn(pid, app, anchor) || focus == 0 ||
            AppIdentity.GetWindowProcessId((HWND)focus) != pid || !HostedContent.IsHostedIn(pid, app, focus)) return null;
        var text = e.Patterns.Text.PatternOrDefault;
        var ranges = text?.GetSelection();
        if (ranges is not { Length: 1 }) return null;
        var range = ranges[0];
        var value = e.Patterns.Value.PatternOrDefault;
        bool? readOnly = range.GetAttributeValue(_automation.TextAttributeLibrary.IsReadOnly) is bool b ? b : null;
        if (UiaSelectionProvider.VoiceReadOnly(e.Properties.ControlType.Value, value?.IsReadOnly.Value, readOnly, true) != false) return null;
        // A noncollapsed selection may record, but this adapter never replaces it.
        Writable = true;
        if (range.CompareEndpoints(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.End) != 0)
        { Reason = "selection-not-collapsed-copy-only"; return null; }
        var text2 = e.Patterns.Text2.PatternOrDefault;
        if (text2 is not null)
        {
            var caret = text2.GetCaretRange(out var active);
            if (!active || caret is null || caret.CompareEndpoints(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.Start) != 0 ||
                caret.CompareEndpoints(TextPatternRangeEndpoint.End, range, TextPatternRangeEndpoint.End) != 0) return null;
        }
        // TextPattern.GetSelection defines a degenerate range as the insertion point when Text2 is absent.
        var identity = $"{Id(e)}:{pid}:{anchor}";
        if (_identity is not null && identity != _identity) return null;
        Adapter = pid == app.ProcessId ? "uia-text" : "hosted-uia-text";
        return (e, range, identity, focus, pid);
    }

    // Some contenteditables expose a focused UIA Group. A Group alone says nothing about
    // writeability. Only permit recording when its own writable selection is the active caret.
    internal static bool GroupAllowsRecording(ControlType type, bool? valueReadOnly, bool? rangeReadOnly,
        Func<bool> verifyCaretAndScope) =>
        type == ControlType.Group && valueReadOnly != true && rangeReadOnly == false && verifyCaretAndScope();

    internal static bool HasScopedCaret(UIA3Automation automation, AppIdentity app, AutomationElement editor,
        ITextRange selection, nint focus)
    {
        try
        {
            var text2 = editor.Patterns.Text2.PatternOrDefault;
            if (text2 is null) return false;
            var caret = text2.GetCaretRange(out var active);
            return active && caret is not null &&
                caret.CompareEndpoints(TextPatternRangeEndpoint.Start, selection, TextPatternRangeEndpoint.Start) == 0 &&
                caret.CompareEndpoints(TextPatternRangeEndpoint.End, selection, TextPatternRangeEndpoint.End) == 0 &&
                VerifyScope(automation, app, editor, text2.DocumentRange, selection, focus);
        }
        catch { return false; }
    }

    public EditorSnapshot? Read()
    {
        var state = Range();
        if (state is null) return null;
        var (e, range, identity, focus, pid) = state.Value;
        var document = e.Patterns.Text.Pattern.DocumentRange;
        // Establish the editor boundary before any text read, including for child range owners.
        Reason = "editor-document-range-unverified";
        if (!VerifyScope(_automation, app, e, document, range, focus)) return null;
        var before = document.Clone();
        before.MoveEndpointByRange(TextPatternRangeEndpoint.End, range, TextPatternRangeEndpoint.Start);
        var after = document.Clone();
        after.MoveEndpointByRange(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.End);
        var left = before.GetText(16001);
        var right = after.GetText(16001);
        if (left.Length + right.Length > 16000 || document.GetText(16001) != left + right) return null;
        var current = Range();
        if (current is null || current.Value.Identity != identity || current.Value.Focus != focus || current.Value.Pid != pid ||
            range.CompareEndpoints(TextPatternRangeEndpoint.Start, current.Value.Range, TextPatternRangeEndpoint.Start) != 0 ||
            range.CompareEndpoints(TextPatternRangeEndpoint.End, current.Value.Range, TextPatternRangeEndpoint.End) != 0 ||
            !VerifyScope(_automation, app, current.Value.Element, document, current.Value.Range, focus)) return null;
        if (_identity is null) { _identity = identity; _original = range.Clone(); }
        Reason = "candidate-requires-session-validation";
        return new(identity, focus, pid, EditorSnapshot.Canonical(left), EditorSnapshot.Canonical(right));
    }

    public bool RangeUnchanged()
    {
        var current = Range();
        return current is not null && _original is not null &&
            _original.CompareEndpoints(TextPatternRangeEndpoint.Start, current.Value.Range, TextPatternRangeEndpoint.Start) == 0 &&
            _original.CompareEndpoints(TextPatternRangeEndpoint.End, current.Value.Range, TextPatternRangeEndpoint.End) == 0;
    }
    public void Dispose() { _original = null; _automation.Dispose(); }
}
