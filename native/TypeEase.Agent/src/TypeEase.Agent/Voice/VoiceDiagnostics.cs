using System.Diagnostics;
using System.Text.Json;
using System.Text.RegularExpressions;
using FlaUI.Core;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Voice;

/// <summary>Explicit focus metadata with bounded comparison. Never calls GetText, Value, Name or input APIs.</summary>
internal static class VoiceDiagnostics
{
    internal sealed record Report
    {
        public int Schema { get; init; } = 3;
        public string Executable { get; init; } = "unknown";
        public string ControlType { get; init; } = "unknown";
        public string InitialControlType { get; init; } = "unknown";
        public bool FocusRecovered { get; init; }
        public string Framework { get; init; } = "unknown";
        public bool? Password { get; init; }
        public bool? Enabled { get; init; }
        public bool? KeyboardFocusable { get; init; }
        public bool? HasKeyboardFocus { get; init; }
        public bool? RuntimeIdentityAvailable { get; init; }
        public bool? HostedOwnershipVerified { get; init; }
        public bool? HostedRenderer { get; init; }
        public bool? TextPattern { get; init; }
        public bool? TextPattern2 { get; init; }
        public bool? ValuePattern { get; init; }
        public bool? ValueReadOnly { get; init; }
        public bool? RangeReadOnly { get; init; }
        public bool? ReadOnly { get; init; }
        public bool? Editable { get; init; }
        public bool? SingleSelectionRange { get; init; }
        public bool? CaretActive { get; init; }
        public bool? CaretCollapsed { get; init; }
        public bool? CaretWithinSelection { get; init; }
        public string NativeAdapter { get; init; } = "not-probed";
        public string NativeFocusClass { get; init; } = "unknown";
        public bool? NativeFocusOwnershipVerified { get; init; }
        public bool? SelectionCollapsed { get; init; }
        public bool? EditorOwnsDocumentRange { get; init; }
        public bool? EditorRangeScopeVerified { get; init; }
        public string AdapterCandidate { get; init; } = "none";
        public bool? WordWritable { get; init; }
        public string WordReason { get; init; } = "not-probed";
        public AncestorMetadata[] FocusAncestors { get; init; } = [];
        public VoiceFocusDiagnostics.Evidence FocusEvidence { get; init; } = VoiceFocusDiagnostics.NotProbed;
        public TargetWaitMetadata? TargetWait { get; init; }
        public RangeMetadata RangeEvidence { get; init; } = new();
        public string Reason { get; init; } = "accessibility-unavailable";
        public string Scope { get; init; } = "metadata-only; app-policy-and-auto-insert-opt-in-not-evaluated";
        public bool InsertionAuthorized { get; init; } = false;
    }
    internal sealed record AncestorMetadata(string ControlType, bool HasKeyboardFocus, bool TextPattern);
    internal sealed record TargetWaitMetadata(string Reason, long ElapsedMs, int Observations,
        bool SawTeams, string LastForeground);
    internal sealed record TargetWaitResult(AppIdentity? Target, TargetWaitMetadata Metadata);
    internal sealed record RangeMetadata
    {
        public string Reason { get; init; } = "not-probed";
        public bool? DocumentCollapsed { get; init; }
        public bool? SelectionWithinDocument { get; init; }
        public string DocumentOwnerRelation { get; init; } = "unknown";
        public string SelectionOwnerRelation { get; init; } = "unknown";
    }

    // Compare only the two supplied elements and at most four parents in each direction.
    // Identities stay in memory. No child enumeration, text, names or range mutation.
    internal static string OwnerRelation<T>(T editor, T owner, Func<T, bool> allowed,
        Func<T, string> identity, Func<T, T?> parent) where T : class
    {
        try
        {
            if (!allowed(editor) || !allowed(owner)) return "protected-or-unverified";
            var editorId = identity(editor);
            var ownerId = identity(owner);
            if (string.IsNullOrEmpty(editorId) || string.IsNullOrEmpty(ownerId)) return "identity-unavailable";
            if (editorId == ownerId) return "same-element";
            bool Reaches(T start, string destination)
            {
                var node = start;
                for (var hop = 0; hop < 4; hop++)
                {
                    node = parent(node);
                    if (node is null || !allowed(node)) return false;
                    var id = identity(node);
                    if (string.IsNullOrEmpty(id)) return false;
                    if (id == destination) return true;
                }
                return false;
            }
            if (Reaches(owner, editorId)) return "descendant-of-editor";
            if (Reaches(editor, ownerId)) return "ancestor-of-editor";
            return "unresolved-within-bound";
        }
        catch { return "provider-error"; }
    }

    // Report the UIA rejection instead of an unrelated standard Win32 adapter failure.
    internal static string UiaCandidateReason(bool nativeOwned, bool single, bool? collapsed,
        bool caretVerified, bool? ownsDocument) =>
        !nativeOwned ? "native-focus-ownership-unverified" : !single ? "single-selection-unverified" :
        collapsed != true ? "selection-not-collapsed-or-unverified" : !caretVerified ? "caret-unverified" :
        ownsDocument != true ? "editor-document-range-unverified" : "candidate-requires-session-validation";

    internal static bool ShouldCompareFocus(Report report) =>
        report.Framework == "Chrome" && report.Password == false && report.Enabled == true &&
        report.RuntimeIdentityAvailable == true && report.HostedOwnershipVerified == true &&
        report.NativeFocusOwnershipVerified == true && report.Reason != "foreground-changed-during-probe" &&
        ((report.ControlType == "Document" && report.ReadOnly == true) ||
         (report.ControlType == "Pane" && (report.HasKeyboardFocus != true ||
             report.KeyboardFocusable != true || report.TextPattern != true)));

    internal static RangeMetadata ReadRangeEvidence(UIA3Automation automation, AppIdentity target,
        AutomationElement focused, ITextRange document, ITextRange selection, nint focus)
    {
        var initialId = UiaVoiceEditor.Id(focused);
        bool Stable() => SameTarget(AppIdentity.FromForegroundWindow(), target) && VoiceTarget.Focus(target) == focus &&
            UiaVoiceEditor.Id(automation.FocusedElement()) == initialId;
        try
        {
            if (!Stable()) return new() { Reason = "target-changed" };
            var pid = focused.Properties.ProcessId.Value;
            bool Allowed(AutomationElement e) => e.Properties.ProcessId.Value == pid &&
                !e.Properties.IsPassword.Value && e.Properties.IsEnabled.Value;
            var walker = automation.TreeWalkerFactory.GetRawViewWalker();
            string Relation(AutomationElement owner) => OwnerRelation(focused, owner, Allowed,
                UiaVoiceEditor.Id, walker.GetParent);
            var evidence = new RangeMetadata
            {
                Reason = "observed-only",
                DocumentCollapsed = document.CompareEndpoints(TextPatternRangeEndpoint.Start, document, TextPatternRangeEndpoint.End) == 0,
                SelectionWithinDocument = selection.CompareEndpoints(TextPatternRangeEndpoint.Start, document, TextPatternRangeEndpoint.Start) >= 0 &&
                    selection.CompareEndpoints(TextPatternRangeEndpoint.End, document, TextPatternRangeEndpoint.End) <= 0,
                DocumentOwnerRelation = Relation(document.GetEnclosingElement()),
                SelectionOwnerRelation = Relation(selection.GetEnclosingElement()),
            };
            return Stable() ? evidence : new() { Reason = "target-changed" };
        }
        catch { return new() { Reason = "provider-error" }; }
    }

    internal static bool IsTeamsWait(string[] args) =>
        args is ["--voice-diagnostics", "--wait-for-teams"];

    // Only the current foreground identity is sampled. Never enumerate windows, activate Teams,
    // inspect another app's controls, or treat a matching executable as writable eligibility.
    internal static TargetWaitResult WaitForTeams(Func<AppIdentity?> foreground, Func<long> elapsed, Action<int> pause)
    {
        AppIdentity? candidate = null;
        long since = 0;
        var count = 0;
        var sawTeams = false;
        var last = "none";
        while (elapsed() < 45_000)
        {
            var current = foreground();
            var now = elapsed();
            count++;
            var teams = current?.ProcessName.Equals("ms-teams.exe", StringComparison.OrdinalIgnoreCase) == true;
            last = teams ? "teams" : current is null ? "none" :
                current.ProcessName.Equals("windowsterminal.exe", StringComparison.OrdinalIgnoreCase) ? "terminal" : "other";
            sawTeams |= teams;
            if (now >= 45_000) break;
            if (teams && current!.Hwnd != 0 && current.ProcessId != 0)
            {
                if (candidate?.Hwnd != current.Hwnd || candidate.ProcessId != current.ProcessId)
                { candidate = current; since = now; }
                if (now - since >= 2_000)
                    return new(current, new("target-observed", now, count, sawTeams, last));
            }
            else candidate = null;
            pause(250);
        }
        return new(null, new(sawTeams ? "target-not-stable" : "target-not-observed", elapsed(), count, sawTeams, last));
    }

    internal static bool SameTarget(AppIdentity? current, AppIdentity expected) =>
        current?.Hwnd == expected.Hwnd && current.ProcessId == expected.ProcessId &&
        current.ProcessName.Equals(expected.ProcessName, StringComparison.OrdinalIgnoreCase);

    internal static bool TryDelay(string[] args, out int seconds)
    {
        seconds = 0;
        return args.Length == 3 && args[0] == "--voice-diagnostics" && args[1] == "--delay-seconds"
            && int.TryParse(args[2], out seconds) && seconds is >= 3 and <= 15;
    }

    internal static int Run(string[] args, TextWriter stdout, TextWriter stderr)
    {
        var waitForTeams = IsTeamsWait(args);
        if (!TryDelay(args, out var seconds) && !waitForTeams)
        {
            stderr.WriteLine("Usage: --voice-diagnostics --delay-seconds 3..15 | --voice-diagnostics --wait-for-teams");
            return 2;
        }
        TargetWaitResult? acquisition = null;
        if (waitForTeams)
        {
            var clock = Stopwatch.StartNew();
            try { acquisition = WaitForTeams(AppIdentity.FromForegroundWindow, () => clock.ElapsedMilliseconds, Thread.Sleep); }
            catch { acquisition = new(null, new("foreground-query-error", clock.ElapsedMilliseconds, 0, false, "unknown")); }
            if (acquisition.Target is null)
            {
                stdout.WriteLine(Serialize(new() { Reason = acquisition.Metadata.Reason, TargetWait = acquisition.Metadata }));
                stdout.Flush();
                return 0;
            }
        }
        else Thread.Sleep(TimeSpan.FromSeconds(seconds));
        var progress = new Report { Reason = "accessibility-timeout" };
        var completion = new TaskCompletionSource<Report>(TaskCreationOptions.RunContinuationsAsynchronously);
        var worker = new Thread(() =>
        {
            try { completion.TrySetResult(Probe(report => Volatile.Write(ref progress, report), acquisition?.Target)); }
            catch { completion.TrySetResult(new() { Reason = "accessibility-error" }); }
        }) { IsBackground = true, Name = "Voice metadata probe" };
        worker.SetApartmentState(ApartmentState.MTA);
        worker.Start();
        var report = completion.Task.Wait(TimeSpan.FromMilliseconds(7000))
            ? completion.Task.Result : Volatile.Read(ref progress) with
            { FocusEvidence = VoiceFocusDiagnostics.NotProbed with { Reason = "timeout" } };
        stdout.WriteLine(Serialize(report with { TargetWait = acquisition?.Metadata }));
        stdout.Flush();
        return 0;
    }

    internal static string Serialize(Report report) => JsonSerializer.Serialize(report,
        new JsonSerializerOptions { PropertyNamingPolicy = JsonNamingPolicy.CamelCase });

    internal static string ExecutableName(string name) => Regex.IsMatch(name.ToLowerInvariant(), @"\A[a-z0-9._-]{1,92}\.exe\z")
        ? name.ToLowerInvariant() : "unknown";

    // UIA framework IDs are provider strings. Never echo arbitrary strings from a document/provider.
    internal static string FrameworkName(string? name) => name switch
    {
        "Win32" or "WPF" or "WinForm" or "Chrome" or "Word" or "XAML" or "DirectUI" or "InternetExplorer" => name,
        null or "" => "unknown",
        _ => "other",
    };
    internal static string FocusClass(string name) => name switch
    {
        "_WwG" or "Edit" or "RichEditD2DPT" or "Chrome_RenderWidgetHostHWND" or "Chrome_WidgetWin_0" or
            "Chrome_WidgetWin_1" or "Intermediate D3D Window" => name,
        "unknown" => "unknown",
        _ => "other",
    };

    internal static string? TargetBlock(AppIdentity app) =>
        ExecutableName(app.ProcessName) == "unknown" ? "process-identity-unavailable" :
        SecurityFilter.BlockedProcessReason(app.ProcessName.ToLowerInvariant()) is not null ? "sensitive-process-blocked" :
        app.IsElevated != false ? "target-elevation-unverified-or-elevated" : null;

    private static Report Probe(Action<Report> progress, AppIdentity? expected = null)
    {
        var target = AppIdentity.FromForegroundWindow();
        if (expected is not null && !SameTarget(target, expected))
            return new() { Reason = "target-changed-before-probe" };
        if (target is null) return new() { Reason = "no-foreground-window" };
        var report = new Report { Executable = ExecutableName(target.ProcessName) };
        var block = TargetBlock(target);
        if (block is not null) return report with { Reason = block };
        using var automation = new UIA3Automation { ConnectionTimeout = TimeSpan.FromMilliseconds(500), TransactionTimeout = TimeSpan.FromMilliseconds(500) };
        var focused = automation.FocusedElement();
        if (focused is null) return report with { Reason = "no-focused-element" };
        var initialType = Safe(() => focused.Properties.ControlType.Value, ControlType.Unknown);
        var initialFocus = VoiceTarget.Focus(target);
        // Diagnostic-only exercise of the same resolver. This never authorizes recording or insertion.
        var recovered = VoiceFocus.Recover(automation, target, focused, initialFocus,
            () => VoiceFocus.SameForeground(target, initialFocus));
        focused = recovered ?? focused;
        var type = Safe(() => focused.Properties.ControlType.Value, ControlType.Unknown);
        report = report with
        {
            ControlType = Enum.IsDefined(type) ? type.ToString() : "unknown",
            InitialControlType = Enum.IsDefined(initialType) ? initialType.ToString() : "unknown",
            FocusRecovered = recovered is not null,
            Framework = FrameworkName(Safe(() => focused.Properties.FrameworkId.Value, null)),
            Password = Safe<bool?>(() => focused.Properties.IsPassword.Value, null),
            Enabled = Safe<bool?>(() => focused.Properties.IsEnabled.Value, null),
            KeyboardFocusable = Safe<bool?>(() => focused.Properties.IsKeyboardFocusable.Value, null),
            HasKeyboardFocus = Safe<bool?>(() => focused.Properties.HasKeyboardFocus.Value, null),
            RuntimeIdentityAvailable = Safe(() => focused.Properties.RuntimeId.Value is { Length: > 0 }, false),
        };
        // Unknown is protected too. Do not inspect patterns or native adapters for password controls.
        if (report.Password != false) return report with { Reason = "password-or-protection-unverified" };
        var pid = Safe(() => focused.Properties.ProcessId.Value, 0);
        var anchorElement = focused;
        nint anchor = 0;
        for (var hop = 0; hop < 32 && anchorElement is not null; hop++)
        {
            anchor = Safe(() => anchorElement.Properties.NativeWindowHandle.ValueOrDefault, nint.Zero);
            if (anchor != 0) break;
            anchorElement = Safe(() => automation.TreeWalkerFactory.GetRawViewWalker().GetParent(anchorElement), null);
        }
        var hosted = HostedContent.IsHostedIn((uint)pid, target, anchor);
        report = report with { HostedOwnershipVerified = hosted, HostedRenderer = pid != target.ProcessId };
        if (!hosted) return report with { Reason = "focused-element-ownership-unverified" };
        var text = focused.Patterns.Text.PatternOrDefault;
        var text2 = focused.Patterns.Text2.PatternOrDefault;
        var value = focused.Patterns.Value.PatternOrDefault;
        var ranges = text?.GetSelection();
        var single = ranges is { Length: 1 };
        bool? rangeReadOnly = single
            ? Safe(() => ranges![0].GetAttributeValue(automation.TextAttributeLibrary.IsReadOnly) is bool flag ? (bool?)flag : null, null) : null;
        bool? valueReadOnly = value is null ? null : Safe<bool?>(() => value.IsReadOnly.Value, null);
        bool? active = null, collapsed = null, within = null;
        if (text2 is not null)
        {
            var caret = text2.GetCaretRange(out var isActive);
            active = isActive;
            collapsed = caret is not null && caret.CompareEndpoints(TextPatternRangeEndpoint.Start, caret, TextPatternRangeEndpoint.End) == 0;
            within = caret is not null && single &&
                caret.CompareEndpoints(TextPatternRangeEndpoint.Start, ranges![0], TextPatternRangeEndpoint.Start) >= 0 &&
                caret.CompareEndpoints(TextPatternRangeEndpoint.End, ranges![0], TextPatternRangeEndpoint.End) <= 0;
        }
        var ownsRange = single && (text2 is null || (active == true && collapsed == true && within == true));
        var readOnly = UiaSelectionProvider.VoiceReadOnly(type, valueReadOnly, rangeReadOnly, ownsRange);
        var native = VoiceTarget.ProbeAdapter(target);
        var focus = VoiceTarget.Focus(target);
        var nativeOwned = HostedContent.IsHostedIn((uint)pid, target, focus);
        var groupCopyOnly = single && UiaVoiceEditor.GroupAllowsRecording(type, valueReadOnly, rangeReadOnly,
            () => UiaVoiceEditor.HasScopedCaret(automation, target, focused, ranges![0], focus));
        bool? selectionCollapsed = single ? Safe<bool?>(() => ranges![0].CompareEndpoints(
            TextPatternRangeEndpoint.Start, ranges[0], TextPatternRangeEndpoint.End) == 0, null) : null;
        bool? ownsDocument = text is null ? null : Safe<bool?>(() =>
            UiaVoiceEditor.Id(text.DocumentRange.GetEnclosingElement()) == UiaVoiceEditor.Id(focused), null);
        // Keep exact-owner equality for comparison with older reports. Scope verification is
        // the shared production guard and also accepts a proven descendant inside this editor.
        bool? scopeVerified = null;
        if (report.Enabled == true && report.KeyboardFocusable == true && report.HasKeyboardFocus == true &&
            report.RuntimeIdentityAvailable == true && nativeOwned && readOnly == false && ownsRange && selectionCollapsed == true)
            scopeVerified = Safe(() => (bool?)UiaVoiceEditor.VerifyScope(automation, target, focused,
                text!.DocumentRange, ranges![0], focus), false);
        var candidate = groupCopyOnly ? "none" : native.Adapter != "none" ? native.Adapter :
            scopeVerified == true
                ? pid == target.ProcessId ? "uia-text" : "hosted-uia-text" : "none";
        bool? wordWritable = null;
        var wordReason = "not-probed";
        var ancestors = new List<AncestorMetadata>();
        if (target.ProcessName.Equals("winword.exe", StringComparison.OrdinalIgnoreCase) &&
            report.Enabled == true && report.KeyboardFocusable == true && report.HasKeyboardFocus == true &&
            report.RuntimeIdentityAvailable == true && readOnly != true)
        {
            // Observe at most four parents, never children/siblings or their text. No ancestor is an insertion target.
            var parent = focused;
            for (var i = 0; i < 4; i++)
            {
                parent = automation.TreeWalkerFactory.GetRawViewWalker().GetParent(parent);
                if (parent is null || parent.Properties.ProcessId.Value != pid) break;
                ancestors.Add(new(parent.Properties.ControlType.Value.ToString(), parent.Properties.HasKeyboardFocus.Value,
                    parent.Patterns.Text.IsSupported));
            }
            var runtimeId = UiaVoiceEditor.Id(focused);
            using var word = new VoiceEditorSession(target, () => new WordVoiceEditor(target, runtimeId, true), true);
            wordWritable = word.Writable;
            wordReason = word.Reason;
            if (wordWritable == true) candidate = "word-nativeom";
        }
        var reason = report.Enabled != true || report.KeyboardFocusable != true || report.HasKeyboardFocus != true
            ? "focused-control-disabled-or-unverified" : report.RuntimeIdentityAvailable != true
            ? "runtime-identity-unavailable" : readOnly == true ? "read-only-field"
            : groupCopyOnly ? "scoped-writable-caret-copy-only" : readOnly is null ? "editable-range-unverified" :
                native.Adapter != "none" ? native.Reason :
                UiaCandidateReason(nativeOwned, single, selectionCollapsed, ownsRange, scopeVerified);
        var current = AppIdentity.FromForegroundWindow();
        if (current?.Hwnd != target.Hwnd || current?.ProcessId != target.ProcessId)
        { reason = "foreground-changed-during-probe"; candidate = "none"; }
        report = report with
        {
            TextPattern = text is not null, TextPattern2 = text2 is not null, ValuePattern = value is not null,
            SingleSelectionRange = single, ValueReadOnly = valueReadOnly, RangeReadOnly = rangeReadOnly,
            ReadOnly = groupCopyOnly ? false : readOnly, Editable = groupCopyOnly ? true : readOnly is null ? null : !readOnly,
            CaretActive = active, CaretCollapsed = collapsed, CaretWithinSelection = within,
            NativeAdapter = native.Adapter, Reason = candidate == "none" ? reason : "candidate-requires-session-validation",
            NativeFocusClass = FocusClass(WordVoiceEditor.WindowClass(focus)), NativeFocusOwnershipVerified = nativeOwned,
            SelectionCollapsed = selectionCollapsed, EditorOwnsDocumentRange = ownsDocument, AdapterCandidate = candidate,
            EditorRangeScopeVerified = groupCopyOnly ? true : scopeVerified,
            WordWritable = wordWritable, WordReason = wordReason, FocusAncestors = ancestors.ToArray(),
        };
        if (report.Framework == "Chrome" && report.Enabled == true && report.HasKeyboardFocus == true &&
            report.RuntimeIdentityAvailable == true && nativeOwned && readOnly == false && single &&
            ownsDocument != true && reason != "foreground-changed-during-probe")
        {
            progress(report with { RangeEvidence = new() { Reason = "timeout" } });
            report = report with { RangeEvidence = Safe(
                () => ReadRangeEvidence(automation, target, focused, text!.DocumentRange, ranges![0], focus),
                new RangeMetadata { Reason = "provider-error" }) };
        }
        // A visible Chromium caret may disagree with a Document or Pane snapshot. Investigate only;
        // do not promote a later observation or an MSAA node into an insertion candidate.
        if (ShouldCompareFocus(report))
        {
            progress(report);
            report = report with { FocusEvidence = Safe(
                () => VoiceFocusDiagnostics.Read(automation, target, focused, focus),
                VoiceFocusDiagnostics.NotProbed with { Reason = "provider-error" }) };
        }
        return report;
    }

    private static T Safe<T>(Func<T> read, T fallback) { try { return read(); } catch { return fallback; } }
}
