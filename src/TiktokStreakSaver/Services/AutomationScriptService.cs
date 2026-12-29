using System.Text.Json;

namespace TiktokStreakSaver.Services;

public sealed class EffectiveAutomationScript
{
    public string Script { get; set; } = string.Empty;
    public string? ConfigJson { get; set; }
    public int Version { get; set; }
    public bool IsRemote { get; set; }
}

public sealed class AutomationSyncResult
{
    public bool Success { get; set; }
    public bool Updated { get; set; }
    public int ActiveVersion { get; set; }
    public string Message { get; set; } = string.Empty;
}

/// <summary>
/// Loads the bundled tiktok_automation.js or a SHA-256-verified remote hotfix from GitHub.
/// </summary>
[Microsoft.Maui.Controls.Internals.Preserve(AllMembers = true)]
public static class AutomationScriptService
{
    private static readonly TimeSpan AutoSyncInterval = TimeSpan.FromHours(6);
    private static string CachedScriptPath => Path.Combine(FileSystem.AppDataDirectory, AppConstants.CachedAutomationScriptFileName);
    private static string CachedManifestPath => Path.Combine(FileSystem.AppDataDirectory, AppConstants.CachedAutomationManifestFileName);

    public static string GetActiveEngineSummary()
    {
        var (manifest, script) = LoadCachedPair();
        if (AutomationScriptHelpers.ShouldUseRemoteManifest(manifest, script, AppConstants.BundledAutomationScriptVersion))
        {
            return $"Engine v{manifest!.ScriptVersion} · Remote Hotfix";
        }
        return $"Engine v{AppConstants.BundledAutomationScriptVersion} · Bundled";
    }

    public static async Task<EffectiveAutomationScript> GetEffectiveScriptAsync(bool allowNetworkSync)
    {
        var settings = new SettingsService();
        if (allowNetworkSync && settings.GetAutoUpdateAutomationScript())
        {
            var lastSync = settings.GetLastAutomationScriptSync();
            if (!lastSync.HasValue || (DateTime.UtcNow - lastSync.Value) >= AutoSyncInterval)
            {
                await TrySyncRemoteScriptAsync(timeoutSeconds: 5);
            }
        }

        var (manifest, cachedScript) = LoadCachedPair();
        if (AutomationScriptHelpers.ShouldUseRemoteManifest(manifest, cachedScript, AppConstants.BundledAutomationScriptVersion))
        {
            string? configJson = manifest!.ConfigJson.HasValue && manifest.ConfigJson.Value.ValueKind == JsonValueKind.Object
                ? manifest.ConfigJson.Value.GetRawText()
                : null;

            return new EffectiveAutomationScript
            {
                Script = cachedScript!,
                ConfigJson = configJson,
                Version = manifest.ScriptVersion,
                IsRemote = true
            };
        }

        using var stream = await FileSystem.OpenAppPackageFileAsync("tiktok_automation.js");
        using var reader = new StreamReader(stream);
        var bundled = (await reader.ReadToEndAsync()).Replace("\r\n", "\n");

        return new EffectiveAutomationScript
        {
            Script = bundled,
            ConfigJson = null,
            Version = AppConstants.BundledAutomationScriptVersion,
            IsRemote = false
        };
    }

    public static Task<AutomationSyncResult> SyncNowAsync() => TrySyncRemoteScriptAsync(timeoutSeconds: 10);

    public static string BuildExecutableScript(
        string baseScript,
        string? configJson,
        string target,
        string message,
        bool isGroup)
    {
        var payload = new AutomationTargetPayload
        {
            UserName = target ?? string.Empty,
            Message = message ?? string.Empty,
            IsGroup = isGroup
        };
        var targetJson = JsonSerializer.Serialize(payload, AppJsonContext.Default.AutomationTargetPayload);
        return AutomationScriptHelpers.BuildExecutableScript(
            baseScript,
            configJson,
            target,
            message,
            isGroup,
            serializedTargetJson: targetJson);
    }

    private static async Task<AutomationSyncResult> TrySyncRemoteScriptAsync(int timeoutSeconds)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(timeoutSeconds) };
            client.DefaultRequestHeaders.Add("User-Agent", "TiktokStreakSaver/2.0");

            var manifestJson = await client.GetStringAsync(AppConstants.RemoteAutomationManifestUrl);
            var manifest = JsonSerializer.Deserialize(manifestJson, AppJsonContext.Default.AutomationManifest);
            if (manifest == null || manifest.ScriptVersion <= 0 || string.IsNullOrWhiteSpace(manifest.Sha256))
            {
                return new AutomationSyncResult
                {
                    Success = false,
                    ActiveVersion = GetCurrentVersion(),
                    Message = "Remote manifest was invalid."
                };
            }

            var hasConfigOverride = manifest.ConfigJson.HasValue && manifest.ConfigJson.Value.ValueKind == JsonValueKind.Object;
            var (existingManifest, existingScript) = LoadCachedPair();
            var existingVersion = AutomationScriptHelpers.ShouldUseRemoteManifest(existingManifest, existingScript, AppConstants.BundledAutomationScriptVersion)
                ? existingManifest!.ScriptVersion
                : AppConstants.BundledAutomationScriptVersion;

            var settings = new SettingsService();
            settings.SetLastAutomationScriptSync(DateTime.UtcNow);

            if (manifest.ScriptVersion < AppConstants.BundledAutomationScriptVersion ||
                (manifest.ScriptVersion == AppConstants.BundledAutomationScriptVersion && !hasConfigOverride))
            {
                return new AutomationSyncResult
                {
                    Success = true,
                    Updated = false,
                    ActiveVersion = existingVersion,
                    Message = $"Already up to date (Engine v{existingVersion})."
                };
            }

            if (existingManifest != null &&
                existingManifest.ScriptVersion == manifest.ScriptVersion &&
                string.Equals(existingManifest.Sha256, manifest.Sha256, StringComparison.OrdinalIgnoreCase) &&
                AutomationScriptHelpers.VerifySha256(existingScript ?? string.Empty, manifest.Sha256))
            {
                return new AutomationSyncResult
                {
                    Success = true,
                    Updated = false,
                    ActiveVersion = manifest.ScriptVersion,
                    Message = $"Already up to date (Engine v{manifest.ScriptVersion} · Remote)."
                };
            }

            var scriptUrl = !string.IsNullOrWhiteSpace(manifest.ScriptUrl) &&
                            manifest.ScriptUrl.StartsWith("https://", StringComparison.OrdinalIgnoreCase)
                ? manifest.ScriptUrl
                : AppConstants.RemoteAutomationScriptUrl;

            var remoteScript = (await client.GetStringAsync(scriptUrl)).Replace("\r\n", "\n");
            if (!AutomationScriptHelpers.VerifySha256(remoteScript, manifest.Sha256))
            {
                return new AutomationSyncResult
                {
                    Success = false,
                    ActiveVersion = existingVersion,
                    Message = "Downloaded script failed SHA-256 verification and was discarded."
                };
            }

            Directory.CreateDirectory(FileSystem.AppDataDirectory);
            WriteFileAtomic(CachedScriptPath, remoteScript);
            WriteFileAtomic(CachedManifestPath, manifestJson);

            return new AutomationSyncResult
            {
                Success = true,
                Updated = true,
                ActiveVersion = manifest.ScriptVersion,
                Message = $"Updated to Engine v{manifest.ScriptVersion}!"
            };
        }
        catch (Exception ex)
        {
            return new AutomationSyncResult
            {
                Success = false,
                ActiveVersion = GetCurrentVersion(),
                Message = $"Could not reach GitHub hotfix server ({ex.Message}). Using current engine."
            };
        }
    }

    private static int GetCurrentVersion()
    {
        var (manifest, script) = LoadCachedPair();
        return AutomationScriptHelpers.ShouldUseRemoteManifest(manifest, script, AppConstants.BundledAutomationScriptVersion)
            ? manifest!.ScriptVersion
            : AppConstants.BundledAutomationScriptVersion;
    }

    private static (AutomationManifest? Manifest, string? Script) LoadCachedPair()
    {
        try
        {
            if (!File.Exists(CachedManifestPath) || !File.Exists(CachedScriptPath))
                return (null, null);

            var manifestJson = File.ReadAllText(CachedManifestPath);
            var manifest = JsonSerializer.Deserialize(manifestJson, AppJsonContext.Default.AutomationManifest);
            var script = File.ReadAllText(CachedScriptPath).Replace("\r\n", "\n");
            return (manifest, script);
        }
        catch
        {
            return (null, null);
        }
    }

    private static void WriteFileAtomic(string path, string content)
    {
        var temp = path + ".tmp";
        File.WriteAllText(temp, content);
        if (File.Exists(path))
            File.Delete(path);
        File.Move(temp, path);
    }
}
