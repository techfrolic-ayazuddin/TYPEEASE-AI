using System.Diagnostics;
using System.Text;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Diagnostics;
using TypeEase.Agent.Hooks;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Replace;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent;

/// <summary>Composition root and lifecycle of the native helper.</summary>
internal sealed class AgentHost : IDisposable
{
    public static readonly string Version =
        typeof(AgentHost).Assembly.GetName().Version?.ToString(3) ?? "0.0.0";


    private readonly AgentOptions _options;
    private readonly TextWriter _stderr;
    private readonly Stopwatch _uptime = Stopwatch.StartNew();
    private readonly JsonRpcServer _server;
    private readonly AgentLog _log;
    private readonly MessageWindow _window;
    private readonly HotkeyService _hotkey;
    private readonly MouseSelectionWatcher _mouse;
    private readonly UiaSelectionProvider _uia;
    private readonly SelectionReader _reader;
    private readonly CaptureWorker _worker;
    private readonly ClipboardVault _vault;
    private readonly TextReplacer _replacer;
    private readonly FocusMover _focus;
    private readonly Voice.VoiceHold _voice;
    private AutoDetectStatus _autoDetect = new(false, false, null);
    private Timer? _probeTimer;
    private Process? _parent;
    private long _policyGeneration;

    public AgentHost(AgentOptions options, TextWriter stdout, TextWriter stderr)
    {
        _options = options;
        _stderr = stderr;
        _server = new JsonRpcServer(stdout);
        _log = new AgentLog(_server, stderr);
        _server.Diagnostic += (level, message) => Log(level, message);

        _window = new MessageWindow();
        _hotkey = new HotkeyService(_window);
        _mouse = new MouseSelectionWatcher(options.ParentProcessId ?? -1);
        _uia = new UiaSelectionProvider();
        _vault = new ClipboardVault(_window.Handle);
        var clipboardProvider = new ClipboardSelectionProvider(_vault);
        _reader = new SelectionReader(_uia, clipboardProvider, options.ParentProcessId ?? -1);
        _replacer = new TextReplacer(_uia, clipboardProvider, _vault,
            app => _reader.Rules.Resolve(app.ProcessName) is { Mode: not AppMode.Disabled, BlockedReason: null });
        _focus = new FocusMover(options.ParentProcessId ?? -1, new FocusWindows(() => _reader.Rules, () => _hotkey.ActiveKey));
        _worker = new CaptureWorker();
        _voice = new Voice.VoiceHold(_uia, _vault, () => _reader.Rules, options.ParentProcessId ?? -1,
            value => _server.Notify("voice.phase", value), _window);

        _hotkey.Pressed += OnHotkey;
        _mouse.Gesture += OnGesture;
        _mouse.PointerDown += (x, y, button) => _server.Notify(Methods.PointerDown, new PointerDownParams(x, y, button));
        _mouse.ForegroundChanged += hwnd => _server.Notify(Methods.ForegroundChanged,
            new ForegroundChangedParams($"0x{hwnd:X}", AppIdentity.GetWindowProcessId((Windows.Win32.Foundation.HWND)hwnd)));

        RegisterMethods();
    }

    public int Run()
    {
        var reader = new StreamReader(Console.OpenStandardInput(), new UTF8Encoding(false));
        var stdinTask = Task.Run(async () =>
        {
            await _server.RunAsync(reader).ConfigureAwait(false);
            _log.Info("stdin closed; shutting down");
            _window.Quit();
        });

        StartParentWatchdog();

        _server.Notify(Methods.Ready, new ReadyParams(Version, Environment.ProcessId, Protocol.Version,
            AppIdentity.IsCurrentProcessElevated()));
        _log.Info("Agent started", new Dictionary<string, object?>
        {
            ["version"] = Version,
            ["parentPid"] = _options.ParentProcessId,
        });

        _window.Run(); // Blocks until WM_QUIT.

        _log.Info("Agent stopping");
        _server.Drain(TimeSpan.FromMilliseconds(500));
        return 0;
    }

    private void RegisterMethods()
    {
        _server.Register("voice.gesture", (p, _) => Task.FromResult<object?>(_voice.Gesture(p)));
        _server.Register("voice.begin", (p, _) => _worker.RunCapture<object?>(() => _voice.Begin(p), () => throw new InvalidOperationException("Busy")));
        _server.Register("voice.insert", (p, _) => _worker.RunCapture<object?>(() => _voice.Insert(p), () => throw new InvalidOperationException("Busy")));
        _server.Register("voice.cancel", (p, _) => Task.FromResult<object?>(_voice.Cancel(p)));
        _server.Register(Methods.Ping, (_, _) => Task.FromResult<object?>(new PingResult(
            true, Version, Environment.ProcessId, _uptime.ElapsedMilliseconds, _hotkey.Status.Registered, _mouse.IsActive)));

        _server.Register(Methods.CaptureHotkey, (parameters, _) =>
        {
            var (config, probe) = ParamsReader.ReadCaptureHotkey(parameters);
            return Task.FromResult<object?>(_hotkey.Apply(config, probe));
        });

        _server.Register(Methods.ConfigUpdate, (parameters, _) =>
        {
            var config = ParamsReader.ReadConfigUpdate(parameters);
            // Invalidate work queued under the previous rules before installing new configuration.
            Interlocked.Increment(ref _policyGeneration);
            Interlocked.Exchange(ref _probeTimer, null)?.Dispose();
            if (config.Selection is { } selection)
            {
                _reader.Strategy = selection.Strategy;
            }

            if (config.Apps is { } apps)
            {
                _reader.Rules = new AppRuleSet(apps.DefaultMode, apps.Rules);
                _reader.ResetDuplicates();
            }

            if (config.Detection is { } detection)
            {
                _reader.Detection = detection;
            }

            if (config.Hotkey is { } hotkey)
            {
                var status = _hotkey.Apply(hotkey);
                Log(status.Registered || !status.Enabled ? "info" : "warn", "Hotkey configured", new Dictionary<string, object?>
                {
                    ["accelerator"] = status.Accelerator,
                    ["registered"] = status.Registered,
                    ["errorCode"] = status.ErrorCode,
                });
            }

            if (config.AutoDetect is { } autoDetect)
            {
                var error = _mouse.SetEnabled(autoDetect.Enabled);
                _autoDetect = new AutoDetectStatus(autoDetect.Enabled, _mouse.IsActive, error);
                Log(error is null ? "info" : "warn", "Selection auto-detect configured", new Dictionary<string, object?>
                {
                    ["enabled"] = autoDetect.Enabled,
                    ["active"] = _mouse.IsActive,
                });
            }

            return Task.FromResult<object?>(new ConfigUpdateResult(_hotkey.Status, _autoDetect, _reader.Strategy, _reader.Rules.Count));
        });

        _server.Register(Methods.SelectionCapture, async (parameters, _) =>
        {
            var request = ParamsReader.ReadSelectionCapture(parameters);
            var result = await _worker.RunCapture(() => _reader.Capture(request.Trigger), () => SelectionReader.Busy(request.Trigger))
                .ConfigureAwait(false);
            LogCapture(result);
            return result;
        });

        _server.Register(Methods.ClipboardCopy, async (parameters, _) =>
        {
            var request = ParamsReader.ReadClipboardCopy(parameters);
            var copied = await _worker.RunCapture(() =>
            {
                try
                {
                    _vault.WriteUnicodeText(request.Text);
                    return true;
                }
                catch (ClipboardException)
                {
                    return false;
                }
            }, () => false).ConfigureAwait(false);
            Log(copied ? "info" : "warn", "Clipboard copy", new Dictionary<string, object?> { ["length"] = request.Text.Length, ["copied"] = copied });
            return new ClipboardCopyResult(copied, request.Text.Length);
        });

        _server.Register(Methods.TextReplace, async (parameters, _) =>
        {
            var request = ParamsReader.ReadTextReplace(parameters);
            var result = await _worker
                .RunCapture(
                    () =>
                    {
                        try
                        {
                            return _replacer.Replace(request);
                        }
                        catch (Exception ex)
                        {
                            Log("warn", "Text replace error", new Dictionary<string, object?> { ["error"] = ex.GetType().Name });
                            return new TextReplaceResult(ReplaceOutcome.Failed, null, null, FailureCodes.InternalError);
                        }
                    },
                    () => new TextReplaceResult(ReplaceOutcome.Cancelled, null, null, FailureCodes.Busy))
                .ConfigureAwait(false);
            Log("info", "Text replace", new Dictionary<string, object?>
            {
                ["outcome"] = result.Outcome,
                ["method"] = result.Method,
                ["clipboardRestore"] = result.ClipboardRestore,
                ["reason"] = result.Reason,
                ["replacementLength"] = request.Replacement.Length,
                ["sessionId"] = request.SessionId,
            });
            return result;
        });

        _server.Register(Methods.WindowFocus, async (parameters, _) =>
        {
            var request = ParamsReader.ReadWindowFocus(parameters);
            // On the capture worker, so it never overlaps a capture or an Apply.
            var result = await _worker.RunCapture(() => _focus.Move(request), () => new WindowFocusResult(false, FailureCodes.Busy))
                .ConfigureAwait(false);
            Log(result.Moved ? "info" : "warn", "Keyboard focus", new Dictionary<string, object?>
            {
                ["moved"] = result.Moved,
                ["reason"] = result.Reason,
            });
            return result;
        });

        _server.Register(Methods.Shutdown, (_, _) =>
        {
            _log.Info("Shutdown requested");
            _window.Quit();
            return Task.FromResult<object?>(new { stopping = true });
        });
    }

    private void OnHotkey()
    {
        var generation = Volatile.Read(ref _policyGeneration);
        _ = _worker.RunCapture(() => generation == Volatile.Read(ref _policyGeneration)
                ? _reader.Capture("hotkey") : SelectionReader.Busy("hotkey"), () => SelectionReader.Busy("hotkey"))
            .ContinueWith(task =>
            {
                if (generation != Volatile.Read(ref _policyGeneration)) return;
                var result = task.IsCompletedSuccessfully
                    ? task.Result
                    : SelectionReader.Busy("hotkey") with { Failure = SelectionFailure.Of(FailureCodes.InternalError) };
                LogCapture(result);
                _server.Notify(Methods.SelectionDetected, result);
            }, TaskScheduler.Default);
    }

    /// <summary>
    /// Runs on the mouse-hook thread: only schedules work. After the settle delay (default 250 ms) the probe
    /// runs on the capture worker. A newer gesture replaces a pending one (debounce).
    /// </summary>
    private void OnGesture(SelectionGesture gesture)
    {
        var generation = Volatile.Read(ref _policyGeneration);
        var delay = TimeSpan.FromMilliseconds(_reader.Detection.SettleDelayMs);
        var timer = new Timer(_ => _worker.QueueProbe(() =>
        {
            if (generation != Volatile.Read(ref _policyGeneration)) return;
            var (available, record) = _reader.Probe(gesture);
            if (generation != Volatile.Read(ref _policyGeneration)) return;
            if (record is not null)
            {
                _server.Notify(Methods.SelectionProbe, record);
            }

            if (available is not null)
            {
                _server.Notify(Methods.SelectionAvailable, available);
            }
        }), null, delay, Timeout.InfiniteTimeSpan);
        Interlocked.Exchange(ref _probeTimer, timer)?.Dispose();
    }

    /// <summary>Metadata only: never the selected text.</summary>
    private void LogCapture(SelectionDetectedParams result) =>
        Log(result.Status == "ok" ? "info" : "warn", "Selection capture", new Dictionary<string, object?>
        {
            ["captureId"] = result.CaptureId,
            ["trigger"] = result.Trigger,
            ["status"] = result.Status,
            ["method"] = result.Method?.ToString().ToLowerInvariant(),
            ["failure"] = result.Failure?.Code,
            ["process"] = result.App?.ProcessName,
            ["textLength"] = result.TextLength,
            ["latencyMs"] = result.LatencyMs,
            ["clipboardRestore"] = result.Clipboard?.RestoreStatus,
        });

    private void Log(string level, string message, IReadOnlyDictionary<string, object?>? data = null)
    {
        switch (level)
        {
            case "error":
                _log.Error(message, data);
                break;
            case "warn":
                _log.Warn(message, data);
                break;
            default:
                _log.Info(message, data);
                break;
        }
    }

    /// <summary>Exit if Electron dies without closing our stdin (belt and braces with EOF detection).</summary>
    private void StartParentWatchdog()
    {
        if (_options.ParentProcessId is not { } parentPid)
        {
            return;
        }

        try
        {
            var parent = _parent = Process.GetProcessById(parentPid);
            parent.EnableRaisingEvents = true;
            parent.Exited += (_, _) =>
            {
                _stderr.WriteLine("Parent process exited; shutting down");
                _window.Quit();
            };
        }
        catch (ArgumentException)
        {
            _window.Quit(); // Parent already gone.
        }
    }

    public void Dispose()
    {
        Interlocked.Exchange(ref _parent, null)?.Dispose();
        _probeTimer?.Dispose();
        _voice.Dispose();
        _mouse.Dispose();
        _hotkey.Dispose();
        _worker.Dispose();
        _uia.Dispose();
        _server.Dispose();
        _window.Dispose();
    }
}

/// <summary>Command-line options.</summary>
internal sealed record AgentOptions(int? ParentProcessId)
{
    public static AgentOptions Parse(IReadOnlyList<string> args)
    {
        int? parent = null;
        for (var i = 0; i < args.Count - 1; i++)
        {
            if (args[i] == "--parent-pid" && int.TryParse(args[i + 1], out var pid) && pid > 0)
            {
                parent = pid;
            }
        }

        return new AgentOptions(parent);
    }
}
