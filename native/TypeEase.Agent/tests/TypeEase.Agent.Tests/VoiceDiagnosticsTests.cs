using System.Text.Json;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Tests;

/// <summary>Pure tests only: never probe the owner's desktop, clipboard, microphone or editor.</summary>
public class VoiceDiagnosticsTests
{
    [Fact] public void OwnedUnfocusedPaneTriggersComparisonButDoesNotAuthorizeInsertion()
    {
        var report = new VoiceDiagnostics.Report
        {
            Framework = "Chrome", ControlType = "Pane", Password = false, Enabled = true,
            RuntimeIdentityAvailable = true, HostedOwnershipVerified = true, NativeFocusOwnershipVerified = true,
            KeyboardFocusable = false, HasKeyboardFocus = false, TextPattern = false,
            Reason = "focused-control-disabled-or-unverified",
        };
        Assert.True(VoiceDiagnostics.ShouldCompareFocus(report));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { Password = null }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { Enabled = false }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { HostedOwnershipVerified = false }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { NativeFocusOwnershipVerified = false }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { RuntimeIdentityAvailable = false }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { Framework = "Win32" }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { Reason = "foreground-changed-during-probe" }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { ControlType = "Edit" }));
        Assert.True(VoiceDiagnostics.ShouldCompareFocus(report with { ControlType = "Document", ReadOnly = true }));
        Assert.False(VoiceDiagnostics.ShouldCompareFocus(report with { ControlType = "Document", ReadOnly = false }));
        Assert.Equal("none", report.AdapterCandidate);
        Assert.False(report.InsertionAuthorized);
    }

    private sealed record Node(string Id, bool Allowed = true, Node? Parent = null);
    private static string Relation(Node editor, Node owner) => VoiceDiagnostics.OwnerRelation(
        editor, owner, n => n.Allowed, n => n.Id, n => n.Parent);

    [Theory]
    [InlineData(true, true, true, true, false, "editor-document-range-unverified")]
    [InlineData(false, true, true, true, false, "native-focus-ownership-unverified")]
    [InlineData(true, false, true, true, false, "single-selection-unverified")]
    [InlineData(true, true, null, true, false, "selection-not-collapsed-or-unverified")]
    [InlineData(true, true, true, false, false, "caret-unverified")]
    [InlineData(true, true, true, true, true, "candidate-requires-session-validation")]
    public void UiaRejectionDoesNotReuseLegacyProcessMismatch(bool owned, bool single, bool? collapsed,
        bool caret, bool? document, string reason) =>
        Assert.Equal(reason, VoiceDiagnostics.UiaCandidateReason(owned, single, collapsed, caret, document));

    [Theory]
    [InlineData("same-element")]
    [InlineData("descendant-of-editor")]
    [InlineData("ancestor-of-editor")]
    public void RangeOwnerRelationshipIsMetadataOnly(string relation)
    {
        var root = new Node("private-runtime-root");
        var child = new Node("private-runtime-child", Parent: root);
        var result = relation == "same-element" ? Relation(root, root) :
            relation == "descendant-of-editor" ? Relation(root, child) : Relation(child, root);
        Assert.Equal(relation, result);
        var json = VoiceDiagnostics.Serialize(new() { RangeEvidence = new() { DocumentOwnerRelation = result } });
        Assert.DoesNotContain("private-runtime", json);
        using var parsed = JsonDocument.Parse(json);
        Assert.False(parsed.RootElement.GetProperty("insertionAuthorized").GetBoolean());
        Assert.Equal("none", parsed.RootElement.GetProperty("adapterCandidate").GetString());
    }

    [Fact] public void OwnerWalkStopsAtFourParentsInEachDirectionEvenWithCycles()
    {
        var reads = 0;
        var result = VoiceDiagnostics.OwnerRelation(new Node("editor"), new Node("owner"),
            n => true, n => n.Id, n => { reads++; return n; });
        Assert.Equal("unresolved-within-bound", result);
        Assert.Equal(8, reads);
    }

    [Fact] public void ProtectedOwnerIsNotTraversedOrIdentified()
    {
        Assert.Equal("protected-or-unverified", VoiceDiagnostics.OwnerRelation(new Node("editor"), new Node("owner", false),
            n => n.Allowed, n => throw new Exception("must not read identity"),
            n => throw new Exception("must not walk")));
    }

    [Fact] public void UnverifiedIntermediateNodeCannotEstablishOwnership()
    {
        var editor = new Node("editor");
        var barrier = new Node("barrier", false, editor);
        var owner = new Node("owner", Parent: barrier);
        Assert.Equal("unresolved-within-bound", Relation(editor, owner));
    }

    [Fact] public void ProviderFailureIsSanitized()
    {
        Assert.Equal("provider-error", VoiceDiagnostics.OwnerRelation(new Node("editor"), new Node("owner"),
            n => true, n => n.Id, n => throw new Exception("private provider detail")));
        Assert.Equal("identity-unavailable", Relation(new Node(""), new Node("owner")));
    }

    private static AppIdentity App(string name, nint hwnd = 1, uint pid = 2) => new(hwnd, pid, name, null, "", false);

    [Fact] public void TeamsWaitRequiresExactExplicitArguments()
    {
        Assert.True(VoiceDiagnostics.IsTeamsWait(["--voice-diagnostics", "--wait-for-teams"]));
        Assert.False(VoiceDiagnostics.IsTeamsWait(["--wait-for-teams"]));
        Assert.False(VoiceDiagnostics.IsTeamsWait(["--voice-diagnostics", "--wait-for-teams", "extra"]));
    }

    [Fact] public void TeamsWaitSkipsTerminalAndRequiresStableWindow()
    {
        long time = 0;
        var result = VoiceDiagnostics.WaitForTeams(() => App(time < 1000 ? "windowsterminal.exe" : "ms-teams.exe"),
            () => time, ms => time += ms);
        Assert.Equal("ms-teams.exe", result.Target!.ProcessName);
        Assert.Equal(3000, result.Metadata.ElapsedMs);
        Assert.True(result.Metadata.SawTeams);
        Assert.Equal("target-observed", result.Metadata.Reason);
        Assert.False(new VoiceDiagnostics.Report { TargetWait = result.Metadata }.InsertionAuthorized);
    }

    [Fact] public void TeamsWaitResetsOnWindowOrProcessChanges()
    {
        long time = 0;
        var result = VoiceDiagnostics.WaitForTeams(() => App("ms-teams.exe", time < 1000 ? 1 : 3, time < 2000 ? 2u : 4u),
            () => time, ms => time += ms);
        Assert.Equal(4000, result.Metadata.ElapsedMs);
        Assert.Equal((uint)4, result.Target!.ProcessId);
    }

    [Fact] public void TeamsWaitResetsWhenForegroundLeavesTeams()
    {
        long time = 0;
        var result = VoiceDiagnostics.WaitForTeams(() => App(time == 1000 ? "windowsterminal.exe" : "ms-teams.exe"),
            () => time, ms => time += ms);
        Assert.Equal(3250, result.Metadata.ElapsedMs);
    }

    [Theory] [InlineData("windowsterminal.exe", "terminal")] [InlineData("private.exe", "other")]
    public void TeamsWaitTimesOutWithoutInspectingOtherControls(string name, string category)
    {
        long time = 0;
        var result = VoiceDiagnostics.WaitForTeams(() => App(name), () => time, ms => time += ms);
        Assert.Null(result.Target);
        Assert.Equal(45000, result.Metadata.ElapsedMs);
        Assert.Equal(180, result.Metadata.Observations);
        Assert.Equal(category, result.Metadata.LastForeground);
        Assert.Equal("target-not-observed", result.Metadata.Reason);
        Assert.DoesNotContain(name, JsonSerializer.Serialize(result.Metadata));
    }

    [Fact] public void BriefTeamsObservationDoesNotAuthorizeProbe()
    {
        long time = 0;
        var result = VoiceDiagnostics.WaitForTeams(() => time < 500 ? App("ms-teams.exe") : null,
            () => time, ms => time += ms);
        Assert.Null(result.Target);
        Assert.True(result.Metadata.SawTeams);
        Assert.Equal("target-not-stable", result.Metadata.Reason);
    }

    [Fact] public void AcquiredTargetMustStillMatchBeforeProbe()
    {
        var expected = App("ms-teams.exe");
        Assert.True(VoiceDiagnostics.SameTarget(App("MS-TEAMS.EXE"), expected));
        Assert.False(VoiceDiagnostics.SameTarget(App("windowsterminal.exe"), expected));
        Assert.False(VoiceDiagnostics.SameTarget(App("ms-teams.exe", 3), expected));
        Assert.False(VoiceDiagnostics.SameTarget(App("ms-teams.exe", 1, 4), expected));
        Assert.False(VoiceDiagnostics.SameTarget(null, expected));
        Assert.Equal("target-elevation-unverified-or-elevated", VoiceDiagnostics.TargetBlock(expected with { IsElevated = true }));
    }

    [Theory]
    [InlineData("3", true)] [InlineData("15", true)]
    [InlineData("0", false)] [InlineData("16", false)] [InlineData("bad", false)]
    public void ExplicitBoundedDelayRequired(string delay, bool valid) =>
        Assert.Equal(valid, VoiceDiagnostics.TryDelay(["--voice-diagnostics", "--delay-seconds", delay], out _));

    [Fact] public void NoImplicitDiagnosticMode()
    {
        Assert.False(VoiceDiagnostics.TryDelay([], out _));
        Assert.False(VoiceDiagnostics.TryDelay(["--voice-diagnostics"], out _));
        Assert.False(VoiceDiagnostics.TryDelay(["--voice-diagnostics", "--delay-seconds", "3", "extra"], out _));
    }

    [Fact] public void InvalidArgumentsExitWithoutProbingOrWritingMetadata()
    {
        using var output = new StringWriter();
        using var error = new StringWriter();
        Assert.Equal(2, VoiceDiagnostics.Run(["--voice-diagnostics"], output, error));
        Assert.Empty(output.ToString());
        Assert.Contains("Usage:", error.ToString());
    }

    [Theory]
    [InlineData("ms-teams.exe", "ms-teams.exe")]
    [InlineData("WINWORD.EXE", "winword.exe")]
    [InlineData("C:\\private\\word.exe", "unknown")]
    [InlineData("document contents", "unknown")]
    public void ExecutableIsBasenameOnly(string input, string expected) => Assert.Equal(expected, VoiceDiagnostics.ExecutableName(input));

    [Theory]
    [InlineData("Chrome", "Chrome")]
    [InlineData("private document title", "other")]
    [InlineData(null, "unknown")]
    public void FrameworkUsesFixedVocabulary(string? input, string expected) => Assert.Equal(expected, VoiceDiagnostics.FrameworkName(input));

    [Theory]
    [InlineData("powershell.exe", false, "sensitive-process-blocked")]
    [InlineData("keepass.exe", false, "sensitive-process-blocked")]
    [InlineData("winword.exe", true, "target-elevation-unverified-or-elevated")]
    [InlineData("chrome.exe", null, "target-elevation-unverified-or-elevated")]
    [InlineData("notepad.exe", false, null)]
    public void SensitiveTargetsBlockedBeforeUia(string process, bool? elevated, string? expected) =>
        Assert.Equal(expected, VoiceDiagnostics.TargetBlock(new AppIdentity(1, 2, process, null, "", elevated)));

    [Fact] public void SerializedSchemaContainsOnlyApprovedMetadataAndNeverAuthorizesInsertion()
    {
        using var json = JsonDocument.Parse(VoiceDiagnostics.Serialize(new()));
        var expected = new[] { "schema", "executable", "controlType", "framework", "password", "enabled", "keyboardFocusable",
            "hasKeyboardFocus", "runtimeIdentityAvailable", "hostedOwnershipVerified", "hostedRenderer", "textPattern", "textPattern2",
            "valuePattern", "valueReadOnly", "rangeReadOnly", "readOnly", "editable", "singleSelectionRange", "caretActive",
            "caretCollapsed", "caretWithinSelection", "nativeAdapter", "reason", "scope", "insertionAuthorized",
            "nativeFocusClass", "nativeFocusOwnershipVerified", "selectionCollapsed", "editorOwnsDocumentRange",
            "adapterCandidate", "wordWritable", "wordReason", "focusAncestors", "focusEvidence", "targetWait", "rangeEvidence",
            "editorRangeScopeVerified", "initialControlType", "focusRecovered" };
        Assert.Equal(expected.Order(), json.RootElement.EnumerateObject().Select(p => p.Name).Order());
        Assert.False(json.RootElement.GetProperty("insertionAuthorized").GetBoolean());
    }
}
