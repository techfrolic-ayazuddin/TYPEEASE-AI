// Test executable only. Writes target our hidden control or the paired disposable Electron fixture.
using System.Diagnostics;
using static FlaUI.Core.Definitions.TextPatternRangeEndpoint;
using System.Runtime.InteropServices;
using System.Text.Json;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Voice;

class Probe
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint CreateWindowExW(int ex, string type, string initial, int style,
        int x, int y, int width, int height, nint parent, nint menu, nint instance, nint data);
    [DllImport("user32.dll")] static extern bool DestroyWindow(nint h);
    [DllImport("user32.dll")] static extern nint SendMessageW(nint h, uint message, nint w, nint l);

    [DllImport("user32.dll")] static extern bool SetForegroundWindow(nint hwnd);

    static int Main(string[] args)
    {
        if (args is ["edit"] or ["edit", "--timings"])
        {
            var h = CreateWindowExW(0, "Edit", "AB", 0x00800044, 0, 0, 500, 200, 0, 0, 0, 0);
            if (h == 0) return 1;
            try
            {
                var own = new AppIdentity(h, (uint)Environment.ProcessId, "fixture.exe", null, "Edit", false);
                VoiceTarget? Read() => VoiceTarget.ReadControl(own, "fixture", h, VoiceEditKind.Edit);
                SendMessageW(h, 0xb1, 1, 1);
                var original = Read()!;
                Console.WriteLine("ready");
                var line = Console.ReadLine();
                if (line == null) return 0;
                var text = JsonSerializer.Deserialize<string>(line)!;
                var timer = Stopwatch.StartNew();
                // Observe the existing guard and readback boundaries without adding another write.
                TimeSpan guarded = default, sent = default;
                var result = original.Replace(text, () => original.Matches(Read()),
                    () => { guarded = timer.Elapsed; return true; },
                    () => { sent = timer.Elapsed; return Read(); });
                var verified = timer.Elapsed;
                if (!result.Inserted || original.Replace(text, () => true, () => true, Read).Inserted ||
                    !original.Applied(Read(), text) || SendMessageW(h, 0x304, 0, 0) == 0 || Read()!.Text != "AB") return 2;
                if (args.Length == 2)
                    Console.WriteLine(JsonSerializer.Serialize(new {
                        guardUs = guarded.TotalMicroseconds,
                        writeUs = (sent - guarded).TotalMicroseconds,
                        readbackUs = (verified - sent).TotalMicroseconds
                    }));
                Console.WriteLine($"verified {text.Length} {timer.ElapsedMilliseconds}");
                return 0;
            }
            finally { DestroyWindow(h); }
        }

        // Request initial activation only for a newly launched fixture. Never reactivate during a check.
        if (args is [var id, var image, "start"] && int.TryParse(id, out var testPid))
        {
            using var process = Process.GetProcessById(testPid);
            if (image is not ("firefox.exe" or "chrome.exe" or "msedge.exe" or "winword.exe") ||
                !string.Equals(process.ProcessName + ".exe", image, StringComparison.OrdinalIgnoreCase) ||
                DateTime.Now - process.StartTime > TimeSpan.FromSeconds(30) || process.MainWindowHandle == 0) return 1;
            Console.WriteLine(SetForegroundWindow(process.MainWindowHandle) ? "activated" : "inactive");
            return 0;
        }
        var app = AppIdentity.FromForegroundWindow();
        if (app == null || args.Length != 2 || app.ProcessId.ToString() != args[0] ||
            app.ProcessName.ToLowerInvariant() != args[1]) { Console.WriteLine(app?.ProcessId.ToString()==args[0] ? "wrong-image" : "outside-fixture"); return 0; }
        var clock = Stopwatch.StartNew();
        using var provider = new UiaSelectionProvider();
        var read = provider.Read(app, TimeSpan.FromMilliseconds(900), forVoice:true);
        var ms = clock.ElapsedMilliseconds;
        var word = args[1] == "winword.exe";
        bool safe = VoiceTarget.Safe(read);
        // Only our synthetic Electron instance gets text-range comparison.
        using var session = read.RuntimeId != null && read.IsPassword == false &&
            (word || safe && !read.VoiceCopyOnly && args[1] == "electron.exe") &&
            VoiceDiagnostics.SameTarget(AppIdentity.FromForegroundWindow(), app)
            ? new VoiceEditorSession(app, () => word ? new WordVoiceEditor(app, read.RuntimeId, true)
                : new UiaVoiceEditor(app, read.RuntimeId), word) : null;
        var stable = session?.Matches();
        if (args[1] == "electron.exe" && Environment.GetEnvironmentVariable("TYPEEASE_TEST_INPUT_WINDOW") == app.Hwnd.ToString())
        {
            using var fixture = Process.GetProcessById((int)app.ProcessId);
            var request = Console.ReadLine();
            if (AppIdentity.GetWindowProcessId((Windows.Win32.Foundation.HWND)app.Hwnd) != (uint)fixture.Id ||
                DateTime.Now - fixture.StartTime > TimeSpan.FromSeconds(60) ||
                request is not ("type-fixed-sample" or "type-long-sample")) return 3;
            var sample = request == "type-fixed-sample" ? "Blue seven" : new string('a', 480);
            var keys = new VoiceKeyState([0x11, 0x78], true);
            bool Live() => !keys.Invalidated && VoiceDiagnostics.SameTarget(AppIdentity.FromForegroundWindow(), app) &&
                TypeEase.Agent.Input.KeyboardInput.WaitForModifiersReleased(TimeSpan.FromMilliseconds(1));
            bool Valid()
            {
                if (!Live()) return false;
                var now = provider.Read(app, TimeSpan.FromMilliseconds(500), forVoice:true);
                return VoiceTarget.Safe(now) && !now.VoiceCopyOnly && now.RuntimeId == read.RuntimeId &&
                    session?.Matches() == true && Live();
            }
            // Exercise the real hands-free veto during SendInput, including tag propagation.
            var ready = new TaskCompletionSource<TypeEase.Agent.Windowing.MessageWindow>();
            var thread = new Thread(() =>
            {
                using var pump = new TypeEase.Agent.Windowing.MessageWindow();
                ready.SetResult(pump);
                pump.Run();
            }) { IsBackground = true };
            thread.Start();
            var window = ready.Task.WaitAsync(TimeSpan.FromSeconds(1)).GetAwaiter().GetResult();
            VoiceInsertResult? result = null;
            var text = session?.SpaceAtCaret(sample) ?? "";
            try
            {
                if (stable == true)
                {
                    using var watch = new VoiceKeyWatch(window, keys);
                    result = session!.TypeAndVerify(text, keys, Valid, Live);
                }
            }
            finally { window.Quit(); thread.Join(500); }
            Console.WriteLine(JsonSerializer.Serialize(new { stable, reason = result?.Reason ?? session?.Reason ?? read.VoiceDiagnostic,
                inserted = result?.Inserted == true, text, elapsed = clock.ElapsedMilliseconds }));
            return 0;
        }
        object? leaf = null;
        if (safe && args[1] == "electron.exe" && VoiceDiagnostics.SameTarget(AppIdentity.FromForegroundWindow(), app))
        {
            using var ui = new FlaUI.UIA3.UIA3Automation();
            var editor = ui.FocusedElement();
            if (UiaVoiceEditor.Id(editor) == read.RuntimeId && editor.Patterns.Text.PatternOrDefault is { } pattern &&
                pattern.GetSelection() is [var selection])
            {
                var owner = selection.GetEnclosingElement();
                var document = pattern.DocumentRange;
                var parent = ui.TreeWalkerFactory.GetRawViewWalker().GetParent(owner);
                var child = "n/a";
                try
                {
                    var scoped = pattern.RangeFromChild(owner);
                    child = scoped.Compare(document) ? "exact" : "different";
                }
                catch { child = "error"; }
                var scope = UiaVoiceEditor.VerifyScope(ui, app, editor, document, selection, read.NativeFocus);
                string? split = null;
                if (scope)
                {
                    var before = document.Clone();
                    before.MoveEndpointByRange(End, selection, Start);
                    var after = document.Clone();
                    after.MoveEndpointByRange(Start, selection, End);
                    split = $"{before.GetText(16001).Length}+{after.GetText(16001).Length}={document.GetText(16001).Length}";
                }
                leaf = new { scope, split, start = selection.CompareEndpoints(Start, document, Start),
                    end = selection.CompareEndpoints(End, document, End),
                    own = UiaVoiceEditor.Id(owner)==read.RuntimeId, type = owner.Properties.ControlType.Value.ToString(),
                    direct = parent != null && UiaVoiceEditor.Id(parent) == read.RuntimeId,
                    focusable = owner.Properties.IsKeyboardFocusable.Value,
                    value = owner.Patterns.Value.IsSupported,
                    text = owner.Patterns.Text.IsSupported,
                    doc = document.GetEnclosingElement().Properties.ControlType.Value.ToString(),
                    same = UiaVoiceEditor.Id(owner) == UiaVoiceEditor.Id(document.GetEnclosingElement()), child };
            }
        }
        Console.WriteLine(JsonSerializer.Serialize(new { read.ControlType, read.IsPassword, read.IsEditable,
            read.VoiceCopyOnly, status=read.Status.ToString(), read.VoiceDiagnostic, safe, session?.Reason,
            session?.Writable, stable, leaf, ms, adapter=clock.ElapsedMilliseconds-ms }));
        if (args[1] == "electron.exe" && Console.ReadLine() == "check")
            Console.WriteLine(session?.Matches() == true ? "retained" : "veto");
        return 0;
    }
}
