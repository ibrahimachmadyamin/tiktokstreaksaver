using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace TiktokStreakSaver.Services;

/// <summary>
/// Metadata manifest for OTA updates of tiktok_automation.js hosted on GitHub.
/// </summary>
public sealed class AutomationManifest
{
    [JsonPropertyName("scriptVersion")]
    public int ScriptVersion { get; set; }

    [JsonPropertyName("sha256")]
    public string Sha256 { get; set; } = string.Empty;

    [JsonPropertyName("scriptUrl")]
    public string? ScriptUrl { get; set; }

    [JsonPropertyName("configJson")]
    public JsonElement? ConfigJson { get; set; }

    [JsonPropertyName("notes")]
    public string? Notes { get; set; }
}

/// <summary>
/// Safe JSON payload injected as window.__STREAK_TARGET__ before executing tiktok_automation.js.
/// </summary>
public sealed class AutomationTargetPayload
{
    [JsonPropertyName("userName")]
    public string UserName { get; set; } = string.Empty;

    [JsonPropertyName("message")]
    public string Message { get; set; } = string.Empty;

    [JsonPropertyName("isGroup")]
    public bool IsGroup { get; set; }
}

public enum TerminalAutomationErrorKind
{
    None = 0,
    LoginRequired = 1,
    Captcha = 2
}

/// <summary>
/// Pure, platform-independent helpers for automation script integrity verification,
/// safe JavaScript payload generation, and terminal error classification.
/// </summary>
public static class AutomationScriptHelpers
{
    public const string TerminalLoginMarker = "[TERMINAL:LOGIN_REQUIRED]";
    public const string TerminalCaptchaMarker = "[TERMINAL:CAPTCHA]";

    public static string ComputeSha256Hex(string content)
    {
        var normalized = (content ?? string.Empty).Replace("\r\n", "\n");
        var bytes = Encoding.UTF8.GetBytes(normalized);
        var hash = SHA256.HashData(bytes);
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    public static bool VerifySha256(string content, string? expectedHex)
    {
        if (string.IsNullOrWhiteSpace(content) || string.IsNullOrWhiteSpace(expectedHex))
            return false;

        var actual = ComputeSha256Hex(content);
        return string.Equals(actual, expectedHex.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    public static bool ShouldUseRemoteManifest(
        AutomationManifest? manifest,
        string? cachedScript,
        int bundledVersion)
    {
        if (manifest == null || string.IsNullOrWhiteSpace(cachedScript))
            return false;

        if (!VerifySha256(cachedScript, manifest.Sha256))
            return false;

        if (manifest.ScriptVersion > bundledVersion)
            return true;

        // Allow same-version remote config override (selector tweaks without full script bump).
        if (manifest.ScriptVersion == bundledVersion &&
            manifest.ConfigJson.HasValue &&
            manifest.ConfigJson.Value.ValueKind == JsonValueKind.Object)
        {
            return true;
        }

        return false;
    }

    /// <summary>
    /// Prepends window.__STREAK_TARGET__ (and optional window.__STREAK_CONFIG__) as valid JSON
    /// while preserving all newlines in baseScript so single-line // comments never corrupt code.
    /// </summary>
    public static string BuildExecutableScript(
        string baseScript,
        string? configJson,
        string target,
        string message,
        bool isGroup,
        string? serializedTargetJson = null)
    {
        var targetJson = serializedTargetJson;
        if (string.IsNullOrWhiteSpace(targetJson))
        {
            var payload = new AutomationTargetPayload
            {
                UserName = target ?? string.Empty,
                Message = message ?? string.Empty,
                IsGroup = isGroup
            };
            targetJson = JsonSerializer.Serialize(payload);
        }

        var sb = new StringBuilder();
        sb.Append("window.__STREAK_TARGET__ = ");
        sb.Append(EscapeJsLineSeparators(targetJson));
        sb.Append(";\n");

        if (!string.IsNullOrWhiteSpace(configJson))
        {
            sb.Append("window.__STREAK_CONFIG__ = ");
            sb.Append(EscapeJsLineSeparators(configJson));
            sb.Append(";\n");
        }
        else
        {
            sb.Append("window.__STREAK_CONFIG__ = null;\n");
        }

        // Preserve newlines intact — NEVER collapse whitespace with Regex!
        var normalizedScript = (baseScript ?? string.Empty).Replace("\r\n", "\n");
        sb.Append(normalizedScript);
        return sb.ToString();
    }

    /// <summary>
    /// Escapes U+2028 / U+2029 inside serialized JSON for strict compatibility with older JS parsers.
    /// </summary>
    private static string EscapeJsLineSeparators(string json) =>
        json.Replace("\u2028", "\\u2028").Replace("\u2029", "\\u2029");

    public static TerminalAutomationErrorKind ClassifyTerminalError(string? errorMessage)
    {
        if (string.IsNullOrWhiteSpace(errorMessage))
            return TerminalAutomationErrorKind.None;

        if (errorMessage.Contains(TerminalLoginMarker, StringComparison.OrdinalIgnoreCase))
            return TerminalAutomationErrorKind.LoginRequired;

        if (errorMessage.Contains(TerminalCaptchaMarker, StringComparison.OrdinalIgnoreCase))
            return TerminalAutomationErrorKind.Captcha;

        return TerminalAutomationErrorKind.None;
    }

    public static string CleanTerminalErrorMessage(string? errorMessage, TerminalAutomationErrorKind kind)
    {
        return kind switch
        {
            TerminalAutomationErrorKind.LoginRequired =>
                "TikTok session expired. Please login again in Profile.",
            TerminalAutomationErrorKind.Captcha =>
                "TikTok verification (CAPTCHA) detected. Open TikTok/Login to complete it, then retry.",
            _ => string.IsNullOrWhiteSpace(errorMessage) ? "Unknown automation error" : errorMessage.Trim()
        };
    }
}
