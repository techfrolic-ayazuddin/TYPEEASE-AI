// No desktop, audio, COM, input or clipboard access: immutable evidence and bounded-worker regressions.
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Tests;

public class VoiceEditorTests
{
    private sealed record ScopeNode(string Id, int Pid = 2, bool? Password = false, bool? Enabled = true,
        ScopeNode? Parent = null);
    [Fact]
    public void ReparentedEditorCannotReuseDeliveryAuthorization()
    {
        var anchor = new ScopeNode("host");
        var page = new ScopeNode("page", Parent: anchor);
        var edit = new ScopeNode("edit", Parent: page);
        string? PathOf(ScopeNode node) => UiaVoiceEditor.ContainerPath(node, n => n.Id, n => n.Parent,
            n => n == anchor ? 100 : 0, 100);
        Assert.Equal("edit/page/host", PathOf(edit));
        Assert.NotEqual(PathOf(edit), PathOf(edit with { Parent = page with { Id = "new" } }));
        Assert.Null(PathOf(edit with { Parent = null }));
        Assert.Null(PathOf(edit with { Parent = edit }));
        Assert.True(VoiceHold.AmbiguousCommandHost("Code.exe"));
        Assert.True(VoiceHold.AmbiguousCommandHost("Code - Insiders.exe"));
        Assert.False(VoiceHold.AmbiguousCommandHost("notepad.exe"));
    }

    private static bool Scope(ScopeNode editor, ScopeNode owner, ScopeNode selection,
        bool contained = true, Func<bool>? stable = null, Func<ScopeNode, ScopeNode?>? parent = null) =>
        UiaVoiceEditor.ScopeMatches(editor, owner, selection,
            n => n.Pid == editor.Pid && n.Password == false && n.Enabled == true,
            n => n.Id, parent ?? (n => n.Parent), () => contained, stable ?? (() => true));

    [Fact] public void ChildSelectionNeedsExactWholeTextLeafAndPassivePath()
    {
        var editor = new ScopeNode("editor");
        var group = new ScopeNode("group", Parent: editor);
        var child = new ScopeNode("text", Parent: group);
        bool Check(ScopeNode owner, ScopeNode selection, Func<bool> exact, string blocked = "",
            bool contained = true) => UiaVoiceEditor.ScopeMatches(editor, owner, selection,
                n => n.Pid == editor.Pid && n.Password == false && n.Enabled == true,
                n => n.Id, n => n.Parent, () => contained, () => true, exact, n => n.Id != blocked);
        Assert.True(Check(child, child, () => true));
        Assert.False(Check(child, child, () => false));
        Assert.False(Check(child, child, () => throw new InvalidOperationException()));
        Assert.False(Check(child, child, () => true, "group"));
        Assert.False(Check(child, child, () => true, "text"));
        Assert.False(Check(child, child, () => true, contained: false));
        Assert.False(Check(child, group, () => true));
        Assert.False(Check(editor, child, () => true));
        Assert.False(Check(child, child with { Password = true }, () => true));
        Assert.False(Check(child with { Pid = 3 }, child, () => true));
    }

    [Fact] public void DocumentOwnerMayBeExactEditorOrVerifiedDescendant()
    {
        var editor = new ScopeNode("editor");
        var child = new ScopeNode("span", Parent: editor);
        Assert.True(Scope(editor, editor, editor));
        Assert.True(Scope(editor, child, editor));
        // A renderer PID distinct from its host is not rejected by the range guard.
        // Host/native HWND ownership is checked separately before and after this walk.
        var hosted = new ScopeNode("hosted-editor", Pid: 45);
        Assert.True(Scope(hosted, new ScopeNode("span", Pid: 45, Parent: hosted), hosted));
    }
    [Theory]
    [InlineData("ancestor")]
    [InlineData("sibling")]
    [InlineData("other-selection")]
    [InlineData("descendant-selection")]
    [InlineData("outside-document")]
    [InlineData("missing-identity")]
    public void AmbiguousRangeOwnersRemainRejected(string scenario)
    {
        var page = new ScopeNode("page");
        var editor = new ScopeNode("editor", Parent: page);
        var child = new ScopeNode("span", Parent: editor);
        var owner = scenario switch
        {
            "ancestor" => page,
            "sibling" => new ScopeNode("other-composer", Parent: page),
            "missing-identity" => child with { Id = "" },
            _ => child,
        };
        var selection = scenario == "other-selection" ? page : scenario == "descendant-selection" ? child : editor;
        Assert.False(Scope(editor, owner, selection, scenario != "outside-document"));
    }
    [Theory]
    [InlineData("password")]
    [InlineData("unknown-password")]
    [InlineData("disabled")]
    [InlineData("unknown-enabled")]
    [InlineData("foreign-process")]
    public void UnsafeIntermediateNodesBlockContainment(string scenario)
    {
        var editor = new ScopeNode("editor");
        var intermediate = new ScopeNode("middle", Parent: editor);
        intermediate = scenario switch
        {
            "password" => intermediate with { Password = true },
            "unknown-password" => intermediate with { Password = null },
            "disabled" => intermediate with { Enabled = false },
            "unknown-enabled" => intermediate with { Enabled = null },
            _ => intermediate with { Pid = 99 },
        };
        Assert.False(Scope(editor, new ScopeNode("span", Parent: intermediate), editor));
    }
    [Fact] public void ScopeWalkIsBoundedAndRejectsCycles()
    {
        var editor = new ScopeNode("editor");
        var owner = editor;
        for (var i = 0; i < 4; i++) owner = new ScopeNode($"child{i}", Parent: owner);
        Assert.True(Scope(editor, owner, editor));
        Assert.False(Scope(editor, new ScopeNode("too-deep", Parent: owner), editor));
        var reads = 0;
        Assert.False(Scope(editor, owner, editor, parent: n => { reads++; return n; }));
        Assert.Equal(1, reads);
    }
    [Fact] public void ScopeRejectsChangedFocusAndProviderFailure()
    {
        var editor = new ScopeNode("editor");
        var owner = new ScopeNode("span", Parent: editor);
        var checks = 0;
        Assert.False(Scope(editor, owner, editor, stable: () => ++checks == 1));
        Assert.Equal(2, checks);
        Assert.False(Scope(editor, owner, editor, stable: () => false,
            parent: _ => throw new Exception("must not walk")));
        Assert.False(Scope(editor, owner, editor, parent: _ => throw new Exception("private provider message")));
    }
    [Fact] public void ProtectedOwnersNeverReachEndpointsOrTextBoundary()
    {
        var editor = new ScopeNode("editor");
        var reads = 0;
        Assert.False(UiaVoiceEditor.ScopeMatches(editor, new ScopeNode("protected", Password: true), editor,
            n => n.Password == false, n => { reads++; return n.Id; },
            n => { reads++; return n.Parent; }, () => { reads++; return true; }, () => true));
        Assert.Equal(0, reads);
    }

    private static AppIdentity Word => new(100, 200, "winword.exe", null, "", false);
    private static EditorSnapshot Original => new("runtime:document:pane", 101, 200, "Before ", " after\n");
    private static UiaReadResult Pane => new(UiaStatus.NoTextPattern, IsPassword: false, ControlType: "Pane",
        IsEnabled: true, IsKeyboardFocusable: true, RuntimeId: "runtime");

    [Fact] public void VerifiedEditorSkipsInsertionSetupWhenAutomaticInsertionIsOff()
    {
        var read = Pane with { ControlType = "Edit", IsEditable = true };
        Assert.Equal(VoiceHold.AdapterSetup.CopyOnly, VoiceHold.PlanAdapter(read, false, false));
        Assert.Equal(VoiceHold.AdapterSetup.Insertion, VoiceHold.PlanAdapter(read, false, true));
        Assert.Equal(VoiceHold.AdapterSetup.CopyOnly, VoiceHold.PlanAdapter(read with { VoiceCopyOnly = true }, false, true));
    }

    [Fact] public void DisablingInsertionStillRequiresIndependentWordEligibilityOrRejects()
    {
        Assert.Equal(VoiceHold.AdapterSetup.WordEligibility, VoiceHold.PlanAdapter(Pane, VoiceHold.WordCandidate(Word, Pane), false));
        var unknown = Pane with { IsPassword = null };
        Assert.Equal(VoiceHold.AdapterSetup.Reject, VoiceHold.PlanAdapter(unknown, VoiceHold.WordCandidate(Word, unknown), false));
        Assert.Equal(VoiceHold.AdapterSetup.Reject, VoiceHold.PlanAdapter(Pane, false, false));
    }

    [Fact] public void WordPaneOnlyEntersNativeVerificationWithPositiveFocusMetadata()
    {
        Assert.True(VoiceHold.WordCandidate(Word, Pane));
        Assert.False(VoiceHold.WordCandidate(Word with { ProcessName = "other.exe" }, Pane));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { IsPassword = true }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { IsEnabled = null }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { RuntimeId = null }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { IsEditable = false }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { ControlType = "Button" }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { Status = UiaStatus.FocusMismatch }));
        Assert.False(VoiceHold.WordCandidate(Word, Pane with { Status = UiaStatus.ReadOnly }));
    }
    [Theory]
    [InlineData(false, -1, 0, true, true, true, 1, true)]
    [InlineData(true, -1, 0, true, true, true, 1, false)]
    [InlineData(false, 0, 0, true, true, true, 1, false)]
    [InlineData(false, -1, 1, true, true, true, 1, false)]
    [InlineData(false, -1, 0, false, true, true, 1, false)]
    [InlineData(false, -1, 0, true, false, true, 1, false)]
    [InlineData(false, -1, 0, true, true, false, 1, false)]
    [InlineData(false, -1, 0, true, true, true, 2, false)]
    public void WordProtectionAndActiveDocumentAreRequired(bool ro, int protection, int pv, bool active, bool window, bool doc, int panes, bool expected) =>
        Assert.Equal(expected, WordVoiceEditor.WritableDocument(ro, protection, pv, active, window, doc, panes));

    [Fact] public void ChangedFocusRuntimeDocumentPaneCaretAndTextReject()
    {
        Assert.True(Original.Matches(Original with { }));
        Assert.False(Original.Matches(null));
        Assert.False(Original.Matches(Original with { Identity = "runtime2:document:pane" }));
        Assert.False(Original.Matches(Original with { Identity = "runtime:document2:pane" }));
        Assert.False(Original.Matches(Original with { Identity = "runtime:document:pane2" }));
        Assert.False(Original.Matches(Original with { Focus = 102 }));
        Assert.False(Original.Matches(Original with { FocusPid = 201 }));
        Assert.False(Original.Matches(Original with { Before = "Before", After = "  after\n" }));
        Assert.False(Original.Matches(Original with { After = " changed\n" }));
    }
    [Theory]
    [InlineData("hello")]
    [InlineData("नमस्ते — مرحبا — café 😀")]
    [InlineData("one\r\ntwo\nthree")]
    public void VerifyInsertionPreservesBothSidesAndTarget(string text)
    {
        var after = Original with { Before = Original.Before + EditorSnapshot.Canonical(text) };
        Assert.True(Original.Applied(after, text));
        Assert.False(Original.Applied(after with { After = "" }, text));
        Assert.False(Original.Applied(after with { Identity = "other" }, text));
        Assert.False(Original.Applied(Original, text));
    }
    [Fact] public void CannotPasteBeyondVerificationBound()
    {
        Assert.True(Original.CanVerify("short\ntext"));
        Assert.False(Original.CanVerify(new string('x', 16000)));
        Assert.False(Original.CanVerify(new string('\n', 9000)));
    }
    [Fact] public void ClipboardChangedDuringSlowValidationNeverPastesOrRestoresOverNewOwner()
    {
        uint sequence = 1; var validations = 0; var pasted = false; var restored = false;
        var result = VoicePaste.Execute(() => { if (++validations == 3) sequence = 3; return true; },
            () => new ClipboardSnapshot([], [], 1), () => sequence, _ => sequence = 2, () => true,
            (_, staged) => { restored = ClipboardPolicy.ShouldRestore(staged, sequence); return RestoreOutcome.SkippedUserChanged; },
            () => pasted = true);
        Assert.False(result.Inserted); Assert.False(pasted); Assert.False(restored); Assert.Equal(3u, sequence);
    }
    [Theory]
    [InlineData("_WwG", "_WwG")]
    [InlineData("private document title", "other")]
    public void NativeClassDiagnosticsCannotEchoArbitraryProviderStrings(string input, string expected) =>
        Assert.Equal(expected, VoiceDiagnostics.FocusClass(input));
}

// The production worker limit is process-wide; only these tests construct an injected worker.
public class VoiceEditorWorkerTests
{
    private static AppIdentity App => new(100, 200, "test.exe", null, "", false);
    private sealed class Fake : IVoiceEditor
    {
        public bool Writable => true;
        public string Adapter => "fixture";
        public string Reason => "fixture";
        public Func<EditorSnapshot?> ReadState = () => new("same", 101, 200, "", "");
        public bool SameRange = true;
        public readonly ManualResetEventSlim Disposed = new();
        public EditorSnapshot? Read() => ReadState();
        public bool RangeUnchanged() => SameRange;
        public void Dispose() => Disposed.Set();
    }
    [Fact] public void ChangedRangeAndReadFailuresFailClosed()
    {
        var fake = new Fake();
        using (var session = new VoiceEditorSession(App, () => fake, false))
        {
            Assert.True(session.Insertable); Assert.True(session.Matches());
            fake.SameRange = false; Assert.False(session.Matches());
            fake.ReadState = () => throw new InvalidOperationException("provider failure");
            Assert.False(session.Matches());
        }
        Assert.True(fake.Disposed.Wait(2000));
    }
    [Fact] public void TimeoutDisablesLateResultAndPreventsUnboundedAbandonedWorkers()
    {
        using var unblock = new ManualResetEventSlim();
        var fake = new Fake { ReadState = () => { unblock.Wait(); return new("same", 101, 200, "", ""); } };
        try
        {
            using var session = new VoiceEditorSession(App, () => fake, true, 50);
            Assert.Equal("adapter-timeout", session.Reason);
            Assert.False(session.Writable); Assert.False(session.Insertable); Assert.False(session.Matches());
            var factoryCalled = false;
            using var second = new VoiceEditorSession(App, () => { factoryCalled = true; return new Fake(); }, true, 50);
            Assert.False(factoryCalled); Assert.False(second.Insertable);
            unblock.Set(); Assert.True(fake.Disposed.Wait(2000));
            Assert.False(session.Insertable); Assert.False(session.Writable);
        }
        finally { unblock.Set(); }
    }
}
