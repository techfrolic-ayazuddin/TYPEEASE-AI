using System.Text;

namespace TypeEase.Agent;

/// <summary>
/// TypeEase.Agent.exe: windowless native helper supervised by the TypeEase AI Electron main process.
/// stdout carries JSON-RPC 2.0 (newline-delimited) only; diagnostics go to stderr / "log" notifications.
/// </summary>
internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        var stdout = new StreamWriter(Console.OpenStandardOutput(), new UTF8Encoding(false)) { AutoFlush = false };
        var stderr = new StreamWriter(Console.OpenStandardError(), new UTF8Encoding(false)) { AutoFlush = true };

        // Anything written through Console.Out (by us or a library) must never corrupt the protocol stream.
        Console.SetOut(stderr);
        Console.SetError(stderr);

        // Explicit standalone probe: never initialize hooks, recording, RPC or application settings.
        if (args.Contains("--voice-diagnostics"))
            return Voice.VoiceDiagnostics.Run(args, stdout, stderr);

        AppDomain.CurrentDomain.UnhandledException += (_, e) =>
        {
            stderr.WriteLine($"Fatal: {e.ExceptionObject.GetType().Name}: {(e.ExceptionObject as Exception)?.Message}");
        };

        try
        {
            using var host = new AgentHost(AgentOptions.Parse(args), stdout, stderr);
            return host.Run();
        }
        catch (Exception ex)
        {
            stderr.WriteLine($"Fatal: {ex.GetType().Name}: {ex.Message}");
            return 1;
        }
    }
}
