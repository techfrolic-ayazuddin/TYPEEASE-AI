using System.Runtime.InteropServices;
using TypeEase.Agent.Apps;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.Accessibility;
using Windows.Win32.UI.WindowsAndMessaging;

namespace TypeEase.Agent.Hooks;

/// <summary>
/// Low-level mouse hook (WH_MOUSE_LL) plus a foreground-change WinEvent hook, on a DEDICATED thread with its
/// own message loop (so neither the main message loop nor captures can delay mouse input system-wide).
/// The hook reads button events and screen coordinates only; never keys or content. Callbacks only record
/// state and raise events whose handlers must return immediately (they queue work elsewhere).
/// </summary>
internal sealed unsafe class MouseSelectionWatcher : IDisposable
{
    private static MouseSelectionWatcher? _instance;

    private readonly int _ignoredProcessId;
    private readonly GestureTracker _tracker;
    private readonly object _gate = new();
    private Thread? _thread;
    private uint _threadId;
    private HHOOK _hook;
    private HWINEVENTHOOK _winEvent;
    private nint _downWindow;
    private (int, int, int, int) _downRect;

    /// <summary>Selection gesture finished over a window not owned by <c>ignoredProcessId</c>.</summary>
    public event Action<SelectionGesture>? Gesture;

    /// <summary>Any mouse button pressed (physical screen pixels).</summary>
    public event Action<int, int, string>? PointerDown;

    /// <summary>The foreground window changed (handle).</summary>
    public event Action<nint>? ForegroundChanged;

    public MouseSelectionWatcher(int ignoredProcessId)
    {
        _ignoredProcessId = ignoredProcessId;
        var drag = Math.Max(Math.Max(PInvoke.GetSystemMetrics(SYSTEM_METRICS_INDEX.SM_CXDRAG),
            PInvoke.GetSystemMetrics(SYSTEM_METRICS_INDEX.SM_CYDRAG)), GestureSettings.MinDragPx);
        _tracker = new GestureTracker(new GestureSettings(
            drag,
            GestureSettings.MinDragDurationMs,
            PInvoke.GetDoubleClickTime(),
            Math.Max(PInvoke.GetSystemMetrics(SYSTEM_METRICS_INDEX.SM_CXDOUBLECLK), 4),
            Math.Max(PInvoke.GetSystemMetrics(SYSTEM_METRICS_INDEX.SM_CYDOUBLECLK), 4)));
    }

    public bool IsActive
    {
        get
        {
            lock (_gate)
            {
                return _thread is not null && !_hook.IsNull;
            }
        }
    }

    /// <summary>Start or stop the hook thread. Returns an error message on failure.</summary>
    public string? SetEnabled(bool enabled)
    {
        lock (_gate)
        {
            if (enabled == (_thread is not null))
            {
                return null;
            }

            if (!enabled)
            {
                StopLocked();
                return null;
            }

            string? error = null;
            using var ready = new ManualResetEventSlim();
            _instance = this;
            _thread = new Thread(() => Loop(ready, e => error = e)) { IsBackground = true, Name = "mouse-hook" };
            _thread.Start();
            if (!ready.Wait(TimeSpan.FromSeconds(2)))
            {
                error = "Mouse hook thread did not start";
            }

            if (error is not null)
            {
                StopLocked();
            }

            return error;
        }
    }

    private void Loop(ManualResetEventSlim ready, Action<string> fail)
    {
        _threadId = PInvoke.GetCurrentThreadId();
        _hook = PInvoke.SetWindowsHookEx(WINDOWS_HOOK_ID.WH_MOUSE_LL, &HookProc, PInvoke.GetModuleHandle((char*)null), 0);
        if (_hook.IsNull)
        {
            fail($"SetWindowsHookEx failed ({Marshal.GetLastPInvokeError()})");
            ready.Set();
            return;
        }

        _winEvent = PInvoke.SetWinEventHook(PInvoke.EVENT_SYSTEM_FOREGROUND, PInvoke.EVENT_SYSTEM_FOREGROUND, HMODULE.Null,
            &WinEventProc, 0, 0, PInvoke.WINEVENT_OUTOFCONTEXT | PInvoke.WINEVENT_SKIPOWNPROCESS);
        ready.Set();

        try
        {
            MSG msg;
            while (PInvoke.GetMessage(&msg, HWND.Null, 0, 0).Value > 0)
            {
                PInvoke.TranslateMessage(&msg);
                PInvoke.DispatchMessage(&msg);
            }
        }
        finally
        {
            if (!_winEvent.IsNull)
            {
                PInvoke.UnhookWinEvent(_winEvent);
                _winEvent = default;
            }

            PInvoke.UnhookWindowsHookEx(_hook);
            _hook = HHOOK.Null;
        }
    }

    private void StopLocked()
    {
        var thread = _thread;
        if (thread is null)
        {
            return;
        }

        if (_threadId != 0)
        {
            PInvoke.PostThreadMessage(_threadId, PInvoke.WM_QUIT, default, default);
        }

        thread.Join(TimeSpan.FromSeconds(2));
        _thread = null;
        _threadId = 0;
    }

    [UnmanagedCallersOnly(CallConvs = [typeof(System.Runtime.CompilerServices.CallConvStdcall)])]
    private static LRESULT HookProc(int code, WPARAM wParam, LPARAM lParam)
    {
        try
        {
            if (code >= 0 && _instance is { } watcher)
            {
                var info = (MSLLHOOKSTRUCT*)lParam.Value;
                watcher.OnMouse((uint)wParam.Value, info->pt.X, info->pt.Y, info->time);
            }
        }
        catch
        {
            // Never let an exception escape a hook procedure.
        }

        return PInvoke.CallNextHookEx(HHOOK.Null, code, wParam, lParam);
    }

    [UnmanagedCallersOnly(CallConvs = [typeof(System.Runtime.CompilerServices.CallConvStdcall)])]
    private static void WinEventProc(HWINEVENTHOOK hook, uint eventType, HWND hwnd, int idObject, int idChild, uint thread, uint time)
    {
        try
        {
            if (eventType == PInvoke.EVENT_SYSTEM_FOREGROUND && _instance is { } watcher)
            {
                watcher.ForegroundChanged?.Invoke(hwnd);
            }
        }
        catch
        {
        }
    }

    private void OnMouse(uint message, int x, int y, uint time)
    {
        switch (message)
        {
            case PInvoke.WM_LBUTTONDOWN:
                _tracker.OnLeftDown(x, y, time);
                (_downWindow, _downRect) = TopLevelWindowAt(x, y); // cheap: no messages to other processes
                PointerDown?.Invoke(x, y, "left");
                break;
            case PInvoke.WM_RBUTTONDOWN:
                PointerDown?.Invoke(x, y, "right");
                break;
            case PInvoke.WM_MBUTTONDOWN:
                PointerDown?.Invoke(x, y, "middle");
                break;
            case PInvoke.WM_LBUTTONUP:
                if (_tracker.OnLeftUp(x, y, time) is { } gesture && !IsOverIgnoredProcess(x, y))
                {
                    Gesture?.Invoke(gesture with { DownWindow = _downWindow, DownWindowRect = _downRect });
                }

                break;
        }
    }

    /// <summary>Top-level window under a point and its current rectangle.</summary>
    public static (nint Window, (int, int, int, int) Rect) TopLevelWindowAt(int x, int y)
    {
        var hwnd = PInvoke.WindowFromPoint(new System.Drawing.Point(x, y));
        if (hwnd.IsNull)
        {
            return (0, default);
        }

        var root = PInvoke.GetAncestor(hwnd, GET_ANCESTOR_FLAGS.GA_ROOT);
        return root.IsNull ? (0, default) : (root, WindowRect(root));
    }

    public static (int, int, int, int) WindowRect(HWND hwnd) =>
        PInvoke.GetWindowRect(hwnd, out var r) ? (r.left, r.top, r.right, r.bottom) : default;

    /// <summary>Skip gestures over TypeEase AI's own windows (main window, selection button).</summary>
    private bool IsOverIgnoredProcess(int x, int y)
    {
        var hwnd = PInvoke.WindowFromPoint(new System.Drawing.Point(x, y));
        return !hwnd.IsNull && AppIdentity.GetWindowProcessId(hwnd) == (uint)_ignoredProcessId;
    }

    public void Dispose()
    {
        lock (_gate)
        {
            StopLocked();
        }

        if (ReferenceEquals(_instance, this))
        {
            _instance = null;
        }
    }
}
