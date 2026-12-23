// One bounded apartment per session. Workers only read; timed-out work can never inject input later.
using System.Collections.Concurrent;
using System.Diagnostics;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Input;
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
    public bool Matches() => Insertable && Run(() => _original!.Matches(_editor!.Read()) && _editor.RangeUnchanged());

    internal bool FastFocus() => !_stopped && _original is { } original &&
        (nint)PInvoke.GetForegroundWindow() == _app.Hwnd && AppIdentity.GetWindowProcessId((HWND)_app.Hwnd) == _app.ProcessId &&
        VoiceTarget.Focus(_app) == original.Focus && HostedContent.IsHostedIn(original.FocusPid, _app, original.Focus);

    // No UIA/COM call between the last fast guard and SendInput. Never activates a window or sends Enter.
    public bool PasteAndVerify(string text, Func<bool> sessionValid, Func<bool> clipboardOwned)
    {
        if (_original?.CanVerify(text) != true || !sessionValid() ||
            !KeyboardInput.WaitForModifiersReleased(TimeSpan.FromMilliseconds(1)) ||
            !sessionValid() || !FastFocus() || !clipboardOwned() || !KeyboardInput.SendPaste()) return false;
        var elapsed = Stopwatch.StartNew();
        do
        {
            Thread.Sleep(25);
            if (!sessionValid() || !FastFocus()) return false;
            if (Run(() => _original!.Applied(_editor!.Read(), text), 500)) return true;
        } while (!_stopped && elapsed.ElapsedMilliseconds < 800);
        return false; // No second paste and no automatic undo of an uncertain result.
    }
    public void Dispose() { _stopped = true; _queue.CompleteAdding(); }
}
