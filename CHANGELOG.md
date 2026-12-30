# Changelog

All notable changes to this enhanced Android edition of Streak Saver are documented here.

## [1.0.1] - 2026-12-30

### Fixed

- **False-positive message send & premature WebView teardown (Engine v3)**:
  - Added non-invasive `fetch` / `XMLHttpRequest` / `WebSocket` outbound delivery tracker in `tiktok_automation.js`.
  - Added outgoing chat bubble verification and send error badge detection (`Failed`, `Resend`, `Try again`).
  - Added mandatory `2.2s` post-send settle period waiting for in-flight IM requests before reporting success.
  - Tightened send button resolution to require proximity to the composer bar in the right pane, plus native `.click()` fallback if the composer remains populated.
  - Scaled geometric thresholds dynamically by `window.innerWidth / 1920` to handle high-DPI WebView viewports (e.g., `5400x3037`).
  - Increased final-friend teardown buffer in `StreakService` from `1s` to `3.5s` and flushed `CookieManager` before destroying `WebView`.
- Added a one-tap **"Send Again"** confirmation on Dashboard when all enabled friends are already marked sent today (passes `ignoreCooldown: true` to `StreakScheduler.RunNow`).

## [1.0.0] - 2026-12-30

### Added

- **Automation Engine v2 (`tiktok_automation.js`)**:
  - Self-handle exclusion from left navigation rail (`side-nav`, numeric UIDs) and TikTok rehydration state (`__UNIVERSAL_DATA_FOR_REHYDRATION__`, `SIGI_STATE`).
  - Strict deduplication of nested `[data-e2e*="conversation"]` DOM nodes plus pure geometric row fallback.
  - 4-tier active chat header resolution (explicit header → geometric right-pane top strip → React Fiber → filtered right-pane profile links).
  - Pre-click metadata fast-path via React Fiber / inline profile links.
  - Adaptive inbox readiness polling (up to 22s) handling `side-nav-skeleton` delays on mobile data.
  - Multi-strategy composer input (Draft.js `_onPaste`, Lexical/Slate `beforeinput` + `execCommand`, direct `ClipboardEvent`, native textarea setter) with post-send confirmation checking composer clear state.
  - Terminal blocker detection (`[TERMINAL:CAPTCHA]` and `[TERMINAL:LOGIN_REQUIRED]`) with immediate abort and zero friend failure penalty.
- **OTA Automation Engine Hotfix (`AutomationScriptService`)**:
  - SHA-256-verified remote script & config sync from `remote/automation_manifest.json` on GitHub (auto-sync every 6 hours + manual **Sync automation engine** button in Profile).
- **Android Hardening**:
  - Distinct side-by-side Package ID (`com.ibrahimachmadyamin.tiktokstreaksaver`).
  - Per-friend JS Watchdog Timer (90s idle / 180s max) to prevent stalled WebView runs.
  - Run duration tracking (`Stopwatch`) and persistent run logs (`last_run_logs.txt`).
  - Safe JSON payload injection (`window.__STREAK_TARGET__`) preserving all JS newlines (fixing the upstream regex whitespace-collapse comment bug).
  - `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, and broader custom URL scheme blocking (`snssdk://`, `intent://`, `tiktok://`, `//aweme`).
- **Tests & CI/CD**:
  - Zero-dependency Node.js DOM test harness (`tests/automation_dom_test.mjs`) covering 6 regression and edge-case scenarios.
  - Expanded xUnit tests (`AutomationScriptHelpersTests.cs`).
  - Android-only GitHub Actions workflows (`ci.yml` and `android-release.yml`) with automatic SHA-256 manifest verification and smart keystore signing fallback.

### Removed

- Experimental iOS, MacCatalyst, Tizen, and Vue marketing web targets to focus cleanly on Android stability.
