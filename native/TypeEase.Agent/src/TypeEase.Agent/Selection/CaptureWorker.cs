using System.Collections.Concurrent;

namespace TypeEase.Agent.Selection;

/// <summary>
/// Single background thread that runs captures and probes one at a time, off the message loop.
/// A capture requested while another runs is rejected as busy; pending probes coalesce to the latest.
/// </summary>
internal sealed class CaptureWorker : IDisposable
{
    private readonly BlockingCollection<Action> _queue = new();
    private readonly Thread _thread;
    private int _captureInProgress;
    private Action? _pendingProbe;

    public CaptureWorker()
    {
        _thread = new Thread(Loop) { IsBackground = true, Name = "capture-worker" };
        _thread.SetApartmentState(ApartmentState.STA);
        _thread.Start();
    }

    public Task<T> RunCapture<T>(Func<T> capture, Func<T> busy)
    {
        if (Interlocked.CompareExchange(ref _captureInProgress, 1, 0) != 0)
        {
            return Task.FromResult(busy());
        }

        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        var queued = TryAdd(() =>
        {
            try
            {
                tcs.TrySetResult(capture());
            }
            catch (Exception ex)
            {
                tcs.TrySetException(ex);
            }
            finally
            {
                Volatile.Write(ref _captureInProgress, 0);
            }
        });

        if (!queued)
        {
            Volatile.Write(ref _captureInProgress, 0);
            tcs.TrySetResult(busy());
        }

        return tcs.Task;
    }

    /// <summary>Queue a probe; if one is already waiting it is replaced by this newer one.</summary>
    public void QueueProbe(Action probe)
    {
        if (Interlocked.Exchange(ref _pendingProbe, probe) is null)
        {
            TryAdd(() =>
            {
                if (Volatile.Read(ref _captureInProgress) == 0)
                {
                    Interlocked.Exchange(ref _pendingProbe, null)?.Invoke();
                }
                else
                {
                    Interlocked.Exchange(ref _pendingProbe, null); // A capture is running; drop stale probes.
                }
            });
        }
    }

    private bool TryAdd(Action action)
    {
        try
        {
            return _queue.TryAdd(action);
        }
        catch (InvalidOperationException)
        {
            return false;
        }
    }

    private void Loop()
    {
        foreach (var action in _queue.GetConsumingEnumerable())
        {
            try
            {
                action();
            }
            catch
            {
                // Individual jobs report their own errors.
            }
        }
    }

    public void Dispose()
    {
        _queue.CompleteAdding();
        _thread.Join(TimeSpan.FromSeconds(2));
    }
}
