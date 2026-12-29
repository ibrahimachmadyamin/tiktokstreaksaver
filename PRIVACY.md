# Privacy Policy — Streak Saver

**Effective date:** December 30, 2026

Streak Saver is an open-source Android application maintained at
`https://github.com/ibrahimachmadyamin/tiktokstreaksaver`.

## Summary

The app does **not** collect, transmit, sell, or share personal data with any
developer-owned server. There are no analytics, no advertising, and no
third-party tracking SDKs. Everything you configure stays on your device.

## Network connections

The app communicates directly with:

1. **TikTok** (`tiktok.com` and subdomains) — to log in and send your
   configured streak messages via the Android WebView using your own session.
2. **GitHub** (`api.github.com`, `raw.githubusercontent.com`, `github.com`) —
   for in-app update checks and optional SHA-256-verified automation engine
   hotfixes from `ibrahimachmadyamin/tiktokstreaksaver`. Only a generic
   `User-Agent` header is sent.

## Local storage & backups

- All settings, friends lists, cookies, cached automation scripts, run history
  (capped at 50 runs), and diagnostic logs stay in private app storage.
- `android:allowBackup` is set to `false` so sensitive session preferences are
  not automatically uploaded to cloud backups.
- Use **Logout / Clear Session** in Profile or clear app storage in Android
  Settings to wipe all local data at any time.

## Contact

Report issues or privacy concerns at
<https://github.com/ibrahimachmadyamin/tiktokstreaksaver/issues>.
