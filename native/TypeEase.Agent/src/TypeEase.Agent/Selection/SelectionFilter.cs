namespace TypeEase.Agent.Selection;

/// <summary>Final validation applied to every captured selection, whatever the method. Pure and unit tested.</summary>
internal static class SelectionFilter
{
    /// <summary>Upper bound for reading text from UI Automation (the configured limit is lower).</summary>
    public const int MaxLength = 100_000;

    public sealed record Verdict(bool Accepted, string? Text, string? FailureCode);

    public static Verdict Evaluate(string? text, bool? isPassword, bool? isReadOnly,
        int minLength = 1, int maxLength = SecurityFilter.DefaultMaxLength)
    {
        if (isPassword == true)
        {
            return new Verdict(false, null, FailureCodes.PasswordField);
        }

        if (isReadOnly == true)
        {
            return new Verdict(false, null, FailureCodes.ReadOnly);
        }

        if (string.IsNullOrEmpty(text))
        {
            return new Verdict(false, null, FailureCodes.NoSelection);
        }

        // Drop the NUL terminators some providers append; keep everything else verbatim.
        var cleaned = text.Replace("\0", string.Empty, StringComparison.Ordinal);
        if (string.IsNullOrWhiteSpace(cleaned))
        {
            return new Verdict(false, null, FailureCodes.NoSelection);
        }

        if (cleaned.Trim().Length < minLength)
        {
            return new Verdict(false, null, FailureCodes.SelectionTooShort);
        }

        if (cleaned.Length > maxLength)
        {
            return new Verdict(false, null, FailureCodes.SelectionTooLong);
        }

        return new Verdict(true, cleaned, null);
    }

    /// <summary>Union of selection rectangles, ignoring empty ones.</summary>
    public static SelectionRect? Union(IEnumerable<SelectionRect> rects)
    {
        int? left = null, top = null, right = null, bottom = null;
        foreach (var r in rects)
        {
            if (r.Width <= 0 || r.Height <= 0)
            {
                continue;
            }

            left = Math.Min(left ?? r.X, r.X);
            top = Math.Min(top ?? r.Y, r.Y);
            right = Math.Max(right ?? r.X + r.Width, r.X + r.Width);
            bottom = Math.Max(bottom ?? r.Y + r.Height, r.Y + r.Height);
        }

        return left is null ? null : new SelectionRect(left.Value, top!.Value, right!.Value - left.Value, bottom!.Value - top.Value);
    }
}
