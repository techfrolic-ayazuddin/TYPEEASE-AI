using System.Text.Json;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Ipc;
using TypeEase.Agent.Replace;
using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Tests;

public class TextReplaceParamsTests
{
    private static JsonElement Json(string json) => JsonDocument.Parse(json).RootElement.Clone();

    private const string Valid = """
        {"targetWindow":"0x1A2B","expected":"old text here","replacement":"new text here","method":"uia","runtimeId":"7.42.1","sessionId":5,"allowTyping":true,"pasteDelayMs":300}
        """;

    [Fact]
    public void ReadsAValidRequest()
    {
        var p = ParamsReader.ReadTextReplace(Json(Valid));
        Assert.Equal((nint)0x1A2B, p.TargetWindow);
        Assert.Equal("old text here", p.Expected);
        Assert.Equal("new text here", p.Replacement);
        Assert.Equal(SelectionMethod.Uia, p.Method);
        Assert.Equal("7.42.1", p.RuntimeId);
        Assert.Equal(5, p.SessionId);
        Assert.True(p.AllowTyping);
        Assert.Equal(300, p.PasteDelayMs);
    }

    [Fact]
    public void RuntimeIdAndPasteDelayAreOptional()
    {
        var p = ParamsReader.ReadTextReplace(Json("""
            {"targetWindow":"0xFF","expected":"a b c","replacement":"d e f","method":"clipboard","sessionId":0,"allowTyping":false}
            """));
        Assert.Null(p.RuntimeId);
        Assert.Equal(300, p.PasteDelayMs); // default
        Assert.Equal(SelectionMethod.Clipboard, p.Method);
    }

    [Theory]
    [InlineData("""{"targetWindow":"not-hex","expected":"a b c","replacement":"d e f","method":"uia","sessionId":1,"allowTyping":true}""")]
    [InlineData("""{"targetWindow":"0x0","expected":"a b c","replacement":"d e f","method":"uia","sessionId":1,"allowTyping":true}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"   ","method":"uia","sessionId":1,"allowTyping":true}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"d e f","method":"voice","sessionId":1,"allowTyping":true}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"d e f","method":"uia","sessionId":-1,"allowTyping":true}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"d e f","method":"uia","sessionId":1,"allowTyping":true,"pasteDelayMs":9000}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"d e f","method":"uia","sessionId":1,"allowTyping":true,"extra":1}""")]
    [InlineData("""{"targetWindow":"0x1","expected":"a b c","replacement":"d e f","method":"uia","sessionId":1}""")]
    public void RejectsInvalidRequests(string json)
    {
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadTextReplace(Json(json)));
    }

    [Fact]
    public void RejectsMissingParams()
    {
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadTextReplace(null));
    }
}

public class PasteVerificationTests
{
    private static readonly TimeSpan Start = TimeSpan.Zero;

    [Theory]
    [InlineData(1, 0, true, 1)]     // Shown at once: one read.
    [InlineData(4, 0, true, 4)]     // A busy editor shows the paste a little later.
    [InlineData(99, 0, false, 8)]   // Never shown: fails closed when the time is used up.
    [InlineData(99, 900, false, 1)] // One slow read uses the whole budget.
    public void ConfirmationIsBoundedByTime(int shownAt, int readMs, bool expected, int expectedReads)
    {
        var now = Start;
        var reads = 0;
        bool Applied() { now += TimeSpan.FromMilliseconds(readMs); return ++reads >= shownAt; }
        Assert.Equal(expected, TextReplacer.Confirm(Applied, () => true, pause => now += pause, () => now));
        Assert.Equal(expectedReads, reads);
    }

    // Times measured in Windows 11: Explorer opens the clipboard 20-55 ms after a change and closes it again.
    [Theory]
    [InlineData(-1, -1, true, 100)]   // Nobody else: only the settle time.
    [InlineData(20, 55, true, 100)]   // The usual listener is finished before the paste.
    [InlineData(20, 230, true, 230)]  // A slow listener delays the paste.
    [InlineData(0, 5000, false, 400)] // Held for good: no paste at all.
    public void PasteWaitsUntilOtherProgramsHaveReadTheClipboard(int from, int to, bool free, int finishedAt)
    {
        var now = Start;
        bool Open() => now.TotalMilliseconds >= from && now.TotalMilliseconds < to;
        Assert.Equal(free, ClipboardVault.WaitUntilFree(Open, pause => now += pause, () => now));
        Assert.Equal(finishedAt, now.TotalMilliseconds);
    }

    [Fact]
    public void ConfirmationStopsWhenTheTargetChanges()
    {
        var reads = 0;
        Assert.False(TextReplacer.Confirm(() => { reads++; return false; }, () => false, _ => { }, () => Start));
        Assert.Equal(1, reads);
    }

    [Fact]
    public void RequiresPositiveIdentityAndAnUnchangedEditableSelectionBeforePaste()
    {
        var request = new TextReplaceParams(1, "sample", "edited", SelectionMethod.Uia, "1.2", 1, true, 300, 42);
        var current = new UiaReadResult(UiaStatus.Success, "sample", IsEditable: true, IsPassword: false,
            IsEnabled: true, RuntimeId: "1.2");
        Assert.True(TextReplacer.SelectionReadyForPaste(current, request));
        foreach (var changed in new[] {
            current with { RuntimeId = null }, current with { RuntimeId = "1.3" }, current with { Text = "different" },
            current with { Status = UiaStatus.Timeout }, current with { Status = UiaStatus.EmptySelection },
            current with { IsEditable = false }, current with { IsEnabled = null }, current with { IsPassword = true }
        })
            Assert.False(TextReplacer.SelectionReadyForPaste(changed, request));
        Assert.False(TextReplacer.SelectionReadyForPaste(current with { RuntimeId = null }, request with { RuntimeId = null }));
    }
}

public class NewlineNormalizationTests
{
    [Theory]
    [InlineData("a\nb", "a\r\nb")]
    [InlineData("a\r\nb", "a\r\nb")]
    [InlineData("a\rb", "a\r\nb")]
    [InlineData("a\r\n\nb", "a\r\n\r\nb")]
    [InlineData("no breaks", "no breaks")]
    public void NormalizesToCrLf(string input, string expected)
    {
        Assert.Equal(expected, ClipboardVault.NormalizeNewlines(input));
    }
}

[Collection("clipboard")]
public class ReplacementClipboardTests(ClipboardFixture fixture)
{
    private const uint CfUnicodeText = 13;

    [Fact]
    public void WriteReplacementTextStoresCrLfTextAndMovesTheSequenceNumber()
    {
        var before = ClipboardVault.SequenceNumber;
        var seq = fixture.Vault.WriteReplacementText("line one\nline two 🙂");
        Assert.NotEqual(before, seq);
        Assert.Equal("line one\r\nline two 🙂", fixture.Vault.ReadUnicodeText());
    }

    [Fact]
    public void ReplacementTextMarksHistoryAndCloudExclusion()
    {
        fixture.Vault.WriteReplacementText("temporary apply text");
        // The exclusion/history/cloud markers are registered formats present on the clipboard after our write.
        Assert.True(IsFormatPresent("ExcludeClipboardContentFromMonitorProcessing"));
        Assert.True(IsFormatPresent("CanIncludeInClipboardHistory"));
        Assert.True(IsFormatPresent("CanUploadToCloudClipboard"));
    }

    [Fact]
    public void RestoreAfterApplyPutsTheUsersClipboardBack()
    {
        // The user's original clipboard: a known Unicode text.
        fixture.Vault.Write([new ClipboardItem(CfUnicodeText, null, ClipboardItemKind.HGlobal, Text("user's original"))]);
        var snapshot = fixture.Vault.Snapshot();

        // TypeEase sets the replacement, records its own sequence number, then restores.
        var ourSeq = fixture.Vault.WriteReplacementText("the improved text");
        var outcome = fixture.Vault.Restore(snapshot, expectedSequence: ourSeq);

        Assert.Equal(RestoreOutcome.Restored, outcome);
        Assert.Equal("user's original", fixture.Vault.ReadUnicodeText());
    }

    [Fact]
    public void ClipboardRaceLeavesTheUsersNewCopyUntouched()
    {
        fixture.Vault.Write([new ClipboardItem(CfUnicodeText, null, ClipboardItemKind.HGlobal, Text("original"))]);
        var snapshot = fixture.Vault.Snapshot();
        var ourSeq = fixture.Vault.WriteReplacementText("apply text");

        // The user presses Ctrl+C mid-Apply: new content lands on the clipboard, moving the sequence number.
        fixture.Vault.Write([new ClipboardItem(CfUnicodeText, null, ClipboardItemKind.HGlobal, Text("user copied this during apply"))]);

        // Restore must notice the clipboard is no longer ours and leave the user's copy alone.
        var outcome = fixture.Vault.Restore(snapshot, expectedSequence: ourSeq);
        Assert.Equal(RestoreOutcome.SkippedUserChanged, outcome);
        Assert.Equal("user copied this during apply", fixture.Vault.ReadUnicodeText());
    }

    private static byte[] Text(string value) => System.Text.Encoding.Unicode.GetBytes(value + "\0");

    private static bool IsFormatPresent(string name)
    {
        var id = ClipboardVault.RegisterFormat(name);
        return Windows.Win32.PInvoke.IsClipboardFormatAvailable(id);
    }
}

public class UnicodeFallbackTests
{
    [Theory]
    [InlineData("first\nsecond")]
    [InlineData("first\r\nsecond")]
    [InlineData("\t")]
    public void ComposerControlsAreNeverTyped(string text) => Assert.False(TypeEase.Agent.Replace.InputSimulator.SafeToType(text));
}
