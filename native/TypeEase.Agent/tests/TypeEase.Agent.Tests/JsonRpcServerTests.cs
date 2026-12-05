using System.Text.Json;
using TypeEase.Agent.Ipc;

namespace TypeEase.Agent.Tests;

public class JsonRpcServerTests
{
    private static (JsonRpcServer server, StringWriter output) Create()
    {
        var output = new StringWriter();
        var server = new JsonRpcServer(output, synchronousWrites: true);
        server.Register("echo", (p, _) => Task.FromResult<object?>(new { value = p?.GetProperty("value").GetString() }));
        server.Register("nothing", (_, _) => Task.FromResult<object?>(null));
        server.Register("bad", (_, _) => throw JsonRpcException.InvalidParams("value is required"));
        server.Register("crash", (_, _) => throw new InvalidOperationException("secret detail"));
        return (server, output);
    }

    private static List<JsonElement> Lines(StringWriter output) =>
        output.ToString().Split('\n', StringSplitOptions.RemoveEmptyEntries)
            .Select(l => JsonDocument.Parse(l).RootElement.Clone()).ToList();

    [Fact]
    public async Task FormatsSuccessResponse()
    {
        var (server, output) = Create();
        await server.HandleLineAsync("""{"jsonrpc":"2.0","id":3,"method":"echo","params":{"value":"hi"}}""");
        var line = Assert.Single(Lines(output));
        Assert.Equal("2.0", line.GetProperty("jsonrpc").GetString());
        Assert.Equal(3, line.GetProperty("id").GetInt32());
        Assert.Equal("hi", line.GetProperty("result").GetProperty("value").GetString());
        Assert.False(line.TryGetProperty("error", out _));
    }

    [Fact]
    public async Task NullResultIsExplicit()
    {
        var (server, output) = Create();
        await server.HandleLineAsync("""{"jsonrpc":"2.0","id":"n","method":"nothing"}""");
        var line = Assert.Single(Lines(output));
        Assert.Equal(JsonValueKind.Null, line.GetProperty("result").ValueKind);
    }

    [Fact]
    public async Task UnknownMethodReturnsMethodNotFound()
    {
        var (server, output) = Create();
        await server.HandleLineAsync("""{"jsonrpc":"2.0","id":1,"method":"missing"}""");
        Assert.Equal(JsonRpcErrorCodes.MethodNotFound, Assert.Single(Lines(output)).GetProperty("error").GetProperty("code").GetInt32());
    }

    [Fact]
    public async Task HandlerErrorsMapToJsonRpcErrors()
    {
        var (server, output) = Create();
        await server.HandleLineAsync("""{"jsonrpc":"2.0","id":1,"method":"bad"}""");
        await server.HandleLineAsync("""{"jsonrpc":"2.0","id":2,"method":"crash"}""");
        var lines = Lines(output);
        Assert.Equal(JsonRpcErrorCodes.InvalidParams, lines[0].GetProperty("error").GetProperty("code").GetInt32());
        Assert.Equal(JsonRpcErrorCodes.InternalError, lines[1].GetProperty("error").GetProperty("code").GetInt32());
        Assert.DoesNotContain("secret detail", output.ToString()); // Exception details are not leaked.
    }

    [Fact]
    public async Task NotificationsGetNoResponse()
    {
        var (server, output) = Create();
        await server.HandleLineAsync("""{"jsonrpc":"2.0","method":"echo","params":{"value":"x"}}""");
        await server.HandleLineAsync("""{"jsonrpc":"2.0","method":"missing"}""");
        Assert.Empty(Lines(output));
    }

    [Fact]
    public async Task HandlesMultipleSequentialMessagesIncludingMalformedOnes()
    {
        var (server, output) = Create();
        var input = new StringReader(string.Join('\n',
            """{"jsonrpc":"2.0","id":1,"method":"echo","params":{"value":"a"}}""",
            "{broken",
            "",
            """{"jsonrpc":"2.0","id":2,"method":"echo","params":{"value":"b"}}""") + "\n");

        await server.RunAsync(input); // Returns at EOF.
        await Task.Delay(50);

        var lines = Lines(output);
        Assert.Equal(3, lines.Count);
        Assert.Contains(lines, l => l.GetProperty("id").ValueKind == JsonValueKind.Null &&
                                    l.GetProperty("error").GetProperty("code").GetInt32() == JsonRpcErrorCodes.ParseError);
        Assert.Contains(lines, l => l.TryGetProperty("result", out var r) && r.GetProperty("value").GetString() == "b");
    }

    [Fact]
    public void NotifyWritesOneLineWithoutId()
    {
        var (server, output) = Create();
        server.Notify("selection.detected", new { text = "line1\nline2" });
        var raw = output.ToString();
        Assert.Equal(1, raw.Count(c => c == '\n')); // Embedded newlines are escaped, one message per line.
        var line = Assert.Single(Lines(output));
        Assert.False(line.TryGetProperty("id", out _));
        Assert.Equal("selection.detected", line.GetProperty("method").GetString());
        Assert.Equal("line1\nline2", line.GetProperty("params").GetProperty("text").GetString());
    }
}
