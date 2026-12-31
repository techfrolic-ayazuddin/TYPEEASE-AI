using System.Diagnostics;
using System.Runtime.InteropServices;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Tests;

public class EditFixtureTests
{
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint CreateWindowExW(int ex, string type, string initial, int style,
        int x, int y, int width, int height, nint parent, nint menu, nint instance, nint data);
    [DllImport("user32.dll")] private static extern bool DestroyWindow(nint hwnd);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint SendMessageW(nint hwnd, uint msg, nint w, nint l);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern nint SendMessageW(nint hwnd, uint msg, nint w, string l);

    [Fact]
    public void HiddenWindowsEditAndInMemoryClipboard()
    {
        var clock = Stopwatch.StartNew();
        long detect = 0, validate = 0, paste = 0, restore = 0;
        var writes = 0;
        for (int i = 0; i < 100; ++i)
        {
            var initial = i % 5 == 0 ? "" : "abcdef";
            var start = Math.Min(initial.Length, (i % 5) switch { 1 => 3, 2 => 6, _ => 0 });
            var end = i % 5 == 4 ? 3 : start;
            var text = "नमस्ते kal 12 🙂 اردو\r\n\r\nhttps://example.org/" + new string('a', i * 100);
            var h = CreateWindowExW(0, "Edit", initial, 0x00800044, 0, 0, 240, 100, 0, 0, 0, 0);
            Assert.NotEqual(0, h);
            try
            {
                var app = new AppIdentity(h, (uint)Environment.ProcessId, "fixture.exe", null, "Edit", false);
                VoiceTarget? Read() => VoiceTarget.ReadControl(app, "fixture", h, VoiceEditKind.Edit);
                SendMessageW(h, 0xb1, start, end);
                var t = clock.ElapsedTicks;
                var original = Read();
                Assert.NotNull(original);
                detect += clock.ElapsedTicks - t;
                SendMessageW(h, 0xc5, 8, 0);
                Assert.False(original.CanAccept(text));
                SendMessageW(h, 0xc5, 32000, 0);
                Assert.False(original.CanAccept(new string('a', 16001)));
                var saved = new ClipboardSnapshot(i % 2 == 0 ? [] : [
                    new(13, null, ClipboardItemKind.HGlobal, [65,0,0,0]),
                    new(49152, "HTML Format", ClipboardItemKind.HGlobal, [60,62]),
                    new(49153, "Rich Text Format", ClipboardItemKind.HGlobal, [123,125])], [], 1);
                uint sequence = 1;
                ClipboardSnapshot? contents = saved;
                var outcome = VoicePaste.Execute(() => {
                    var at = clock.ElapsedTicks;
                    var ok = original.Matches(Read()) && original.CanAccept(text);
                    validate += clock.ElapsedTicks - at;
                    return ok;
                }, () => saved, () => sequence, _ => { contents = null; return ++sequence; }, () => true,
                (snapshot, expected) => {
                    var at = clock.ElapsedTicks;
                    if (expected != sequence) return RestoreOutcome.Failed;
                    contents = snapshot;
                    restore += clock.ElapsedTicks - at;
                    return RestoreOutcome.Restored;
                }, () => {
                    var at = clock.ElapsedTicks;
                    writes++;
                    Assert.True(original.Replace(text, () => true, () => true, Read).Inserted);
                    var ok = original.Applied(Read(), text);
                    paste += clock.ElapsedTicks - at;
                    return ok;
                });
                Assert.True(outcome.Inserted, $"cycle {i} {outcome.Reason} expected insertion {text.Length} observed {Read()?.Text.Length} caret {Read()?.Start}");
                Assert.Same(saved, contents);
                Assert.NotEqual(0, SendMessageW(h, 0x304, 0, 0));
                Assert.Equal(initial, Read()!.Text);
                SendMessageW(h, 0xcf, 1, 0);
                Assert.Null(Read());
            }
            finally { Assert.True(DestroyWindow(h)); }
        }
        Assert.Equal(100, writes);
        double Us(long ticks) => ticks * 1000000d / Stopwatch.Frequency;
        Console.WriteLine($"Edit us detect {Us(detect)/100} validation {Us(validate)/300} write+verify {Us(paste)/100} memory restore {Us(restore)/100}");
    }

    [Fact]
    public void FixedViewportCanLoseTextEvenBelowTheReportedLimit()
    {
        var h = CreateWindowExW(0, "Edit", "", 0x00800004, 0, 0, 100, 40, 0, 0, 0, 0);
        Assert.NotEqual(0, h);
        try
        {
            var app = new AppIdentity(h, (uint)Environment.ProcessId, "fixture.exe", null, "Edit", false);
            var target = VoiceTarget.ReadControl(app, "fixture", h, VoiceEditKind.Edit)!;
            var text = new string('W', 1000);
            Assert.False(target.CanAccept(text));
            SendMessageW(h, 0xc2, 1, text);
            Assert.False(target.Applied(VoiceTarget.ReadControl(app, "fixture", h, VoiceEditKind.Edit), text));
        }
        finally { Assert.True(DestroyWindow(h)); }
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public void DirectDispatchIsGuardedAndUndoable(bool rich)
    {
        if (rich) NativeLibrary.Load(Path.Combine(Environment.SystemDirectory, "msftedit.dll"));
        var h = CreateWindowExW(0, rich ? "RICHEDIT50W" : "Edit", "abcdef", 0x00800044, 0, 0, 300, 100, 0, 0, 0, 0);
        Assert.NotEqual(0, h);
        try
        {
            var app = new AppIdentity(h, (uint)Environment.ProcessId, "fixture.exe", null, "Edit", false);
            VoiceTarget? Read() => VoiceTarget.ReadControl(app, "fixture", h,
                rich ? VoiceEditKind.NotepadRichEdit : VoiceEditKind.Edit);
            SendMessageW(h, 0xb1, 1, 4);
            var target = Read()!;
            var text = rich ? "नमस्ते 👋 kal" : "नमस्ते 👋\nkal";
            Assert.Equal(!rich, target.CanReplaceDirectly(text));
            VoiceInsertResult Write(bool live) => target.Replace(text, () => true, () => live, Read);
            Assert.False(Write(false).Inserted);
            SendMessageW(h, 0xb1, 2, 4);
            Assert.False(Write(true).Inserted);
            Assert.Equal("abcdef", Read()!.Text);
            SendMessageW(h, 0xb1, 1, 4);
            if (rich)
            {
                Assert.False(Write(true).Inserted);
                Assert.False(target.Replace("a\nb", () => true, () => true, Read).Inserted);
                Assert.Equal("abcdef", Read()!.Text);
                return;
            }
            Assert.True(Write(true).Inserted);
            Assert.False(Write(true).Inserted);
            Assert.True(target.Applied(Read(), text));
            Assert.NotEqual(0, SendMessageW(h, 0x304, 0, 0));
            Assert.Equal("abcdef", Read()!.Text);
            Assert.Equal("insertion-unverified-check-target",
                Read()!.Replace("x", () => true, () => true, () => null).Reason);
        }
        finally { DestroyWindow(h); }
    }

    [Theory]
    [InlineData("", 0, "Hey bro, how are you? What have you been up to lately?")]
    [InlineData("AB", 1, " What's up? I need to finish the website design today. The meeting is tomorrow at 10 AM. ")]
    [InlineData("AB", 1, " I’m working on the website. What’s up? ")]
    [InlineData("पहले\r\nAB", 6, " Hello! There's a meeting tomorrow at 10 a.m. ")]
    [InlineData("AB", 1, " “Hey bro,” she said — at 10:00… ")]
    [InlineData("AB", 1, null)]
    public void RichEnglishCaretWriteAndOneUndo(string initial, int caret, string? text)
    {
        text ??= new string('a', 11998) + ". ";
        NativeLibrary.Load(Path.Combine(Environment.SystemDirectory, "msftedit.dll"));
        var h = CreateWindowExW(0, "RICHEDIT50W", initial, 0x00800044, 0, 0, 300, 100, 0, 0, 0, 0);
        Assert.NotEqual(0, h);
        try
        {
            var app = new AppIdentity(h, (uint)Environment.ProcessId, "notepad.exe", null, "RichEditD2DPT", false);
            VoiceTarget? Read() => VoiceTarget.ReadControl(app, "fixture", h, VoiceEditKind.NotepadRichEdit);
            SendMessageW(h, 0xb1, caret, caret);
            var target = Read()!;
            Assert.Equal(caret, target.Start);
            Assert.Equal(caret, target.End);
            Assert.True(target.CanReplaceDirectly(text));
            Assert.False((target with { End = caret + 1 }).CanReplaceDirectly(text));
            Assert.False((target with { App = app with { ProcessName = "other.exe" } }).CanReplaceDirectly(text));
            foreach (var unsafeRun in new[] { "हैलो", "Hi 👋", "Hi\rthere", "Hi\nthere", "a\tb", "\u202ehello" })
                Assert.False(target.CanReplaceDirectly(unsafeRun));
            Assert.False(target.Replace(text, () => false, () => true, Read).Inserted);
            Assert.False(target.Replace(text, () => true, () => false, Read).Inserted);
            Assert.True(target.Matches(Read()));
            Assert.True(target.Replace(text, () => true, () => true, Read).Inserted);
            Assert.False(target.Replace(text, () => true, () => true, Read).Inserted);
            Assert.True(target.Applied(Read(), text));
            Assert.NotEqual(0, SendMessageW(h, 0x304, 0, 0));
            Assert.Equal(target.Text, Read()!.Text);
        }
        finally { Assert.True(DestroyWindow(h)); }
    }

    [Fact]
    public void RejectMultilineInSingleLine()
    {
        var h = CreateWindowExW(0, "Edit", "", 0x00800080, 0, 0, 150, 50, 0, 0, 0, 0);
        Assert.NotEqual(0, h);
        try
        {
            var target = new VoiceTarget(new(h, (uint)Environment.ProcessId, "fixture.exe", null, "Edit", false), "fixture", h, "", 0, 0);
            Assert.True(target.CanAccept("one"));
            Assert.False(target.CanAccept("one\ntwo"));
        }
        finally { Assert.True(DestroyWindow(h)); }
    }
}
