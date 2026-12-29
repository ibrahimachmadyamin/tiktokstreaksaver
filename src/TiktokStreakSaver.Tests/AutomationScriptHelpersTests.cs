using System.Text.Json;
using TiktokStreakSaver.Services;
using Xunit;

namespace TiktokStreakSaver.Tests;

public class AutomationScriptHelpersTests
{
    [Fact]
    public void VerifySha256_NormalizesCrlfToLf()
    {
        var lf = "line1\nline2\n";
        var crlf = "line1\r\nline2\r\n";
        var expected = AutomationScriptHelpers.ComputeSha256Hex(lf);

        Assert.True(AutomationScriptHelpers.VerifySha256(crlf, expected));
        Assert.False(AutomationScriptHelpers.VerifySha256("tampered\nscript\n", expected));
    }

    [Fact]
    public void ShouldUseRemoteManifest_HonorsVersionAndHash()
    {
        var script = "console.log('v3');\n";
        var hash = AutomationScriptHelpers.ComputeSha256Hex(script);

        var newer = new AutomationManifest { ScriptVersion = 3, Sha256 = hash };
        Assert.True(AutomationScriptHelpers.ShouldUseRemoteManifest(newer, script, bundledVersion: 2));

        var badHash = new AutomationManifest { ScriptVersion = 3, Sha256 = "0000" };
        Assert.False(AutomationScriptHelpers.ShouldUseRemoteManifest(badHash, script, bundledVersion: 2));

        var older = new AutomationManifest { ScriptVersion = 1, Sha256 = hash };
        Assert.False(AutomationScriptHelpers.ShouldUseRemoteManifest(older, script, bundledVersion: 2));

        using var doc = JsonDocument.Parse("{\"readyTimeoutMs\": 30000}");
        var sameVersionWithConfig = new AutomationManifest
        {
            ScriptVersion = 2,
            Sha256 = hash,
            ConfigJson = doc.RootElement.Clone()
        };
        Assert.True(AutomationScriptHelpers.ShouldUseRemoteManifest(sameVersionWithConfig, script, bundledVersion: 2));
    }

    [Fact]
    public void BuildExecutableScript_PreservesNewlinesAndSafelyEncodesSpecialChars()
    {
        var baseScript = "// header comment\nvar x = 1; // inline comment\nvar y = x + 1;\n";
        var message = "Hey \"friend\"!\nKeep streak 🔥 'alive'\r\n[UserName] \\ test";
        var built = AutomationScriptHelpers.BuildExecutableScript(
            baseScript,
            configJson: "{\"readyTimeoutMs\":25000}",
            target: "coldcoldicebear",
            message: message,
            isGroup: false);

        Assert.Contains("window.__STREAK_TARGET__ = ", built);
        Assert.Contains("window.__STREAK_CONFIG__ = {\"readyTimeoutMs\":25000};", built);
        Assert.Contains("// inline comment\nvar y = x + 1;", built);

        var firstLine = built.Split('\n')[0];
        var json = firstLine["window.__STREAK_TARGET__ = ".Length..].TrimEnd(';');
        var decoded = JsonSerializer.Deserialize<AutomationTargetPayload>(json);
        Assert.NotNull(decoded);
        Assert.Equal("coldcoldicebear", decoded!.UserName);
        Assert.Equal(message, decoded.Message);
        Assert.False(decoded.IsGroup);
    }

    [Theory]
    [InlineData("[TERMINAL:LOGIN_REQUIRED] session expired", TerminalAutomationErrorKind.LoginRequired)]
    [InlineData("[TERMINAL:CAPTCHA] verify human", TerminalAutomationErrorKind.Captcha)]
    [InlineData("User not found in chat list", TerminalAutomationErrorKind.None)]
    [InlineData("", TerminalAutomationErrorKind.None)]
    public void ClassifyTerminalError_WorksAsExpected(string input, TerminalAutomationErrorKind expected)
    {
        Assert.Equal(expected, AutomationScriptHelpers.ClassifyTerminalError(input));
    }
}
