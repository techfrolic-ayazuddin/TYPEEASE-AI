using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Selection;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Tests;

public class VoiceTests
{
    [Theory]
    [InlineData(0x20, 0x20, 0xA2, "primary-released")]
    [InlineData(0x20, 0xA3, 0x20, "modifier-released")]
    [InlineData(0x78, 0x78, 0xA2, "primary-released")]
    public void DelayedHookKeepsFirstPhysicalRelease(int primary, int first, int second, string reason)
    {
        var state = new VoiceKeyState([0x11, primary]);
        Assert.Null(state.PollRelease(_ => false));
        state.Observe(0x101, first, 0);
        state.Observe(0x101, second, 0);
        Assert.Equal(reason, state.PollRelease(_ => false));
    }

    [Fact]
    public void MissingSampleCannotAuthorizeOrHideAVeto()
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        Assert.Null(state.PollRelease(key => key == 0x11));
        Assert.Equal("primary-state-unconfirmed", state.PollRelease(_ => true));
        state.Observe(0x101, 0x20, 0x10);
        Assert.Equal("injected-input", state.PollRelease(_ => true));
        Assert.False(state.Released);
    }

    [Theory]
    [InlineData(false, true, null, false)]
    [InlineData(true, false, null, false)]
    [InlineData(false, false, 100L, false)]
    [InlineData(true, false, 100L, true)]
    [InlineData(false, true, 100L, true)]
    public void DeliveryRequiresStopAndReleaseOrLatch(bool released, bool latched, long? stop, bool expected)
        => Assert.Equal(expected, VoiceHold.CanDeliver(released, latched, stop));

    [Theory]
    [InlineData(5)]
    [InlineData(10)]
    [InlineData(15)]
    public void ExtendedDeadlineKeepsSetupAndSealSeparate(int minutes)
    {
        var limit = minutes * 60_000;
        Assert.False(VoiceHold.Expired(limit + 24_999, false, null, minutes));
        Assert.True(VoiceHold.Expired(limit + 25_000, false, null, minutes));
        Assert.False(VoiceHold.Expired(limit + 100_000, true, limit, minutes));
        Assert.True(VoiceHold.Expired(limit + 135_000, true, limit, minutes));
        Assert.True(VoiceHold.Expired(100, true, null, minutes));
    }

    [Fact]
    public void ConversionKeepsVetoAndAcceptsConfiguredStopAfterRelease()
    {
        var input = new VoiceKeyState([0x11, 0x20]);
        Assert.True(input.TryLatch([0x11, 0x78]));
        Assert.False(input.TryLatch([]));
        input.Observe(0x101, 0x20, 0);
        input.Observe(0x100, 0x78, 0);
        Assert.Null(input.Check(_ => false));
        input.Observe(0x100, 0x1B, 0);
        Assert.Equal("hands-free-discard", input.Check(_ => true));
    }

    [Theory]
    [InlineData(0x101, 0x20, 0)]
    [InlineData(0x100, 0x20, 16)]
    [InlineData(0x100, 0x41, 0)]
    public void ReleaseOrVetoPreventsConversion(int message, int key, int flags)
    {
        var input = new VoiceKeyState([0x11, 0x20]);
        input.Observe((nuint)message, key, flags);
        Assert.False(input.TryLatch([]));
        Assert.NotNull(input.Check(_ => true));
    }

    [Theory]
    [InlineData(110000, 130000)]
    [InlineData(119999, 150000)]
    [InlineData(120000, 180000)]
    public void HandsFreeStopSurvivesCaptureDeadline(int stop, int now)
    {
        var input = new VoiceKeyState([0x11, 0x78], true);
        Assert.Null(input.Check(_ => false));
        Assert.False(VoiceHold.Expired(now, input.Released, stop));
        Assert.True(VoiceHold.Expired(stop + 140000, input.Released, stop));
    }

    [Fact]
    public void PreparationDoesNotConsumeRecordingTime()
    {
        Assert.False(VoiceHold.Expired(132000, false, null));
        Assert.True(VoiceHold.Expired(150000, false, null));
    }

    [Theory]
    [InlineData(0, "released")]
    [InlineData(1, "partial")]
    [InlineData(2, "partial")]
    [InlineData(3, "partial")]
    [InlineData(4, "partial")]
    [InlineData(6, "partial")]
    [InlineData(7, "held")]
    public void FullChordRequiredForActivationAndFullReleaseForRearm(int mask, string expected)
    {
        var keys = VoiceHold.ShortcutKeys("Control+Alt+T");
        Assert.Equal(expected, VoiceHold.SampleGesture(keys, key => (mask & (1 << Array.IndexOf(keys, key))) != 0, () => true));
    }

    [Theory]
    [InlineData(0)]
    [InlineData(1)]
    public void NoReleaseOnInaccessibleOrChangingDesktop(int goodSamples)
    {
        Assert.Equal("unknown", VoiceHold.SampleGesture(VoiceHold.ShortcutKeys("Control+Space"), _ => false, () => goodSamples-- > 0));
    }

    [Theory]
    [InlineData(null, false, true, false)]
    [InlineData(false, false, true, false)]
    [InlineData(true, false, true, true)]
    [InlineData(false, true, true, true)]
    [InlineData(null, true, true, true)]
    [InlineData(null, null, true, null)]
    [InlineData(false, null, true, null)]
    [InlineData(null, false, false, null)]
    public void DocumentRecordingRequiresExplicitWritableOwnedRange(bool? value, bool? range, bool ownsRange, bool? expected) =>
        Assert.Equal(expected, UiaSelectionProvider.VoiceReadOnly(FlaUI.Core.Definitions.ControlType.Document, value, range, ownsRange));

    [Fact] public void ReadableUnknownControlCannotBecomeVoiceEditable() =>
        Assert.Null(UiaSelectionProvider.VoiceReadOnly(FlaUI.Core.Definitions.ControlType.Pane, false, false, true));

    [Theory]
    [InlineData(false, false, true, true)]
    [InlineData(null, false, true, true)]
    [InlineData(true, false, true, false)]
    [InlineData(null, null, true, false)]
    [InlineData(false, true, true, false)]
    [InlineData(null, false, false, false)]
    public void GroupRecordingRequiresWritableRangeAndScopedActiveCaret(bool? value, bool? range,
        bool caretAndScope, bool expected)
    {
        Assert.Equal(expected, UiaVoiceEditor.GroupAllowsRecording(FlaUI.Core.Definitions.ControlType.Group,
            value, range, () => caretAndScope));
        Assert.False(UiaVoiceEditor.GroupAllowsRecording(FlaUI.Core.Definitions.ControlType.Pane,
            value, range, () => caretAndScope));
    }

    [Fact] public void KnownEditWithWritableValueAndOwnedSelectionRemainsEligible() =>
        Assert.False(UiaSelectionProvider.VoiceReadOnly(FlaUI.Core.Definitions.ControlType.Edit, false, null, true));

    [Fact] public void AccessibilityVetoReasonsDistinguishProtectedFromUnprovenRanges()
    {
        Assert.Equal("password-field", VoiceHold.ReadFailure(new(UiaStatus.PasswordField)));
        var unknown = new UiaReadResult(UiaStatus.PasswordStatusUnverified);
        Assert.Equal("password-status-unverified", VoiceHold.ReadFailure(unknown));
        Assert.False(VoiceTarget.Safe(unknown));
        Assert.False(unknown.ClipboardFallbackSafe);
        Assert.Equal("read-only-field", VoiceHold.ReadFailure(new(UiaStatus.ReadOnly)));
        Assert.Equal("editable-range-unverified", VoiceHold.ReadFailure(new(UiaStatus.ReadOnly, Detail: "unproven")));
        Assert.Equal("accessibility-timeout", VoiceHold.ReadFailure(new(UiaStatus.Timeout)));
    }
    [Theory]
    [InlineData(true, true, false, true, true, 0)]
    [InlineData(false, true, true, true, false, 0)]
    [InlineData(null, false, false, true, null, 0)]
    [InlineData(null, true, false, true, false, 1)]
    [InlineData(null, true, false, false, null, 1)]
    [InlineData(null, true, null, true, null, 1)]
    [InlineData(null, true, true, false, true, 1)]
    public void PasswordRecheckRequiresSameHeldEditor(bool? initial, bool before, bool? second,
        bool after, bool? expected, int reads)
    {
        var checks = 0;
        var actualReads = 0;
        var result = UiaSelectionProvider.RecheckPassword(initial, () => ++checks == 1 ? before : after,
            () => { actualReads++; return second; });
        Assert.Equal(expected, result);
        Assert.Equal(reads, actualReads);
    }

    [Fact] public void MissingOrUnavailableHoldEvidenceBlocksPasswordRecheck()
    {
        bool? NeverRead() => throw new InvalidOperationException();
        Assert.Null(UiaSelectionProvider.RecheckPassword(null, null, NeverRead));
        Assert.Null(UiaSelectionProvider.RecheckPassword(null, () => throw new InvalidOperationException(), NeverRead));
    }

    [Fact] public void HostedFocusRequiresTheActualRootAndProviderAnchor()
    {
        Assert.Null(VoiceFocus.OwnershipFailure(12, 10, 99, true, 12, "renderer.exe"));
        Assert.Equal("editor-anchor-missing", VoiceFocus.OwnershipFailure(12, 10, 0, false, 0, null));
        Assert.Equal("editor-anchor-outside-host", VoiceFocus.OwnershipFailure(12, 10, 99, false, 12, "renderer.exe"));
        Assert.Equal("editor-anchor-process-mismatch", VoiceFocus.OwnershipFailure(12, 10, 99, true, 10, "renderer.exe"));
        Assert.Equal("editor-process-unverified", VoiceFocus.OwnershipFailure(12, 10, 99, true, 12, null));
    }

    [Fact] public void RecoveryCannotPromoteAnUnrelatedOrCyclicFocusPath()
    {
        var parents = new Dictionary<string, string> { ["edit"] = "page", ["page"] = "surface" };
        string? Parent(string id) => parents.GetValueOrDefault(id);
        Assert.True(VoiceFocus.DescendsFrom("edit", "surface", id => id, Parent));
        Assert.False(VoiceFocus.DescendsFrom("edit", "other-surface", id => id, Parent));
        Assert.False(VoiceFocus.DescendsFrom("edit", "edit", id => id, Parent));
        parents["page"] = "edit";
        Assert.False(VoiceFocus.DescendsFrom("edit", "surface", id => id, Parent));
    }

    [Theory]
    [InlineData("ChatGPT.exe", "chatgpt-desktop")]
    [InlineData("chrome.exe", "chrome")]
    [InlineData("Slack.exe", "slack")]
    [InlineData("private-company-tool.exe", "other")]
    public void HoldTraceUsesOnlyClosedHostNames(string process, string expected) =>
        Assert.Equal(expected, VoiceHold.DiagnosticHost(process));

    [Theory]
    [InlineData("uia-text", "Hello, how are you?", true)]
    [InlineData("hosted-uia-text", "कल सुबह दस बजे।", true)]
    [InlineData("word", "No", false)]
    [InlineData("none", "No", false)]
    [InlineData("uia-text", " \r\n", false)]
    [InlineData("uia-text", "hello\nsend", false)]
    [InlineData("uia-text", "hello\t", false)]
    [InlineData("uia-text", "hello\u2028send", false)]
    [InlineData("uia-text", "hello\u2029send", false)]
    [InlineData("uia-text", "hello\u202esend", false)]
    [InlineData("uia-text", "  /call", false)]
    [InlineData("uia-text", "Hi @everyone", false)]
    public void TypeOnlyShortOrdinaryEditorText(string adapter, string text, bool accepted)
    {
        Assert.Equal(accepted, VoiceEditorSession.CanType(adapter, text));
    }

    [Fact]
    public void TypeLimitsIncludeBoundaryWhitespace()
    {
        Assert.True(VoiceEditorSession.CanType("uia-text", new string('a', 500)));
        Assert.False(VoiceEditorSession.CanType("uia-text", new string('a', 500) + " "));
        Assert.False(VoiceEditorSession.CanType("uia-text", "a\ud800"));
    }

    [Theory]
    [InlineData(true, true, true, "inserted")]
    [InlineData(false, true, true, "target-changed")]
    [InlineData(true, false, true, "insertion-unverified-check-target")]
    [InlineData(true, true, false, "insertion-unverified-check-target")]
    public void TypeDispatchRequiresFinalGuardAndReadback(bool live, bool complete, bool exact, string expected)
    {
        int sent = 0, checkedCount = 0;
        var result = VoiceEditorSession.TypeOnce(ready => {
            if (!ready()) return false;
            sent++;
            return complete;
        }, () => live, () => { checkedCount++; return exact; });
        Assert.Equal(live ? 1 : 0, sent);
        Assert.Equal(live && complete ? 1 : 0, checkedCount);
        Assert.Equal(expected, result.Reason);
        Assert.Equal(expected == "inserted", result.Inserted);
    }

    [Fact]
    public void TypingStopsAtTheFirstFailedStepCheck()
    {
        var text = new string('a', 15) + "\U0001F600" + new string('b', 30);
        var steps = new List<string>();
        Assert.True(TypeEase.Agent.Input.KeyboardInput.TypeSteps(text, () => true, s => { steps.Add(s); return true; }));
        Assert.Equal(text, string.Concat(steps));
        Assert.All(steps, s => Assert.True(s.Length <= TypeEase.Agent.Input.KeyboardInput.GuardedUnits && !char.IsHighSurrogate(s[^1])));
        int checks = 0; steps.Clear();
        Assert.False(TypeEase.Agent.Input.KeyboardInput.TypeSteps(text, () => ++checks < 2, s => { steps.Add(s); return true; }));
        Assert.Single(steps);
        Assert.False(TypeEase.Agent.Input.KeyboardInput.TypeSteps(text, () => true, _ => false));
        steps.Clear();
        Assert.False(TypeEase.Agent.Input.KeyboardInput.TypeSteps("ok\r", () => true, s => { steps.Add(s); return true; }));
        Assert.Empty(steps);
    }

    [Theory]
    [InlineData(1, "target-changed")]
    [InlineData(2, "input-interrupted")]
    public void InterruptedTypingIsNeverReportedAsUntouched(int failAt, string expected)
    {
        int checks = 0, sent = 0;
        var result = VoiceEditorSession.TypeOnce(ready => TypeEase.Agent.Input.KeyboardInput.TypeSteps(new string('a', 40), ready, _ => { sent++; return true; }),
            () => ++checks != failAt, () => true, () => "input-interrupted");
        Assert.False(result.Inserted);
        Assert.Equal(expected, result.Reason);
        Assert.Equal(failAt - 1, sent);
    }

    [Theory]
    [InlineData(0xE7)]
    [InlineData(0xA2)]
    [InlineData(0x56)]
    public void OnlyOwnTaggedDeliverySurvivesHandsFreeHook(int key)
    {
        var input = new VoiceKeyState([0x11, 0x78], true);
        var tag = input.BeginDelivery();
        Assert.NotEqual((nuint)0, tag);
        input.Observe(0x100, key, 0x10, tag);
        input.Observe(0x101, key, 0x10, tag);
        Assert.False(input.Invalidated);
        Assert.Equal((nuint)0, input.BeginDelivery());
        input.Observe(0x100, key, 0x10, tag ^ 1);
        Assert.True(input.Invalidated);
    }

    [Fact]
    public void TaggedEnterAndPriorVetoRemainBlocked()
    {
        var input = new VoiceKeyState([0x11, 0x78], true);
        input.Observe(0x100, 0x0D, 0x10, input.BeginDelivery());
        Assert.True(input.Invalidated);
        var veto = new VoiceKeyState([0x11, 0x78], true);
        veto.Observe(0x100, 0xE7, 0x10);
        Assert.Equal((nuint)0, veto.BeginDelivery());
    }

    private static AppIdentity App => new(100, 12345, "draft.exe", null, "Window", false);
    private static VoiceTarget Target => new(App, "runtime", 101, "Hello world", 6, 11);

    [Theory]
    [InlineData("Hi", "there.", "Next", " there. ")]
    [InlineData("Hi ", "there.", " Next", "there.")]
    [InlineData("Hi", ",", "next", ", ")]
    [InlineData("Hello\n", "Hello.", "\r\n", "Hello.")]
    [InlineData("मेरा", "नाम", "है।", " नाम ")]
    [InlineData("你", "好", "吗", "好")]
    public void DictationRespectsCaretBoundaries(string before, string text, string after, string expected)
        => Assert.Equal(expected, EditorSnapshot.Spaced(before, text, after));
    private static UiaReadResult Safe => new(UiaStatus.EmptySelection, IsEditable: true, IsPassword: false,
        IsEnabled: true, IsKeyboardFocusable: true, RuntimeId: "runtime");
    private static AppRuleSet Rules => new(AppMode.UiaAuto, new Dictionary<string, AppMode>());

    [Theory]
    [InlineData("Control+Space", 0x20)]
    [InlineData("Control+F9", 0x78)]
    [InlineData("Control+F10", 0x79)]
    [InlineData("Control+F11", 0x7A)]
    public void ApprovedTwoKeyBindings(string shortcut, int key) => Assert.Equal(new[] { 0x11, key }, VoiceHold.ShortcutKeys(shortcut));
    [Theory]
    [InlineData(true, 0, "hands-free-discard")]
    [InlineData(false, 0, "extra-key-down")]
    [InlineData(true, 0x10, "injected-input")]
    public void EscapeAlwaysVetoesRecording(bool handsFree, int flags, string reason)
    {
        var state = new VoiceKeyState([0x11, 0x78], handsFree);
        state.Observe(0x100, 0x1B, flags);
        state.Observe(0x101, 0x1B, flags);
        Assert.Equal(reason, state.Check(_ => true));
    }

    [Fact]
    public void HandsFreeAcceptsReleaseButKeepsVetoes()
    {
        var keys = VoiceHold.ShortcutKeys("Control+Shift+H");
        Assert.Equal(new[] { 0x11, 0x10, 0x48 }, keys);
        var state = new VoiceKeyState(keys, true);
        state.Observe(0x100, 0xA0, 0);
        state.Observe(0x101, 0x48, 0);
        Assert.Null(state.Check(_ => false));
        Assert.Null(state.PollRelease(_ => false));
        Assert.Null(state.PollRelease(_ => false));
        state.Observe(0x100, 0x41, 0);
        Assert.Equal("extra-key-down", state.PollRelease(_ => false));
        Assert.Equal("extra-key-down", state.Check(_ => true));
        var injected = new VoiceKeyState(keys, true);
        injected.Observe(0x100, 0x48, 0x10);
        Assert.Equal("injected-input", injected.Check(_ => true));
    }

    [Theory]
    [InlineData("Control+Shift+V")]
    [InlineData("Control+Shift+Z")]
    [InlineData("Control+Shift+I")]
    [InlineData("Control+F12")]
    [InlineData("Control+Win")]
    [InlineData("Control+Alt")]
    [InlineData("Alt+Win")]
    [InlineData("Control+Shift")]
    [InlineData("Alt+Space")]
    [InlineData("Tab")]
    public void UnsafeBindingsRejected(string shortcut) => Assert.Throws<ArgumentException>(() => VoiceHold.ShortcutKeys(shortcut));
    [Theory]
    [InlineData(0x101, 0x20)]
    [InlineData(0x101, 0xA2)]
    [InlineData(0x105, 0xA3)]
    public void ReleaseThenRepressBetweenPollsCannotResumeHold(int message, int key)
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        state.Observe((nuint)message, key, 0);
        state.Observe(0x100, key, 0);
        Assert.True(state.Released);
        Assert.False(state.Invalidated);
    }
    [Theory]
    [InlineData(0x100, 0x41, 0)]
    [InlineData(0x104, 0xA5, 0)]
    [InlineData(0x100, 0x20, 0x10)]
    [InlineData(0x101, 0xA2, 0x10)]
    public void ThirdKeyOrInjectedEventPermanentlyInvalidatesHold(int message, int key, int flags)
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        state.Observe((nuint)message, key, flags);
        state.Observe(0x100, 0x20, 0);
        Assert.True(state.Invalidated);
    }
    [Theory]
    [InlineData(0xA2)]
    [InlineData(0xA3)]
    public void CtrlBeforeSpaceAndRepeatStayHeldUntilObservedRelease(int ctrl)
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        state.Observe(0x100, ctrl, 0);
        state.Observe(0x100, 0x20, 0);
        state.Observe(0x100, 0x20, 0);
        Assert.Null(state.Check(_ => true));
        Assert.Equal("modifier-state-unconfirmed", state.Check(key => key != 0x11));
        Assert.Equal("primary-state-unconfirmed", state.Check(key => key != 0x20));
        Assert.False(state.Released);
        state.Observe(0x101, ctrl, 0);
        state.Observe(0x100, ctrl, 0);
        Assert.Equal("modifier-released", state.Check(_ => true));
    }

    [Fact] public void FirstReleaseSurvivesRepressAndInjectedInputVetoWins()
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        state.Observe(0x101, 0x20, 0);
        state.Observe(0x101, 0x11, 0);
        Assert.Equal("primary-released", state.Check(_ => true));
        state.Observe(0x100, 0x20, 0x10);
        Assert.Equal("injected-input", state.Check(_ => true));
    }

    [Fact] public void UnrelatedReleaseAndConfiguredRepeatDoNotEndHold()
    {
        var state = new VoiceKeyState([0x11, 0x20]);
        state.Observe(0x101, 0x41, 0);
        state.Observe(0x100, 0x20, 0);
        Assert.False(state.Released);
        Assert.False(state.Invalidated);
    }
    [Fact] public void VetoOnlyAcceptsConfiguredKeysAndTheirPhysicalControlSides()
    {
        int[] keys = [0x11, 0x20];
        Assert.True(VoiceKeyWatch.Related(0xA2, keys));
        Assert.True(VoiceKeyWatch.Related(0xA3, keys));
        Assert.True(VoiceKeyWatch.Related(0x20, keys));
        foreach (var key in new[] { 0x41, 0x12, 0x10, 0x5B, 0x5C, 0xA5 }) Assert.False(VoiceKeyWatch.Related(key, keys));
        Assert.Equal(new[] { 0x11, 0x12, 0x50 }, VoiceHold.ShortcutKeys("Control+Alt+P"));
    }

    [Theory]
    [InlineData(true, true, true, true)]
    [InlineData(false, true, true, false)]
    [InlineData(true, false, true, false)]
    [InlineData(true, true, false, false)]
    [InlineData(false, false, false, false)]
    public void ReleaseOfAnyConfiguredKeyEndsHold(bool ctrl, bool alt, bool letter, bool expected) =>
        Assert.Equal(expected, VoiceHold.Held(ctrl, alt, letter));

    [Fact] public void TargetRequiresKnownSafeEditableProperties()
    {
        Assert.True(VoiceTarget.Safe(Safe));
        foreach (var bad in new[] { Safe with { IsPassword = true }, Safe with { IsPassword = null }, Safe with { IsEditable = false },
            Safe with { IsEditable = null }, Safe with { IsEnabled = false }, Safe with { IsKeyboardFocusable = null },
            Safe with { RuntimeId = null }, Safe with { Status = UiaStatus.Timeout }, Safe with { Status = UiaStatus.FocusMismatch } })
            Assert.False(VoiceTarget.Safe(bad));
    }
    [Fact] public void ExclusionsAndElevatedOrOwnProcessesCannotStart()
    {
        Assert.True(VoiceHold.Allowed(App, Rules, 99));
        Assert.False(VoiceHold.Allowed(App, Rules, 12345));
        Assert.False(VoiceHold.Allowed(App with { IsElevated = null }, Rules, 99));
        Assert.False(VoiceHold.Allowed(App with { IsElevated = true }, Rules, 99));
        Assert.False(VoiceHold.Allowed(App with { ProcessName = "powershell.exe" }, Rules, 99));
        Assert.False(VoiceHold.Allowed(App with { ProcessName = "1password.exe" }, Rules, 99));
        Assert.False(VoiceHold.Allowed(App, new(AppMode.UiaAuto, new Dictionary<string, AppMode> { ["draft.exe"] = AppMode.Disabled }), 99));
    }
    [Fact] public void EveryRefusedAppGetsItsOwnReason()
    {
        var off = new AppRuleSet(AppMode.UiaAuto, new Dictionary<string, AppMode> { ["draft.exe"] = AppMode.Disabled });
        Assert.Null(VoiceHold.PolicyReason(App, Rules, 99));
        Assert.Equal("own-window", VoiceHold.PolicyReason(App, off, 12345));
        Assert.Equal("app-protected", VoiceHold.PolicyReason(App with { ProcessName = "powershell.exe", IsElevated = true }, Rules, 99));
        Assert.Equal("app-elevated", VoiceHold.PolicyReason(App with { IsElevated = null }, Rules, 99));
        Assert.Equal("app-policy", VoiceHold.PolicyReason(App, off, 99));
    }
    [Fact] public void SelectedAppRestrictionCannotOverrideSafetyOrPerAppDisable()
    {
        var rules = new AppRuleSet(AppMode.Disabled, new Dictionary<string, AppMode>
        {
            ["draft.exe"] = AppMode.UiaAuto,
            ["powershell.exe"] = AppMode.UiaAuto,
            ["disabled.exe"] = AppMode.Disabled
        });
        Assert.True(VoiceHold.Allowed(App, rules, 99));
        Assert.False(VoiceHold.Allowed(App with { ProcessName = "other.exe" }, rules, 99));
        Assert.False(VoiceHold.Allowed(App with { ProcessName = "powershell.exe" }, rules, 99));
        Assert.False(VoiceHold.Allowed(App with { ProcessName = "disabled.exe" }, rules, 99));
        Assert.False(VoiceHold.Allowed(App with { IsElevated = true }, rules, 99));
        Assert.False(VoiceHold.Allowed(App, new AppRuleSet(AppMode.Disabled, new Dictionary<string, AppMode>()), 99));
    }
    [Fact] public void AnyChangedIdentityTextCaretOrSelectionRejectsInsertion()
    {
        Assert.True(Target.Matches(Target)); Assert.False(Target.Matches(null));
        foreach (var bad in new[] { Target with { App = App with { Hwnd = 200 } }, Target with { App = App with { ProcessId = 23456 } },
            Target with { Control = 102 }, Target with { RuntimeId = "other" }, Target with { Start = 5 }, Target with { End = 6 }, Target with { Text = "Other draft" } })
            Assert.False(Target.Matches(bad));
    }
    [Fact] public void SuccessRequiresExactReplacementAndResultingCaret()
    {
        var after = Target with { Text = "Hello there", Start = 11, End = 11 };
        Assert.True(Target.Applied(after, "there"));
        Assert.False(Target.Applied(Target, "there")); Assert.False(Target.Applied(null, "there"));
        Assert.False(Target.Applied(after with { End = 10 }, "there")); Assert.False(Target.Applied(after with { Text = "Hello there!" }, "there"));
        Assert.False(Target.Applied(after with { Control = 500 }, "there"));
        Assert.True(Target.Applied(after with { Text = "Hello a\r\nb", Start = 10, End = 10 }, "a\rb"));
    }

    [Theory]
    [InlineData("notepad.exe", "RichEditD2DPT", 1)]
    [InlineData("Notepad.exe", "RichEditD2DPT", 1)]
    [InlineData("draft.exe", "Edit", 0)]
    [InlineData("draft.exe", "RichEditD2DPT", null)]
    [InlineData("notepad.exe", "RichEdit50W", null)]
    [InlineData("notepad.exe", "Chrome_RenderWidgetHostHWND", null)]
    public void NativeControlSupportIsNarrow(string process, string windowClass, int? expected) =>
        Assert.Equal(expected, (int?)VoiceTarget.KindFor(process, windowClass));

    [Theory]
    [InlineData("one\r\ntwo", "one\rtwo")]
    [InlineData("one\ntwo", "one\rtwo")]
    [InlineData("one\rtwo", "one\rtwo")]
    [InlineData("\r\n\r\n", "\r\r")]
    public void ModernNotepadUsesSingleParagraphCharacters(string external, string expected) =>
        Assert.Equal(expected, VoiceTarget.ControlText(external, VoiceEditKind.NotepadRichEdit));

    [Fact] public void ModernNotepadVerifiesMultilineReplacementAndUtf16Caret()
    {
        var before = Target with { Text = "first\rHindi: पुराना\rlast", Start = 13, End = 19, Kind = VoiceEditKind.NotepadRichEdit };
        var inserted = "नया\r\n😀";
        var normalized = "नया\r😀";
        var after = before with { Text = before.Text[..13] + normalized + before.Text[19..], Start = 13 + normalized.Length, End = 13 + normalized.Length };
        Assert.True(before.Applied(after, inserted));
        Assert.False(before.Applied(after with { Start = after.Start + 1, End = after.End + 1 }, inserted));
        Assert.False(before.Applied(after with { Kind = VoiceEditKind.Edit }, inserted));
        Assert.False(before.Matches(before with { Kind = VoiceEditKind.Edit }));
        Assert.False(before.Matches(before with { Text = before.Text + "!" }));
    }

    [Theory]
    [InlineData("Hindi: नमस्ते 😀\nUrdu: سلام", false)]
    [InlineData("Hindi: नमस्ते 😀\nUrdu: سلام", true)]
    [InlineData("RTL: \u200Fسلام\u200F and API 42", false)]
    [InlineData("RTL: \u200Fسلام\u200F and API 42", true)]
    public void MultilingualInsertionVerifiesUtf16CaretAndExactText(string inserted, bool notepad)
    {
        var before = Target with { Kind = notepad ? VoiceEditKind.NotepadRichEdit : VoiceEditKind.Edit };
        var normalized = notepad ? inserted.Replace("\n", "\r") : inserted.Replace("\n", "\r\n");
        var expected = "Hello " + normalized;
        var after = before with { Text = expected, Start = expected.Length, End = expected.Length };
        Assert.True(before.Applied(after, inserted));
        Assert.False(before.Applied(after with { Start = expected.Length - 1 }, inserted));
        Assert.False(before.Applied(after with { Text = expected + "!" }, inserted));
    }

    private sealed class PasteFixture
    {
        public uint Sequence = 10;
        public bool Valid = true;
        public int Writes, Pastes, Restores, Validations;
        public RestoreOutcome Outcome = RestoreOutcome.Restored;
        public bool PasteResult = true, ThrowOnPaste, Free = true;
        public Action<PasteFixture>? OnWrite;
        public ClipboardSnapshot Snapshot = new([new(13, null, ClipboardItemKind.HGlobal, [1, 0])], [1, 7, 16], 10);
        public VoiceInsertResult Run() => VoicePaste.Execute(() => { Validations++; return Valid; }, () => Snapshot,
            () => Sequence, _ => { Writes++; Sequence = 11; OnWrite?.Invoke(this); return 11; }, () => Free,
            (_, expected) => { Restores++; return Sequence == expected ? Outcome : RestoreOutcome.SkippedUserChanged; },
            () => { Pastes++; if (ThrowOnPaste) throw new InvalidOperationException(); return PasteResult; });
    }
    [Fact] public void VerifiedPasteRestoresClipboardWithOwnedSequence()
    {
        var f = new PasteFixture(); Assert.Equal(new(true, "inserted"), f.Run());
        Assert.Equal(1, f.Writes); Assert.Equal(1, f.Pastes); Assert.Equal(1, f.Restores); Assert.Equal(3, f.Validations);
    }
    [Fact] public void ChangedTargetDoesNotTouchClipboard()
    {
        var f = new PasteFixture { Valid = false }; Assert.False(f.Run().Inserted); Assert.Equal(0, f.Writes); Assert.Equal(0, f.Restores);
    }
    [Fact] public void ChangedClipboardOrUnrestorableFormatsPreventWrite()
    {
        var f = new PasteFixture { Sequence = 12 }; Assert.Equal(new(false, "clipboard-changed"), f.Run()); Assert.Equal(0, f.Writes);
        f = new PasteFixture(); f.Snapshot = f.Snapshot with { SkippedFormats = [0x200] };
        Assert.Equal(new(false, "clipboard-not-restorable"), f.Run()); Assert.Equal(0, f.Writes);
    }
    [Fact] public void TargetChangeAfterWriteRestoresWithoutPaste()
    {
        var f = new PasteFixture { OnWrite = x => x.Valid = false }; Assert.False(f.Run().Inserted);
        Assert.Equal(0, f.Pastes); Assert.Equal(1, f.Restores);
    }
    [Fact] public void ClipboardHeldByAnotherProgramRestoresWithoutPaste()
    {
        var f = new PasteFixture { Free = false }; Assert.Equal(new(false, "clipboard-busy"), f.Run());
        Assert.Equal(1, f.Writes); Assert.Equal(0, f.Pastes); Assert.Equal(1, f.Restores);
    }
    [Fact] public void NewUserCopyIsNeverOverwritten()
    {
        var f = new PasteFixture { OnWrite = x => x.Sequence = 12 }; Assert.False(f.Run().Inserted); Assert.Equal(0, f.Pastes); Assert.Equal(12u, f.Sequence);
    }
    [Theory]
    [InlineData(false)] [InlineData(true)]
    public void UnverifiedOrFailedPasteStillRestores(bool throws)
    {
        var f = new PasteFixture { PasteResult = false, ThrowOnPaste = throws };
        Assert.Equal(new(false, "insertion-unverified-check-target"), f.Run()); Assert.Equal(1, f.Restores);
    }
    [Fact] public void RestoreFailureCannotBeReportedAsFullSuccess()
    {
        var f = new PasteFixture { Outcome = RestoreOutcome.Failed };
        Assert.Equal(new(true, "clipboard-restore-failed"), f.Run());
    }
}
