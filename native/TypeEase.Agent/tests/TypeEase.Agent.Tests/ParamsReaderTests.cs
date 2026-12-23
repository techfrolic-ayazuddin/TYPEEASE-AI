using System.Text.Json;
using TypeEase.Agent.Ipc;

namespace TypeEase.Agent.Tests;

public class ParamsReaderTests
{
    private static JsonElement Json(string json) => JsonDocument.Parse(json).RootElement.Clone();

    [Fact]
    public void ReadsFullConfig()
    {
        var config = ParamsReader.ReadConfigUpdate(Json("""
            {"hotkey":{"enabled":true,"accelerator":"Ctrl+Alt+Space"},
             "selection":{"strategy":"clipboard-only"},
             "autoDetect":{"enabled":false},
             "apps":{"defaultMode":"uia-auto","rules":[{"process":"WINWORD.EXE","mode":"clipboard-auto"},{"process":"code.exe","mode":"disabled"}]},
             "detection":{"minLength":2,"maxLength":4000,"settleDelayMs":250,"includePreview":true}}
            """));
        Assert.Equal("Ctrl+Alt+Space", config.Hotkey!.Accelerator);
        Assert.Equal(CaptureStrategy.ClipboardOnly, config.Selection!.Strategy);
        Assert.False(config.AutoDetect!.Enabled);
        Assert.Equal(TypeEase.Agent.Selection.AppMode.UiaAuto, config.Apps!.DefaultMode);
        Assert.Equal(TypeEase.Agent.Selection.AppMode.ClipboardAuto, config.Apps.Rules["winword.exe"]);
        Assert.Equal(TypeEase.Agent.Selection.AppMode.Disabled, config.Apps.Rules["code.exe"]);
        Assert.Equal(new TypeEase.Agent.Selection.DetectionSettings(2, 4000, 250, true), config.Detection);
    }

    [Fact]
    public void AllSectionsAreOptional()
    {
        var config = ParamsReader.ReadConfigUpdate(Json("{}"));
        Assert.Null(config.Hotkey);
        Assert.Null(config.Selection);
        Assert.Null(config.AutoDetect);
    }

    [Theory]
    [InlineData("null")]
    [InlineData("[]")]
    [InlineData("""{"unknown":1}""")]
    [InlineData("""{"hotkey":{"enabled":"yes","accelerator":"Ctrl+A"}}""")]
    [InlineData("""{"hotkey":{"enabled":true}}""")]
    [InlineData("""{"hotkey":{"enabled":true,"accelerator":"Ctrl+A","extra":1}}""")]
    [InlineData("""{"selection":{"strategy":"magic"}}""")]
    [InlineData("""{"selection":{"strategy":"auto","clipboardFallbackApps":[]}}""")]
    [InlineData("""{"apps":{"defaultMode":"uia-auto","rules":"notepad.exe"}}""")]
    [InlineData("""{"apps":{"defaultMode":"turbo","rules":[]}}""")]
    [InlineData("""{"apps":{"defaultMode":"uia-auto","rules":[{"process":"C:\\Windows\\notepad.exe","mode":"uia-auto"}]}}""")]
    [InlineData("""{"apps":{"defaultMode":"uia-auto","rules":[{"process":"notepad","mode":"uia-auto"}]}}""")]
    [InlineData("""{"apps":{"defaultMode":"uia-auto","rules":[{"process":"notepad.exe","mode":"always"}]}}""")]
    [InlineData("""{"detection":{"minLength":0,"maxLength":4000,"settleDelayMs":250,"includePreview":false}}""")]
    [InlineData("""{"detection":{"minLength":5,"maxLength":3,"settleDelayMs":250,"includePreview":false}}""")]
    [InlineData("""{"detection":{"minLength":2,"maxLength":4000,"settleDelayMs":5000,"includePreview":false}}""")]
    [InlineData("""{"autoDetect":{"enabled":1}}""")]
    public void RejectsInvalidConfig(string json)
    {
        JsonElement? element = json == "null" ? null : Json(json);
        var ex = Assert.Throws<JsonRpcException>(() => ParamsReader.ReadConfigUpdate(element));
        Assert.Equal(JsonRpcErrorCodes.InvalidParams, ex.Code);
    }

    [Fact]
    public void ValidatesCaptureTrigger()
    {
        Assert.Equal("button", ParamsReader.ReadSelectionCapture(Json("""{"trigger":"button"}""")).Trigger);
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadSelectionCapture(Json("""{"trigger":"auto"}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadSelectionCapture(Json("""{}""")));
    }

    [Fact]
    public void ValidatesClipboardCopy()
    {
        Assert.Equal("Hello world", ParamsReader.ReadClipboardCopy(Json("""{"text":"Hello world"}""")).Text);
        Assert.Equal("मुझे देर", ParamsReader.ReadClipboardCopy(Json("""{"text":"मुझे देर"}""")).Text);
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json("""{}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json("""{"text":""}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json("""{"text":"   "}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json("""{"text":42}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json("""{"text":"x","format":"html"}""")));
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(null));
        var full = new string('a', 180_014);
        Assert.Equal(full, ParamsReader.ReadClipboardCopy(Json($$"""{"text":"{{full}}","dictation":true}""")).Text);
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json($$"""{"text":"{{full}}x","dictation":true}""")));
        var tooLong = new string('a', 100_001);
        Assert.Throws<JsonRpcException>(() => ParamsReader.ReadClipboardCopy(Json($$"""{"text":"{{tooLong}}"}""")));
    }
}
