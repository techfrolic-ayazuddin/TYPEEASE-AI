using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;
using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Apps;

/// <summary>
/// Embedded content: in WebView2/CEF apps the focused element belongs to a renderer process whose window is a
/// child of the app's top-level window (new Teams: ms-teams.exe hosts msedgewebview2.exe). Such focus counts as
/// the app's own; focus in an unrelated process still does not.
/// </summary>
internal static class HostedContent
{
    /// <summary>Upper bound on descendant windows inspected (Teams has ~25).</summary>
    public const int MaxWindows = 2048;

    /// <summary>Pure decision, unit tested.</summary>
    /// <param name="focusedProcessName">Executable name of the focused element's process, if known.</param>
    public static bool Accept(uint focusedPid, uint targetPid, IEnumerable<uint> descendantWindowPids, string? focusedProcessName)
    {
        if (focusedPid == 0 || focusedPid == targetPid)
        {
            return true;
        }

        // A terminal or password manager embedded in another window stays blocked.
        if (focusedProcessName is null || SecurityFilter.BlockedProcessReason(focusedProcessName.ToLowerInvariant()) is not null)
        {
            return false;
        }

        return descendantWindowPids.Contains(focusedPid);
    }

    /// <summary>True when <paramref name="focusedPid"/> is the target's process or owns a window inside the target's window.</summary>
    public static bool IsHostedIn(uint focusedPid, AppIdentity target)
    {
        if (focusedPid == 0 || focusedPid == target.ProcessId)
        {
            return true;
        }

        return Accept(focusedPid, target.ProcessId, DescendantPids((HWND)target.Hwnd), AppIdentity.ProcessNameOf(focusedPid));
    }

    /// <summary>Process ids of all descendant windows (depth-first through GetWindow, no callbacks).</summary>
    private static IEnumerable<uint> DescendantPids(HWND top)
    {
        var stack = new Stack<HWND>();
        var first = PInvoke.GetWindow(top, GET_WINDOW_CMD.GW_CHILD);
        if (!first.IsNull)
        {
            stack.Push(first);
        }

        var visited = 0;
        while (stack.Count > 0 && visited++ < MaxWindows)
        {
            var hwnd = stack.Pop();
            var next = PInvoke.GetWindow(hwnd, GET_WINDOW_CMD.GW_HWNDNEXT);
            if (!next.IsNull)
            {
                stack.Push(next);
            }

            var child = PInvoke.GetWindow(hwnd, GET_WINDOW_CMD.GW_CHILD);
            if (!child.IsNull)
            {
                stack.Push(child);
            }

            yield return AppIdentity.GetWindowProcessId(hwnd);
        }
    }
}
