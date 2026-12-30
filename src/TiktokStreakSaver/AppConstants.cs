namespace TiktokStreakSaver;

/// <summary>
/// Centralized package, repository, remote hotfix, and browser constants.
/// Keep PackageName in sync with ApplicationId in TiktokStreakSaver.csproj.
/// </summary>
[Microsoft.Maui.Controls.Internals.Preserve(AllMembers = true)]
public static class AppConstants
{
    public const string PackageName = "com.ibrahimachmadyamin.tiktokstreaksaver";

    public const string ActionStreakAlarm = PackageName + ".ACTION_STREAK_ALARM";

    public const string RepoOwner = "ibrahimachmadyamin";

    public const string RepoName = "tiktokstreaksaver";

    public const string GitHubRepoUrl = "https://github.com/" + RepoOwner + "/" + RepoName;

    public const string GitHubReleasesLatestUrl = GitHubRepoUrl + "/releases/latest";

    public const string GitHubIssuesUrl = GitHubRepoUrl + "/issues";

    public const string GitHubPrivacyUrl = GitHubRepoUrl + "/blob/main/PRIVACY.md";

    public const string GitHubReleasesApiLatestUrl = "https://api.github.com/repos/" + RepoOwner + "/" + RepoName + "/releases/latest";

    public const string GitHubReleasesApiTagUrlPrefix = "https://api.github.com/repos/" + RepoOwner + "/" + RepoName + "/releases/tags/";

    public const string RemoteAutomationBaseUrl = "https://raw.githubusercontent.com/" + RepoOwner + "/" + RepoName + "/main/remote/";

    public const string RemoteAutomationManifestUrl = RemoteAutomationBaseUrl + "automation_manifest.json";

    public const string RemoteAutomationScriptUrl = RemoteAutomationBaseUrl + "tiktok_automation.js";

    public const string CachedAutomationScriptFileName = "automation_script_cached.js";

    public const string CachedAutomationManifestFileName = "automation_manifest_cached.json";

    public const string PersistentRunLogsFileName = "last_run_logs.txt";

    public const string AuthRequiredKey = "auth_required";

    public const string MessageTextFileName = "message_text.txt";

    public const string RandomizeMessagesFlagFileName = "randomize_normal_messages.bool";

    public const string DesktopChromeUserAgent =
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36";

    public const int BundledAutomationScriptVersion = 3;

    public const string TerminalErrorLoginRequired = "[TERMINAL:LOGIN_REQUIRED]";

    public const string TerminalErrorCaptcha = "[TERMINAL:CAPTCHA]";
}
