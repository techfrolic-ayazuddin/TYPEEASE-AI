using System.Text.Encodings.Web;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TypeEase.Agent.Ipc;

/// <summary>Standard JSON-RPC 2.0 error codes.</summary>
internal static class JsonRpcErrorCodes
{
    public const int ParseError = -32700;
    public const int InvalidRequest = -32600;
    public const int MethodNotFound = -32601;
    public const int InvalidParams = -32602;
    public const int InternalError = -32603;
}

/// <summary>Thrown by handlers to return a specific JSON-RPC error.</summary>
internal sealed class JsonRpcException(int code, string message) : Exception(message)
{
    public int Code { get; } = code;

    public static JsonRpcException InvalidParams(string message) => new(JsonRpcErrorCodes.InvalidParams, message);
}

/// <summary>A validated incoming request or notification.</summary>
/// <param name="Id">Request id (string/number/null). Absent for notifications.</param>
internal sealed record JsonRpcRequest(JsonElement? Id, string Method, JsonElement? Params)
{
    public bool IsNotification => Id is null;
}

/// <summary>Outcome of parsing one line from stdin.</summary>
internal sealed record JsonRpcParseResult
{
    public JsonRpcRequest? Request { get; init; }

    /// <summary>Set when the line is a response to a request (unexpected: the helper sends no requests).</summary>
    public bool IsResponse { get; init; }

    public int? ErrorCode { get; init; }
    public string? ErrorMessage { get; init; }

    /// <summary>Id to echo in an error response, when one could be recovered.</summary>
    public JsonElement? ErrorId { get; init; }

    public static JsonRpcParseResult Error(int code, string message, JsonElement? id = null) =>
        new() { ErrorCode = code, ErrorMessage = message, ErrorId = id };
}

/// <summary>Shared serializer settings for every outgoing payload (camelCase, enums as strings).</summary>
internal static class JsonDefaults
{
    public static readonly JsonSerializerOptions Options = new(JsonSerializerDefaults.Web)
    {
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
        // Output goes to a pipe, never into HTML: keep "+", quotes and non-ASCII readable.
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.KebabCaseLower) },
    };
}

// ---------------------------------------------------------------------------
// Method names (keep in sync with docs/ipc-protocol.md and src/main/helper/protocol.ts)
// ---------------------------------------------------------------------------

internal static class Methods
{
    // Electron -> helper (requests)
    public const string Ping = "ping";
    public const string ConfigUpdate = "config.update";
    public const string CaptureHotkey = "hotkey.configure";
    public const string SelectionCapture = "selection.capture";
    public const string Shutdown = "shutdown";
    public const string ClipboardCopy = "clipboard.copy";
    public const string TextReplace = "text.replace";
    public const string WindowFocus = "window.focus";

    // Helper -> Electron (notifications)
    public const string Ready = "ready";
    public const string Log = "log";
    public const string SelectionDetected = "selection.detected";
    public const string SelectionAvailable = "selection.available";
    public const string PointerDown = "pointer.down";
    public const string SelectionProbe = "selection.probe";
    public const string ForegroundChanged = "foreground.changed";
}

internal static class JsonWriterDefaults
{
    public static readonly JsonWriterOptions Options = new() { Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping };
}

internal static class Protocol
{
    /// <summary>
    /// 2 = Stage 3 (per-app rules, detection limits, probe diagnostics). 3 = Stage 4 (clipboard.copy).
    /// 4 = Stage 6 (text.replace; selection.detected carries runtimeId). 5 = keyboard use of the popup (window.focus).
    /// </summary>
    public const int Version = 5;
}

// ---------------------------------------------------------------------------
// Payloads
// ---------------------------------------------------------------------------

internal sealed record PingResult(bool Pong, string Version, int Pid, long UptimeMs, bool HotkeyRegistered, bool AutoDetectActive);

internal sealed record ReadyParams(string Version, int Pid, int ProtocolVersion, bool IsElevated);

internal sealed record LogParams(string Level, string Message, IReadOnlyDictionary<string, object?>? Data);

internal enum CaptureStrategy
{
    Auto,
    UiaOnly,
    ClipboardOnly,
}

/// <summary>Validated <c>config.update</c> parameters. Every member is optional.</summary>
internal sealed record ConfigUpdateParams(
    HotkeyConfig? Hotkey,
    SelectionConfig? Selection,
    AutoDetectConfig? AutoDetect,
    AppsConfig? Apps,
    TypeEase.Agent.Selection.DetectionSettings? Detection);

internal sealed record HotkeyConfig(bool Enabled, string Accelerator);

internal sealed record SelectionConfig(CaptureStrategy Strategy);

internal sealed record AppsConfig(TypeEase.Agent.Selection.AppMode DefaultMode, IReadOnlyDictionary<string, TypeEase.Agent.Selection.AppMode> Rules);

internal sealed record AutoDetectConfig(bool Enabled);

internal sealed record HotkeyStatus(bool Enabled, string Accelerator, bool Registered, string? ErrorCode, string? Error);

internal sealed record AutoDetectStatus(bool Enabled, bool Active, string? Error);

internal sealed record ConfigUpdateResult(HotkeyStatus Hotkey, AutoDetectStatus AutoDetect, CaptureStrategy Strategy, int AppRules);

internal sealed record SelectionCaptureParams(string Trigger);

internal sealed record ClipboardCopyParams(string Text);

internal sealed record ClipboardCopyResult(bool Copied, int Length);

/// <summary>Validated <c>text.replace</c> parameters (Stage 6). Text fields are never logged.</summary>
internal sealed record TextReplaceParams(
    nint TargetWindow,
    string Expected,
    string Replacement,
    TypeEase.Agent.Selection.SelectionMethod Method,
    string? RuntimeId,
    long SessionId,
    bool AllowTyping,
    int PasteDelayMs,
    uint TargetPid);

/// <summary>
/// Result of <c>text.replace</c>. <c>Outcome</c> is one of applied, selection-changed, target-changed,
/// elevated-target, unsupported, failed, cancelled. <c>Reason</c> is a stable, text-free code.
/// </summary>
internal sealed record TextReplaceResult(string Outcome, string? Method, string? ClipboardRestore, string? Reason);

/// <summary>Validated <c>window.focus</c> parameters: the window that has focus now and the one that should get it.</summary>
internal sealed record WindowFocusParams(nint From, nint To, uint ToPid);

/// <summary>Result of <c>window.focus</c>. <c>Reason</c> is a stable code when the move was refused.</summary>
internal sealed record WindowFocusResult(bool Moved, string? Reason);

internal sealed record PointerDownParams(int X, int Y, string Button);
