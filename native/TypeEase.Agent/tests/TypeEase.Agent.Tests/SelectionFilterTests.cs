using TypeEase.Agent.Selection;

namespace TypeEase.Agent.Tests;

public class SelectionFilterTests
{
    [Fact]
    public void AcceptsNormalSelection()
    {
        var verdict = SelectionFilter.Evaluate("Hello world", isPassword: false, isReadOnly: false);
        Assert.True(verdict.Accepted);
        Assert.Equal("Hello world", verdict.Text);
    }

    [Fact]
    public void KeepsHindiAndLineBreaksVerbatim()
    {
        const string text = "नमस्ते दुनिया\r\nline two";
        Assert.Equal(text, SelectionFilter.Evaluate(text, false, false).Text);
    }

    [Theory]
    [InlineData(null, FailureCodes.NoSelection)]
    [InlineData("", FailureCodes.NoSelection)]
    [InlineData("   \r\n\t", FailureCodes.NoSelection)]
    [InlineData("\0\0", FailureCodes.NoSelection)]
    public void RejectsEmptySelections(string? text, string code)
    {
        var verdict = SelectionFilter.Evaluate(text, false, false);
        Assert.False(verdict.Accepted);
        Assert.Equal(code, verdict.FailureCode);
        Assert.Null(verdict.Text);
    }

    [Fact]
    public void PasswordFieldsNeverReturnText()
    {
        var verdict = SelectionFilter.Evaluate("hunter2", isPassword: true, isReadOnly: false);
        Assert.False(verdict.Accepted);
        Assert.Equal(FailureCodes.PasswordField, verdict.FailureCode);
        Assert.Null(verdict.Text);
    }

    [Fact]
    public void RejectsReadOnlyAndOversizedSelections()
    {
        Assert.Equal(FailureCodes.ReadOnly, SelectionFilter.Evaluate("x", false, true).FailureCode);
        Assert.Equal(FailureCodes.SelectionTooLong,
            SelectionFilter.Evaluate(new string('a', SecurityFilter.DefaultMaxLength + 1), false, false).FailureCode);
        Assert.True(SelectionFilter.Evaluate(new string('a', SecurityFilter.DefaultMaxLength), false, false).Accepted);
    }

    [Fact]
    public void StripsNulTerminators()
    {
        Assert.Equal("abc", SelectionFilter.Evaluate("abc\0", false, false).Text);
    }

    [Fact]
    public void UnionsRectanglesIgnoringEmptyOnes()
    {
        var union = SelectionFilter.Union([new(10, 10, 100, 20), new(0, 30, 50, 20), new(500, 500, 0, 0)]);
        Assert.Equal(new SelectionRect(0, 10, 110, 40), union);
        Assert.Null(SelectionFilter.Union([new(1, 1, 0, 5)]));
    }

    [Fact]
    public void EveryFailureCodeHasAMessage()
    {
        foreach (var field in typeof(FailureCodes).GetFields().Where(f => f.IsLiteral))
        {
            var code = (string)field.GetValue(null)!;
            Assert.False(string.IsNullOrWhiteSpace(FailureCodes.Describe(code)));
        }
    }
}
