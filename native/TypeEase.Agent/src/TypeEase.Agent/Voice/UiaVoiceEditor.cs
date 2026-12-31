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
    private string? _identity, _initialOwner;
    private AutomationElement? _focused;
    public bool Writable { get; private set; }
    public string Adapter { get; private set; } = "uia-text";
    public string Reason { get; private set; } = "uia-range-unverified";

    internal static string Id(AutomationElement e) => e.Properties.RuntimeId.Value is { Length: > 0 } id
        ? string.Join(".", id) : throw new InvalidOperationException();

    internal static nint Anchor(UIA3Automation automation, AutomationElement e, int limit = 32)
    {
        AutomationElement? current = e;
        var walker = automation.TreeWalkerFactory.GetRawViewWalker();
        for (var i = 0; i < limit && current is not null; i++, current = walker.GetParent(current))
            if (current.Properties.NativeWindowHandle.ValueOrDefault is var h && h != 0) return h;
        return 0;
    }

    // A browser can reuse an editor while replacing its containing document.
    // Bind the raw ancestor path to the first HWND without reading labels or page text.
    internal static string? ContainerPath<T>(T editor, Func<T, string> id, Func<T, T?> parent,
        Func<T, nint> handle, nint anchor) where T : class
    {
        var seen = new HashSet<string>();
        var path = new List<string>();
        T? current = editor;
        for (int depth = 0; current != null && depth < 32; depth++)
        {
            var token = id(current);
            if (string.IsNullOrEmpty(token) || !seen.Add(token)) return null;
            path.Add(token);
            var hwnd = handle(current);
            if (hwnd != 0) return hwnd == anchor ? string.Join("/", path) : null;
            current = parent(current);
        }
        return null;
    }

    // GetEnclosingElement may return a descendant of the text provider. Walk only from
    // that reported owner back to the exact editor; never search a page for an editor.
    internal static bool ScopeMatches<T>(T editor, T documentOwner, T selectionOwner,
        Func<T, bool> allowed, Func<T, string> identity, Func<T, T?> parent,
        Func<bool> contained, Func<bool> stable,
        Func<bool>? exactTextChild = null, Func<T, bool>? passive = null, Func<bool>? ownedCaret = null) where T : class
    {
        try
        {
            if (!stable() || !allowed(editor) || !allowed(documentOwner) || !allowed(selectionOwner)) return false;
            var editorId = identity(editor);
            if (string.IsNullOrEmpty(editorId)) return false;
            var child = identity(selectionOwner) != editorId;
            if (child)
            {
                if (passive?.Invoke(selectionOwner) != true) return false;
                // Either one leaf spans the whole field, or the caret's leaf has its own
                // proven path to this exact editor and contains the caret.
                if ((identity(selectionOwner) != identity(documentOwner) || exactTextChild?.Invoke() != true) &&
                    (!PassivePath(selectionOwner, editorId, allowed, passive, identity, parent) ||
                        ownedCaret?.Invoke() != true)) return false;
            }
            var seen = new HashSet<string>();
            T? node = documentOwner;
            for (var hop = 0; hop <= 4 && node is not null; hop++)
            {
                if (!allowed(node)) return false;
                var id = identity(node);
                if (string.IsNullOrEmpty(id) || !seen.Add(id)) return false;
                if (id == editorId) return contained() && stable();
                if (hop == 4 || child && passive?.Invoke(node) != true) break;
                node = parent(node);
            }
        }
        catch { /* Unknown provider state cannot establish a safe text boundary. */ }
        return false;
    }

    // Every node between a caret leaf and the editor must be allowed and passive. A nested
    // field, sibling, page ancestor, cycle or deep subtree cannot stand in for the editor.
    internal static bool PassivePath<T>(T owner, string editorId, Func<T, bool> allowed, Func<T, bool> passive,
        Func<T, string> identity, Func<T, T?> parent) where T : class
    {
        var seen = new HashSet<string>();
        T? node = owner;
        for (var hop = 0; hop <= 4 && node is not null; hop++)
        {
            if (!allowed(node)) return false;
            var id = identity(node);
            if (string.IsNullOrEmpty(id) || !seen.Add(id)) return false;
            if (id == editorId) return hop > 0;
            if (hop == 4 || !passive(node)) return false;
            node = parent(node);
        }
        return false;
    }

    // A caret leaf is an ordinary Chromium text run or paragraph, or a Gecko text run. Generated, read-only
    // and disabled content is excluded, as is any Group with an independent text provider.
    internal static bool CaretLeafCandidate(ControlType editor, string? framework, ControlType leaf,
        bool leafTextProvider, string? aria) =>
        (framework == "Chrome" && editor is ControlType.Edit or ControlType.Group &&
            (leaf == ControlType.Text || leaf == ControlType.Group && !leafTextProvider) ||
            framework == "Gecko" && editor == ControlType.Edit && leaf == ControlType.Text && leafTextProvider) &&
        !NotEditable(aria) && aria?.Contains("disabled=true", StringComparison.OrdinalIgnoreCase) != true;

    // Chromium sets this on CSS generated text and contenteditable=false islands inside an editor.
    internal static bool NotEditable(string? aria) => aria is not null && aria.Split(';').Contains("readonly=true");

    private static bool Within(ITextRange inner, ITextRange outer) =>
        inner.CompareEndpoints(TextPatternRangeEndpoint.Start, outer, TextPatternRangeEndpoint.Start) >= 0 &&
        inner.CompareEndpoints(TextPatternRangeEndpoint.End, outer, TextPatternRangeEndpoint.End) <= 0;

    // Chromium reports a caret at the end of a text run as a position after that run, and at the end
    // of the last run as a position after the document. Accept only a boundary with nothing between.
    private static bool AtEnd(ITextRange caret, ITextRange outer)
    {
        if (caret.CompareEndpoints(TextPatternRangeEndpoint.Start, outer, TextPatternRangeEndpoint.End) < 0) return false;
        var gap = outer.Clone();
        gap.MoveEndpointByRange(TextPatternRangeEndpoint.Start, outer, TextPatternRangeEndpoint.End);
        gap.MoveEndpointByRange(TextPatternRangeEndpoint.End, caret, TextPatternRangeEndpoint.Start);
        return gap.GetText(1).Length == 0;
    }

    // WebView2 can expose a single passive paragraph as the owner of both ranges.
    // A nested editor, sibling or partial paragraph cannot stand for the whole field.
    internal static bool ExactChromeParagraph(ControlType editor, string? framework, bool textProvider,
        string? parentId, string editorId, Func<bool> spansDocument) =>
        editor == ControlType.Edit && framework == "Chrome" && !textProvider &&
        parentId == editorId && spansDocument();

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
                    VoiceTarget.Focus(target) != focus || !WebViewIsland.Hosts(pid, target, focus)) return false;
                var current = WebViewIsland.Focused(automation, target, editor);
                return current is not null && Allowed(current) && Id(current) == editorId &&
                    current.Properties.HasKeyboardFocus.Value && current.Properties.IsKeyboardFocusable.Value &&
                    WebViewIsland.Anchors(pid, target, Anchor(automation, current));
            }
            if (!Stable()) return false;
            // Chromium can report a static text leaf for both owners. It must span
            // the entire editor and have no independent input surface on its path.
            var owner = document.GetEnclosingElement();
            var walker = automation.TreeWalkerFactory.GetRawViewWalker();
            bool SpansDocument() => editor.Patterns.Text.Pattern.RangeFromChild(owner).Compare(document);
            bool ExactChild() => owner.Properties.ControlType.Value switch
            {
                ControlType.Text => editor.Properties.ControlType.Value is ControlType.Edit or ControlType.Group &&
                    SpansDocument(),
                ControlType.Group => ExactChromeParagraph(editor.Properties.ControlType.Value,
                    editor.Properties.FrameworkId.ValueOrDefault, owner.Patterns.Text.IsSupported,
                    walker.GetParent(owner) is { } parent ? Id(parent) : null, editorId, SpansDocument),
                _ => false
            };
            var caretOwner = selection.GetEnclosingElement();
            // The editor's own provider must place this leaf inside the field and the caret inside the leaf.
            bool OwnedCaret()
            {
                if (!CaretLeafCandidate(editor.Properties.ControlType.Value, editor.Properties.FrameworkId.ValueOrDefault,
                    caretOwner.Properties.ControlType.Value, caretOwner.Patterns.Text.IsSupported,
                    caretOwner.Properties.AriaProperties.ValueOrDefault)) return false;
                var leaf = editor.Patterns.Text.Pattern.RangeFromChild(caretOwner);
                // Gecko cannot tell a placeholder from a draft beside an empty line. Leave those on Copy.
                if (editor.Properties.FrameworkId.Value == "Gecko" && leaf.GetText(2) == "\n") return false;
                return Within(leaf, document) && (Within(selection, leaf) || AtEnd(selection, leaf));
            }
            return ScopeMatches(editor, owner, caretOwner,
                Allowed, Id, walker.GetParent,
                () => selection.CompareEndpoints(TextPatternRangeEndpoint.Start, selection, TextPatternRangeEndpoint.End) == 0 &&
                    // The document's end alone proves nothing. The caret must also belong to a proven leaf.
                    (Within(selection, document) || AtEnd(selection, document) && Id(caretOwner) != editorId && OwnedCaret()),
                Stable,
                ExactChild,
                node => node.Properties.ControlType.Value is ControlType.Text or ControlType.Group or ControlType.Pane &&
                    !node.Properties.IsKeyboardFocusable.Value && !node.Patterns.Value.IsSupported &&
                    node.Properties.NativeWindowHandle.ValueOrDefault == 0,
                OwnedCaret);
        }
        catch { return false; }
    }

    internal enum EmptyShape { None, Placeholder, Filler }
    internal const int MaxPlaceholder = 300;

    // Classify a document that may hold no user text. `leaves` are all text runs in order.
    // Any editable run other than one line filler means the user has a draft.
    internal static EmptyShape ClassifyEmpty(string left, string right, IReadOnlyList<(string Text, bool Generated)> leaves)
    {
        var text = left + right;
        if (leaves.Count == 0 || string.Concat(leaves.Select(leaf => leaf.Text)) != text) return EmptyShape.None;
        var own = leaves.Where(leaf => !leaf.Generated).ToArray();
        if (own.Length > 1 || own.Length == 1 && (own[0].Text != "\n" || leaves[^1].Generated)) return EmptyShape.None;
        if (own.Length == leaves.Count) return left.Length == 0 ? EmptyShape.Filler : EmptyShape.None;
        // Generated text accepts no caret. Its only possible positions are the two edges.
        var generated = own.Length == 0 ? text : text[..^1];
        return generated.Length <= MaxPlaceholder && !string.IsNullOrWhiteSpace(generated) &&
            (left.Length == 0 || left == generated) ? EmptyShape.Placeholder : EmptyShape.None;
    }

    // Raw descendants only, bounded. Chromium marks CSS generated text and contenteditable=false islands
    // alike, so a lone inline chip without a following space can also qualify. That affects only spacing.
    // Readback still demands either the exact original text plus ours, or a field holding ours alone.
    // A classed, identified or focusable read-only box is always the user's content.
    private EmptyShape ReadEmptyShape(AutomationElement editor, string left, string right)
    {
        if (left.Length + right.Length > MaxPlaceholder + 1) return EmptyShape.None;
        var leaves = new List<(string, bool)>();
        var walker = _automation.TreeWalkerFactory.GetRawViewWalker();
        var budget = 12;
        bool Visit(AutomationElement parent, int depth)
        {
            for (var node = walker.GetFirstChild(parent); node is not null; node = walker.GetNextSibling(node))
            {
                if (--budget < 0 || depth > 4 || node.Properties.IsPassword.Value) return false;
                var generated = NotEditable(node.Properties.AriaProperties.ValueOrDefault);
                if (generated && (!string.IsNullOrEmpty(node.Properties.ClassName.ValueOrDefault) ||
                    !string.IsNullOrEmpty(node.Properties.AutomationId.ValueOrDefault) ||
                    node.Properties.IsKeyboardFocusable.Value)) return false;
                if (walker.GetFirstChild(node) is not null)
                {
                    if (node.Properties.ControlType.Value is not (ControlType.Group or ControlType.Text) ||
                        !Visit(node, depth + 1)) return false;
                    continue;
                }
                if (node.Properties.ControlType.Value != ControlType.Text) return false;
                leaves.Add((EditorSnapshot.Canonical(editor.Patterns.Text.Pattern.RangeFromChild(node).GetText(MaxPlaceholder + 2)), generated));
            }
            return true;
        }
        return Visit(editor, 0) ? ClassifyEmpty(left, right, leaves) : EmptyShape.None;
    }

    // The caret's owner is one paragraph whose only content is its line filler.
    private bool ReadEmptyParagraph(AutomationElement editor, AutomationElement owner)
    {
        if (Id(owner) == runtimeId || owner.Properties.ControlType.Value != ControlType.Group) return false;
        var walker = _automation.TreeWalkerFactory.GetRawViewWalker();
        var only = walker.GetFirstChild(owner);
        return only is not null && only.Properties.ControlType.Value == ControlType.Text &&
            walker.GetNextSibling(only) is null && walker.GetFirstChild(only) is null &&
            !NotEditable(only.Properties.AriaProperties.ValueOrDefault) &&
            editor.Patterns.Text.Pattern.RangeFromChild(owner).GetText(3) == "\n";
    }

    private (AutomationElement Element, ITextRange Range, string Identity, nint Focus, uint Pid)? Range()
    {
        Writable = false;
        var e = _focused = WebViewIsland.Focused(_automation, app, _focused);
        if (e is null || e.Properties.IsPassword.Value || !e.Properties.IsEnabled.Value ||
            !e.Properties.IsKeyboardFocusable.Value || !e.Properties.HasKeyboardFocus.Value ||
            Id(e) != runtimeId) return null;
        var pid = (uint)e.Properties.ProcessId.Value;
        var anchor = Anchor(_automation, e);
        var focus = VoiceTarget.Focus(app);
        if (focus == 0 || !WebViewIsland.Anchors(pid, app, anchor) || !WebViewIsland.Hosts(pid, app, focus)) return null;
        var text = e.Patterns.Text.PatternOrDefault;
        var ranges = text?.GetSelection();
        if (ranges is not { Length: 1 }) return null;
        var range = ranges[0];
        var value = e.Patterns.Value.PatternOrDefault;
        bool? readOnly = range.GetAttributeValue(_automation.TextAttributeLibrary.IsReadOnly) is bool b ? b : null;
        if (UiaSelectionProvider.VoiceReadOnly(e.Properties.ControlType.Value, value?.IsReadOnly.Value, readOnly, true) != false &&
            !ScopedChromeGroup(_automation, app, e, range, focus, value is not null, readOnly)) return null;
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
        var path = ContainerPath(e, Id, _automation.TreeWalkerFactory.GetRawViewWalker().GetParent,
            node => node.Properties.NativeWindowHandle.ValueOrDefault, anchor);
        if (path is null) return null;
        var identity = $"{path}:{pid}:{anchor}";
        if (_identity is not null && identity != _identity) return null;
        Adapter = pid == app.ProcessId ? "uia-text" : "hosted-uia-text";
        return (e, range, identity, focus, pid);
    }

    // Chromium exposes a bare contenteditable without an ARIA textbox role as
    // Group. Require its own writable, collapsed, scoped TextPattern selection.
    internal static bool ChromeGroupCandidate(ControlType type, string? framework, bool hasValue,
        bool? rangeReadOnly, string? aria) => type == ControlType.Group && framework == "Chrome" &&
        !hasValue && rangeReadOnly == false && aria is { Length: > 0 and <= 2048 } &&
        aria.Split(';').Contains("multiline=true") &&
        !aria.Contains("readonly=true", StringComparison.OrdinalIgnoreCase) &&
        !aria.Contains("disabled=true", StringComparison.OrdinalIgnoreCase);

    internal static bool ScopedChromeGroup(UIA3Automation automation, AppIdentity app, AutomationElement editor,
        ITextRange selection, nint focus, bool hasValue, bool? rangeReadOnly)
    {
        try
        {
            if (editor.Properties.ControlType.Value != ControlType.Group ||
                !ChromeGroupCandidate(ControlType.Group, editor.Properties.FrameworkId.ValueOrDefault, hasValue,
                    rangeReadOnly, editor.Properties.AriaProperties.ValueOrDefault)) return false;
            var doc = editor.Patterns.Text.Pattern.DocumentRange;
            if (Id(doc.GetEnclosingElement()) != Id(editor) && Id(selection.GetEnclosingElement()) == Id(editor))
                return false;
            return VerifyScope(automation, app, editor, doc, selection, focus) &&
                (editor.Patterns.Text2.PatternOrDefault is null || HasScopedCaret(automation, app, editor, selection, focus));
        }
        catch { return false; }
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
        Reason = "editor-text-split-unverified";
        var before = document.Clone();
        before.MoveEndpointByRange(TextPatternRangeEndpoint.End, range, TextPatternRangeEndpoint.Start);
        var after = document.Clone();
        after.MoveEndpointByRange(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.End);
        var left = before.GetText(16001);
        var right = after.GetText(16001);
        if (left.Length + right.Length > 16000 || document.GetText(16001) != left + right) return null;
        Reason = "editor-range-changed";
        var current = Range();
        if (current is null || current.Value.Identity != identity || current.Value.Focus != focus || current.Value.Pid != pid ||
            range.CompareEndpoints(TextPatternRangeEndpoint.Start, current.Value.Range, TextPatternRangeEndpoint.Start) != 0 ||
            range.CompareEndpoints(TextPatternRangeEndpoint.End, current.Value.Range, TextPatternRangeEndpoint.End) != 0 ||
            !VerifyScope(_automation, app, current.Value.Element, document, current.Value.Range, focus)) return null;
        if (_identity is null)
        {
            _initialOwner = Id(range.GetEnclosingElement());
            _identity = identity;
            _original = range.Clone();
        }
        Reason = "candidate-requires-session-validation";
        left = EditorSnapshot.Canonical(left);
        right = EditorSnapshot.Canonical(right);
        var framework = e.Properties.FrameworkId.ValueOrDefault;
        var chrome = framework == "Chrome";
        // Gecko reports no generated text, so only its lone line filler can qualify here.
        var shape = chrome || framework == "Gecko" ? ReadEmptyShape(e, left, right) : EmptyShape.None;
        var paragraph = chrome && shape == EmptyShape.None && right.StartsWith('\n') && ReadEmptyParagraph(e, range.GetEnclosingElement());
        bool EmptyMarker()
        {
            if (framework == "Gecko") // An empty native field shows one object. Its own value must confirm that.
                return left.Length == 0 && right == "\uFFFC" && e.Properties.ControlType.Value == ControlType.Edit &&
                    e.Patterns.Value.PatternOrDefault is { } value && value.Value.Value?.Length == 0 &&
                    Id(document.GetEnclosingElement()) == runtimeId;
            if (left.Length != 0 || right is not ("\uFFFC" or "\n") || !chrome) return false;
            var owner = document.GetEnclosingElement();
            var selectionId = Id(range.GetEnclosingElement());
            if (selectionId != runtimeId)
                return owner.Properties.ControlType.Value == ControlType.Group && Id(owner) == selectionId;
            return right == "\uFFFC" && Id(owner) == runtimeId ||
                right == "\n" && e.Properties.ControlType.Value == ControlType.Edit &&
                owner.Properties.ControlType.Value == ControlType.Text;
        }
        var run = framework == "Gecko" && Id(range.GetEnclosingElement()) != runtimeId
            ? e.Patterns.Text.Pattern.RangeFromChild(range.GetEnclosingElement()) : null;
        return new(identity, focus, pid, left, right)
        {
            EmptyChromeMarker = shape == EmptyShape.Filler || EmptyMarker(),
            GeneratedPlaceholder = shape == EmptyShape.Placeholder,
            EmptyParagraph = paragraph,
            AtRunStart = run?.CompareEndpoints(TextPatternRangeEndpoint.Start, range, TextPatternRangeEndpoint.Start) == 0,
            AtRunEnd = run?.CompareEndpoints(TextPatternRangeEndpoint.End, range, TextPatternRangeEndpoint.End) <= 0,
        };
    }

    public bool RangeUnchanged()
    {
        var current = Range();
        return current is not null && _original is not null &&
            Id(current.Value.Range.GetEnclosingElement()) == _initialOwner &&
            _original.CompareEndpoints(TextPatternRangeEndpoint.Start, current.Value.Range, TextPatternRangeEndpoint.Start) == 0 &&
            _original.CompareEndpoints(TextPatternRangeEndpoint.End, current.Value.Range, TextPatternRangeEndpoint.End) == 0;
    }
    public bool StillFocused() => WebViewIsland.Focused(_automation, app, _focused) is { } current && Id(current) == runtimeId &&
        current.Properties.HasKeyboardFocus.Value && !current.Properties.IsPassword.Value;
    public void Dispose() { _original = null; _automation.Dispose(); }
}
