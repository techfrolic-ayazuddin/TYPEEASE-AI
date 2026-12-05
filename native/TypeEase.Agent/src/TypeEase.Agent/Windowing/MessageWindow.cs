using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace TypeEase.Agent.Windowing;

/// <summary>
/// Message-only window (HWND_MESSAGE) plus the Win32 message loop for the thread that creates it.
/// Owns hotkey registration and serves as the clipboard owner window, so its thread must keep pumping.
/// Work from other threads is marshalled in with <see cref="Post"/> / <see cref="Invoke{T}"/>.
/// </summary>
internal sealed unsafe class MessageWindow : IDisposable
{
    private const uint WmInvoke = PInvoke.WM_APP + 1;
    private static readonly ConcurrentDictionary<nint, MessageWindow> Windows = new();
    private static readonly string ClassName = $"TypeEase.Agent.MessageWindow.{Environment.ProcessId}";
    private static int _classRegistered;

    private readonly ConcurrentQueue<Action> _queue = new();
    private readonly uint _threadId;
    private bool _disposed;

    public HWND Handle { get; }

    /// <summary>Raised on the window thread with the hotkey id.</summary>
    public event Action<int>? HotkeyPressed;

    public MessageWindow()
    {
        _threadId = PInvoke.GetCurrentThreadId();
        var instance = PInvoke.GetModuleHandle((char*)null);
        EnsureClassRegistered(instance);

        fixed (char* className = ClassName)
        fixed (char* title = "TypeEase.Agent")
        {
            Handle = PInvoke.CreateWindowEx(
                0, className, title, 0, 0, 0, 0, 0, HWND.HWND_MESSAGE, HMENU.Null, instance, null);
        }

        if (Handle.IsNull)
        {
            throw new InvalidOperationException($"CreateWindowEx failed ({Marshal.GetLastPInvokeError()})");
        }

        Windows[Handle] = this;
    }

    public bool IsOwnerThread => PInvoke.GetCurrentThreadId() == _threadId;

    /// <summary>Run the message loop until <see cref="Quit"/> (WM_QUIT).</summary>
    public void Run()
    {
        MSG msg;
        while (PInvoke.GetMessage(&msg, HWND.Null, 0, 0).Value > 0)
        {
            PInvoke.TranslateMessage(&msg);
            PInvoke.DispatchMessage(&msg);
        }
    }

    /// <summary>Queue work onto the window thread.</summary>
    public void Post(Action action)
    {
        _queue.Enqueue(action);
        PInvoke.PostMessage(Handle, WmInvoke, default, default);
    }

    /// <summary>Run <paramref name="func"/> on the window thread and wait for the result.</summary>
    public T Invoke<T>(Func<T> func, TimeSpan timeout)
    {
        if (IsOwnerThread)
        {
            return func();
        }

        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        Post(() =>
        {
            try
            {
                tcs.SetResult(func());
            }
            catch (Exception ex)
            {
                tcs.SetException(ex);
            }
        });

        if (!tcs.Task.Wait(timeout))
        {
            throw new TimeoutException("Window thread did not respond");
        }

        return tcs.Task.Result;
    }

    /// <summary>Close the window; WM_DESTROY posts WM_QUIT and <see cref="Run"/> returns.</summary>
    public void Quit() => PInvoke.PostMessage(Handle, PInvoke.WM_CLOSE, default, default);

    private LRESULT WndProc(HWND hwnd, uint msg, WPARAM wParam, LPARAM lParam)
    {
        switch (msg)
        {
            case PInvoke.WM_HOTKEY:
                HotkeyPressed?.Invoke((int)wParam.Value);
                return new LRESULT(0);
            case WmInvoke:
                while (_queue.TryDequeue(out var action))
                {
                    action();
                }

                return new LRESULT(0);
            case PInvoke.WM_CLOSE:
                PInvoke.DestroyWindow(hwnd);
                return new LRESULT(0);
            case PInvoke.WM_DESTROY:
                Windows.TryRemove(hwnd, out _);
                PInvoke.PostQuitMessage(0);
                return new LRESULT(0);
            default:
                return PInvoke.DefWindowProc(hwnd, msg, wParam, lParam);
        }
    }

    [UnmanagedCallersOnly(CallConvs = [typeof(System.Runtime.CompilerServices.CallConvStdcall)])]
    private static LRESULT StaticWndProc(HWND hwnd, uint msg, WPARAM wParam, LPARAM lParam)
    {
        try
        {
            return Windows.TryGetValue(hwnd, out var window)
                ? window.WndProc(hwnd, msg, wParam, lParam)
                : PInvoke.DefWindowProc(hwnd, msg, wParam, lParam);
        }
        catch (Exception ex)
        {
            Console.Error.WriteLine($"{{\"level\":\"error\",\"message\":\"WndProc exception {ex.GetType().Name}\"}}");
            return new LRESULT(0);
        }
    }

    private static void EnsureClassRegistered(HINSTANCE instance)
    {
        if (Interlocked.Exchange(ref _classRegistered, 1) == 1)
        {
            return;
        }

        fixed (char* className = ClassName)
        {
            var wc = new WNDCLASSEXW
            {
                cbSize = (uint)sizeof(WNDCLASSEXW),
                lpfnWndProc = &StaticWndProc,
                hInstance = instance,
                lpszClassName = className,
            };

            if (PInvoke.RegisterClassEx(&wc) == 0)
            {
                throw new InvalidOperationException($"RegisterClassEx failed ({Marshal.GetLastPInvokeError()})");
            }
        }
    }

    public void Dispose()
    {
        if (_disposed)
        {
            return;
        }

        _disposed = true;
        if (PInvoke.IsWindow(Handle))
        {
            if (IsOwnerThread)
            {
                PInvoke.DestroyWindow(Handle);
            }
            else
            {
                Quit();
            }
        }
    }
}
