// No desktop, audio, COM, input or clipboard access: immutable evidence and bounded-worker regressions.
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Voice;
using FlaUI.Core.Definitions;

namespace TypeEase.Agent.Tests;

public class VoiceEditorTests
{
    [Theory]
    [InlineData("\uFFFC")]
    [InlineData("\n")]
    public void ChromiumEmptyMarkerCanDisappearOnlyOnExactFirstWrite(string marker)
    {
        var empty = new EditorSnapshot("id", 3, 4, "", marker) { EmptyChromeMarker = true };
        var expected = new EditorSnapshot("id", 3, 4, "Blue", "");
        Assert.True(empty.Applied(expected, "Blue"));
        Assert.False(empty.Matches(empty with { After = "" }));
        Assert.False(empty.Matches(empty with { EmptyChromeMarker = false }));
        Assert.False((empty with { EmptyChromeMarker = false }).Applied(expected, "Blue"));
        Assert.False((empty with { Before = "B" }).Applied(expected, "lue"));
        Assert.False((empty with { After = " " }).Applied(expected, "Blue"));
        Assert.False(empty.Applied(expected with { Identity = "elsewhere" }, "Blue"));
        Assert.False(empty.Applied(expected with { Before = "BlueBlue" }, "Blue"));
        Assert.False(empty.Applied(expected with { After = "x" }, "Blue"));
    }

    [Fact]
    public void PlainContentEditableRequiresPositiveChromiumAndWritableRangeEvidence()
    {
        bool Check(ControlType type = ControlType.Group, string framework = "Chrome", bool value = false,
            bool? readOnly = false, string? aria = "multiline=true") =>
            UiaVoiceEditor.ChromeGroupCandidate(type, framework, value, readOnly, aria);
        Assert.True(Check());
        Assert.False(Check(ControlType.Pane));
        Assert.False(Check(framework: "unknown"));
        Assert.False(Check(value: true));
        Assert.False(Check(readOnly: true));
        Assert.False(Check(readOnly: null));
        Assert.False(Check(aria: null));
        Assert.False(Check(aria: "notmultiline=true"));
        Assert.False(Check(aria: "multiline=true;readonly=true"));
        Assert.False(Check(aria: "multiline=true;disabled=true"));
    }

    [Fact]
    public void OnlyTextSurfacesCanQualifyForReviewWhenWriteabilityIsUnknown()
    {
        Assert.True(UiaSelectionProvider.ReviewCandidate("chrome.exe", ControlType.Edit, false));
        Assert.True(UiaSelectionProvider.ReviewCandidate("msedge.exe", ControlType.Document, true));
        Assert.True(UiaSelectionProvider.ReviewCandidate("ms-teams.exe", ControlType.Group, true));
        Assert.False(UiaSelectionProvider.ReviewCandidate("chrome.exe", ControlType.Group, false));
        Assert.False(UiaSelectionProvider.ReviewCandidate("chrome.exe", ControlType.Pane, true));
        Assert.False(UiaSelectionProvider.ReviewCandidate("winword.exe", ControlType.Document, true));
        Assert.False(UiaSelectionProvider.ReviewCandidate("Code.exe", ControlType.Edit, true));
    }

    [Fact]
    public void ReviewNeverGrantsAnAdapterOrClipboardFallback()
    {
        var review = new UiaReadResult(UiaStatus.VoiceReviewOnly, IsPassword: false, IsEnabled: true,
            IsKeyboardFocusable: true, ControlType: "Edit", RuntimeId: "id", NativeFocus: 75, VoiceCopyOnly: true);
        Assert.True(VoiceHold.CanRecord(review));
        Assert.False(VoiceTarget.Safe(review));
        Assert.False(review.ClipboardFallbackSafe);
        foreach (var consent in new[] { false, true })
            Assert.Equal(VoiceHold.AdapterSetup.CopyOnly, VoiceHold.PlanAdapter(review, false, consent));
        foreach (var invalid in new[] {
            review with { IsPassword = true }, review with { IsPassword = null }, review with { IsEnabled = false },
            review with { IsKeyboardFocusable = null }, review with { RuntimeId = "" }, review with { NativeFocus = 0 },
            review with { ControlType = "Pane" }, review with { VoiceCopyOnly = false }, review with { IsEditable = false },
            review with { Status = UiaStatus.ReadOnly }, review with { Status = UiaStatus.FocusMismatch },
            review with { Status = UiaStatus.Timeout }, review with { Status = UiaStatus.Error }
        }) Assert.Equal(VoiceHold.AdapterSetup.Reject, VoiceHold.PlanAdapter(invalid, false, true));
    }

    [Fact]
    public void AnUnverifiedFieldMayBeRecordedForCopyButNeverAPossiblePassword()
    {
        // What a web app's outer surface reports before, or instead of, its real field.
        var surface = new UiaReadResult(UiaStatus.Error, IsPassword: false, ControlType: "Pane", IsEnabled: true,
            IsKeyboardFocusable: false, NativeFocus: 75, VoiceDiagnostic: "editor-focus-unverified");
        Assert.False(VoiceHold.CanRecord(surface));
        Assert.Equal(VoiceHold.AdapterSetup.Reject, VoiceHold.PlanAdapter(surface, false, true));
        foreach (var status in new[] { UiaStatus.Error, UiaStatus.ReadOnly, UiaStatus.NoTextPattern, UiaStatus.FocusMismatch })
            Assert.True(VoiceHold.CanReview(surface with { Status = status }));
        foreach (var refused in new[] {
            surface with { IsPassword = true }, surface with { IsPassword = null }, surface with { NativeFocus = 0 },
            surface with { Status = UiaStatus.PasswordField }, surface with { Status = UiaStatus.PasswordStatusUnverified },
            surface with { Status = UiaStatus.Timeout }, new UiaReadResult(UiaStatus.NoFocusedElement)
        }) Assert.False(VoiceHold.CanReview(refused));
    }

    [Fact]
    public void OnlyAFieldThatIsStillAppearingIsAskedForAgain()
    {
        var late = new UiaReadResult(UiaStatus.Error, IsPassword: false, NativeFocus: 75, VoiceDiagnostic: "editor-focus-unverified");
        Assert.True(VoiceHold.Unsettled(late));
        Assert.True(VoiceHold.Unsettled(new(UiaStatus.NoFocusedElement)));
        Assert.True(VoiceHold.Unsettled(late with { Status = UiaStatus.FocusMismatch, VoiceDiagnostic = "editor-anchor-missing" }));
        Assert.False(VoiceHold.Unsettled(late with { Status = UiaStatus.PasswordField, VoiceDiagnostic = null }));
        Assert.False(VoiceHold.Unsettled(late with { Status = UiaStatus.ReadOnly, VoiceDiagnostic = null }));
        Assert.False(VoiceHold.Unsettled(late with { VoiceDiagnostic = "editor-writeability-unverified" }));
        Assert.False(VoiceHold.Unsettled(Pane with { Status = UiaStatus.EmptySelection, IsEditable = true }));
    }

    [Fact]
    public void RequeryIsBoundedToMissingAnchorOrHostPlaceholderAndNeverAuthorizesMismatch()
    {
        Assert.True(VoiceFocus.MayRetryAnchor("editor-anchor-missing", 2, 0, 1));
        Assert.True(VoiceFocus.MayRetryAnchor("editor-anchor-process-mismatch", 2, 1, 1));
        Assert.False(VoiceFocus.MayRetryAnchor("editor-anchor-process-mismatch", 2, 3, 1));
        Assert.False(VoiceFocus.MayRetryAnchor("editor-anchor-outside-host", 2, 1, 1));
        Assert.False(VoiceFocus.MayRetryAnchor("editor-process-unverified", 2, 2, 1));
        Assert.False(VoiceFocus.MayRetryAnchor("editor-anchor-missing", 0, 0, 1));
        Assert.NotNull(VoiceFocus.OwnershipFailure(2, 1, 5, true, 1, "renderer.exe"));
        Assert.Null(VoiceFocus.OwnershipFailure(2, 1, 5, true, 2, "renderer.exe"));
    }

    [Fact]
    public void ChromeParagraphRequiresDirectParentAndExactFullRange()
    {
        bool Check(ControlType control = ControlType.Edit, string framework = "Chrome",
            bool provider = false, string? parent = "editor", bool full = true) =>
            UiaVoiceEditor.ExactChromeParagraph(control, framework, provider, parent, "editor", () => full);
        Assert.True(Check());
        Assert.False(Check(ControlType.Document));
        Assert.False(Check(framework: "Win32"));
        Assert.False(Check(provider: true));
        Assert.False(Check(parent: null));
        Assert.False(Check(parent: "nested"));
        Assert.False(Check(full: false));
    }

    [Fact]
    public void CaretLeafNeedsItsOwnPassivePathToTheExactEditor()
    {
        var editor = new ScopeNode("editor");
        var group = new ScopeNode("group", Parent: editor);
        var leaf = new ScopeNode("leaf", Parent: group);
        bool Check(ScopeNode owner, ScopeNode selection, bool owned = true, string blocked = "") =>
            UiaVoiceEditor.ScopeMatches(editor, owner, selection,
                n => n.Pid == editor.Pid && n.Password == false && n.Enabled == true,
                n => n.Id, n => n.Parent, () => true, () => true, () => false, n => n.Id != blocked, () => owned);
        Assert.True(Check(group, leaf));
        Assert.True(Check(editor, leaf));
        Assert.True(Check(editor, group));
        Assert.False(Check(group, leaf, owned: false));
        Assert.False(Check(group, leaf, blocked: "leaf"));
        Assert.False(Check(group, leaf, blocked: "group"));
        Assert.False(Check(group, new ScopeNode("leaf", Parent: new ScopeNode("other-field"))));
        Assert.False(Check(group, new ScopeNode("orphan")));
        Assert.False(Check(group, leaf with { Pid = 3 }));
        Assert.False(Check(group, leaf with { Password = null }));
        Assert.False(Check(group, new ScopeNode("leaf", Parent: group with { Enabled = false })));
        Assert.False(Check(new ScopeNode("page"), leaf));
        var deep = leaf;
        for (var i = 0; i < 3; i++) deep = new ScopeNode($"deep{i}", Parent: deep);
        Assert.False(Check(editor, deep));
    }

    [Fact]
    public void CaretLeafMustBeEditableChromiumTextOrPlainParagraph()
    {
        bool Check(ControlType editor = ControlType.Edit, string framework = "Chrome", ControlType leaf = ControlType.Text,
            bool provider = true, string? aria = "multiline=false") =>
            UiaVoiceEditor.CaretLeafCandidate(editor, framework, leaf, provider, aria);
        Assert.True(Check());
        Assert.True(Check(leaf: ControlType.Group, provider: false));
        Assert.True(Check(editor: ControlType.Group));
        Assert.False(Check(editor: ControlType.Document));
        Assert.False(Check(framework: "Win32"));
        Assert.False(Check(leaf: ControlType.Group, provider: true));
        Assert.False(Check(leaf: ControlType.Edit));
        Assert.False(Check(leaf: ControlType.Hyperlink));
        Assert.False(Check(aria: "readonly=true;multiline=false"));
        Assert.False(Check(aria: "disabled=true"));
        Assert.True(Check(framework: "Gecko", aria: null));
        Assert.False(Check(framework: "Gecko", provider: false, aria: null));
        Assert.False(Check(framework: "Gecko", leaf: ControlType.Group, provider: false, aria: null));
        Assert.False(Check(framework: "Gecko", editor: ControlType.Group, aria: null));
    }

    [Theory]
    [InlineData("", "Type a message\n", true)]
    [InlineData("Type a message", "\n", true)]
    [InlineData("Type", " a message\n", false)]
    public void OnlyGeneratedTextWithTheCaretAtItsEdgeIsAPlaceholder(string left, string right, bool placeholder)
    {
        Assert.Equal(placeholder ? UiaVoiceEditor.EmptyShape.Placeholder : UiaVoiceEditor.EmptyShape.None,
            UiaVoiceEditor.ClassifyEmpty(left, right, [("Type a message", true), ("\n", false)]));
        // The same words typed by the user are a draft, whatever they look like.
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, UiaVoiceEditor.ClassifyEmpty(left, right, [("Type a message", false), ("\n", false)]));
    }

    [Fact]
    public void AnyDraftTextOrIncompleteEvidencePreventsAnEmptyResult()
    {
        UiaVoiceEditor.EmptyShape Shape(string left, string right, params (string, bool)[] leaves) =>
            UiaVoiceEditor.ClassifyEmpty(left, right, leaves);
        Assert.Equal(UiaVoiceEditor.EmptyShape.Placeholder, Shape("", "Write here", ("Write here", true)));
        Assert.Equal(UiaVoiceEditor.EmptyShape.Filler, Shape("", "\n", ("\n", false)));
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("", "Write here"));
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("", "Write here\n", ("Write", true), ("\n", false)));
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("@Sam", "hi\n", ("@Sam", true), ("hi", false), ("\n", false)));
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("", "\n@Sam", ("\n", false), ("@Sam", true)));
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("", "  \n", ("  ", true), ("\n", false)));
        var large = new string('a', UiaVoiceEditor.MaxPlaceholder + 1);
        Assert.Equal(UiaVoiceEditor.EmptyShape.None, Shape("", large, (large, true)));
    }

    [Fact]
    public void PlaceholderMayVanishOnlyForTheExactFirstWrite()
    {
        var empty = new EditorSnapshot("id", 3, 4, "Type a message", "\n") { GeneratedPlaceholder = true };
        var expected = new EditorSnapshot("id", 3, 4, "Hey bro", "");
        Assert.Equal("Hey bro", empty.SpacedAtCaret("Hey bro"));
        Assert.True(empty.Applied(expected, "Hey bro"));
        Assert.True(empty.Applied(expected with { After = "\n" }, "Hey bro"));
        Assert.False((empty with { GeneratedPlaceholder = false }).Applied(expected, "Hey bro"));
        Assert.False(empty.Applied(expected with { Before = "Hey br" }, "Hey bro"));
        Assert.False(empty.Applied(expected with { Before = "Hey broHey bro" }, "Hey bro"));
        Assert.False(empty.Applied(expected with { After = "Type a message\n" }, "Hey bro"));
        Assert.False(empty.Applied(expected with { Identity = "other" }, "Hey bro"));
        Assert.False(empty.Applied(empty, "Type a message"));
        Assert.False(empty.Matches(empty with { GeneratedPlaceholder = false }));
        var chip = empty with { Before = "@Sam" };
        Assert.Equal(" Hey", chip.SpacedAtCaret("Hey"));
        Assert.True(chip.Applied(expected with { Before = "@Sam Hey" }, " Hey"));
        Assert.False(chip.Applied(expected with { Before = "@Sa Hey" }, " Hey"));
        Assert.False(chip.Applied(expected with { Before = "@Sam Hey", After = "x" }, " Hey"));
    }

    [Fact]
    public void BrowserSpaceSwapIsAcceptedOnlyAfterAWrite()
    {
        var typed = new EditorSnapshot("id", 3, 4, "Hello\u00a0", "");
        Assert.Equal("Hey", typed.SpacedAtCaret("Hey"));
        Assert.True(typed.Applied(typed with { Before = "Hello Hey" }, "Hey"));
        Assert.True((typed with { Before = "@Sam" }).Applied(typed with { Before = "@Sam\u00a0Hey" }, " Hey"));
        Assert.False(typed.Applied(typed with { Before = "HelloHey" }, "Hey"));
        Assert.False(typed.Applied(typed with { Before = "Hello\u2007Hey" }, "Hey"));
        Assert.False(typed.Matches(typed with { Before = "Hello " }));
        Assert.Equal(1, typed.Arrived(typed with { Before = "Hello H" }, "Hey"));
    }

    [Fact]
    public void RunEdgesWithoutALineBreakNeverBorrowANeighbourForSpacing()
    {
        var joined = new EditorSnapshot("id", 3, 4, "First", "Second");
        Assert.Equal(" Hey ", joined.SpacedAtCaret("Hey"));
        Assert.Equal(" Hey", (joined with { AtRunEnd = true }).SpacedAtCaret("Hey"));
        Assert.Equal("Hey ", (joined with { AtRunStart = true }).SpacedAtCaret("Hey"));
        Assert.True((joined with { AtRunEnd = true }).Applied(joined with { Before = "First Hey" }, " Hey"));
    }

    [Fact]
    public void EmptyParagraphKeepsBothNeighboursAndItsOwnLine()
    {
        var between = new EditorSnapshot("id", 3, 4, "One", "\nTwo") { EmptyParagraph = true };
        Assert.Equal("Hey", between.SpacedAtCaret("Hey"));
        Assert.Equal(" Hey", (between with { EmptyParagraph = false }).SpacedAtCaret("Hey"));
        var expected = new EditorSnapshot("id", 3, 4, "One\nHey", "\nTwo");
        Assert.True(between.Applied(expected, "Hey"));
        Assert.False(between.Applied(expected with { Before = "One Hey" }, "Hey"));
        Assert.False(between.Applied(expected with { Before = "Hey" }, "Hey"));
        Assert.False(between.Applied(expected with { After = "" }, "Hey"));
        Assert.False((between with { EmptyParagraph = false }).Applied(expected, "Hey"));
        var last = new EditorSnapshot("id", 3, 4, "Draft", "\n") { EmptyParagraph = true };
        Assert.True(last.Applied(expected with { Before = "Draft\nHey", After = "" }, "Hey"));
        Assert.False(last.Applied(expected with { Before = "Draft\nHey", After = "x" }, "Hey"));
        Assert.False(last.Matches(last with { EmptyParagraph = false }));
    }

    [Fact]
    public void ReadbackOutcomesSeparateIgnoredInputFromUnreadableOrDifferentText()
    {
        var before = new EditorSnapshot("id", 3, 4, "Hi", "");
        Assert.Equal("input-not-applied", VoiceEditorSession.Outcome(before, before with { }));
        Assert.Equal("readback-unavailable", VoiceEditorSession.Outcome(before, null));
        Assert.Equal("insertion-mismatch", VoiceEditorSession.Outcome(before, before with { Before = "Hi th" }));
        Assert.Equal("target-changed-after-input", VoiceEditorSession.Outcome(before, before with { Identity = "other" }));
        // Partial arrival extends the read window but never counts as success.
        Assert.Equal(3, before.Arrived(before with { Before = "Hi th" }, " there"));
        Assert.False(before.Applied(before with { Before = "Hi th" }, " there"));
        Assert.Equal(0, before.Arrived(before with { Before = "Hi xx" }, " there"));
        Assert.Equal(0, before.Arrived(before with { Before = "Hi th", Focus = 9 }, " there"));
        Assert.Equal(0, before.Arrived(null, " there"));
    }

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

    [Theory]
    [InlineData("word-nativeom", "Hey bro, how are you?", true)]
    [InlineData("word-nativeom", "कल सुबह मीटिंग है।", true)]
    [InlineData("word-nativeom", "It’s “done” — ok…", true)]
    [InlineData("word-nativeom", "two\nlines", false)]
    [InlineData("word-nativeom", "tab\there", false)]
    [InlineData("word-nativeom", "soft\u00ADhyphen", false)]
    [InlineData("word-nativeom", "   ", false)]
    [InlineData("hosted-uia-text", "Hey", false)]
    [InlineData("none", "Hey", false)]
    public void OnlyPlainSingleLineTextUsesTheWordDocumentEdit(string adapter, string text, bool expected) =>
        Assert.Equal(expected, VoiceEditorSession.CanEdit(adapter, text));

    [Fact] public void OnlyTheExactWinUiIslandChainCanHostAnotherProcessesField()
    {
        const string host = WebViewIsland.Host, bridge = WebViewIsland.Bridge, input = WebViewIsland.Input;
        Assert.True(WebViewIsland.Chain(host, bridge, input, true, 5, 5, 5));
        Assert.False(WebViewIsland.Chain("Chrome_WidgetWin_1", bridge, input, true, 5, 5, 5));
        Assert.False(WebViewIsland.Chain(host, "Edit", input, true, 5, 5, 5));
        Assert.False(WebViewIsland.Chain(host, bridge, "Chrome_WidgetWin_1", true, 5, 5, 5));
        Assert.False(WebViewIsland.Chain(host, bridge, input, false, 5, 5, 5));
        Assert.False(WebViewIsland.Chain(host, bridge, input, true, 5, 6, 5));
        Assert.False(WebViewIsland.Chain(host, bridge, input, true, 5, 5, 6));
        Assert.False(WebViewIsland.Chain(host, bridge, input, true, 0, 0, 0));
        Assert.True(WebViewIsland.OwnRuntime("msedgewebview2.exe", 5, 5));
        Assert.True(WebViewIsland.OwnRuntime("MsEdgeWebView2.exe", 5, 5));
        Assert.False(WebViewIsland.OwnRuntime("msedgewebview2.exe", 6, 5)); // Another app's runtime.
        Assert.False(WebViewIsland.OwnRuntime("chrome.exe", 5, 5));
        Assert.False(WebViewIsland.OwnRuntime(null, 5, 5));
        Assert.False(WebViewIsland.OwnRuntime("msedgewebview2.exe", 0, 0));
        Assert.False(WebViewIsland.Owns(0, Word, 0));
        Assert.False(WebViewIsland.Hosts(200, Word, 0));
        Assert.False(WebViewIsland.Anchors(200, Word, 0));
    }

    [Fact] public void ALateWorkerCanNeverWriteAfterTheCallerClosedTheClaim()
    {
        var late = new VoiceEditorSession.OnceClaim();
        Assert.True(late.Close());
        Assert.False(late.Take());
        var taken = new VoiceEditorSession.OnceClaim();
        Assert.True(taken.Take());
        Assert.False(taken.Take());
        Assert.False(taken.Close());
        for (var i = 0; i < 200; i++)
        {
            var race = new VoiceEditorSession.OnceClaim();
            var results = new bool[2];
            Parallel.Invoke(() => results[0] = race.Take(), () => results[1] = race.Close());
            Assert.True(results[0] ^ results[1]);
        }
    }

    [Fact] public void OnlyWordVersionsWithoutTheHwndMemberRelyOnTheNativeWindowProof()
    {
        nint Missing() => throw new InvalidOperationException("no such member");
        Assert.True(WordVoiceEditor.OwnsWindow("14.0", Missing, 7));
        Assert.True(WordVoiceEditor.OwnsWindow("16.0", () => 7, 7));
        Assert.False(WordVoiceEditor.OwnsWindow("15.0", () => 8, 7));
        foreach (var unknown in new[] { null, "", "x", "0.0", "-1" })
            Assert.False(WordVoiceEditor.OwnsWindow(unknown, () => 8, 7));
        Assert.Throws<InvalidOperationException>(() => WordVoiceEditor.OwnsWindow("16.0", Missing, 7));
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
