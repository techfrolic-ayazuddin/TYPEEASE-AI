// Diagnostic-only comparison of UIA focus and the MSAA focus chain. Never resolves an insertion target.
using System.Diagnostics;
using System.Runtime.InteropServices;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using Interop.UIAutomationClient;
using TextPatternRangeEndpoint = FlaUI.Core.Definitions.TextPatternRangeEndpoint;
using TypeEase.Agent.Apps;
using Windows.Win32.Foundation;

namespace TypeEase.Agent.Voice;

internal static class VoiceFocusDiagnostics
{
    internal sealed record Sample(string Phase, long ElapsedMs, string ControlType, bool? Password,
        bool? HasKeyboardFocus, bool OwnershipVerified, bool? SameRuntimeAsInitial,
        bool? ValueReadOnly, bool? TextPattern, bool? SingleSelectionRange)
    {
        public string Framework { get; init; } = "unknown";
        public bool RuntimeIdentityAvailable { get; init; }
        public bool? Enabled { get; init; }
        public bool? KeyboardFocusable { get; init; }
        public bool? RangeReadOnly { get; init; }
        public bool? SelectionCollapsed { get; init; }
        public VoiceDiagnostics.RangeMetadata RangeEvidence { get; init; } = new();
    }
    internal sealed record MsaaNode(string Role, bool Focused, bool Focusable, bool ReadOnly, bool Protected, bool Enabled);
    internal sealed record MsaaResult(string Reason, MsaaNode[] Chain);
    internal sealed record Evidence(string Reason, Sample[] Samples, MsaaResult Msaa);
    internal static Evidence NotProbed => new("not-probed", [], new("not-probed", []));

    // A later writable sample can explain the range mismatch without replacing the initial result.
    internal static Sample ObserveRange(Sample sample, Func<VoiceDiagnostics.RangeMetadata> read)
    {
        if (sample.Framework != "Chrome" || !sample.RuntimeIdentityAvailable || sample.Password != false ||
            sample.Enabled != true || sample.KeyboardFocusable != true || sample.HasKeyboardFocus != true ||
            !sample.OwnershipVerified || sample.TextPattern != true || sample.SingleSelectionRange != true ||
            sample.SelectionCollapsed != true || sample.RangeReadOnly != false || sample.ValueReadOnly == true)
            return sample;
        try { return sample with { RangeEvidence = read() }; }
        catch { return sample with { RangeEvidence = new() { Reason = "provider-error" } }; }
    }

    // No root/children enumeration, point hit-testing, names, values, text or coordinates.
    internal static Evidence Read(UIA3Automation automation, AppIdentity app, AutomationElement initial, nint focus)
    {
        var clock = Stopwatch.StartNew();
        var initialId = UiaVoiceEditor.Id(initial);
        bool Stable()
        {
            var current = AppIdentity.FromForegroundWindow();
            return current?.Hwnd == app.Hwnd && current.ProcessId == app.ProcessId &&
                VoiceTarget.Focus(app) == focus && focus != 0;
        }
        Sample ReadSample(string phase)
        {
            var element = automation.FocusedElement();
            if (element is null) throw new InvalidOperationException();
            var type = element.Properties.ControlType.Value;
            var password = element.Properties.IsPassword.Value;
            var pid = element.Properties.ProcessId.Value;
            var anchor = element;
            nint window = 0;
            for (var hop = 0; hop < 32 && anchor is not null; hop++)
            {
                window = anchor.Properties.NativeWindowHandle.ValueOrDefault;
                if (window != 0) break;
                anchor = automation.TreeWalkerFactory.GetRawViewWalker().GetParent(anchor);
            }
            var owned = HostedContent.IsHostedIn((uint)pid, app, window) &&
                HostedContent.IsHostedIn((uint)pid, app, focus);
            var id = UiaVoiceEditor.Id(element);
            var sample = new Sample(phase, clock.ElapsedMilliseconds,
                Enum.IsDefined(type) ? type.ToString() : "unknown", password,
                element.Properties.HasKeyboardFocus.Value, owned,
                string.IsNullOrEmpty(id) || string.IsNullOrEmpty(initialId) ? null : id == initialId, null, null, null)
            {
                Framework = VoiceDiagnostics.FrameworkName(element.Properties.FrameworkId.ValueOrDefault),
                RuntimeIdentityAvailable = !string.IsNullOrEmpty(id),
                Enabled = element.Properties.IsEnabled.Value,
                KeyboardFocusable = element.Properties.IsKeyboardFocusable.Value,
            };
            if (password || !owned || sample.Enabled != true) return sample;
            var value = element.Patterns.Value.PatternOrDefault;
            var text = element.Patterns.Text.PatternOrDefault;
            var ranges = text?.GetSelection();
            var single = ranges is { Length: 1 };
            sample = sample with
            {
                ValueReadOnly = value?.IsReadOnly.Value,
                TextPattern = text is not null, SingleSelectionRange = single,
                RangeReadOnly = single && ranges![0].GetAttributeValue(automation.TextAttributeLibrary.IsReadOnly) is bool flag ? flag : null,
                SelectionCollapsed = single ? ranges![0].CompareEndpoints(TextPatternRangeEndpoint.Start,
                    ranges[0], TextPatternRangeEndpoint.End) == 0 : null,
            };
            return ObserveRange(sample, () => VoiceDiagnostics.ReadRangeEvidence(automation, app, element,
                text!.DocumentRange, ranges![0], focus));
        }
        return Collect(Stable, ReadSample, () => ReadMsaa(app, focus, Stable), Thread.Sleep);
    }

    // The first report remains authoritative. Repeated observations never overwrite its rejection.
    internal static Evidence Collect(Func<bool> stable, Func<string, Sample> sample,
        Func<MsaaResult> msaa, Action<int> wait)
    {
        var samples = new List<Sample>();
        var legacy = new MsaaResult("not-probed", []);
        try
        {
            foreach (var phase in new[] { "immediate-repeat", "after-settle", "after-msaa" })
            {
                if (!stable()) return new("target-changed", samples.ToArray(), legacy);
                if (phase == "after-msaa") legacy = msaa();
                if (phase != "immediate-repeat") wait(500);
                if (!stable()) return new("target-changed", samples.ToArray(), legacy);
                var next = sample(phase);
                if (!stable()) return new("target-changed", samples.ToArray(), legacy);
                samples.Add(next);
                if (next.Password != false || !next.OwnershipVerified || next.Enabled != true)
                    return new("protected-or-unverified-focus", samples.ToArray(), legacy);
            }
            return new("observed-only", samples.ToArray(), legacy);
        }
        catch { return new("provider-error", samples.ToArray(), legacy); }
    }

    internal interface IFocusNode : IDisposable
    {
        bool Owned { get; }
        object State(int child);
        object Role(int child);
        // Returns a child ID, an owned wrapper for an IAccessible, or null. Never enumerates children.
        object? Focus();
    }

    internal static MsaaResult Walk(IFocusNode root, Func<bool> stable)
    {
        var nodes = new List<MsaaNode>();
        var owned = new List<IFocusNode> { root };
        var node = root;
        var child = 0;
        try
        {
            for (var hop = 0; hop < 4; hop++)
            {
                if (!stable()) return new("target-changed", nodes.ToArray());
                if (!node.Owned) return new("ownership-unverified", nodes.ToArray());
                if (node.State(child) is not int state) return new("state-unverified", nodes.ToArray());
                var metadata = Decode(node.Role(child), state);
                nodes.Add(metadata);
                if (metadata.Protected || !metadata.Enabled) return new("protected-or-disabled", nodes.ToArray());
                if (child != 0) return new("focused-child-id", nodes.ToArray());
                var next = node.Focus();
                if (next is int id)
                {
                    if (id == 0) return new("focused-self", nodes.ToArray());
                    if (id < 0) return new("invalid-child-id", nodes.ToArray());
                    child = id;
                }
                else if (next is IFocusNode nextNode) { owned.Add(nextNode); node = nextNode; }
                else return new("no-focus", nodes.ToArray());
            }
            return new("focus-depth-limit", nodes.ToArray());
        }
        catch { return new("provider-error", nodes.ToArray()); }
        finally { foreach (var item in owned.AsEnumerable().Reverse()) item.Dispose(); }
    }

    internal static MsaaNode Decode(object role, int state) => new(role switch
    {
        0x09 => "Window", 0x0a => "Client", 0x0f => "Document", 0x10 => "Pane", 0x2a => "Text",
        _ => "other",
    }, (state & 0x4) != 0, (state & 0x100000) != 0, (state & 0x40) != 0,
        (state & 0x20000000) != 0, (state & 0x1) == 0);

    private static MsaaResult ReadMsaa(AppIdentity app, nint focus, Func<bool> stable)
    {
        if (!stable()) return new("target-changed", []);
        var pid = AppIdentity.GetWindowProcessId((HWND)focus);
        if (!HostedContent.IsHostedIn(pid, app, focus)) return new("ownership-unverified", []);
        var iid = typeof(IAccessible).GUID;
        var status = AccessibleObjectFromWindow(focus, 0xfffffffc, ref iid, out var accessible); // OBJID_CLIENT
        if (accessible is null) return new("unavailable", []);
        var root = new AccessibleNode(accessible, app, pid);
        if (status < 0) { root.Dispose(); return new("unavailable", []); }
        return Walk(root, stable);
    }

    private sealed class AccessibleNode(IAccessible accessible, AppIdentity app, uint pid) : IFocusNode
    {
        public bool Owned => WindowFromAccessibleObject(accessible, out var hwnd) >= 0 &&
            HostedContent.IsHostedIn(pid, app, hwnd);
        public object State(int child) => accessible.get_accState(child);
        public object Role(int child) => accessible.get_accRole(child);
        public object? Focus()
        {
            var next = accessible.accFocus;
            if (next is IAccessible child) return new AccessibleNode(child, app, pid);
            if (next is not null && Marshal.IsComObject(next)) Marshal.ReleaseComObject(next);
            return next is int id ? id : null;
        }
        public void Dispose()
        {
            try { Marshal.ReleaseComObject(accessible); }
            catch { /* Release every other acquired reference even if a provider disconnected. */ }
        }
    }

    [DllImport("oleacc.dll")] private static extern int AccessibleObjectFromWindow(nint hwnd, uint objectId,
        ref Guid iid, [MarshalAs(UnmanagedType.Interface)] out IAccessible? accessible);
    [DllImport("oleacc.dll")] private static extern int WindowFromAccessibleObject(IAccessible accessible, out nint hwnd);
}
