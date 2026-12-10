// Synthetic focus providers only; these tests never inspect or control the desktop.
using System.Text.Json;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Tests;

public class VoiceFocusDiagnosticsTests
{
    private static VoiceFocusDiagnostics.Sample Sample(string phase) =>
        new(phase, 0, "Document", false, true, true, true, true, true, false) { Enabled = true };

    private static VoiceFocusDiagnostics.Sample Writable(string phase) => Sample(phase) with
    {
        ControlType = "Edit", Framework = "Chrome", RuntimeIdentityAvailable = true,
        KeyboardFocusable = true, ValueReadOnly = false, RangeReadOnly = false,
        SingleSelectionRange = true, SelectionCollapsed = true, SameRuntimeAsInitial = false,
    };

    [Fact] public void PaneToWritableEditCollectsRangeEvidenceWithoutChangingRejection()
    {
        var reads = 0;
        var rangeReads = 0;
        var evidence = VoiceFocusDiagnostics.Collect(() => true, phase => ++reads == 1
            ? Sample(phase) with { ControlType = "Pane", HasKeyboardFocus = false, TextPattern = false }
            : VoiceFocusDiagnostics.ObserveRange(Writable(phase), () =>
                { rangeReads++; return new() { Reason = "observed-only", DocumentOwnerRelation = "descendant-of-editor" }; }),
            () => new("focused-self", []), _ => { });
        Assert.Equal(3, evidence.Samples.Length);
        Assert.Equal(2, rangeReads);
        Assert.Equal("not-probed", evidence.Samples[0].RangeEvidence.Reason);
        Assert.Equal("descendant-of-editor", evidence.Samples[1].RangeEvidence.DocumentOwnerRelation);
        var report = new VoiceDiagnostics.Report { ControlType = "Pane", HasKeyboardFocus = false,
            Reason = "focused-control-disabled-or-unverified", FocusEvidence = evidence };
        using var json = JsonDocument.Parse(VoiceDiagnostics.Serialize(report));
        Assert.Equal("focused-control-disabled-or-unverified", json.RootElement.GetProperty("reason").GetString());
        Assert.Equal("none", report.AdapterCandidate);
        Assert.False(report.InsertionAuthorized);
        Assert.Null(report.EditorOwnsDocumentRange);
    }

    [Theory]
    [InlineData("password")] [InlineData("disabled")] [InlineData("unknown-enabled")]
    [InlineData("unowned")] [InlineData("unfocused")] [InlineData("not-focusable")]
    [InlineData("identity")] [InlineData("framework")] [InlineData("selection")]
    [InlineData("noncollapsed")] [InlineData("readonly")] [InlineData("unknown-readonly")]
    [InlineData("value-readonly")] [InlineData("no-text")]
    public void UnverifiedSamplesNeverReadEnclosingRanges(string failure)
    {
        var sample = Writable("after-settle");
        sample = failure switch
        {
            "password" => sample with { Password = true },
            "disabled" => sample with { Enabled = false },
            "unknown-enabled" => sample with { Enabled = null },
            "unowned" => sample with { OwnershipVerified = false },
            "unfocused" => sample with { HasKeyboardFocus = false },
            "not-focusable" => sample with { KeyboardFocusable = false },
            "identity" => sample with { RuntimeIdentityAvailable = false },
            "framework" => sample with { Framework = "unknown" },
            "selection" => sample with { SingleSelectionRange = false },
            "noncollapsed" => sample with { SelectionCollapsed = false },
            "readonly" => sample with { RangeReadOnly = true },
            "unknown-readonly" => sample with { RangeReadOnly = null },
            "value-readonly" => sample with { ValueReadOnly = true },
            _ => sample with { TextPattern = false },
        };
        var reads = 0;
        var result = VoiceFocusDiagnostics.ObserveRange(sample, () => { reads++; throw new Exception("must not read"); });
        Assert.Equal(0, reads);
        Assert.Equal("not-probed", result.RangeEvidence.Reason);
    }

    [Fact] public void RangeProviderFailurePreservesSampleWithoutLeakingDetails()
    {
        var result = VoiceFocusDiagnostics.ObserveRange(Writable("after-settle"),
            () => throw new Exception("private provider detail"));
        Assert.Equal("Edit", result.ControlType);
        Assert.Equal("provider-error", result.RangeEvidence.Reason);
        Assert.DoesNotContain("private", JsonSerializer.Serialize(result));
    }

    [Theory] [InlineData(false)] [InlineData(null)]
    public void DisabledOrUnknownEnabledSampleStopsBeforeMsaa(bool? enabled)
    {
        var evidence = VoiceFocusDiagnostics.Collect(() => true,
            phase => Sample(phase) with { Enabled = enabled },
            () => throw new Exception("must not read"), _ => throw new Exception("must not wait"));
        Assert.Equal("protected-or-unverified-focus", evidence.Reason);
        Assert.Single(evidence.Samples);
    }

    private sealed class Node : VoiceFocusDiagnostics.IFocusNode
    {
        public bool Owned { get; set; } = true;
        public object StateValue { get; set; } = 0x100004;
        public object RoleValue { get; set; } = 0x2a;
        public object? Next { get; set; } = 0;
        public bool Throw { get; set; }
        public int StateReads, FocusReads, Disposals;
        public List<int> Children { get; } = [];
        public object State(int child) { StateReads++; Children.Add(child); if (Throw) throw new Exception("private"); return StateValue; }
        public object Role(int child) => RoleValue;
        public object? Focus() { FocusReads++; return Next; }
        public void Dispose() => Disposals++;
    }

    [Fact] public void TraceBoundsObservationsAndPreservesReadOnlyRejection()
    {
        var waits = new List<int>();
        var msaaReads = 0;
        var evidence = VoiceFocusDiagnostics.Collect(() => true,
            phase => Sample(phase) with { ControlType = "Edit", ValueReadOnly = false },
            () => { msaaReads++; return new("focused-self", []); }, waits.Add);
        Assert.Equal("observed-only", evidence.Reason);
        Assert.Equal(new[] { "immediate-repeat", "after-settle", "after-msaa" }, evidence.Samples.Select(s => s.Phase));
        Assert.Equal(new[] { 500, 500 }, waits);
        Assert.Equal(1, msaaReads);
        var report = new VoiceDiagnostics.Report { ReadOnly = true, Reason = "read-only-field", FocusEvidence = evidence };
        Assert.True(report.ReadOnly);
        Assert.Equal("read-only-field", report.Reason);
        Assert.Equal("none", report.AdapterCandidate);
        Assert.False(report.InsertionAuthorized);
    }

    [Fact] public void FocusChangeDuringSettleStopsBeforeAnotherRead()
    {
        var stable = true;
        var reads = 0;
        var evidence = VoiceFocusDiagnostics.Collect(() => stable, phase => { reads++; return Sample(phase); },
            () => throw new Exception("must not read"), _ => stable = false);
        Assert.Equal("target-changed", evidence.Reason);
        Assert.Equal(1, reads);
        Assert.Single(evidence.Samples);
    }

    [Theory] [InlineData(true, true)] [InlineData(false, false)] [InlineData(null, true)]
    public void ProtectedOrUnownedUiaStopsTrace(bool? password, bool owned)
    {
        var evidence = VoiceFocusDiagnostics.Collect(() => true,
            phase => Sample(phase) with { Password = password, OwnershipVerified = owned },
            () => throw new Exception("must not read"), _ => throw new Exception("must not wait"));
        Assert.Equal("protected-or-unverified-focus", evidence.Reason);
        Assert.Single(evidence.Samples);
    }

    [Fact] public void MsaaFollowsOnlyReportedFocusAndReleasesAcquiredObjects()
    {
        var child = new Node();
        var root = new Node { RoleValue = 0x0f, StateValue = 0x40, Next = child };
        var result = VoiceFocusDiagnostics.Walk(root, () => true);
        Assert.Equal("focused-self", result.Reason);
        Assert.Equal(new[] { "Document", "Text" }, result.Chain.Select(n => n.Role));
        Assert.True(result.Chain[0].ReadOnly);
        Assert.False(result.Chain[1].ReadOnly);
        Assert.Equal(1, root.Disposals);
        Assert.Equal(1, child.Disposals);
    }

    [Fact] public void MsaaChildIdReadsOnlyThatIdWithoutEnumerating()
    {
        var node = new Node { Next = 7 };
        var result = VoiceFocusDiagnostics.Walk(node, () => true);
        Assert.Equal("focused-child-id", result.Reason);
        Assert.Equal(new[] { 0, 7 }, node.Children);
        Assert.Equal(1, node.FocusReads);
        Assert.Equal(1, node.Disposals);
    }

    [Fact] public void MsaaRejectsUnownedObjectBeforeReadingState()
    {
        var node = new Node { Owned = false };
        Assert.Equal("ownership-unverified", VoiceFocusDiagnostics.Walk(node, () => true).Reason);
        Assert.Equal(0, node.StateReads);
        Assert.Equal(1, node.Disposals);
    }

    [Theory] [InlineData(0x20000000)] [InlineData(1)]
    public void MsaaStopsAtProtectedOrDisabledObject(int state)
    {
        var node = new Node { StateValue = state };
        Assert.Equal("protected-or-disabled", VoiceFocusDiagnostics.Walk(node, () => true).Reason);
        Assert.Equal(0, node.FocusReads);
        Assert.Equal(1, node.Disposals);
    }

    [Fact] public void MsaaCycleHasFourHopLimitAndReleasesEveryAcquisition()
    {
        var node = new Node();
        node.Next = node;
        var result = VoiceFocusDiagnostics.Walk(node, () => true);
        Assert.Equal("focus-depth-limit", result.Reason);
        Assert.Equal(4, result.Chain.Length);
        Assert.Equal(5, node.Disposals); // root plus four acquired focus references
    }

    [Fact] public void MsaaErrorsReleaseObjectsAndNeverExposeProviderDetails()
    {
        var node = new Node { Throw = true };
        var result = VoiceFocusDiagnostics.Walk(node, () => true);
        Assert.Equal("provider-error", result.Reason);
        Assert.DoesNotContain("private", JsonSerializer.Serialize(result));
        Assert.Equal(1, node.Disposals);
    }

    [Fact] public void MsaaUnknownStateOrChangedTargetStopsBeforeFocus()
    {
        var node = new Node { StateValue = "private" };
        Assert.Equal("state-unverified", VoiceFocusDiagnostics.Walk(node, () => true).Reason);
        var changed = new Node();
        Assert.Equal("target-changed", VoiceFocusDiagnostics.Walk(changed, () => false).Reason);
        Assert.Equal(0, changed.StateReads);
        Assert.Equal(0, node.FocusReads);
    }

    [Fact] public void MsaaCustomRoleIsNeverEchoed()
    {
        var metadata = VoiceFocusDiagnostics.Decode("private title", 0x100044);
        Assert.Equal("other", metadata.Role);
        Assert.True(metadata.ReadOnly);
        Assert.True(metadata.Focused);
        Assert.True(metadata.Focusable);
        Assert.DoesNotContain("private", JsonSerializer.Serialize(metadata));
    }
}
