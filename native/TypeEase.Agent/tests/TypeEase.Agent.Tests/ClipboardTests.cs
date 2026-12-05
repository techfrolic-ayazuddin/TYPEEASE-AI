using System.Text;
using TypeEase.Agent.Clipboard;
using TypeEase.Agent.Windowing;

namespace TypeEase.Agent.Tests;

public class ClipboardPolicyTests
{
    [Fact]
    public void CopyMustMoveTheSequenceNumber()
    {
        Assert.False(ClipboardPolicy.CopyChangedClipboard(10, 10)); // Stale content is never treated as new.
        Assert.True(ClipboardPolicy.CopyChangedClipboard(10, 11));
    }

    [Fact]
    public void RestoreOnlyWhenNothingChangedAfterTheCopy()
    {
        Assert.True(ClipboardPolicy.ShouldRestore(20, 20));
        Assert.False(ClipboardPolicy.ShouldRestore(20, 21)); // The user copied something new: leave it.
    }
}

/// <summary>
/// Owns a pumping message window (the clipboard owner) and protects the developer's real clipboard:
/// it is snapshotted before the tests and restored afterwards.
/// </summary>
public sealed class ClipboardFixture : IDisposable
{
    private readonly Thread _thread;
    private readonly ClipboardSnapshot _original;
    private MessageWindow? _window;

    internal ClipboardVault Vault { get; }

    public ClipboardFixture()
    {
        using var ready = new ManualResetEventSlim();
        _thread = new Thread(() =>
        {
            _window = new MessageWindow();
            ready.Set();
            _window.Run();
        }) { IsBackground = true };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
        ready.Wait(TimeSpan.FromSeconds(5));

        Vault = new ClipboardVault(_window!.Handle);
        _original = Vault.Snapshot();
    }

    public void Dispose()
    {
        Vault.Restore(_original, expectedSequence: null);
        _window!.Quit();
        _thread.Join(TimeSpan.FromSeconds(2));
    }
}

[CollectionDefinition("clipboard", DisableParallelization = true)]
public class ClipboardCollection : ICollectionFixture<ClipboardFixture>;

[Collection("clipboard")]
public class ClipboardVaultTests(ClipboardFixture fixture)
{
    private static readonly uint CfHtml = ClipboardVault.RegisterFormat("HTML Format");
    private static readonly uint CfPng = ClipboardVault.RegisterFormat("PNG");
    private const uint CfUnicodeText = 13, CfDib = 8;

    [Fact]
    public void WriteUnicodeTextReplacesTheClipboardWithExactlyThatText()
    {
        const string text = "Copied from the popup: मुझे थोड़ी देर हो सकती है। 👍";
        fixture.Vault.WriteUnicodeText(text);
        Assert.Equal(text, fixture.Vault.ReadUnicodeText());
    }

    private static byte[] Utf16(string s) => Encoding.Unicode.GetBytes(s + "\0");

    private static byte[] CfHtmlPayload(string fragment)
    {
        const string header = "Version:0.9\r\nStartHTML:0000000000\r\nEndHTML:0000000000\r\nStartFragment:0000000000\r\nEndFragment:0000000000\r\n";
        var html = $"<html><body><!--StartFragment-->{fragment}<!--EndFragment--></body></html>";
        return Encoding.UTF8.GetBytes(header + html + "\0");
    }

    /// <summary>4x2 32-bit BI_RGB DIB with a recognisable pixel pattern.</summary>
    private static byte[] Dib()
    {
        var data = new byte[40 + 4 * 2 * 4];
        BitConverter.GetBytes(40).CopyTo(data, 0);     // biSize
        BitConverter.GetBytes(4).CopyTo(data, 4);      // biWidth
        BitConverter.GetBytes(2).CopyTo(data, 8);      // biHeight
        BitConverter.GetBytes((short)1).CopyTo(data, 12);  // biPlanes
        BitConverter.GetBytes((short)32).CopyTo(data, 14); // biBitCount
        for (var i = 40; i < data.Length; i++)
        {
            data[i] = (byte)(i * 7);
        }

        return data;
    }

    private ClipboardVault Vault => fixture.Vault;

    private static ClipboardItem Item(uint format, byte[] data) => new(format, null, ClipboardItemKind.HGlobal, data);

    private static byte[] Find(ClipboardSnapshot snapshot, uint format) =>
        snapshot.Items.Single(i => i.Format == format).Data;

    [Fact]
    public void RoundTripsTextHtmlAndImages()
    {
        var text = Utf16("TypeEase clipboard test — हिन्दी");
        var html = CfHtmlPayload("<b>bold</b> text");
        var dib = Dib();
        var png = new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 1, 2, 3 };
        Vault.Write([Item(CfUnicodeText, text), Item(CfHtml, html), Item(CfDib, dib), Item(CfPng, png)]);

        var snapshot = Vault.Snapshot();

        // Simulate the target app copying the selection over it.
        Vault.Write([Item(CfUnicodeText, Utf16("selected text"))]);
        Assert.Equal("selected text", Vault.ReadUnicodeText());

        Assert.Equal(RestoreOutcome.Restored, Vault.Restore(snapshot, expectedSequence: ClipboardVault.SequenceNumber));

        var after = Vault.Snapshot();
        Assert.Equal(text, Find(after, CfUnicodeText)[..text.Length]);
        Assert.Equal(html, Find(after, CfHtml)[..html.Length]);
        Assert.Equal(dib, Find(after, CfDib)[..dib.Length]);
        Assert.Equal(png, Find(after, CfPng)[..png.Length]);
        Assert.Equal("TypeEase clipboard test — हिन्दी", Vault.ReadUnicodeText());
    }

    [Fact]
    public void DoesNotOverwriteContentCopiedDuringTheOperation()
    {
        Vault.Write([Item(CfUnicodeText, Utf16("original"))]);
        var snapshot = Vault.Snapshot();
        Vault.Write([Item(CfUnicodeText, Utf16("captured selection"))]);
        var sequenceAtRead = ClipboardVault.SequenceNumber;

        Vault.Write([Item(CfUnicodeText, Utf16("user copied this meanwhile"))]);

        Assert.Equal(RestoreOutcome.SkippedUserChanged, Vault.Restore(snapshot, sequenceAtRead));
        Assert.Equal("user copied this meanwhile", Vault.ReadUnicodeText());
    }

    [Fact]
    public void RestoresAnEmptyClipboard()
    {
        Vault.Write([]);
        var snapshot = Vault.Snapshot();
        Assert.True(snapshot.IsEmpty);
        Vault.Write([Item(CfUnicodeText, Utf16("temp"))]);
        Assert.Equal(RestoreOutcome.Restored, Vault.Restore(snapshot, ClipboardVault.SequenceNumber));
        Assert.Null(Vault.ReadUnicodeText());
    }

    [Fact]
    public void SkipsGdiHandleAndPrivateFormats()
    {
        Assert.False(ClipboardVault.IsPreservableForTests(9));     // CF_PALETTE
        Assert.False(ClipboardVault.IsPreservableForTests(3));     // CF_METAFILEPICT
        Assert.False(ClipboardVault.IsPreservableForTests(0x200)); // private range
        Assert.True(ClipboardVault.IsPreservableForTests(CfDib));
        Assert.True(ClipboardVault.IsPreservableForTests(CfHtml));
        Assert.True(ClipboardVault.IsPreservableForTests(14));     // CF_ENHMETAFILE (copied as bits)
    }

    /// <summary>
    /// Regression: an image copied as CF_BITMAP (e.g. from .NET, Paint, screenshots) must come back pixel-exact
    /// through the CF_BITMAP path too, not shifted by the BI_BITFIELDS colour masks.
    /// </summary>
    [Fact]
    public void RoundTripsBitmapsPixelExact()
    {
        using var original = new System.Drawing.Bitmap(64, 48);
        for (var x = 0; x < 64; x++)
        for (var y = 0; y < 48; y++)
        {
            original.SetPixel(x, y, System.Drawing.Color.FromArgb(255, x * 4 % 256, y * 5 % 256, 128));
        }

        RunSta(() => System.Windows.Forms.Clipboard.SetImage(original));
        var snapshot = Vault.Snapshot();
        Vault.Write([Item(CfUnicodeText, Utf16("selected text"))]);
        Assert.Equal(RestoreOutcome.Restored, Vault.Restore(snapshot, ClipboardVault.SequenceNumber));

        System.Drawing.Bitmap? restored = null;
        RunSta(() => restored = System.Windows.Forms.Clipboard.GetImage() is { } img ? new System.Drawing.Bitmap(img) : null);
        Assert.NotNull(restored);
        using (restored)
        {
            Assert.Equal((64, 48), (restored!.Width, restored.Height));
            for (var x = 0; x < 64; x++)
            for (var y = 0; y < 48; y++)
            {
                Assert.Equal(original.GetPixel(x, y).ToArgb() & 0xFFFFFF, restored.GetPixel(x, y).ToArgb() & 0xFFFFFF);
            }
        }
    }

    [Fact]
    public void KeepsOnlyTheOriginalMemberOfEachSynthesisFamily()
    {
        // .NET SetImage: owner placed HTML(0xC0A1), CF_BITMAP, CF_UNICODETEXT; Windows synthesised the rest.
        var keep = SynthesisPlan.FormatsToKeep([0xC0A1, 2, 13, 16, 1, 7, 8, 17]);
        Assert.Equal(new HashSet<uint> { 0xC0A1, 2, 13, 16 }, keep);
        // An app that placed a DIB first keeps the DIB, not the synthesised bitmap or DIBV5.
        Assert.Equal(new HashSet<uint> { 8, 13 }, SynthesisPlan.FormatsToKeep([8, 13, 1, 2, 17]));
    }

    [Fact]
    public void NormalisesOnlyStandardBitfieldsDibs()
    {
        var bitfields = new byte[40 + 12 + 8];
        BitConverter.GetBytes(40).CopyTo(bitfields, 0);
        BitConverter.GetBytes((short)32).CopyTo(bitfields, 14);
        BitConverter.GetBytes(3).CopyTo(bitfields, 16);
        BitConverter.GetBytes(0x00FF0000u).CopyTo(bitfields, 40);
        BitConverter.GetBytes(0x0000FF00u).CopyTo(bitfields, 44);
        BitConverter.GetBytes(0x000000FFu).CopyTo(bitfields, 48);
        bitfields[52] = 0xAB;

        var normalised = DibNormalizer.ToBiRgbIfStandardBitfields(bitfields);
        Assert.Equal(bitfields.Length - 12, normalised.Length);
        Assert.Equal(0, BitConverter.ToInt32(normalised, 16));
        Assert.Equal(0xAB, normalised[40]); // Pixels follow the header directly.

        var rgb = Dib();
        Assert.Same(rgb, DibNormalizer.ToBiRgbIfStandardBitfields(rgb)); // BI_RGB untouched
        BitConverter.GetBytes(0x000000FFu).CopyTo(bitfields, 40);        // non-standard masks untouched
        Assert.Same(bitfields, DibNormalizer.ToBiRgbIfStandardBitfields(bitfields));
    }

    private static void RunSta(Action action)
    {
        Exception? error = null;
        var thread = new Thread(() =>
        {
            try { action(); } catch (Exception ex) { error = ex; }
        });
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
        thread.Join();
        if (error is not null) throw error;
    }

    [Fact]
    public void RefusesOversizedClipboards()
    {
        Vault.Write([Item(CfUnicodeText, Utf16(new string('x', 2000)))]);
        var ex = Assert.Throws<ClipboardException>(() => Vault.Snapshot(maxBytes: 100));
        Assert.Equal("clipboard-too-large", ex.Code);
    }
}
