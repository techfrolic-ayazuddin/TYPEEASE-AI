// One bounded apartment per session. Workers read, or make one claimed Word edit; timed-out work can never write later.
using System.Collections.Concurrent;
using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Input;
using TypeEase.Agent.Replace;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal sealed class VoiceEditorSession : IDisposable
{
    private static int _workers;
    private readonly BlockingCollection<Action> _queue = new();
    private readonly AppIdentity _app;
    private IVoiceEditor? _editor;
    private EditorSnapshot? _original;
    private volatile bool _stopped;
    private bool _writable;
    public bool Writable => !_stopped && _writable;
    public bool Insertable => !_stopped && _original is not null;
    public string Reason { get; private set; } = "adapter-unavailable";
    public string Adapter { get; private set; } = "none";

    internal VoiceEditorSession(AppIdentity app, string runtimeId, bool word)
        : this(app, () => word ? new WordVoiceEditor(app, runtimeId) : new UiaVoiceEditor(app, runtimeId), word) { }

    internal VoiceEditorSession(AppIdentity app, Func<IVoiceEditor> factory, bool word, int initialTimeout = 1500)
    {
        _app = app;
        // An unresponsive provider cannot accumulate abandoned apartments across attempts.
        if (Interlocked.CompareExchange(ref _workers, 1, 0) != 0) { _stopped = true; return; }
        var thread = new Thread(() =>
        {
            try
            {
                _editor = factory();
                foreach (var job in _queue.GetConsumingEnumerable()) if (!_stopped) job();
            }
            catch { /* Fixed caller-visible failure; no provider messages or content. */ }
            finally
            {
                try { _editor?.Dispose(); } catch { /* Provider teardown must not terminate the helper. */ }
                Interlocked.Exchange(ref _workers, 0);
            }
        }) { IsBackground = true, Name = "Voice editor session" };
        thread.SetApartmentState(word ? ApartmentState.STA : ApartmentState.MTA);
        thread.Start();
        Run(() =>
        {
            _original = _editor!.Read();
            _writable = _editor.Writable;
            Reason = _editor.Reason;
            Adapter = _editor.Adapter;
            return true;
        }, initialTimeout);
    }

    private bool Run(Func<bool> work, int timeout = 900)
    {
        if (_stopped) return false;
        var result = new TaskCompletionSource<bool>(TaskCreationOptions.RunContinuationsAsynchronously);
        try { _queue.Add(() => { try { result.TrySetResult(work()); } catch { result.TrySetResult(false); } }); }
        catch (InvalidOperationException) { return false; }
        if (!result.Task.Wait(timeout)) { Reason = "adapter-timeout"; Dispose(); return false; }
        return !_stopped && result.Task.Result;
    }
    internal bool CanAccept(string text) => Insertable && _original!.CanVerify(text);
    internal string SpaceAtCaret(string text) => _original?.SpacedAtCaret(text) ?? text;
    public bool Matches() => Insertable && Run(() => _original!.Matches(_editor!.Read()) && _editor.RangeUnchanged());

    internal bool FastFocus() => !_stopped && _original is { } original &&
        (nint)PInvoke.GetForegroundWindow() == _app.Hwnd && AppIdentity.GetWindowProcessId((HWND)_app.Hwnd) == _app.ProcessId &&
        VoiceTarget.Focus(_app) == original.Focus && WebViewIsland.Hosts(original.FocusPid, _app, original.Focus);

    // Keep Word, native Edit/RichEdit, multiline and command-like input on their existing paths.
    internal static bool CanType(string adapter, string text)
    {
        if (adapter is not ("uia-text" or "hosted-uia-text") || string.IsNullOrWhiteSpace(text) ||
            !InputSimulator.SafeToType(text) || text.TrimStart().StartsWith('/') || text.Contains('@')) return false;
        foreach (var ch in text)
            if (char.IsSurrogate(ch) || char.GetUnicodeCategory(ch) is
                System.Globalization.UnicodeCategory.Format or System.Globalization.UnicodeCategory.LineSeparator or
                System.Globalization.UnicodeCategory.ParagraphSeparator) return false;
        return true;
    }

    internal static bool CanEdit(string adapter, string text) => adapter == "word-nativeom" && WordVoiceEditor.CanInsert(text);

    // Addressed document edit without clipboard or key input. It cannot land in another window or document.
    // The worker must claim the write before the deadline. A late worker finds the claim closed and never writes.
    internal VoiceInsertResult EditAndVerify(string text, Func<bool> valid, Func<bool> live)
    {
        if (!CanEdit(Adapter, text) || !CanAccept(text) || !valid()) return new(false, "target-changed");
        var claim = new OnceClaim();
        try
        {
            Run(() =>
            {
                _editor!.Insert(text, state => _original!.Matches(state) && live() && FastFocus() && claim.Take());
                return true;
            });
        }
        catch { /* The claim records whether a write can have started. */ }
        if (claim.Close()) return new(false, "target-changed");
        return Verify(text, live) ? new(true, "inserted") : new(false, _unverified ?? "insertion-unverified-check-target");
    }

    /// <summary>Either the worker takes the write or the caller closes it. Never both.</summary>
    internal sealed class OnceClaim
    {
        private int _state;
        public bool Take() => Interlocked.CompareExchange(ref _state, 1, 0) == 0;
        /// <summary>True when no write started and none can start any more.</summary>
        public bool Close() => Interlocked.CompareExchange(ref _state, 2, 0) != 1;
    }

    internal VoiceInsertResult TypeAndVerify(string text, VoiceKeyState input, Func<bool> valid, Func<bool> live)
    {
        if (!CanType(Adapter, text) || !CanAccept(text) || !valid()) return new(false, "target-changed");
        var tag = input.BeginDelivery();
        if (tag == 0) return new(false, "target-changed");
        _unverified = null;
        return TypeOnce(ready =>
            {
                var complete = KeyboardInput.TypeUnicode(text, tag, ready);
                if (!complete) _unverified = "input-interrupted";
                return complete;
            },
            // The field check can take a moment, so the window and native focus are always read last.
            () => live() && FastFocus() && Run(() => _editor!.StillFocused(), 300) && live() && FastFocus(),
            () => Verify(text, live), () => _unverified);
    }

    internal static VoiceInsertResult TypeOnce(Func<Func<bool>, bool> send, Func<bool> ready, Func<bool> verify,
        Func<string?>? unverified = null)
    {
        var dispatched = false;
        try
        {
            // Checked before every step. One accepted step makes the whole write uncertain until readback.
            if (send(() => { var allowed = ready(); dispatched |= allowed; return allowed; }) && dispatched && verify())
                return new(true, "inserted");
        }
        catch { /* A partial write must never invoke a second method. */ }
        return new(false, !dispatched ? "target-changed" : unverified?.Invoke() ?? "insertion-unverified-check-target");
    }

    // No UIA/COM call between the last fast guard and SendInput. Never activates a window or sends Enter.
    public bool PasteAndVerify(string text, VoiceKeyState input, Func<bool> sessionValid, Func<bool> clipboardOwned)
    {
        var tag = input.BeginDelivery();
        if (tag == 0 || _original?.CanVerify(text) != true || !sessionValid() ||
            !KeyboardInput.WaitForModifiersReleased(TimeSpan.FromMilliseconds(1)) ||
            !sessionValid() || !FastFocus() || !clipboardOwned() || !KeyboardInput.SendPaste(tag)) return false;
        return Verify(text, sessionValid);
    }

    // Hosted editors publish accessibility changes late, and long input renders gradually. This window
    // only reads. It restarts while our own text is still arriving, up to a hard limit. It never types again.
    internal const int VerifyWindowMs = 1500, VerifyLimitMs = 6000;
    private string? _unverified;
    private bool Verify(string text, Func<bool> sessionValid)
    {
        _unverified = null;
        var elapsed = Stopwatch.StartNew();
        long deadline = VerifyWindowMs;
        var arrived = 0;
        do
        {
            Thread.Sleep(25);
            if (!sessionValid() || !FastFocus()) { _unverified = "target-changed-after-input"; return false; }
            EditorSnapshot? state = null;
            if (Run(() => { state = _editor!.Read(); return _original!.Applied(state, text); }))
            {
                if (sessionValid() && FastFocus()) return true;
                _unverified = "target-changed-after-input";
                return false;
            }
            _unverified = Outcome(_original!, _stopped ? null : state);
            if (!_stopped && _original!.Arrived(state, text) is var count && count > arrived)
            {
                arrived = count;
                deadline = Math.Min(VerifyLimitMs, elapsed.ElapsedMilliseconds + VerifyWindowMs);
            }
        } while (!_stopped && elapsed.ElapsedMilliseconds < deadline);
        return false; // No second paste and no automatic undo of an uncertain result.
    }

    // Fixed categories only. An unchanged field differs from a field that cannot be read or has other text.
    internal static string Outcome(EditorSnapshot original, EditorSnapshot? state) =>
        state is null ? "readback-unavailable" : !original.SameTarget(state) ? "target-changed-after-input" :
        original.Matches(state) ? "input-not-applied" : "insertion-mismatch";
    public void Dispose() { _stopped = true; _queue.CompleteAdding(); }
}
