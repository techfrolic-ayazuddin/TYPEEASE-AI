using System.Collections.Concurrent;
using FlaUI.Core.AutomationElements;
using FlaUI.Core.Definitions;
using FlaUI.UIA3;
using TypeEase.Agent.Apps;
using TypeEase.Agent.Voice;

namespace TypeEase.Agent.Selection;

internal enum UiaStatus
{
    Success,
    EmptySelection,
    PasswordField,
    PasswordStatusUnverified,
    ReadOnly,
    NoTextPattern,
    NoFocusedElement,
    FocusMismatch,
    VoiceReviewOnly,
    Timeout,
    Error,
}

internal sealed record UiaReadResult(
    UiaStatus Status,
    string? Text = null,
    SelectionRect? Rect = null,
    bool? IsEditable = null,
    bool? IsPassword = null,
    string? ControlType = null,
    string? Detail = null,
    bool? IsEnabled = null,
    bool? IsKeyboardFocusable = null,
    string? RuntimeId = null,
    string? TextBeforeSelection = null,
    string? VoiceDiagnostic = null,
    nint NativeFocus = 0,
    bool VoiceCopyOnly = false)
{
    /// <summary>UIA established the focused element is a non-password text control; copying is safe.</summary>
    public bool ClipboardFallbackSafe => Status == UiaStatus.NoTextPattern && IsPassword == false && IsEditable != false;
}

/// <summary>
/// Reads the selection through Windows UI Automation (FlaUI.UIA3).
/// All UIA calls run on a dedicated MTA worker thread; callers wait with a timeout (1.5 s for captures).
/// If a call hangs (unresponsive target), the worker is abandoned and replaced, so the agent never stalls.
/// </summary>
internal sealed class UiaSelectionProvider : IDisposable
{
    private const int MaxAncestorHops = 3;
    private Worker? _worker;
    private readonly object _gate = new();

    /// <param name="contextChars">When &gt; 0, also read up to this many characters before the selection start
    /// (Stage 6: verifies that a paste inserted the expected text).</param>
    public UiaReadResult Read(AppIdentity target, TimeSpan timeout, int contextChars = 0, bool allowReadOnly = false, bool forVoice = false,
        Func<bool>? holdStillActive = null)
    {
        Worker worker;
        lock (_gate)
        {
            worker = _worker ??= new Worker();
        }

        var task = worker.Enqueue(automation => ReadCore(automation, target, contextChars, allowReadOnly, forVoice, holdStillActive));
        if (task.Wait(timeout))
        {
            return task.Result;
        }

        lock (_gate)
        {
            if (ReferenceEquals(_worker, worker))
            {
                _worker = null; // Abandon the stuck worker; the next read gets a fresh one.
            }
        }

        worker.Abandon();
        return new UiaReadResult(UiaStatus.Timeout, Detail: $"No response within {timeout.TotalMilliseconds:0} ms");
    }

    private static UiaReadResult ReadCore(UIA3Automation automation, AppIdentity target, int contextChars, bool allowReadOnly, bool forVoice,
        Func<bool>? holdStillActive)
    {
        AutomationElement? focused;
        try
        {
            focused = forVoice ? WebViewIsland.Focused(automation, target) : automation.FocusedElement();
        }
        catch (Exception ex)
        {
            return new UiaReadResult(UiaStatus.Error, Detail: $"FocusedElement: {ex.GetType().Name}");
        }

        if (focused is null)
        {
            return new UiaReadResult(UiaStatus.NoFocusedElement);
        }

        if (forVoice) return ReadVoice(automation, focused, target, holdStillActive);

        var enabled = Safe(() => focused.Properties.IsEnabled.Value, false);
        var focusable = Safe(() => focused.Properties.IsKeyboardFocusable.ValueOrDefault, true);
        var runtimeId = Safe(() => UiaVoiceEditor.Id(focused), null);
        return ReadFocused(automation, focused, target, contextChars, allowReadOnly) with
        {
            IsEnabled = enabled,
            IsKeyboardFocusable = focusable,
            RuntimeId = runtimeId,
        };
    }

    private static UiaReadResult ReadVoice(UIA3Automation automation, AutomationElement focused, AppIdentity target,
        Func<bool>? stillHeld)
    {
        var nativeFocus = VoiceTarget.Focus(target);
        var recovered = VoiceFocus.Recover(automation, target, focused, nativeFocus, stillHeld);
        focused = recovered ?? focused;
        var anchor = UiaVoiceEditor.Anchor(automation, focused);
        var ownership = VoiceFocus.OwnershipFailure(focused, target, anchor);
        if (ownership is not null)
        {
            var confirmed = VoiceFocus.RecheckAnchor(automation, target, focused, anchor, ownership, nativeFocus, stillHeld);
            if (confirmed is null) return new(UiaStatus.FocusMismatch, VoiceDiagnostic: ownership, NativeFocus: nativeFocus,
                IsPassword: Safe<bool?>(() => focused.Properties.IsPassword.Value, null));
            focused = confirmed;
        }
        if (!VoiceFocus.SameForeground(target, nativeFocus))
            return new(UiaStatus.FocusMismatch, VoiceDiagnostic: "native-focus-changed");

        var type = Safe(() => focused.Properties.ControlType.Value, ControlType.Unknown);
        var enabled = Safe(() => focused.Properties.IsEnabled.Value, false);
        var focusable = Safe(() => focused.Properties.IsKeyboardFocusable.Value, false);
        var hasFocus = Safe(() => focused.Properties.HasKeyboardFocus.Value, false);
        var runtimeId = Safe(() => UiaVoiceEditor.Id(focused), null);
        bool? ReadPassword() => Safe<bool?>(() => focused.Properties.IsPassword.Value, null);
        var password = ReadPassword();
        if (type == ControlType.Edit && stillHeld is not null && enabled && focusable && runtimeId is not null)
            password = RecheckPassword(password, () => stillHeld() && VoiceFocus.SameForeground(target, nativeFocus) &&
                focused.Properties.HasKeyboardFocus.Value && UiaVoiceEditor.Id(WebViewIsland.Focused(automation, target, focused)!) == runtimeId, ReadPassword);

        UiaReadResult Result(UiaStatus status, bool? editable = null, string? diagnostic = null, string? detail = null) =>
            new(status, IsEditable: editable, IsPassword: password, ControlType: type.ToString(), Detail: detail,
                IsEnabled: enabled, IsKeyboardFocusable: focusable, RuntimeId: runtimeId,
                VoiceDiagnostic: diagnostic ?? (ownership is not null ? "editor-anchor-recovered" :
                    recovered is null ? null : "editor-focus-recovered"), NativeFocus: nativeFocus,
                VoiceCopyOnly: ownership is not null);

        if (password != false)
            return Result(password is null ? UiaStatus.PasswordStatusUnverified : UiaStatus.PasswordField);
        if (!enabled || !focusable || !hasFocus || runtimeId is null)
            return Result(UiaStatus.Error, diagnostic: "editor-focus-unverified");

        var value = focused.Patterns.Value.PatternOrDefault;
        var text = focused.Patterns.Text.PatternOrDefault;
        var ranges = text?.GetSelection();
        bool? valueReadOnly = value?.IsReadOnly.Value;
        bool? rangeReadOnly = ranges is { Length: 1 } &&
            ranges[0].GetAttributeValue(automation.TextAttributeLibrary.IsReadOnly) is bool flag ? flag : null;

        if (type == ControlType.Group && ranges is { Length: 1 } &&
            UiaVoiceEditor.ScopedChromeGroup(automation, target, focused, ranges[0], nativeFocus, value is not null, rangeReadOnly))
            return Result(UiaStatus.EmptySelection, true);

        if (ranges is { Length: 1 } && UiaVoiceEditor.GroupAllowsRecording(type, valueReadOnly, rangeReadOnly,
            () => UiaVoiceEditor.HasScopedCaret(automation, target, focused, ranges[0], nativeFocus)))
            return Result(UiaStatus.EmptySelection, true) with { VoiceCopyOnly = true };

        var readOnly = VoiceReadOnly(type, valueReadOnly, rangeReadOnly, ranges is { Length: 1 });
        if (readOnly == true) return Result(UiaStatus.ReadOnly, false);
        if (ranges is { Length: > 1 })
            return Result(UiaStatus.Error, diagnostic: "editor-writeability-unverified");

        // Positive writeability permits recording with Copy even when the provider cannot prove a caret.
        // This path never reads text, and the insertion adapter checks its own range and caret anew.
        if (readOnly == false || type == ControlType.Edit && valueReadOnly == false)
            return Result(text is null ? UiaStatus.NoTextPattern : UiaStatus.EmptySelection, true);
        // Unknown writeability is distinct from a known read-only field or
        // uncertain security. The latter cases have already been vetoed above.
        if (stillHeld is not null && ReviewCandidate(target.ProcessName, type, text is not null || value is not null) &&
            VoiceFocus.SameForeground(target, nativeFocus) && stillHeld())
            return Result(UiaStatus.VoiceReviewOnly, diagnostic: "editor-review-only") with { VoiceCopyOnly = true };
        if (type is ControlType.Pane or ControlType.Document)
            return Result(UiaStatus.ReadOnly, false, "editor-writeability-unverified", "Writable insertion range not proven");
        return Result(UiaStatus.Error, diagnostic: "editor-writeability-unverified");
    }

    internal static bool ReviewCandidate(string process, ControlType type, bool textProvider) =>
        !VoiceHold.AmbiguousCommandHost(process) && !process.Equals("winword.exe", StringComparison.OrdinalIgnoreCase) &&
        (type == ControlType.Edit || textProvider && type is ControlType.Document or ControlType.Group);

    private static UiaReadResult ReadFocused(UIA3Automation automation, AutomationElement focused, AppIdentity target,
        int contextChars, bool allowReadOnly)
    {
        var controlType = Safe(() => focused.Properties.ControlType.ValueOrDefault, ControlType.Unknown);
        bool? ReadPassword() => Safe<bool?>(() => focused.Properties.IsPassword.Value, null);
        var isPassword = ReadPassword();
        var pid = Safe(() => focused.Properties.ProcessId.ValueOrDefault, 0);

        var anchor = Safe(() => UiaVoiceEditor.Anchor(automation, focused), nint.Zero);
        if (!HostedContent.IsHostedIn((uint)pid, target, anchor))
        {
            return new UiaReadResult(UiaStatus.FocusMismatch, IsPassword: isPassword, ControlType: controlType.ToString(),
                Detail: "Focused element belongs to another process");
        }

        if (isPassword != false)
            return new UiaReadResult(UiaStatus.PasswordField, IsPassword: isPassword, ControlType: controlType.ToString());

        // The focused element, or a close ancestor (e.g. a document hosting the caret), provides TextPattern.
        var element = focused;
        FlaUI.Core.Patterns.ITextPattern? textPattern = null;
        var walker = automation.TreeWalkerFactory.GetControlViewWalker();
        for (var hop = 0; hop <= MaxAncestorHops && element is not null; hop++)
        {
            textPattern = Safe(() => element.Patterns.Text.PatternOrDefault, null);
            if (textPattern is not null)
            {
                break;
            }

            element = Safe(() => walker.GetParent(element), null);
        }

        var readOnly = IsReadOnly(element ?? focused, controlType);
        var editable = readOnly is null ? (bool?)null : !readOnly.Value;
        if (textPattern is null)
        {
            return new UiaReadResult(UiaStatus.NoTextPattern, IsEditable: IsTextLike(controlType) ? editable ?? true : editable,
                IsPassword: false, ControlType: controlType.ToString());
        }

        if (readOnly == true && !allowReadOnly)
        {
            return new UiaReadResult(UiaStatus.ReadOnly, IsEditable: false, IsPassword: false, ControlType: controlType.ToString());
        }

        try
        {
            var ranges = textPattern.GetSelection();
            // Bound total allocation even for multi-range selections. Never silently truncate: one
            // extra character is retained so the shared length policy rejects an oversized selection.
            var selected = new System.Text.StringBuilder();
            foreach (var range in ranges)
            {
                var remaining = SelectionFilter.MaxLength + 1 - selected.Length;
                if (remaining <= 0) break;
                selected.Append(range.GetText(remaining));
            }
            var text = selected.ToString();
            var before = contextChars > 0 && ranges.Length > 0 ? TextBefore(ranges[0], contextChars) : null;
            if (string.IsNullOrEmpty(text))
            {
                return new UiaReadResult(UiaStatus.EmptySelection, IsEditable: editable ?? true, IsPassword: false,
                    ControlType: controlType.ToString(), TextBeforeSelection: before);
            }

            var rects = ranges
                .SelectMany(r => Safe(r.GetBoundingRectangles, []))
                .Select(r => new SelectionRect(r.X, r.Y, r.Width, r.Height));
            return new UiaReadResult(UiaStatus.Success, text, SelectionFilter.Union(rects), editable ?? true, false,
                controlType.ToString(), TextBeforeSelection: before);
        }
        catch (Exception ex)
        {
            return new UiaReadResult(UiaStatus.Error, IsPassword: false, IsEditable: editable, ControlType: controlType.ToString(),
                Detail: $"GetSelection: {ex.GetType().Name}");
        }
    }

    /// <summary>Up to <paramref name="chars"/> characters before the start of <paramref name="range"/> (caret context).</summary>
    private static string? TextBefore(FlaUI.Core.ITextRange range, int chars) => Safe(() =>
    {
        var context = range.Clone();
        context.MoveEndpointByRange(TextPatternRangeEndpoint.End, context, TextPatternRangeEndpoint.Start);
        context.MoveEndpointByUnit(TextPatternRangeEndpoint.Start, TextUnit.Character, -chars);
        return context.GetText(chars * 2 + 16);
    }, null);

    /// <summary>Use ValuePattern when available; otherwise treat Document as read-only and Edit as editable.</summary>
    private static bool? IsReadOnly(AutomationElement element, ControlType focusedType)
    {
        var value = Safe(() => element.Patterns.Value.PatternOrDefault, null);
        if (value is not null)
        {
            return Safe(() => value.IsReadOnly.Value, true);
        }

        // A Document without a writable ValuePattern is conservatively read-only.
        // TextPattern alone proves readability, not that native replacement is safe.
        return focusedType == ControlType.Document ? true : focusedType == ControlType.Edit ? false : null;
    }

    private static bool IsTextLike(ControlType type) => type is ControlType.Edit or ControlType.Document;

    // Kept separate from selection capture: this permits recording with Copy, never native insertion.
    internal static bool? VoiceReadOnly(ControlType type, bool? valueReadOnly, bool? rangeReadOnly, bool ownsRange)
    {
        if (valueReadOnly == true || rangeReadOnly == true) return true;
        if (!IsTextLike(type) || !ownsRange) return null;
        return rangeReadOnly == false || (type == ControlType.Edit && valueReadOnly == false) ? false : null;
    }

    internal static bool? RecheckPassword(bool? initial, Func<bool>? sameHeldEditor, Func<bool?> readPassword)
    {
        if (initial.HasValue || sameHeldEditor is null || !Safe(sameHeldEditor, false)) return initial;
        var second = readPassword();
        return second == false && !Safe(sameHeldEditor, false) ? null : second;
    }

    private static T Safe<T>(Func<T> func, T fallback)
    {
        try
        {
            return func();
        }
        catch
        {
            return fallback;
        }
    }

    public void Dispose()
    {
        lock (_gate)
        {
            _worker?.Dispose();
            _worker = null;
        }
    }

    /// <summary>MTA thread owning one UIA3Automation instance.</summary>
    private sealed class Worker : IDisposable
    {
        private readonly BlockingCollection<Action<UIA3Automation>> _queue = new();
        private readonly Thread _thread;

        public Worker()
        {
            _thread = new Thread(Loop) { IsBackground = true, Name = "uia-worker" };
            _thread.SetApartmentState(ApartmentState.MTA);
            _thread.Start();
        }

        public Task<UiaReadResult> Enqueue(Func<UIA3Automation, UiaReadResult> work)
        {
            var tcs = new TaskCompletionSource<UiaReadResult>(TaskCreationOptions.RunContinuationsAsynchronously);
            try
            {
                _queue.Add(automation =>
                {
                    try
                    {
                        tcs.TrySetResult(work(automation));
                    }
                    catch (Exception ex)
                    {
                        tcs.TrySetResult(new UiaReadResult(UiaStatus.Error, Detail: ex.GetType().Name));
                    }
                });
            }
            catch (InvalidOperationException)
            {
                tcs.TrySetResult(new UiaReadResult(UiaStatus.Error, Detail: "UIA worker stopped"));
            }

            return tcs.Task;
        }

        private void Loop()
        {
            using var automation = new UIA3Automation();
            automation.ConnectionTimeout = TimeSpan.FromSeconds(1);
            automation.TransactionTimeout = TimeSpan.FromSeconds(1);
            foreach (var work in _queue.GetConsumingEnumerable())
            {
                work(automation);
            }
        }

        public void Abandon() => _queue.CompleteAdding();

        public void Dispose()
        {
            _queue.CompleteAdding();
            _thread.Join(TimeSpan.FromMilliseconds(500));
        }
    }
}
