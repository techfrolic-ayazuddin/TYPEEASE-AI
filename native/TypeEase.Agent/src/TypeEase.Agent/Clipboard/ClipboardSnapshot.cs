namespace TypeEase.Agent.Clipboard;

internal enum ClipboardItemKind
{
    /// <summary>HGLOBAL memory block (text, HTML, DIB images, most registered formats).</summary>
    HGlobal,

    /// <summary>Enhanced metafile handle, stored as its serialised bits.</summary>
    EnhMetafile,
}

/// <summary>One clipboard format with an owned copy of its data.</summary>
internal sealed record ClipboardItem(uint Format, string? Name, ClipboardItemKind Kind, byte[] Data);

/// <summary>Owned copy of the clipboard at a point in time.</summary>
internal sealed record ClipboardSnapshot(IReadOnlyList<ClipboardItem> Items, IReadOnlyList<uint> SkippedFormats, uint SequenceNumber)
{
    public bool IsEmpty => Items.Count == 0;

    public long TotalBytes => Items.Sum(i => (long)i.Data.Length);
}

internal enum RestoreOutcome
{
    /// <summary>Original clipboard content was put back.</summary>
    Restored,

    /// <summary>Clipboard changed again after our copy (the user copied something new); left untouched.</summary>
    SkippedUserChanged,

    /// <summary>Restore was attempted and failed.</summary>
    Failed,
}

/// <summary>Pure decisions around clipboard sequence numbers (unit tested).</summary>
internal static class ClipboardPolicy
{
    /// <summary>The copy produced new clipboard content only if the sequence number moved.</summary>
    public static bool CopyChangedClipboard(uint sequenceBeforeCopy, uint sequenceAfterCopy) =>
        sequenceAfterCopy != sequenceBeforeCopy;

    /// <summary>Restore only if nothing changed the clipboard after the content we captured.</summary>
    public static bool ShouldRestore(uint sequenceAtRead, uint sequenceNow) => sequenceNow == sequenceAtRead;
}
