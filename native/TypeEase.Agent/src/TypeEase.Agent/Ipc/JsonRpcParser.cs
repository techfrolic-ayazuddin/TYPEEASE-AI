using System.Text.Json;

namespace TypeEase.Agent.Ipc;

/// <summary>Parses and validates one newline-delimited JSON-RPC 2.0 message.</summary>
internal static class JsonRpcParser
{
    public const int MaxLineLength = 1_000_000;

    public static JsonRpcParseResult Parse(string line)
    {
        if (line.Length > MaxLineLength)
        {
            return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "Message exceeds the maximum size");
        }

        JsonDocument document;
        try
        {
            document = JsonDocument.Parse(line, new JsonDocumentOptions { MaxDepth = 32 });
        }
        catch (JsonException)
        {
            return JsonRpcParseResult.Error(JsonRpcErrorCodes.ParseError, "Parse error");
        }

        using (document)
        {
            var root = document.RootElement;
            if (root.ValueKind == JsonValueKind.Array)
            {
                return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "Batch requests are not supported");
            }

            if (root.ValueKind != JsonValueKind.Object)
            {
                return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "Message must be a JSON object");
            }

            JsonElement? id = null;
            if (root.TryGetProperty("id", out var idElement))
            {
                if (idElement.ValueKind is not (JsonValueKind.String or JsonValueKind.Number or JsonValueKind.Null))
                {
                    return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "Invalid id");
                }

                id = idElement.Clone();
            }

            if (!root.TryGetProperty("jsonrpc", out var version) ||
                version.ValueKind != JsonValueKind.String ||
                version.GetString() != "2.0")
            {
                return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "jsonrpc must be \"2.0\"", id);
            }

            if (!root.TryGetProperty("method", out var methodElement))
            {
                if (id is not null && (root.TryGetProperty("result", out _) || root.TryGetProperty("error", out _)))
                {
                    return new JsonRpcParseResult { IsResponse = true };
                }

                return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "Missing method", id);
            }

            if (methodElement.ValueKind != JsonValueKind.String || string.IsNullOrWhiteSpace(methodElement.GetString()))
            {
                return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "method must be a non-empty string", id);
            }

            JsonElement? parameters = null;
            if (root.TryGetProperty("params", out var paramsElement))
            {
                if (paramsElement.ValueKind is not (JsonValueKind.Object or JsonValueKind.Array or JsonValueKind.Null))
                {
                    return JsonRpcParseResult.Error(JsonRpcErrorCodes.InvalidRequest, "params must be an object or array", id);
                }

                if (paramsElement.ValueKind != JsonValueKind.Null)
                {
                    parameters = paramsElement.Clone();
                }
            }

            return new JsonRpcParseResult { Request = new JsonRpcRequest(id, methodElement.GetString()!, parameters) };
        }
    }
}
