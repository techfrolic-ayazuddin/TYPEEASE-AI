using System.Collections.Concurrent;
using System.Text;
using System.Text.Json;

namespace TypeEase.Agent.Ipc;

/// <summary>
/// JSON-RPC 2.0 endpoint over newline-delimited JSON.
/// Reads requests from a <see cref="TextReader"/> (stdin) and writes responses and notifications to a
/// <see cref="TextWriter"/> (stdout). stdout carries protocol messages only; one JSON object per line.
/// Writes go through a single writer thread so callers (including hook callbacks) never block on the pipe.
/// </summary>
internal sealed class JsonRpcServer : IDisposable
{
    public delegate Task<object?> Handler(JsonElement? parameters, CancellationToken cancellationToken);

    private readonly TextWriter _output;
    private readonly Dictionary<string, Handler> _handlers = new(StringComparer.Ordinal);
    private readonly BlockingCollection<string> _outgoing = new(new ConcurrentQueue<string>(), boundedCapacity: 4096);
    private readonly Thread? _writerThread;
    private readonly bool _synchronous;
    private readonly CancellationTokenSource _cts = new();
    private int _inFlight;

    /// <summary>Raised for diagnostics (never contains selected text).</summary>
    public event Action<string, string>? Diagnostic;

    /// <param name="synchronousWrites">Write on the calling thread (used by tests for deterministic output).</param>
    public JsonRpcServer(TextWriter output, bool synchronousWrites = false)
    {
        _output = output;
        _synchronous = synchronousWrites;
        if (!synchronousWrites)
        {
            _writerThread = new Thread(WriterLoop) { IsBackground = true, Name = "rpc-writer" };
            _writerThread.Start();
        }
    }

    public void Register(string method, Handler handler) => _handlers[method] = handler;

    /// <summary>Read until EOF or cancellation. Returns when stdin closes.</summary>
    public async Task RunAsync(TextReader input, CancellationToken cancellationToken = default)
    {
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken, _cts.Token);
        while (!linked.IsCancellationRequested)
        {
            string? line;
            try
            {
                line = await input.ReadLineAsync(linked.Token).ConfigureAwait(false);
            }
            catch (OperationCanceledException)
            {
                break;
            }
            catch (IOException)
            {
                break;
            }

            if (line is null)
            {
                break; // EOF: parent closed stdin.
            }

            if (line.Length == 0)
            {
                continue;
            }

            _ = HandleLineAsync(line);
        }
    }

    /// <summary>Process one line. Returns when the response (if any) has been queued.</summary>
    public async Task HandleLineAsync(string line)
    {
        var parsed = JsonRpcParser.Parse(line);
        if (parsed.IsResponse)
        {
            Diagnostic?.Invoke("warn", "Ignored unexpected JSON-RPC response");
            return;
        }

        if (parsed.Request is null)
        {
            Diagnostic?.Invoke("warn", $"Rejected message: {parsed.ErrorMessage}");
            WriteError(parsed.ErrorId, parsed.ErrorCode ?? JsonRpcErrorCodes.InvalidRequest, parsed.ErrorMessage ?? "Invalid request");
            return;
        }

        var request = parsed.Request;
        if (!_handlers.TryGetValue(request.Method, out var handler))
        {
            if (!request.IsNotification)
            {
                WriteError(request.Id, JsonRpcErrorCodes.MethodNotFound, $"Method not found: {request.Method}");
            }

            Diagnostic?.Invoke("warn", $"Unknown method: {request.Method}");
            return;
        }

        Interlocked.Increment(ref _inFlight);
        try
        {
            var result = await handler(request.Params, _cts.Token).ConfigureAwait(false);
            if (!request.IsNotification)
            {
                WriteResult(request.Id, result);
            }
        }
        catch (JsonRpcException ex)
        {
            if (!request.IsNotification)
            {
                WriteError(request.Id, ex.Code, ex.Message);
            }
        }
        catch (Exception ex)
        {
            Diagnostic?.Invoke("error", $"Handler {request.Method} failed: {ex.GetType().Name}");
            if (!request.IsNotification)
            {
                WriteError(request.Id, JsonRpcErrorCodes.InternalError, "Internal error");
            }
        }
        finally
        {
            Interlocked.Decrement(ref _inFlight);
        }
    }

    public void Notify(string method, object? parameters)
    {
        Enqueue(writer =>
        {
            writer.WriteString("method", method);
            if (parameters is not null)
            {
                writer.WritePropertyName("params");
                JsonSerializer.Serialize(writer, parameters, parameters.GetType(), JsonDefaults.Options);
            }
        });
    }

    private void WriteResult(JsonElement? id, object? result)
    {
        Enqueue(writer =>
        {
            WriteId(writer, id);
            writer.WritePropertyName("result");
            if (result is null)
            {
                writer.WriteNullValue();
            }
            else
            {
                JsonSerializer.Serialize(writer, result, result.GetType(), JsonDefaults.Options);
            }
        });
    }

    private void WriteError(JsonElement? id, int code, string message)
    {
        Enqueue(writer =>
        {
            WriteId(writer, id);
            writer.WriteStartObject("error");
            writer.WriteNumber("code", code);
            writer.WriteString("message", message);
            writer.WriteEndObject();
        });
    }

    private static void WriteId(Utf8JsonWriter writer, JsonElement? id)
    {
        writer.WritePropertyName("id");
        if (id is { } value)
        {
            value.WriteTo(writer);
        }
        else
        {
            writer.WriteNullValue();
        }
    }

    private void Enqueue(Action<Utf8JsonWriter> body)
    {
        using var buffer = new MemoryStream();
        using (var writer = new Utf8JsonWriter(buffer, JsonWriterDefaults.Options))
        {
            writer.WriteStartObject();
            writer.WriteString("jsonrpc", "2.0");
            body(writer);
            writer.WriteEndObject();
        }

        var line = Encoding.UTF8.GetString(buffer.ToArray());
        if (_synchronous)
        {
            WriteLine(line);
        }
        else if (!_outgoing.IsAddingCompleted)
        {
            _outgoing.TryAdd(line);
        }
    }

    private void WriterLoop()
    {
        try
        {
            foreach (var line in _outgoing.GetConsumingEnumerable())
            {
                WriteLine(line);
            }
        }
        catch (InvalidOperationException)
        {
            // Collection completed.
        }
    }

    private void WriteLine(string line)
    {
        try
        {
            lock (_output)
            {
                _output.Write(line);
                _output.Write('\n');
                _output.Flush();
            }
        }
        catch (IOException)
        {
            // Parent went away; the EOF on stdin will shut us down.
        }
        catch (ObjectDisposedException)
        {
        }
    }

    /// <summary>Wait until queued messages are written (bounded).</summary>
    public void Drain(TimeSpan timeout)
    {
        var deadline = DateTime.UtcNow + timeout;
        while ((_outgoing.Count > 0 || Volatile.Read(ref _inFlight) > 0) && DateTime.UtcNow < deadline)
        {
            Thread.Sleep(10);
        }
    }

    public void Dispose()
    {
        _cts.Cancel();
        _outgoing.CompleteAdding();
        _writerThread?.Join(TimeSpan.FromSeconds(1));
        _cts.Dispose();
    }
}
