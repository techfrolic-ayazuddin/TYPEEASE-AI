// Immutable session evidence. Text stays in helper memory and never enters diagnostics or logs.
namespace TypeEase.Agent.Voice;

internal sealed record EditorSnapshot(string Identity, nint Focus, uint FocusPid, string Before, string After)
{
    // Keep the raw split for all pre-write comparisons. Only a verified Chromium
    // empty field can lose its sole UIA object or empty paragraph on first input.
    internal bool EmptyChromeMarker { get; init; }
    // Chromium reports CSS generated placeholder text as document text. Set only when every
    // character other than the empty-line filler came from non-editable leaves and the caret is at their edge.
    internal bool GeneratedPlaceholder { get; init; }
    // The caret owns a verified empty paragraph. Chromium omits that paragraph's own line
    // break from the text before the caret until the paragraph receives content.
    internal bool EmptyParagraph { get; init; }
    // Gecko joins paragraphs without a line break. At the edge of its run the caret has no proven
    // neighbour on that side. Affects spacing only.
    internal bool AtRunStart { get; init; }
    internal bool AtRunEnd { get; init; }
    internal static string Canonical(string text) => text.Replace("\r\n", "\n").Replace('\r', '\n');
    // Use only the already captured editor context. Never trim dictated whitespace.
    internal static string Spaced(ReadOnlySpan<char> before, string text, ReadOnlySpan<char> after)
    {
        if (text.Length == 0) return text;
        // Only add spaces for scripts that normally separate words this way.
        static bool Word(char c) => (c < 0x0E00 || c is >= '\u1E00' and <= '\u1FFF') &&
            (char.IsLetterOrDigit(c) || char.GetUnicodeCategory(c) is
                System.Globalization.UnicodeCategory.NonSpacingMark or System.Globalization.UnicodeCategory.SpacingCombiningMark);
        static bool End(char c) => Word(c) || c is '.' or '?' or '!' or ',' or ';' or '।';
        var left = !before.IsEmpty && End(before[^1]) && Word(text[0]);
        var right = !after.IsEmpty && End(text[^1]) && Word(after[0]);
        return (left ? " " : "") + text + (right ? " " : "");
    }
    internal bool SameTarget(EditorSnapshot other) => Identity == other.Identity && Focus == other.Focus && FocusPid == other.FocusPid;
    internal bool Matches(EditorSnapshot? other) => other is not null && SameTarget(other) && Before == other.Before && After == other.After &&
        EmptyChromeMarker == other.EmptyChromeMarker && GeneratedPlaceholder == other.GeneratedPlaceholder && EmptyParagraph == other.EmptyParagraph;
    // Neither a placeholder nor a neighbouring paragraph is text beside the caret.
    // An @ mention can look like a placeholder to UI Automation, but dictation continues after it.
    internal string SpacedAtCaret(string text) => EmptyParagraph || GeneratedPlaceholder && !Before.StartsWith('@')
        ? text : Spaced(AtRunStart ? "" : Before, text, AtRunEnd ? "" : After);
    // Allow two UTF-16 units per line break for providers that expose CRLF.
    internal bool CanVerify(string text) => (Before + After + Canonical(text)).Replace("\n", "\r\n").Length <= 16000;
    internal bool Applied(EditorSnapshot? other, string text) => other is not null && SameTarget(other) &&
        Same(other.Before, Before + Canonical(text)) && (Same(other.After, After) ||
            EmptyChromeMarker && Before.Length == 0 && After is "\uFFFC" or "\n" &&
            other.After.Length == 0 && !string.IsNullOrWhiteSpace(text)) ||
        AppliedToEmptyLine(other, text);
    // Browsers swap a space at the edge of a run for U+00A0 and back as text is typed next to it.
    // Used only after a write. Pre-write comparisons stay exact.
    private static bool Same(string actual, string expected) =>
        actual.Length == expected.Length && Spaces(actual) == Spaces(expected);
    private static string Spaces(string text) => text.Replace('\u00A0', ' ');
    // Length of the longest prefix of our own text already placed at the original caret. This only
    // extends the read window. A partial result is never success.
    internal int Arrived(EditorSnapshot? other, string text)
    {
        if (other is null || !SameTarget(other)) return 0;
        var line = GeneratedPlaceholder ? "" : EmptyParagraph && Before.Length > 0 && !Before.EndsWith('\n') ? Before + "\n" : Before;
        if (!Spaces(other.Before).StartsWith(Spaces(line), StringComparison.Ordinal)) return 0;
        var added = Spaces(other.Before[line.Length..]);
        return added.Length > 0 && Spaces(Canonical(text)).StartsWith(added, StringComparison.Ordinal) ? added.Length : 0;
    }
    // Exact resulting document only. Existing words on either side must be unchanged.
    private bool AppliedToEmptyLine(EditorSnapshot? other, string text)
    {
        if (other is null || !SameTarget(other) || string.IsNullOrWhiteSpace(text) ||
            other.GeneratedPlaceholder || other.EmptyParagraph) return false;
        if (GeneratedPlaceholder)
            return other.After is "" or "\n" && (Same(other.Before, Canonical(text)) ||
                After == "\n" && Same(other.Before, Before + Canonical(text))); // A kept chip whose line filler was replaced.
        if (!EmptyParagraph || !After.StartsWith('\n')) return false;
        var line = Before.Length == 0 || Before.EndsWith('\n') ? Before : Before + "\n";
        return Same(other.Before, line + Canonical(text)) && (Same(other.After, After) || Same(other.After, After[1..]));
    }
}

internal interface IVoiceEditor : IDisposable
{
    bool Writable { get; }
    string Adapter { get; }
    string Reason { get; }
    EditorSnapshot? Read();
    bool RangeUnchanged();
    // Cheap identity check between typing steps. Reads no text.
    bool StillFocused() => true;
    // One edit at the verified caret, only if claim accepts the state read in the same call.
    void Insert(string text, Func<EditorSnapshot, bool> claim) { }
}
