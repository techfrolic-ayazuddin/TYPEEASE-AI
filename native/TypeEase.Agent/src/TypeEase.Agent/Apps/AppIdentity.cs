using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Serialization;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Security;
using Windows.Win32.System.Threading;

namespace TypeEase.Agent.Apps;

/// <summary>Identity of the application that owns a window.</summary>
internal sealed record AppIdentity(
    [property: JsonIgnore] nint Hwnd,
    uint ProcessId,
    string ProcessName,
    string? ExecutablePath,
    string WindowClass,
    bool? IsElevated,
    string? AppName = null)
{
    private static readonly System.Collections.Concurrent.ConcurrentDictionary<string, string?> AppNames = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Product name from the executable's version resource (e.g. "Google Chrome"), cached per path.</summary>
    private static string? ReadAppName(string? path) => path is null ? null : AppNames.GetOrAdd(path, static p =>
    {
        try
        {
            var info = FileVersionInfo.GetVersionInfo(p);
            var name = string.IsNullOrWhiteSpace(info.FileDescription) ? info.ProductName : info.FileDescription;
            return string.IsNullOrWhiteSpace(name) ? null : name.Trim();
        }
        catch (Exception)
        {
            return null;
        }
    });

    /// <summary>Window handle as hex for diagnostics/JSON (handles are not secrets).</summary>
    public string WindowHandle => $"0x{Hwnd:X}";

    public static AppIdentity? FromForegroundWindow() => FromWindow(PInvoke.GetForegroundWindow());

    public static unsafe AppIdentity? FromWindow(HWND hwnd)
    {
        if (hwnd.IsNull || !PInvoke.IsWindow(hwnd))
        {
            return null;
        }

        uint pid;
        if (PInvoke.GetWindowThreadProcessId(hwnd, &pid) == 0 || pid == 0)
        {
            return null;
        }

        var windowClass = GetWindowClass(hwnd);
        var path = GetExecutablePath(pid);
        var name = path is not null ? Path.GetFileName(path) : GetProcessNameFallback(pid);
        return new AppIdentity(hwnd, pid, name ?? "unknown", path, windowClass, GetElevation(pid), ReadAppName(path));
    }

    public static uint GetWindowProcessId(HWND hwnd)
    {
        unsafe
        {
            uint pid;
            return PInvoke.GetWindowThreadProcessId(hwnd, &pid) == 0 ? 0 : pid;
        }
    }

    /// <summary>Executable file name of a process (e.g. "msedgewebview2.exe"), or null when it cannot be read.</summary>
    public static string? ProcessNameOf(uint pid)
    {
        var path = GetExecutablePath(pid);
        return path is not null ? Path.GetFileName(path) : GetProcessNameFallback(pid);
    }

    private static unsafe string GetWindowClass(HWND hwnd)
    {
        const int capacity = 256;
        var buffer = stackalloc char[capacity];
        var length = PInvoke.GetClassName(hwnd, buffer, capacity);
        return length > 0 ? new string(buffer, 0, length) : string.Empty;
    }

    private static unsafe string? GetExecutablePath(uint pid)
    {
        var process = PInvoke.OpenProcess(PROCESS_ACCESS_RIGHTS.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process.IsNull)
        {
            return null; // Exited, protected, or access denied.
        }

        try
        {
            const int capacity = 1024;
            var buffer = stackalloc char[capacity];
            uint size = capacity;
            return PInvoke.QueryFullProcessImageName(process, PROCESS_NAME_FORMAT.PROCESS_NAME_WIN32, buffer, &size)
                ? new string(buffer, 0, (int)size)
                : null;
        }
        finally
        {
            PInvoke.CloseHandle(process);
        }
    }

    private static string? GetProcessNameFallback(uint pid)
    {
        try
        {
            using var process = Process.GetProcessById((int)pid);
            return process.ProcessName + ".exe";
        }
        catch (ArgumentException)
        {
            return null; // Process exited while we were inspecting it.
        }
        catch (InvalidOperationException)
        {
            return null;
        }
    }

    /// <summary>True/false when the token can be read; null when access is denied (typically elevated or protected).</summary>
    public static unsafe bool? GetElevation(uint pid)
    {
        var process = PInvoke.OpenProcess(PROCESS_ACCESS_RIGHTS.PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (process.IsNull)
        {
            return null;
        }

        try
        {
            return GetElevation(process);
        }
        finally
        {
            PInvoke.CloseHandle(process);
        }
    }

    public static unsafe bool? GetElevation(HANDLE process)
    {
        HANDLE token;
        if (!PInvoke.OpenProcessToken(process, TOKEN_ACCESS_MASK.TOKEN_QUERY, &token))
        {
            return null;
        }

        try
        {
            TOKEN_ELEVATION elevation;
            uint returned;
            return PInvoke.GetTokenInformation(
                token, TOKEN_INFORMATION_CLASS.TokenElevation, &elevation, (uint)sizeof(TOKEN_ELEVATION), &returned)
                ? elevation.TokenIsElevated != 0
                : null;
        }
        finally
        {
            PInvoke.CloseHandle(token);
        }
    }

    public static bool IsCurrentProcessElevated() => GetElevation(PInvoke.GetCurrentProcess()) == true;

    public static int LastError => Marshal.GetLastPInvokeError();
}
