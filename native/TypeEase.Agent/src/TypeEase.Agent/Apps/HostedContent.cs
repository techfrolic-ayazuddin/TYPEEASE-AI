using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;
using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Apps;

internal static class HostedContent
{
    // Anchor the focused UIA element to its own nearest window-bearing ancestor.
    public static bool Accept(uint focusedPid, uint targetPid, bool insideTarget, uint anchorPid, string? processName)
        => focusedPid != 0 && targetPid != 0 && insideTarget && anchorPid == focusedPid
            && processName is not null && SecurityFilter.BlockedProcessReason(processName.ToLowerInvariant()) is null;

    public static bool IsHostedIn(uint focusedPid, AppIdentity target, nint anchor)
    {
        if (anchor == 0 || focusedPid == 0) return false;
        var hwnd = (HWND)anchor;
        var root = PInvoke.GetAncestor(hwnd, GET_ANCESTOR_FLAGS.GA_ROOT);
        return Accept(focusedPid, target.ProcessId, root == (HWND)target.Hwnd,
            AppIdentity.GetWindowProcessId(hwnd), focusedPid == target.ProcessId ? target.ProcessName : AppIdentity.ProcessNameOf(focusedPid));
    }
}
