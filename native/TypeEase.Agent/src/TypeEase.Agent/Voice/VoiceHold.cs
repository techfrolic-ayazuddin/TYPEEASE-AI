using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.RegularExpressions;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Windowing;
using Windows.Win32;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

/// <summary>Activated only by Electron's registered hotkey. Polls configured keys only while held.</summary>
internal sealed class VoiceHold(UiaSelectionProvider uia, ClipboardVault vault, Func<AppRuleSet> rules,
    int parentPid, Action<object> notify, MessageWindow window) : IDisposable
{
    internal enum AdapterSetup { Reject, CopyOnly, WordEligibility, Insertion }

    // UIA Edit alone cannot distinguish a source buffer from an embedded command prompt.
    internal static bool AmbiguousCommandHost(string process) =>
        process.Equals("code.exe", StringComparison.OrdinalIgnoreCase) ||
        process.Equals("code - insiders.exe", StringComparison.OrdinalIgnoreCase);

    internal static bool CanRecord(UiaReadResult read) => VoiceTarget.Safe(read) ||
        read is { Status: UiaStatus.VoiceReviewOnly, VoiceCopyOnly: true, IsPassword: false, IsEditable: null,
            IsEnabled: true, IsKeyboardFocusable: true, RuntimeId.Length: > 0, NativeFocus: not 0,
            ControlType: "Edit" or "Document" or "Group" };

    // No field could be verified, but Windows reported an ordinary element in this window. Recording may go on
    // because nothing is ever written: the text waits in TypeEase with Copy. An unknown password state still stops.
    internal static bool CanReview(UiaReadResult read) => read is { IsPassword: false, NativeFocus: not 0 } &&
        read.Status is not (UiaStatus.PasswordField or UiaStatus.PasswordStatusUnverified or UiaStatus.Timeout);

    // Web apps can publish their focused field shortly after the first question. Known answers never wait.
    internal static bool Unsettled(UiaReadResult read) => !CanRecord(read) &&
        read.Status is UiaStatus.NoFocusedElement or UiaStatus.Error or UiaStatus.FocusMismatch &&
        read.VoiceDiagnostic is null or "editor-focus-unverified" or "editor-anchor-missing" or "native-focus-changed";
    private const int SettleMs = 500;

    internal static AdapterSetup PlanAdapter(UiaReadResult read, bool wordCandidate, bool autoInsert)
    {
        if (!CanRecord(read))
        {
            if (!wordCandidate) return AdapterSetup.Reject;
            return autoInsert ? AdapterSetup.Insertion : AdapterSetup.WordEligibility;
        }
        return autoInsert && !read.VoiceCopyOnly ? AdapterSetup.Insertion : AdapterSetup.CopyOnly;
    }

    private readonly object _gate = new();
    private Session? _session;
    private sealed class Session(string id, AppIdentity app, int[] keys, bool authorized, VoiceTarget? target, bool diagnostics, bool handsFree)
    {
        public readonly string Id = id;
        public readonly AppIdentity App = app;
        public readonly int[] OriginalKeys = keys;
        public int[] Keys = keys;
        public readonly VoiceKeyState Input = new(keys, handsFree);
        public int Minutes = 2;
        public bool HandsFree = handsFree;
        public VoiceKeyWatch? KeyWatch;
        public readonly bool Authorized = authorized;
        public readonly bool Diagnostics = diagnostics;
        public VoiceTarget? Target = target;
        public VoiceEditorSession? Editor;
        public string? RuntimeId;
        public readonly Stopwatch Clock = Stopwatch.StartNew();
        public bool Released;
        public long? StoppedAt;
        public nint NativeFocus;
        private string? _invalidation;
        public string? Invalidation => Volatile.Read(ref _invalidation);
        public bool Invalidated => Invalidation is not null;
        public void Invalidate(string reason) => Interlocked.CompareExchange(ref _invalidation, reason, null);
        public Timer? Timer;
        public VoiceFocusWatch? FocusWatch;
    }
    internal static bool Held(bool ctrl, bool alt, bool letter) => ctrl && alt && letter;
    private static bool Down(int key) => (GetAsyncKeyState(key) & 0x8000) != 0;
    internal static int[] ShortcutKeys(string shortcut) => shortcut switch
    {
        "Control+Space" => [0x11, 0x20],
        "Control+F9" => [0x11, 0x78], "Control+F10" => [0x11, 0x79],
        "Control+F11" => [0x11, 0x7A],
        _ when Regex.IsMatch(shortcut, @"\AControl\+Shift\+[A-HJ-UW-Y]\z") => [0x11, 0x10, shortcut[^1]],
        _ when Regex.IsMatch(shortcut, "^Control\\+Alt\\+[A-Z]$") => [0x11, 0x12, shortcut[^1]],
        _ => throw new ArgumentException("Unsupported shortcut")
    };
    private static bool Keys(int[] keys) => keys.All(Down);
    private static bool ExtraModifier(int[] keys) => new[] { 0x10, 0x11, 0x12, 0x5B, 0x5C }.Any(key => !keys.Contains(key) && Down(key));
    internal static bool Allowed(AppIdentity app, AppRuleSet rules, int parentPid) => PolicyReason(app, rules, parentPid) is null;

    // Why this app may not record. The user can change only an app rule, so each cause gets its own message.
    internal static string? PolicyReason(AppIdentity app, AppRuleSet rules, int parentPid)
    {
        if (app.ProcessId == parentPid || app.ProcessId == Environment.ProcessId) return "own-window";
        var rule = rules.Resolve(app.ProcessName);
        if (rule.BlockedReason is not null) return "app-protected";
        if (app.IsElevated != false) return "app-elevated";
        return rule.Mode == AppMode.Disabled ? "app-policy" : null;
    }

    // A one-shot sample never installs a hook. Only an active, matching session can
    // use a held sample to authorize microphone startup.
    public string Gesture(JsonElement? parameters)
    {
        var scoped = parameters is { ValueKind: JsonValueKind.Object } value && value.TryGetProperty("session", out _);
        var finish = scoped && parameters!.Value.TryGetProperty("finish", out var intent) && intent.ValueKind == JsonValueKind.True;
        var convert = scoped && parameters!.Value.TryGetProperty("lockShortcut", out _);
        var p = convert ? Read(parameters, "shortcut", "session", "lockShortcut") : finish ? Read(parameters, "shortcut", "session", "finish") :
            scoped ? Read(parameters, "shortcut", "session") : Read(parameters, "shortcut");
        var keys = ShortcutKeys(p.GetProperty("shortcut").GetString() ?? "");
        if (!scoped) return SampleGesture(keys, Down, OnInputDesktop);
        var id = Id(p);
        lock (_gate)
        {
            if (_session is not { } s || s.Id != id || !s.OriginalKeys.SequenceEqual(keys)) return "unknown";
            if (convert)
            {
                var shortcut = p.GetProperty("lockShortcut").GetString() ?? throw new ArgumentException();
                var stopKeys = shortcut.Length == 0 ? Array.Empty<int>() : ShortcutKeys(shortcut);
                if (s.Released) return "released";
                if (s.HandsFree || s.StoppedAt.HasValue || Expired(s.Clock.ElapsedMilliseconds, false, null, s.Minutes))
                    return "unknown";
                if (HoldVeto(s) is { } denied) return denied;
                if (SampleGesture(keys, Down, OnInputDesktop) != "held" || !s.Input.TryLatch(stopKeys))
                    return s.Input.Veto ?? s.Input.Release ?? "unknown";
                s.Keys = keys.Union(stopKeys).ToArray();
                s.HandsFree = true;
                return "latched";
            }
            if (finish)
            {
                // Ending capture does not manufacture a physical release or authorize insertion.
                var now = s.Clock.ElapsedMilliseconds;
                if (Expired(now, s.Released, s.StoppedAt, s.Minutes)) return "lifetime-expired";
                if (!OnInputDesktop() || ExtraModifier(s.Keys)) return "unknown";
                if ((s.Invalidation ?? s.Input.Veto ?? ForegroundVeto(s)) is { } invalid) return invalid;
                if (!s.Released && s.Input.Check(Down) is { } reason && reason is not ("primary-released" or "modifier-released"))
                    return reason;
                s.StoppedAt ??= now;
                return "sealed";
            }
            if (s.Released || s.StoppedAt.HasValue) return "released";
            if (HoldVeto(s) is { } veto) return veto;
            if (s.HandsFree) return OnInputDesktop() ? "latched" : "unknown";
            return SampleGesture(keys, Down, OnInputDesktop);
        }
    }

    internal static string SampleGesture(int[] keys, Func<int, bool> down, Func<bool> interactive)
    {
        // An inaccessible desktop can return zeros for every key. Never infer release there.
        if (!interactive()) return "unknown";
        var count = keys.Count(down);
        if (!interactive()) return "unknown";
        return count == keys.Length ? "held" : count == 0 ? "released" : "partial";
    }

    private static bool OnInputDesktop()
    {
        const int UoiIo = 6;
        var desktop = GetThreadDesktop(GetCurrentThreadId());
        return desktop != 0 && GetUserObjectInformationW(desktop, UoiIo, out var active, sizeof(int), out _)
            && active != 0 && (nint)PInvoke.GetForegroundWindow() != 0;
    }
    [DllImport("kernel32.dll")] private static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern nint GetThreadDesktop(uint thread);
    [DllImport("user32.dll", ExactSpelling = true)]
    private static extern bool GetUserObjectInformationW(nint handle, int index, out int value, int size, out int needed);

    public object Begin(JsonElement? parameters)
    {
        var diagnostics = parameters is { ValueKind: JsonValueKind.Object } value &&
            value.TryGetProperty("diagnostics", out var flag) && flag.ValueKind == JsonValueKind.True;
        var handsFree = parameters is { ValueKind: JsonValueKind.Object } data &&
            data.TryGetProperty("handsFree", out var mode) && mode.ValueKind == JsonValueKind.True;
        List<string> fields = ["session", "shortcut", "autoInsert"];
        if (diagnostics) fields.Add("diagnostics");
        if (handsFree) fields.Add("handsFree");
        var minutes = 2;
        if (parameters is { ValueKind: JsonValueKind.Object } args && args.TryGetProperty("minutes", out var duration))
        {
            fields.Add("minutes");
            if (duration.ValueKind != JsonValueKind.Number || !duration.TryGetInt32(out minutes) || minutes is not (5 or 10 or 15))
                throw new ArgumentException("Invalid voice duration");
        }
        var p = Read(parameters, fields.ToArray());
        string? host = null;
        var clock = Stopwatch.StartNew();
        var stage = "shortcut-check";
        object Reject(string reason, string detail) =>
            Rejected(reason, diagnostics ? detail : null, host, stage, clock.ElapsedMilliseconds);
        var id = Id(p);
        var shortcut = p.GetProperty("shortcut").GetString() ?? "";
        var keys = ShortcutKeys(shortcut);
        var authorized = p.GetProperty("autoInsert").GetBoolean();
        if (handsFree && !OnInputDesktop()) return Reject("target-unavailable", "app-policy");
        lock (_gate)
        {
            if (_session is not null) return Reject("busy", "busy");
            var app = AppIdentity.FromForegroundWindow();
            if (diagnostics && app is not null) host = DiagnosticHost(app.ProcessName);
            if (new VoiceKeyState(keys).Check(Down) is { } missing) return Reject(missing, missing);
            if (ExtraModifier(keys)) return Reject("target-unavailable", "extra-modifier");
            if (app is null) return Reject("target-unavailable", "no-foreground");
            if (PolicyReason(app, rules(), parentPid) is { } policy) return Reject(policy, "app-policy");
            // Install vetoes before the potentially slow UIA read. No gap during target validation.
            var current = new Session(id, app, keys, authorized, null, diagnostics, handsFree) { Minutes = minutes };
            _session = current;
            stage = "focus-monitor-init";
            var readyDiagnostic = "monitor-ready";
            try {
                current.FocusWatch = new VoiceFocusWatch(window, app.Hwnd, () => current.Invalidate("foreground-changed"));
                stage = "key-monitor-init";
                current.KeyWatch = new VoiceKeyWatch(window, current.Input);
                stage = "editor-validation";
                bool StillHeld() => ReferenceEquals(Volatile.Read(ref _session), current) && !current.Invalidated &&
                    !current.Input.Invalidated && (handsFree ? OnInputDesktop() : !current.Input.Released && Keys(keys)) && !ExtraModifier(keys) && Foreground(current);
                var read = uia.Read(app, TimeSpan.FromMilliseconds(700), forVoice: true, holdStillActive: StillHeld);
                while (Unsettled(read) && clock.ElapsedMilliseconds < SettleMs && StillHeld())
                {
                    Thread.Sleep(40);
                    read = uia.Read(app, TimeSpan.FromMilliseconds(300), forVoice: true, holdStillActive: StillHeld);
                }
                var word = WordCandidate(app, read);
                var earlyVeto = HoldVeto(current);
                if (earlyVeto is not null) { End(); return Reject(earlyVeto, earlyVeto); }
                readyDiagnostic = read.VoiceDiagnostic ?? "monitor-ready";
                var setup = PlanAdapter(read, word, authorized && !AmbiguousCommandHost(app.ProcessName));
                var reviewing = false;
                // From here this session can only record. It keeps no field, so nothing can be inserted.
                void Review()
                {
                    reviewing = true;
                    current.Target = null;
                    current.Editor?.Dispose();
                    current.Editor = null;
                    current.NativeFocus = 0;
                    current.RuntimeId = null;
                    if (readyDiagnostic == "monitor-ready") readyDiagnostic = "editor-review-only";
                }
                if (setup == AdapterSetup.Reject && !CanReview(read)) { End(); return Reject(ReadFailure(read), readyDiagnostic); }
                stage = "adapter-setup";
                current.NativeFocus = read.NativeFocus;
                current.RuntimeId = read.RuntimeId;
                if (setup == AdapterSetup.Insertion) current.Target = VoiceTarget.Capture(app, read);
                if (setup == AdapterSetup.WordEligibility)
                    current.Editor = new VoiceEditorSession(app, () => new WordVoiceEditor(app, read.RuntimeId!, metadataOnly: true), true);
                else if (setup == AdapterSetup.Insertion && current.Target is null)
                    current.Editor = new VoiceEditorSession(app, read.RuntimeId!, word);
                if (setup == AdapterSetup.Reject) Review();
                else if (!CanRecord(read) && current.Editor?.Writable != true && CanReview(read)) Review();
                else if (!CanRecord(read) && current.Editor?.Writable != true)
                {
                    var reason = current.Editor?.Reason ?? "adapter-unavailable";
                    End();
                    return Reject(reason, readyDiagnostic);
                }
                // An adapter can take time to initialize. Bind Recording and Copy to the same
                // verified editor, even when no exact insertion adapter is available.
                var setupVeto = HoldVeto(current);
                if (setupVeto is not null) { End(); return Reject(setupVeto, setupVeto); }
                if (!reviewing)
                {
                    stage = "editor-recheck";
                    var verified = uia.Read(app, TimeSpan.FromMilliseconds(300), forVoice: true, holdStillActive: StillHeld);
                    setupVeto = HoldVeto(current);
                    if (setupVeto is not null) { End(); return Reject(setupVeto, setupVeto); }
                    var (reason, detail) =
                        !CanRecord(verified) && !(word && WordCandidate(app, verified) && current.Editor?.Writable == true)
                            ? (ReadFailure(verified), verified.VoiceDiagnostic ?? "editor-recheck-failed")
                        : read.NativeFocus != verified.NativeFocus ? ("native-focus-changed", "native-focus-changed")
                        : read.RuntimeId != verified.RuntimeId || read.ControlType != verified.ControlType
                            ? ("editor-changed-during-setup", "editor-changed-during-setup") : ("", "");
                    if (reason.Length > 0)
                    {
                        // The field moved during setup. An ordinary one can still be recorded for Copy.
                        if (!CanReview(verified)) { End(); return Reject(reason, detail); }
                        readyDiagnostic = detail;
                        Review();
                    }
                    // Neither read may upgrade a Copy-only session to insertion.
                    else if (verified.VoiceCopyOnly)
                    {
                        current.Target = null;
                        current.Editor?.Dispose();
                        current.Editor = null;
                        readyDiagnostic = verified.VoiceDiagnostic ?? readyDiagnostic;
                    }
                }
            }
            catch
            {
                End();
                var code = stage is "focus-monitor-init" or "key-monitor-init" ? stage : "target-check-failed";
                return Reject("target-or-monitor-unavailable", code);
            }
            var veto = HoldVeto(current);
            if (veto is not null) { End(); return Reject(veto, veto); }
            current.Timer = new Timer(_ => Tick(current), null, 25, 25);
            PInvoke.GetWindowRect((HWND)app.Hwnd, out var rect);
            var insertable = authorized && (current.Target is { } captured
                ? captured.Start == captured.End : current.Editor?.Insertable == true);
            var reasonCode = !authorized ? "auto-insert-disabled" : insertable ? "" : "caret-insertion-unverified";
            var bounds = new { x = rect.left, y = rect.top, width = rect.right - rect.left, height = rect.bottom - rect.top };
            return diagnostics
                ? new { ok = true, reason = reasonCode, insertable, rect = bounds, diagnostic = readyDiagnostic, host,
                    adapter = !insertable ? "none" : current.Target is null ? current.Editor!.Adapter :
                        current.Target.Kind == VoiceEditKind.Edit ? "native-edit" : "notepad-rich-edit",
                    operation = "editor-verified", nativeMs = clock.ElapsedMilliseconds }
                : new { ok = true, reason = reasonCode, insertable, rect = bounds };
        }
    }
    internal static string DiagnosticHost(string processName) => processName.ToLowerInvariant() switch
    {
        "chatgpt.exe" => "chatgpt-desktop",
        "chrome.exe" => "chrome",
        "msedge.exe" => "edge",
        "firefox.exe" => "firefox",
        "brave.exe" => "brave",
        "ms-teams.exe" or "teams.exe" => "teams",
        "slack.exe" => "slack",
        "winword.exe" => "word",
        "notepad.exe" => "notepad",
        _ => "other",
    };

    private static object Rejected(string reason, string? diagnostic, string? host, string operation, long nativeMs)
    {
        var rect = new { x = 0, y = 0, width = 0, height = 0 };
        if (diagnostic is null) return new { ok = false, reason, insertable = false, rect };
        return host is null ? new { ok = false, reason, insertable = false, rect, diagnostic, operation, nativeMs } :
            new { ok = false, reason, insertable = false, rect, diagnostic, host, operation, nativeMs };
    }
    private string? HoldVeto(Session s) =>
        s.Invalidation ?? s.Input.Check(Down) ?? (ExtraModifier(s.Keys) ? "extra-modifier" : ForegroundVeto(s));
    private string? ForegroundVeto(Session s)
    {
        if ((nint)PInvoke.GetForegroundWindow() != s.App.Hwnd) return "foreground-changed";
        if (AppIdentity.GetWindowProcessId((HWND)s.App.Hwnd) != s.App.ProcessId) return "foreground-check-failed";
        if (!Allowed(s.App, rules(), parentPid)) return "app-policy";
        if (s.NativeFocus != 0)
        {
            var focus = VoiceTarget.Focus(s.App);
            if (focus == 0) return "editor-focus-unverified";
            if (focus != s.NativeFocus) return "native-focus-changed";
        }
        return null;
    }
    internal static bool WordCandidate(AppIdentity app, UiaReadResult read) =>
        app.ProcessName.Equals("winword.exe", StringComparison.OrdinalIgnoreCase) &&
        read.IsPassword == false && read.IsEnabled == true && read.IsKeyboardFocusable == true &&
        read.RuntimeId is { Length: > 0 } && read.ControlType is "Pane" or "Document" &&
        (read.Status == UiaStatus.NoTextPattern && read.IsEditable != false ||
            read.Status == UiaStatus.ReadOnly && read.Detail == "Writable insertion range not proven");
    internal static string ReadFailure(UiaReadResult read) => read.Status switch
    {
        UiaStatus.PasswordField => "password-field",
        UiaStatus.PasswordStatusUnverified => "password-status-unverified",
        UiaStatus.ReadOnly => read.Detail is null ? "read-only-field" : "editable-range-unverified",
        UiaStatus.Timeout => "accessibility-timeout",
        UiaStatus.FocusMismatch => "target-changed",
        _ => "unsafe-or-unsupported-field"
    };
    private bool Foreground(Session s) => (nint)PInvoke.GetForegroundWindow() == s.App.Hwnd &&
        AppIdentity.GetWindowProcessId((HWND)s.App.Hwnd) == s.App.ProcessId && Allowed(s.App, rules(), parentPid);
    // A sealed toggle still has to pass all key-up, desktop and original target checks in Valid.
    internal static bool CanDeliver(bool released, bool handsFree, long? stoppedAt) =>
        stoppedAt.HasValue && (handsFree || released);
    private const long RecordingMs = 120_000;
    internal static bool Expired(long age, bool released, long? stoppedAt, int minutes = 2) =>
        // Preserve the short-mode watchdog. Stop starts the same bounded delivery window for every mode.
        stoppedAt is long stop ? age - stop >= 135_000 : released ||
            (minutes == 2 ? age >= RecordingMs + 25_000 : age >= minutes * 60_000L + 25_000);

    private void Tick(Session s)
    {
        lock (_gate)
        {
            if (_session != s) return;
            // A secure desktop (UAC, lock) also changes the foreground. Report it as such: the app then discards audio
            // instead of keeping it for review.
            var veto = !OnInputDesktop() ? "target-unavailable" : s.Invalidation ?? s.Input.Veto ?? ForegroundVeto(s);
            if (Expired(s.Clock.ElapsedMilliseconds, s.Released, s.StoppedAt, s.Minutes)) veto ??= "lifetime-expired";
            if (s.HandsFree && ExtraModifier(s.Keys)) veto ??= "target-unavailable";
            var release = s.Released ? null : s.Input.PollRelease(Down);
            if (release is not (null or "primary-released" or "modifier-released")) veto ??= release;
            if (veto is not null)
            {
                End();
                NotifyPhase(s, "cancelled", veto);
                return;
            }
            if (release is not null)
            {
                s.Released = true;
                s.StoppedAt ??= s.Clock.ElapsedMilliseconds;
                s.KeyWatch?.Dispose();
                s.Timer?.Change(100, 100); // From here, foreground/session lifetime only; no keyboard polling.
                NotifyPhase(s, "released", release);
            }
        }
    }
    private void NotifyPhase(Session session, string phase, string reason)
    {
        if (session.Diagnostics)
            notify(new { session = session.Id, phase, reason, diagnostic = reason, nativeMs = session.Clock.ElapsedMilliseconds });
        else notify(new { session = session.Id, phase, reason });
    }
    public object Cancel(JsonElement? parameters)
    {
        var id = Id(Read(parameters, "session"));
        var current = Volatile.Read(ref _session);
        if (current?.Id == id)
        {
            current.Invalidate("controller-cancel-requested");
        }
        lock (_gate) { if (_session?.Id == id) End(); }
        return new { ok = true };
    }
    public object Insert(JsonElement? parameters)
    {
        var p = Read(parameters, "session", "text");
        var id = Id(p);
        var text = p.GetProperty("text").GetString() ?? "";
        if (text.Length is < 1 or > 12000 || text.Contains('\0')) throw new ArgumentException("Invalid text");
        lock (_gate)
        {
            var s = _session;
            if (s is null || s.Id != id || !s.Authorized || !CanDeliver(s.Released, s.HandsFree, s.StoppedAt) || s.Target is null && s.Editor?.Insertable != true)
                return new { inserted = false, reason = "copy-only" };
            try
            {
                bool Live() => !s.Invalidated && !s.Input.Invalidated && _session == s && (s.Minutes > 2 || s.Clock.ElapsedMilliseconds < 240_000) &&
                    !Expired(s.Clock.ElapsedMilliseconds, s.Released, s.StoppedAt, s.Minutes) && OnInputDesktop() && Foreground(s);
                bool Fits() => s.Target?.CanAccept(text) ?? s.Editor!.CanAccept(text);
                if (!Live()) return new { inserted = false, reason = "target-changed" };
                if (s.Target is { } target)
                {
                    if (target.Start != target.End) return new { inserted = false, reason = "target-changed" };
                    text = EditorSnapshot.Spaced(target.Text.AsSpan(0, target.Start), text, target.Text.AsSpan(target.End));
                }
                else text = s.Editor!.SpaceAtCaret(text);
                if (!Fits()) return new { inserted = false, reason = "editor-limits" };
                bool Released() => !Down(0x11) && !Down(0x12) && !s.Keys.Any(Down) &&
                    !Down(0x10) && !Down(0x5B) && !Down(0x5C);
                bool Valid()
                {
                    if (!Live() || !Released()) return false;
                    var read = uia.Read(s.App, TimeSpan.FromMilliseconds(500), forVoice: true);
                    if (read.VoiceCopyOnly) return false;
                    var same = s.Target is not null ? s.Target.Matches(VoiceTarget.Capture(s.App, read)) :
                        read.RuntimeId == s.RuntimeId && (VoiceTarget.Safe(read) || WordCandidate(s.App, read)) && s.Editor!.Matches();
                    return same && Fits() && Live();
                }
                if (s.Target is { } native && native.CanReplaceDirectly(text))
                {
                    var direct = native.Replace(text, Valid, () => Live() && Released() &&
                        VoiceTarget.Focus(s.App) == native.Control, () => Live() ? VoiceTarget.Capture(s.App,
                        uia.Read(s.App, TimeSpan.FromMilliseconds(500), forVoice: true)) : null);
                    if (s.Diagnostics) return new { inserted = direct.Inserted, reason = direct.Reason, method = "direct-edit" };
                    return new { inserted = direct.Inserted, reason = direct.Reason };
                }
                if (s.Target is null && s.Editor is { Insertable: true } editor && VoiceEditorSession.CanType(editor.Adapter, text))
                {
                    var typed = editor.TypeAndVerify(text, s.Input, Valid, () => Live() && Released());
                    if (s.Diagnostics) return new { inserted = typed.Inserted, reason = typed.Reason, method = "unicode-input" };
                    return new { inserted = typed.Inserted, reason = typed.Reason };
                }
                if (s.Target is null && s.Editor is { Insertable: true } document && VoiceEditorSession.CanEdit(document.Adapter, text))
                {
                    var edited = document.EditAndVerify(text, Valid, () => Live() && Released());
                    if (s.Diagnostics) return new { inserted = edited.Inserted, reason = edited.Reason, method = "direct-edit" };
                    return new { inserted = edited.Inserted, reason = edited.Reason };
                }
                uint stagedSequence = 0;
                var result = VoicePaste.Execute(Valid, () => vault.Snapshot(), () => ClipboardVault.SequenceNumber,
                    snapshot => stagedSequence = vault.WriteReplacementText(text, snapshot), ClipboardVault.WaitUntilFree, (snapshot, sequence) => vault.Restore(snapshot, sequence),
                    () => s.Target is { } rich
                        ? Live() && Released() && VoiceTarget.Focus(s.App) == rich.Control &&
                            ClipboardVault.SequenceNumber == stagedSequence && rich.Paste() &&
                            rich.Applied(VoiceTarget.Capture(s.App, uia.Read(s.App, TimeSpan.FromMilliseconds(500), forVoice: true)), text)
                        : s.Editor!.PasteAndVerify(text, s.Input, () => Live() && Released(), () => ClipboardVault.SequenceNumber == stagedSequence));
                if (s.Diagnostics) return new { inserted = result.Inserted, reason = result.Reason, method = "guarded-paste" };
                return new { inserted = result.Inserted, reason = result.Reason };
            }
            finally { End(); }
        }
    }
    private void End() { _session?.Timer?.Dispose(); _session?.FocusWatch?.Dispose(); _session?.KeyWatch?.Dispose(); _session?.Editor?.Dispose(); _session = null; }
    public void Dispose() { lock (_gate) End(); }
    private static string Id(JsonElement p) => Guid.TryParse(p.GetProperty("session").GetString(), out var id)
        ? id.ToString() : throw new ArgumentException("Invalid session");
    private static JsonElement Read(JsonElement? p, params string[] fields)
    {
        if (p is not { ValueKind: JsonValueKind.Object } value || value.EnumerateObject().Count() != fields.Length ||
            value.EnumerateObject().Any(x => !fields.Contains(x.Name))) throw new ArgumentException("Invalid voice parameters");
        return value;
    }
    [DllImport("user32.dll")] private static extern short GetAsyncKeyState(int key);
}
