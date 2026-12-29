using System.Text.Json;
using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Ipc;

/// <summary>Strict, allocation-light validation of incoming params (no reflection binding).</summary>
internal static class ParamsReader
{
    private static readonly HashSet<string> TopLevelKeys = ["hotkey", "selection", "autoDetect", "apps", "detection"];
    public const int MaxAppRules = 200;

    public static (HotkeyConfig Config, bool Probe) ReadCaptureHotkey(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        RejectUnknown(root, ["accelerator", "probe"], "params");
        return (new HotkeyConfig(true, RequireString(root, "accelerator", "params", 64)),
            RequireBool(root, "probe", "params"));
    }

    public static ConfigUpdateParams ReadConfigUpdate(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        RejectUnknown(root, TopLevelKeys, "params");

        HotkeyConfig? hotkey = null;
        if (root.TryGetProperty("hotkey", out var h))
        {
            var obj = RequireObject(h, "hotkey");
            RejectUnknown(obj, ["enabled", "accelerator"], "hotkey");
            hotkey = new HotkeyConfig(RequireBool(obj, "enabled", "hotkey"), RequireString(obj, "accelerator", "hotkey", 64));
        }

        SelectionConfig? selection = null;
        if (root.TryGetProperty("selection", out var s))
        {
            var obj = RequireObject(s, "selection");
            RejectUnknown(obj, ["strategy"], "selection");
            var strategy = RequireString(obj, "strategy", "selection", 32) switch
            {
                "auto" => CaptureStrategy.Auto,
                "uia-only" => CaptureStrategy.UiaOnly,
                "clipboard-only" => CaptureStrategy.ClipboardOnly,
                _ => throw JsonRpcException.InvalidParams("selection.strategy must be auto, uia-only or clipboard-only"),
            };
            selection = new SelectionConfig(strategy);
        }

        AutoDetectConfig? autoDetect = null;
        if (root.TryGetProperty("autoDetect", out var a))
        {
            var obj = RequireObject(a, "autoDetect");
            RejectUnknown(obj, ["enabled"], "autoDetect");
            autoDetect = new AutoDetectConfig(RequireBool(obj, "enabled", "autoDetect"));
        }

        AppsConfig? apps = null;
        if (root.TryGetProperty("apps", out var ap))
        {
            var obj = RequireObject(ap, "apps");
            RejectUnknown(obj, ["defaultMode", "rules"], "apps");
            var defaultMode = ParseMode(RequireString(obj, "defaultMode", "apps", 32), "apps.defaultMode");
            if (!obj.TryGetProperty("rules", out var rules) || rules.ValueKind != JsonValueKind.Array)
            {
                throw JsonRpcException.InvalidParams("apps.rules must be an array");
            }

            if (rules.GetArrayLength() > MaxAppRules)
            {
                throw JsonRpcException.InvalidParams("apps.rules has too many entries");
            }

            var map = new Dictionary<string, AppMode>(StringComparer.Ordinal);
            foreach (var rule in rules.EnumerateArray())
            {
                var r = RequireObject(rule, "apps.rules[]");
                RejectUnknown(r, ["process", "mode"], "apps.rules[]");
                var process = RequireString(r, "process", "apps.rules[]", 128);
                if (process.IndexOfAny(['\\', '/', ':']) >= 0 || !process.EndsWith(".exe", StringComparison.OrdinalIgnoreCase))
                {
                    throw JsonRpcException.InvalidParams("apps.rules[].process must be an executable name like notepad.exe");
                }

                map[process.ToLowerInvariant()] = ParseMode(RequireString(r, "mode", "apps.rules[]", 32), "apps.rules[].mode");
            }

            apps = new AppsConfig(defaultMode, map);
        }

        DetectionSettings? detection = null;
        if (root.TryGetProperty("detection", out var d))
        {
            var obj = RequireObject(d, "detection");
            RejectUnknown(obj, ["minLength", "maxLength", "settleDelayMs", "includePreview"], "detection");
            var min = RequireInt(obj, "minLength", "detection", 1, 100);
            var max = RequireInt(obj, "maxLength", "detection", min, SelectionFilter.MaxLength);
            var settle = RequireInt(obj, "settleDelayMs", "detection", 100, 1000);
            detection = new DetectionSettings(min, max, settle, RequireBool(obj, "includePreview", "detection"));
        }

        return new ConfigUpdateParams(hotkey, selection, autoDetect, apps, detection);
    }

    public static SelectionCaptureParams ReadSelectionCapture(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        RejectUnknown(root, ["trigger"], "params");
        var trigger = RequireString(root, "trigger", "params", 16);
        if (trigger is not ("button" or "debug"))
        {
            throw JsonRpcException.InvalidParams("trigger must be button or debug");
        }

        return new SelectionCaptureParams(trigger);
    }

    /// <summary>Text the user explicitly copied from the popup. Must be non-empty and bounded.</summary>
    public static ClipboardCopyParams ReadClipboardCopy(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        // Only the explicit review Copy operation can exceed the selection bound.
        var dictation = root.TryGetProperty("dictation", out var flag) && flag.ValueKind == JsonValueKind.True;
        RejectUnknown(root, dictation ? ["text", "dictation"] : ["text"], "params");
        if (!root.TryGetProperty("text", out var value) || value.ValueKind != JsonValueKind.String)
        {
            throw JsonRpcException.InvalidParams("params.text must be a string");
        }

        var text = value.GetString()!;
        if (string.IsNullOrWhiteSpace(text) || text.Contains('\0') || text.Length > (dictation ? 180_014 : SelectionFilter.MaxLength))
        {
            throw JsonRpcException.InvalidParams("Invalid clipboard text or length");
        }

        return new ClipboardCopyParams(text);
    }

    /// <summary>Stage 6: validate a text.replace request. Text fields are bounded and never logged.</summary>
    public static TextReplaceParams ReadTextReplace(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        RejectUnknown(root, ["targetWindow", "targetPid", "expected", "replacement", "method", "runtimeId", "sessionId", "allowTyping", "pasteDelayMs"], "params");

        var hwndValue = RequireWindow(root, "targetWindow");

        var expected = RequireString(root, "expected", "params", SelectionFilter.MaxLength);
        var replacement = RequireString(root, "replacement", "params", SelectionFilter.MaxLength);
        if (string.IsNullOrWhiteSpace(replacement))
        {
            throw JsonRpcException.InvalidParams("params.replacement must not be whitespace only");
        }

        var method = RequireString(root, "method", "params", 16) switch
        {
            "uia" => SelectionMethod.Uia,
            "clipboard" => SelectionMethod.Clipboard,
            _ => throw JsonRpcException.InvalidParams("params.method must be uia or clipboard"),
        };

        string? runtimeId = null;
        if (root.TryGetProperty("runtimeId", out var rid) && rid.ValueKind != JsonValueKind.Null)
        {
            if (rid.ValueKind != JsonValueKind.String || rid.GetString()!.Length > 256)
            {
                throw JsonRpcException.InvalidParams("params.runtimeId must be a string of at most 256 characters");
            }

            runtimeId = rid.GetString();
        }

        var sessionId = RequireInt(root, "sessionId", "params", 0, int.MaxValue);
        var allowTyping = RequireBool(root, "allowTyping", "params");
        var pasteDelay = root.TryGetProperty("pasteDelayMs", out _) ? RequireInt(root, "pasteDelayMs", "params", 50, 2000) : 300;

        return new TextReplaceParams(hwndValue, expected, replacement, method, runtimeId, sessionId, allowTyping, pasteDelay,
            root.TryGetProperty("targetPid", out _) ? (uint)RequireInt(root, "targetPid", "params", 1, int.MaxValue) : 0);
    }

    /// <summary>Keyboard use of the popup: both windows and the owner of the one that should get focus.</summary>
    public static WindowFocusParams ReadWindowFocus(JsonElement? parameters)
    {
        var root = RequireObject(parameters, "params");
        RejectUnknown(root, ["from", "to", "toPid"], "params");
        return new WindowFocusParams(RequireWindow(root, "from"), RequireWindow(root, "to"),
            (uint)RequireInt(root, "toPid", "params", 1, int.MaxValue));
    }

    private static nint RequireWindow(JsonElement root, string key)
    {
        var text = RequireString(root, key, "params", 32);
        if (!text.StartsWith("0x", StringComparison.Ordinal) ||
            !long.TryParse(text.AsSpan(2), System.Globalization.NumberStyles.HexNumber, null, out var value) ||
            value == 0)
        {
            throw JsonRpcException.InvalidParams($"params.{key} must be a non-zero hex window handle like 0x1A2B");
        }

        return (nint)value;
    }

    public static AppMode ParseMode(string value, string name) => value switch
    {
        "uia-auto" => AppMode.UiaAuto,
        "clipboard-auto" => AppMode.ClipboardAuto,
        "hotkey-only" => AppMode.HotkeyOnly,
        "disabled" => AppMode.Disabled,
        _ => throw JsonRpcException.InvalidParams($"{name} must be uia-auto, clipboard-auto, hotkey-only or disabled"),
    };

    private static int RequireInt(JsonElement obj, string key, string parent, int min, int max)
    {
        if (!obj.TryGetProperty(key, out var value) || value.ValueKind != JsonValueKind.Number || !value.TryGetInt32(out var n) ||
            n < min || n > max)
        {
            throw JsonRpcException.InvalidParams($"{parent}.{key} must be an integer between {min} and {max}");
        }

        return n;
    }

    private static JsonElement RequireObject(JsonElement? element, string name)
    {
        if (element is not { ValueKind: JsonValueKind.Object } value)
        {
            throw JsonRpcException.InvalidParams($"{name} must be an object");
        }

        return value;
    }

    private static void RejectUnknown(JsonElement obj, IReadOnlyCollection<string> allowed, string name)
    {
        foreach (var property in obj.EnumerateObject())
        {
            if (!allowed.Contains(property.Name))
            {
                throw JsonRpcException.InvalidParams($"Unknown property {name}.{property.Name}");
            }
        }
    }

    private static bool RequireBool(JsonElement obj, string key, string parent)
    {
        if (!obj.TryGetProperty(key, out var value) || value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
        {
            throw JsonRpcException.InvalidParams($"{parent}.{key} must be a boolean");
        }

        return value.GetBoolean();
    }

    private static string RequireString(JsonElement obj, string key, string parent, int maxLength)
    {
        if (!obj.TryGetProperty(key, out var value) || value.ValueKind != JsonValueKind.String)
        {
            throw JsonRpcException.InvalidParams($"{parent}.{key} must be a string");
        }

        var text = value.GetString()!;
        if (text.Length == 0 || text.Length > maxLength)
        {
            throw JsonRpcException.InvalidParams($"{parent}.{key} has an invalid length");
        }

        return text;
    }
}
