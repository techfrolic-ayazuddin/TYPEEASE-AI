// Office NativeOM access to the already focused _WwG document. Never creates Word. The only edit is one
// Range.InsertAfter at the verified caret, inside the same call that proved the document, pane and text.
using System.Runtime.InteropServices;
using System.Text;
using TypeEase.Agent.Apps;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal sealed class WordVoiceEditor(AppIdentity app, string runtimeId, bool metadataOnly = false) : IVoiceEditor
{
    private nint _documentIdentity;
    private nint _paneIdentity;
    public bool Writable { get; private set; }
    public string Adapter => "word-nativeom";
    public string Reason { get; private set; } = "word-document-unverified";

    internal static bool WritableDocument(bool readOnly, int protection, int protectedViews, bool activeSelection,
        bool sameWindow, bool sameDocument, int panes) => !readOnly && protection == -1 && protectedViews == 0 &&
        activeSelection && sameWindow && sameDocument && panes == 1;

    // Window.Hwnd exists from Word 2013 (15.0). Word 2010 has no such member. There the ownership proof is
    // FocusedDocumentWindow: this object came from the focused _WwG, whose root is the target window.
    internal static bool OwnsWindow(string? version, Func<nint> hwnd, nint target) =>
        int.TryParse(version?.Split('.')[0], out var major) && major is > 0 and < 15 || hwnd() == target;

    internal static bool FocusedDocumentWindow(AppIdentity app, nint focus) =>
        app.ProcessName.Equals("winword.exe", StringComparison.OrdinalIgnoreCase) && focus != 0 &&
        WindowClass(focus) == "_WwG" && HostedContent.IsHostedIn(app.ProcessId, app, focus) &&
        AppIdentity.GetWindowProcessId((HWND)focus) == app.ProcessId;

    internal static string WindowClass(nint window)
    {
        var name = new StringBuilder(80);
        return GetClassName(window, name, name.Capacity) == 0 ? "unknown" : name.ToString();
    }

    // Every acquired IDispatch is released once on this STA, including aliases to the same RCW.
    private sealed class Objects : IDisposable
    {
        private readonly List<object> _objects = [];
        internal dynamic Own(object value) { _objects.Add(value); return value; }
        public void Dispose()
        {
            for (var i = _objects.Count - 1; i >= 0; i--)
                try { if (Marshal.IsComObject(_objects[i])) Marshal.ReleaseComObject(_objects[i]); }
                catch { /* Continue releasing the other objects; never expose provider exception details. */ }
        }
    }
    private static bool SameCom(object a, object b)
    {
        var x = Marshal.GetIUnknownForObject(a);
        var y = Marshal.GetIUnknownForObject(b);
        try { return x == y; }
        finally { Marshal.Release(x); Marshal.Release(y); }
    }
    private static bool RetainIdentity(object value, ref nint identity)
    {
        var next = Marshal.GetIUnknownForObject(value);
        if (identity == 0) { identity = next; return true; }
        try { return identity == next; }
        finally { Marshal.Release(next); }
    }

    public EditorSnapshot? Read() => Read(metadataOnly);
    public void Insert(string text, Func<EditorSnapshot, bool> claim)
    {
        if (!metadataOnly) Read(false, text, claim);
    }
    // Plain single-line text only. Word gives control, separator and soft-hyphen characters their own meaning.
    internal static bool CanInsert(string text) => !string.IsNullOrWhiteSpace(text) &&
        !text.Any(ch => char.IsControl(ch) || ch is '\u2028' or '\u2029' or '\u00AD' or '\uFFFC');
    internal EditorSnapshot? Read(bool metadataOnly, string? insert = null, Func<EditorSnapshot, bool>? claim = null)
    {
        Writable = false;
        var focus = VoiceTarget.Focus(app);
        if (!FocusedDocumentWindow(app, focus)) { Reason = "word-native-document-focus-unverified"; return null; }
        var iid = new Guid("00020400-0000-0000-C000-000000000046"); // IID_IDispatch
        var result = AccessibleObjectFromWindow(focus, 0xFFFFFFF0, ref iid, out var native);
        if (native is null) { Reason = "word-nativeom-unavailable"; return null; }
        using var objects = new Objects();
        dynamic window = objects.Own(native);
        if (result < 0) { Reason = "word-nativeom-unavailable"; return null; }
        dynamic application = objects.Own(window.Application);
        dynamic activeWindow = objects.Own(application.ActiveWindow);
        dynamic document = objects.Own(window.Document);
        dynamic activeDocument = objects.Own(application.ActiveDocument);
        dynamic pane = objects.Own(window.ActivePane);
        dynamic selection = objects.Own(pane.Selection);
        dynamic selectionDocument = objects.Own(selection.Document);
        dynamic panes = objects.Own(window.Panes);
        dynamic protectedViews = objects.Own(application.ProtectedViewWindows);
        var sameWindow = SameCom(window, activeWindow) &&
            OwnsWindow((string?)application.Version, () => (nint)(int)window.Hwnd, app.Hwnd);
        var sameDocument = SameCom(document, activeDocument) && SameCom(document, selectionDocument);
        if (!WritableDocument((bool)document.ReadOnly, (int)document.ProtectionType, (int)protectedViews.Count,
            (bool)selection.Active, sameWindow, sameDocument, (int)panes.Count))
        { Reason = "word-protected-read-only-or-inactive"; return null; }
        // Content controls can lock a range independently of Document.ProtectionType. Reject them conservatively.
        dynamic controls = objects.Own(document.ContentControls);
        dynamic forms = objects.Own(document.FormFields);
        if ((int)controls.Count != 0 || (int)forms.Count != 0)
        { Reason = "word-range-protection-unverified"; return null; }
        if (!RetainIdentity(document, ref _documentIdentity) || !RetainIdentity(pane, ref _paneIdentity))
        { Reason = "word-document-or-pane-changed"; return null; }
        if (VoiceTarget.Focus(app) != focus || (nint)PInvoke.GetForegroundWindow() != app.Hwnd) return null;
        Writable = true;
        Reason = "word-writable-copy-only";
        var start = (int)selection.Start;
        var end = (int)selection.End;
        // Only a collapsed main-story insertion point; no tables, fields, shapes or tracked revisions.
        if ((int)selection.Type != 1 || (int)selection.StoryType != 1 || start != end || start < 0) return null;
        dynamic content = objects.Own(document.Content);
        dynamic tables = objects.Own(document.Tables);
        dynamic fields = objects.Own(document.Fields);
        dynamic shapes = objects.Own(document.InlineShapes);
        if ((bool)document.TrackRevisions || (int)tables.Count != 0 || (int)fields.Count != 0 || (int)shapes.Count != 0 ||
            (int)content.Start != 0 || (int)content.End > 16000 || start >= (int)content.End) return null;
        Reason = "candidate-requires-session-validation";
        if (metadataOnly) return null; // Never reads Text for diagnostics.
        var text = (string)content.Text;
        dynamic before = objects.Own(document.Range(0, start));
        var prefix = (string?)before.Text ?? ""; // Empty collapsed ranges can marshal as null.
        // Word positions need not match UTF-16 for all content. Reject ambiguity instead of guessing offsets.
        if (text.Length != (int)content.End || prefix.Length != start || !text.StartsWith(prefix, StringComparison.Ordinal)) return null;
        var snapshot = new EditorSnapshot($"{runtimeId}:{_documentIdentity}:{_paneIdentity}", focus, app.ProcessId,
            EditorSnapshot.Canonical(prefix), EditorSnapshot.Canonical(text[start..]));
        if (insert is null) return snapshot;
        dynamic caret = objects.Own(document.Range(start, start));
        // Claim last. After it, this call writes once and nothing is ever repeated.
        if (!CanInsert(insert) || claim?.Invoke(snapshot) != true) return null;
        caret.InsertAfter(insert);
        var next = (int)caret.End;
        selection.SetRange(next, next);
        return snapshot;
    }

    public bool RangeUnchanged() => true; // Immutable prefix/suffix plus document/pane identity checks cover Word's numeric caret.
    public void Dispose()
    {
        if (_paneIdentity != 0) Marshal.Release(_paneIdentity);
        if (_documentIdentity != 0) Marshal.Release(_documentIdentity);
        _paneIdentity = _documentIdentity = 0;
    }
    [DllImport("oleacc.dll")] private static extern int AccessibleObjectFromWindow(nint hwnd, uint objectId,
        ref Guid iid, [MarshalAs(UnmanagedType.IDispatch)] out object? result);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(nint h, StringBuilder s, int count);
}
