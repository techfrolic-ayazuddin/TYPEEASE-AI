using System.Text.Json;
using TypeEase.Agent.Ipc;

namespace TypeEase.Agent.Tests;

public class JsonRpcParserTests
{
    [Fact]
    public void ParsesRequestWithNumericId()
    {
        var result = JsonRpcParser.Parse("""{"jsonrpc":"2.0","id":7,"method":"ping"}""");
        Assert.NotNull(result.Request);
        Assert.Equal("ping", result.Request!.Method);
        Assert.Equal(7, result.Request.Id!.Value.GetInt32());
        Assert.False(result.Request.IsNotification);
        Assert.Null(result.Request.Params);
    }

    [Fact]
    public void ParsesStringIdAndObjectParams()
    {
        var result = JsonRpcParser.Parse("""{"jsonrpc":"2.0","id":"a-1","method":"config.update","params":{"x":1}}""");
        Assert.Equal("a-1", result.Request!.Id!.Value.GetString());
        Assert.Equal(JsonValueKind.Object, result.Request.Params!.Value.ValueKind);
    }

    [Fact]
    public void MissingIdIsNotification()
    {
        var result = JsonRpcParser.Parse("""{"jsonrpc":"2.0","method":"ping"}""");
        Assert.True(result.Request!.IsNotification);
    }

    [Theory]
    [InlineData("{oops", JsonRpcErrorCodes.ParseError)]
    [InlineData("", JsonRpcErrorCodes.ParseError)]
    [InlineData("42", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""[{"jsonrpc":"2.0","id":1,"method":"ping"}]""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"id":1,"method":"ping"}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"1.0","id":1,"method":"ping"}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"2.0","id":1}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"2.0","id":1,"method":5}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"2.0","id":1,"method":""}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"2.0","id":{"a":1},"method":"ping"}""", JsonRpcErrorCodes.InvalidRequest)]
    [InlineData("""{"jsonrpc":"2.0","id":1,"method":"ping","params":"text"}""", JsonRpcErrorCodes.InvalidRequest)]
    public void RejectsInvalidMessages(string line, int expectedCode)
    {
        var result = JsonRpcParser.Parse(line);
        Assert.Null(result.Request);
        Assert.Equal(expectedCode, result.ErrorCode);
    }

    [Fact]
    public void EchoesIdInErrorWhenRecoverable()
    {
        var result = JsonRpcParser.Parse("""{"jsonrpc":"1.0","id":9,"method":"ping"}""");
        Assert.Equal(9, result.ErrorId!.Value.GetInt32());
    }

    [Fact]
    public void RecognisesResponses()
    {
        Assert.True(JsonRpcParser.Parse("""{"jsonrpc":"2.0","id":1,"result":true}""").IsResponse);
        Assert.True(JsonRpcParser.Parse("""{"jsonrpc":"2.0","id":1,"error":{"code":1,"message":"x"}}""").IsResponse);
    }

    [Fact]
    public void RejectsOversizedMessages()
    {
        var line = "{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"" + new string('a', JsonRpcParser.MaxLineLength) + "\"}";
        Assert.Equal(JsonRpcErrorCodes.InvalidRequest, JsonRpcParser.Parse(line).ErrorCode);
    }
}
