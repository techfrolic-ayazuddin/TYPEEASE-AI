// Immutable session evidence. Text stays in helper memory and never enters diagnostics or logs.
namespace TypeEase.Agent.Voice;

internal sealed record EditorSnapshot(string Identity, nint Focus, uint FocusPid, string Before, string After)
{
    internal static string Canonical(string text) => text.Replace("\r\n", "\n").Replace('\r', '\n');
    internal bool SameTarget(EditorSnapshot other) => Identity == other.Identity && Focus == other.Focus && FocusPid == other.FocusPid;
    internal bool Matches(EditorSnapshot? other) => other is not null && SameTarget(other) && Before == other.Before && After == other.After;
    // Allow two UTF-16 units per line break for providers that expose CRLF.
    internal bool CanVerify(string text) => (Before + After + Canonical(text)).Replace("\n", "\r\n").Length <= 16000;
    internal bool Applied(EditorSnapshot? other, string text) => other is not null && SameTarget(other) &&
        other.Before == Before + Canonical(text) && other.After == After;
}

internal interface IVoiceEditor : IDisposable
{
    bool Writable { get; }
    string Adapter { get; }
    string Reason { get; }
    EditorSnapshot? Read();
    bool RangeUnchanged();
}
