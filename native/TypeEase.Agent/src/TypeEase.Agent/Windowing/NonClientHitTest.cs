using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.UI.WindowsAndMessaging;

namespace TypeEase.Agent.Windowing;

/// <summary>
/// Asks the window under a point which part of it is there (WM_NCHITTEST). Used on a worker thread (never in
/// the hook) to ignore gestures that started on a title bar, scrollbar or border: window moves, resizes and
/// scrollbar drags are not text selections.
/// </summary>
internal static unsafe class NonClientHitTest
{
    private const int HtCaption = 2, HtSysMenu = 3, HtHScroll = 6, HtVScroll = 7, HtMinButton = 8, HtMaxButton = 9,
        HtLeft = 10, HtBorder = 18, HtClose = 20, HtHelp = 21;

    /// <summary>The hit-test code, or null if the window did not answer within the timeout.</summary>
    public static int? At(int x, int y)
    {
        var hwnd = PInvoke.WindowFromPoint(new System.Drawing.Point(x, y));
        if (hwnd.IsNull)
        {
            return null;
        }

        // WM_NCHITTEST coordinates are interpreted in the target window's DPI context. A DPI-unaware app
        // (e.g. Word 2010) on a scaled monitor expects logical, not physical, pixels.
        var point = new System.Drawing.Point(x, y);
        if (OperatingSystem.IsWindowsVersionAtLeast(10)) // API needs 8.1+; TypeEase AI targets Windows 10/11
        {
            PInvoke.PhysicalToLogicalPointForPerMonitorDPI(hwnd, ref point);
        }
        var lParam = (nint)(((point.Y & 0xFFFF) << 16) | (point.X & 0xFFFF));
        nuint result;
        var ok = PInvoke.SendMessageTimeout(hwnd, PInvoke.WM_NCHITTEST, default, new LPARAM(lParam),
            SEND_MESSAGE_TIMEOUT_FLAGS.SMTO_ABORTIFHUNG, 150, &result);
        return ok.Value == 0 ? null : (short)(ushort)result;
    }

    /// <summary>True for title bar, window buttons, scrollbars and borders.</summary>
    public static bool IsNonClient(int code) =>
        code is HtCaption or HtSysMenu or HtHScroll or HtVScroll or HtMinButton or HtMaxButton or HtClose or HtHelp ||
        code is >= HtLeft and <= HtBorder;
}
