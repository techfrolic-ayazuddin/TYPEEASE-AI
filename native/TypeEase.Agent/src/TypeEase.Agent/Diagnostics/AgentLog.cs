using TypeEase.Agent.Ipc;

namespace TypeEase.Agent.Diagnostics;

/// <summary>
/// Structured diagnostics sent to Electron as <c>log</c> notifications (persisted by electron-log).
/// Never pass selected or clipboard text to this class.
/// </summary>
internal sealed class AgentLog(JsonRpcServer server, TextWriter stderr)
{
    public void Info(string message, IReadOnlyDictionary<string, object?>? data = null) => Write("info", message, data);

    public void Warn(string message, IReadOnlyDictionary<string, object?>? data = null) => Write("warn", message, data);

    public void Error(string message, IReadOnlyDictionary<string, object?>? data = null) => Write("error", message, data);

    public void Debug(string message, IReadOnlyDictionary<string, object?>? data = null) => Write("debug", message, data);

    private void Write(string level, string message, IReadOnlyDictionary<string, object?>? data)
    {
        try
        {
            server.Notify(Methods.Log, new LogParams(level, message, data));
        }
        catch (Exception)
        {
            stderr.WriteLine($"[{level}] {message}");
        }
    }
}
