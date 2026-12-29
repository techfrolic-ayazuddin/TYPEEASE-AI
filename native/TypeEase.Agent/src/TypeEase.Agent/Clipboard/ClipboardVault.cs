using System.Runtime.InteropServices;
using Windows.Win32;
using Windows.Win32.Foundation;
using Windows.Win32.Graphics.Gdi;
using Windows.Win32.System.Memory;
using Windows.Win32.System.Ole;

namespace TypeEase.Agent.Clipboard;

/// <summary>
/// Snapshots and restores the Windows clipboard (Win32 API).
/// Preserves every HGLOBAL format (Unicode text, HTML Format, DIB/DIBV5/PNG images, RTF, files...) and
/// enhanced metafiles. GDI-handle formats that Windows synthesises from these (CF_BITMAP, CF_PALETTE,
/// CF_METAFILEPICT), owner-display and private formats are skipped.
/// The owner window must belong to a thread that pumps messages.
/// </summary>
internal sealed unsafe class ClipboardVault(HWND owner)
{
    /// <summary>Refuse to snapshot (and therefore to use the clipboard fallback) above this size.</summary>
    public const long MaxSnapshotBytes = 256L * 1024 * 1024;

    private const uint CfBitmap = 2, CfMetafilePict = 3, CfDib = 8, CfPalette = 9,
        CfUnicodeText = 13, CfEnhMetafile = 14, CfOwnerDisplay = 0x80, CfDspText = 0x81,
        CfDspBitmap = 0x82, CfDspMetafilePict = 0x83, CfDspEnhMetafile = 0x8E, CfPrivateFirst = 0x200,
        CfGdiObjLast = 0x3FF;

    private static readonly uint CfCanIncludeInHistory = RegisterFormat("CanIncludeInClipboardHistory");
    private static readonly uint CfCanUploadToCloud = RegisterFormat("CanUploadToCloudClipboard");
    private static readonly uint CfExcludeFromMonitor = RegisterFormat("ExcludeClipboardContentFromMonitorProcessing");

    public static uint SequenceNumber => PInvoke.GetClipboardSequenceNumber();

    // Windows opens the clipboard itself about 20-55 ms after every change (Explorer, clipboard history). An editor
    // that handles Ctrl+V in that moment cannot open it and drops the paste without any error.
    internal static readonly TimeSpan SettleTime = TimeSpan.FromMilliseconds(100);
    internal static readonly TimeSpan SettleLimit = TimeSpan.FromMilliseconds(400);
    private static readonly TimeSpan SettlePause = TimeSpan.FromMilliseconds(10);

    /// <summary>
    /// Call right after staging text and before the final target check. Only waits and looks: it never opens the
    /// clipboard. False means another program kept it open, so the caller must not paste.
    /// </summary>
    public static bool WaitUntilFree()
    {
        var clock = System.Diagnostics.Stopwatch.StartNew();
        return WaitUntilFree(() => PInvoke.GetOpenClipboardWindow() != default, Thread.Sleep, () => clock.Elapsed);
    }

    internal static bool WaitUntilFree(Func<bool> open, Action<TimeSpan> wait, Func<TimeSpan> elapsed)
    {
        while (elapsed() < SettleTime || open())
        {
            if (elapsed() >= SettleLimit) return false;
            wait(SettlePause);
        }
        return true;
    }

    /// <summary>Copy every preservable format. Throws <see cref="ClipboardException"/> on failure.</summary>
    public ClipboardSnapshot Snapshot(long maxBytes = MaxSnapshotBytes)
    {
        using var session = Open();
        var sequence = PInvoke.GetClipboardSequenceNumber();
        var formats = new List<uint>();
        uint format = 0;
        while ((format = PInvoke.EnumClipboardFormats(format)) != 0)
        {
            formats.Add(format);
        }

        var keep = SynthesisPlan.FormatsToKeep(formats);
        var items = new List<ClipboardItem>();
        var skipped = new List<uint>();
        long total = 0;

        foreach (var f in formats)
        {
            if (!keep.Contains(f) || IsNonHGlobalFormat(f))
            {
                skipped.Add(f);
                continue;
            }

            // An original CF_BITMAP (GDI handle) is preserved as its DIB; Windows re-synthesises the bitmap.
            var item = f switch
            {
                CfEnhMetafile => ReadEnhMetafile(),
                CfBitmap => ReadHGlobal(CfDib),
                _ => ReadHGlobal(f),
            };
            if (item is null)
            {
                skipped.Add(f);
                continue;
            }

            if (f == CfBitmap)
            {
                item = item with { Format = CfDib };
            }

            total += item.Data.Length;
            if (total > maxBytes)
            {
                throw new ClipboardException("clipboard-too-large", "Clipboard content is too large to preserve safely");
            }

            items.Add(item);
        }

        return new ClipboardSnapshot(items, skipped, sequence);
    }

    /// <summary>
    /// Put a snapshot back. Returns <see cref="RestoreOutcome.SkippedUserChanged"/> without touching the clipboard
    /// if its sequence number is no longer <paramref name="expectedSequence"/> (checked while the clipboard is open).
    /// </summary>
    public RestoreOutcome Restore(ClipboardSnapshot snapshot, uint? expectedSequence)
    {
        using var session = Open();
        if (expectedSequence is { } expected && !ClipboardPolicy.ShouldRestore(expected, PInvoke.GetClipboardSequenceNumber()))
        {
            return RestoreOutcome.SkippedUserChanged;
        }

        return RestoreWhileOpen(snapshot);
    }

    private static RestoreOutcome RestoreWhileOpen(ClipboardSnapshot snapshot)
    {
        if (!PInvoke.EmptyClipboard())
        {
            return RestoreOutcome.Failed;
        }

        var ok = true;
        foreach (var item in snapshot.Items)
        {
            var data = item.Format == CfDib ? DibNormalizer.ToBiRgbIfStandardBitfields(item.Data) : item.Data;
            ok &= item.Kind == ClipboardItemKind.EnhMetafile ? SetEnhMetafile(data) : SetHGlobal(item.Format, data);
        }

        if (!snapshot.IsEmpty)
        {
            // The original content is already in Win+V history; don't add a duplicate entry.
            SetHGlobal(CfCanIncludeInHistory, BitConverter.GetBytes(0));
            SetHGlobal(CfCanUploadToCloud, BitConverter.GetBytes(0));
        }

        return ok ? RestoreOutcome.Restored : RestoreOutcome.Failed;
    }

    /// <summary>Replace the clipboard with the given items (used by tests).</summary>
    public void Write(IEnumerable<ClipboardItem> items)
    {
        using var session = Open();
        PInvoke.EmptyClipboard();
        foreach (var item in items)
        {
            if (!(item.Kind == ClipboardItemKind.EnhMetafile ? SetEnhMetafile(item.Data) : SetHGlobal(item.Format, item.Data)))
            {
                throw new ClipboardException("clipboard-write-failed", $"SetClipboardData failed for format {item.Format}");
            }
        }
    }

    /// <summary>Replace the clipboard with Unicode text (user-initiated copy from the popup).</summary>
    public void WriteUnicodeText(string text)
    {
        using var session = Open();
        if (!PInvoke.EmptyClipboard() || !SetHGlobal(CfUnicodeText, System.Text.Encoding.Unicode.GetBytes(text + "\0")))
        {
            throw new ClipboardException("clipboard-write-failed", "Could not write to the clipboard");
        }
    }

    /// <summary>
    /// Put replacement text on the clipboard for an Apply paste, excluded from clipboard monitors, Win+V
    /// history and the cloud clipboard so the temporary text never lingers there. Returns the sequence
    /// number after our write, which <see cref="Restore"/> uses to detect a user copy during Apply.
    /// Win32 edit controls expect CRLF line endings on the clipboard.
    /// </summary>
    public uint WriteReplacementText(string text, ClipboardSnapshot? original = null)
    {
        using (Open())
        {
            if (original is not null && SequenceNumber != original.SequenceNumber)
                throw new ClipboardException("clipboard-changed", "Clipboard changed before paste");
            if (!PInvoke.EmptyClipboard())
            {
                throw new ClipboardException("clipboard-write-failed", "Could not clear the clipboard");
            }

            var normalized = NormalizeNewlines(text);
            if (!SetHGlobal(CfUnicodeText, System.Text.Encoding.Unicode.GetBytes(normalized + "\0")))
            {
                if (original is not null && RestoreWhileOpen(original) != RestoreOutcome.Restored)
                    throw new ClipboardException("clipboard-restore-failed", "Could not restore the clipboard");
                throw new ClipboardException("clipboard-write-failed", "Could not write the replacement text");
            }

            // Best-effort: on Windows versions without these formats SetClipboardData simply stores an unused blob.
            SetHGlobal(CfExcludeFromMonitor, [0]);
            SetHGlobal(CfCanIncludeInHistory, BitConverter.GetBytes(0));
            SetHGlobal(CfCanUploadToCloud, BitConverter.GetBytes(0));
        }

        // The sequence number only advances once the clipboard is closed, so read it after the session ends.
        using var verification = Open();
        if (PInvoke.GetClipboardOwner() != owner)
            throw new ClipboardException("clipboard-changed", "Clipboard changed after staging paste");
        return SequenceNumber;
    }

    /// <summary>CF_UNICODETEXT uses CRLF; collapse any CRLF/CR/LF mix to a single CRLF per break.</summary>
    public static string NormalizeNewlines(string text) =>
        System.Text.RegularExpressions.Regex.Replace(text, "\r\n?|\n", "\r\n");

    /// <summary>Read CF_UNICODETEXT, or null when absent.</summary>
    public string? ReadUnicodeText()
    {
        using var session = Open();
        var item = ReadHGlobal(CfUnicodeText);
        if (item is null)
        {
            return null;
        }

        var text = System.Text.Encoding.Unicode.GetString(item.Data);
        var nul = text.IndexOf('\0');
        return nul >= 0 ? text[..nul] : text;
    }

    public static uint RegisterFormat(string name)
    {
        fixed (char* p = name)
        {
            return PInvoke.RegisterClipboardFormat(p);
        }
    }

    public static bool IsPreservableForTests(uint format) => !IsNonHGlobalFormat(format);

    /// <summary>Formats whose data is a GDI handle or owner-private (not copyable HGLOBAL memory).</summary>
    private static bool IsNonHGlobalFormat(uint format) => format switch
    {
        CfMetafilePict or CfPalette => true,
        CfOwnerDisplay or CfDspText or CfDspBitmap or CfDspMetafilePict or CfDspEnhMetafile => true,
        >= CfPrivateFirst and <= CfGdiObjLast => true,
        _ => false, // CF_BITMAP is handled by SynthesisPlan (kept as its DIB); CF_ENHMETAFILE is copied as bits.
    };

    private static ClipboardItem? ReadHGlobal(uint format)
    {
        var handle = PInvoke.GetClipboardData(format);
        if (handle.IsNull)
        {
            return null;
        }

        var hglobal = (HGLOBAL)handle.Value;
        var size = (long)PInvoke.GlobalSize(hglobal);
        if (size <= 0)
        {
            return null;
        }

        var ptr = PInvoke.GlobalLock(hglobal);
        if (ptr is null)
        {
            return null;
        }

        try
        {
            var data = new byte[size];
            Marshal.Copy((nint)ptr, data, 0, (int)size);
            return new ClipboardItem(format, GetFormatName(format), ClipboardItemKind.HGlobal, data);
        }
        finally
        {
            PInvoke.GlobalUnlock(hglobal);
        }
    }

    private static ClipboardItem? ReadEnhMetafile()
    {
        var handle = PInvoke.GetClipboardData(CfEnhMetafile);
        if (handle.IsNull)
        {
            return null;
        }

        var hemf = (HENHMETAFILE)handle.Value;
        var size = PInvoke.GetEnhMetaFileBits(hemf, 0, null);
        if (size == 0)
        {
            return null;
        }

        var data = new byte[size];
        fixed (byte* p = data)
        {
            PInvoke.GetEnhMetaFileBits(hemf, size, p);
        }

        return new ClipboardItem(CfEnhMetafile, null, ClipboardItemKind.EnhMetafile, data);
    }

    private static bool SetHGlobal(uint format, byte[] data)
    {
        var hglobal = PInvoke.GlobalAlloc(GLOBAL_ALLOC_FLAGS.GMEM_MOVEABLE, (nuint)Math.Max(data.Length, 1));
        if (hglobal.IsNull)
        {
            return false;
        }

        var ptr = PInvoke.GlobalLock(hglobal);
        if (ptr is null)
        {
            PInvoke.GlobalFree(hglobal);
            return false;
        }

        Marshal.Copy(data, 0, (nint)ptr, data.Length);
        PInvoke.GlobalUnlock(hglobal);

        if (PInvoke.SetClipboardData(format, (HANDLE)hglobal.Value).IsNull)
        {
            PInvoke.GlobalFree(hglobal); // Ownership was not transferred.
            return false;
        }

        return true;
    }

    private static bool SetEnhMetafile(byte[] data)
    {
        HENHMETAFILE hemf;
        fixed (byte* p = data)
        {
            hemf = PInvoke.SetEnhMetaFileBits((uint)data.Length, p);
        }

        if (hemf.IsNull)
        {
            return false;
        }

        if (PInvoke.SetClipboardData(CfEnhMetafile, (HANDLE)hemf.Value).IsNull)
        {
            PInvoke.DeleteEnhMetaFile(hemf);
            return false;
        }

        return true;
    }

    private static string? GetFormatName(uint format)
    {
        if (format < 0xC000)
        {
            return null;
        }

        var buffer = stackalloc char[256];
        var length = PInvoke.GetClipboardFormatName(format, buffer, 256);
        return length > 0 ? new string(buffer, 0, length) : null;
    }

    private Session Open()
    {
        for (var attempt = 0; attempt < 20; attempt++)
        {
            if (PInvoke.OpenClipboard(owner))
            {
                return new Session();
            }

            Thread.Sleep(15); // Another application has it open.
        }

        throw new ClipboardException("clipboard-busy", "The clipboard is in use by another application");
    }

    private readonly struct Session : IDisposable
    {
        public void Dispose() => PInvoke.CloseClipboard();
    }
}

/// <summary>
/// Windows synthesises clipboard formats within three families: BITMAP/DIB/DIBV5, UNICODETEXT/TEXT/OEMTEXT and
/// ENHMETAFILE/METAFILEPICT. EnumClipboardFormats lists the owner's original formats before synthesised ones,
/// so only the first member of each family is kept; Windows re-synthesises the others on restore exactly as it
/// did for the original content. Restoring synthesised copies as if they were originals is lossy (see below).
/// </summary>
internal static class SynthesisPlan
{
    private static readonly uint[][] Families = [[2, 8, 17], [13, 1, 7], [14, 3]];

    public static HashSet<uint> FormatsToKeep(IReadOnlyList<uint> enumerationOrder)
    {
        var keep = new HashSet<uint>(enumerationOrder);
        foreach (var family in Families)
        {
            var first = enumerationOrder.FirstOrDefault(family.Contains);
            if (first == 0)
            {
                continue;
            }

            foreach (var member in family)
            {
                if (member != first)
                {
                    keep.Remove(member);
                }
            }
        }

        return keep;
    }
}

/// <summary>
/// Windows synthesises CF_DIB from a CF_BITMAP as a 32-bpp BI_BITFIELDS DIB (40-byte header + 3 mask DWORDs).
/// When an application later sets that same DIB, Windows' CF_DIB -> CF_BITMAP synthesis ignores the masks and
/// shifts every pixel by 3 (observed on Windows 11). Re-expressing it as the equivalent BI_RGB DIB (identical
/// pixels, masks removed) restores a pixel-exact image for every consumer. Other DIBs are left untouched.
/// </summary>
internal static class DibNormalizer
{
    private const int BiRgb = 0, BiBitfields = 3, HeaderSize = 40, MaskBytes = 12;

    public static byte[] ToBiRgbIfStandardBitfields(byte[] dib)
    {
        if (dib.Length < HeaderSize + MaskBytes ||
            BitConverter.ToInt32(dib, 0) != HeaderSize ||
            BitConverter.ToInt16(dib, 14) != 32 ||
            BitConverter.ToInt32(dib, 16) != BiBitfields ||
            BitConverter.ToUInt32(dib, HeaderSize) != 0x00FF0000 ||
            BitConverter.ToUInt32(dib, HeaderSize + 4) != 0x0000FF00 ||
            BitConverter.ToUInt32(dib, HeaderSize + 8) != 0x000000FF)
        {
            return dib;
        }

        var result = new byte[dib.Length - MaskBytes];
        Buffer.BlockCopy(dib, 0, result, 0, HeaderSize);
        Buffer.BlockCopy(dib, HeaderSize + MaskBytes, result, HeaderSize, dib.Length - HeaderSize - MaskBytes);
        BitConverter.GetBytes(BiRgb).CopyTo(result, 16); // biCompression = BI_RGB
        return result;
    }
}

internal sealed class ClipboardException(string code, string message) : Exception(message)
{
    public string Code { get; } = code;
}
