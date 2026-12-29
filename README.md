<p align="center">
  <img src="docs/imgs/icon.png" alt="Streak Saver app icon" width="128" height="128"/>
</p>

<h1 align="center">🔥 Streak Saver (Enhanced Android Edition)</h1>

<p align="center"><strong>Otomatis kirim pesan TikTok sesuai jadwal — lebih stabil terhadap update TikTok &amp; siap build APK lewat GitHub Actions.</strong></p>

Aplikasi Android berbasis **.NET 9 MAUI** dengan tampilan dan fitur yang identik dengan *Streak Saver*, tetapi telah diperbaiki menyeluruh pada mesin otomasi DOM, keamanan, ketahanan background, serta dukungan **hotfix script otomatis dari GitHub (OTA)** sehingga perubahan layout TikTok dapat diperbaiki tanpa selalu install ulang APK.

---

## 🚀 Peningkatan Utama (Dibanding Versi Upstream)

1. **Perbaikan Total Bug Layout TikTok 2026 (`tiktok_automation.js` Engine v2)**
   - **Self-Handle Exclusion**: Otomatis mengenali dan mengabaikan link profil akun sendiri di navigasi kiri (`side-nav` / numeric UID) serta dari state rehydration agar tidak lagi terbaca sebagai chat teman (memperbaiki bug *`"7685000957340025877"` berulang di semua item*).
   - **Deduplikasi Baris Chat**: Menggabungkan node nested `[data-e2e*="conversation"]` sehingga `125` node mentah menjadi tepat `25` baris chat unik, plus fallback deteksi geometris jika TikTok mengganti semua nama class & `data-e2e`.
   - **4-Tier Active Chat Header Resolution**:
     1. Selector header eksplisit di panel kanan
     2. **Zona geometris atas panel kanan** (tetap jalan walau `ChatHeader` dihapus/di-obfuscate)
     3. **React Fiber props** (`uniqueId`, `groupName`, `isGroup`) pada row/header/composer
     4. Link profil panel kanan di luar sidebar & bubble pesan
   - **Pre-Click Fast-Path**: Mencari target dari metadata baris (link / React Fiber) *sebelum* mengklik satu per satu.
   - **Adaptive Readiness Polling**: Mengatasi `side-nav-skeleton` pada jaringan 4G dengan polling adaptif hingga 22 detik (bukan cek kaku 4s/10s).
   - **Multi-Editor & Verifikasi Kirim**: Mendukung Draft.js (`_onPaste`), Lexical/Slate/React (`beforeinput` + `execCommand` + `ClipboardEvent`), dan `<textarea>`, lalu **memverifikasi kotak pesan kosong setelah kirim** agar tidak ada sukses palsu.
   - **Terminal Blocker Fast-Abort**: Mendeteksi CAPTCHA atau sesi logout dan langsung menghentikan run tanpa menaikkan `FailureCount` atau me-nonaktifkan teman secara salah.
2. **OTA Automation Engine Hotfix (`remote/`)**
   - Aplikasi otomatis mengecek `remote/automation_manifest.json` di GitHub (tiap 6 jam, diverifikasi SHA-256) atau manual lewat tombol **Sync automation engine** di halaman **Profile**.
3. **Hardening Background & Service Android**
   - Menghapus bug minifikasi regex yang dapat merusak komentar inline JS.
   - Injeksi target & pesan lewat JSON serialization aman (`window.__STREAK_TARGET__`).
   - Per-friend **Watchdog Timer** (90s idle / 180s maks) agar WebView tidak menggantung 30 menit.
   - Penyimpanan log persisten (`last_run_logs.txt`) & pencatatan durasi run (`Stopwatch`) untuk halaman History.
   - `android:allowBackup="false"`, `android:usesCleartextTraffic="false"`, serta pemblokiran semua URL scheme custom (`snssdk://`, `intent://`, `tiktok://`).
4. **Fokus Android & Side-by-Side Package ID**
   - Package ID baru: `com.ibrahimachmadyamin.tiktokstreaksaver` (bisa di-install berdampingan dengan versi lama!).
   - Seluruh kode iOS / MacCatalyst / Tizen / Web telah dibersihkan agar build cepat & rapi.

---

## 📦 Migrasi Mudah dari Aplikasi Lama

Karena Package ID berbeda, kedua aplikasi bisa ter-install bersamaan di HP:
1. Di aplikasi lama → buka tab **Friends** → **Export** daftar teman ke file `.json`.
2. Install APK baru dari **GitHub Actions** atau **GitHub Releases**.
3. Login ulang ke TikTok di tab **Profile**.
4. Buka tab **Friends** → **Import** file `.json` tadi.
5. Aktifkan **Background Automation** dan berikan izin Exact Alarm, Battery Optimization Exemption, & Notifications.

---

## 🛠️ Cara Build APK via GitHub Actions

Repo ini sudah dilengkapi 2 workflow otomatis di `.github/workflows/`:

1. **`CI` (`ci.yml`)** — Otomatis jalan setiap `git push` ke `main`:
   - Menjalankan `node --check`, 6 skenario test DOM (`tests/automation_dom_test.mjs`), verifikasi SHA-256 manifest, dan `dotnet test` (xUnit).
   - Mem-build signed Release APK (`StreakSaver.apk`).
   - Download APK dari tab **Actions → pilih run terbaru → Artifacts → `StreakSaver-APK`**.
2. **`Android Release Build` (`android-release.yml`)** — Jalan saat push tag `v*` (misal `v1.0.0`) atau **Run workflow** manual di tab Actions:
   - Mem-publish `StreakSaver-v<VERSION>.apk` & `StreakSaver.apk` ke **GitHub Releases**.

### (Opsional, Sangat Disarankan) Permanent Signing Key

Workflow tetap bisa menghasilkan APK bertanda tangan tanpa konfigurasi Secret (memakai key sementara). Agar update versi berikutnya bisa langsung ditimpa **tanpa uninstall**, tambahkan 2 secret ini di **GitHub Repo → Settings → Secrets and variables → Actions**:
- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_SIGNING_PASSWORD`

Jalankan script berikut di PowerShell lokal untuk membuat keystore permanen (tersimpan di `.signing/` yang sudah di-gitignore):
```powershell
.\scripts\generate-keystore.ps1
```
Lalu salin isi `.signing/GITHUB_SECRETS.txt` ke GitHub Secrets.

---

## 🧪 Pengujian Lokal

```powershell
# Syntax check & simulasi DOM (6 skenario termasuk regresi bug 2026)
node --check src/TiktokStreakSaver/Resources/Raw/tiktok_automation.js
node tests/automation_dom_test.mjs
```

---

## 🙏 Credits & Lisensi

Dirilis di bawah lisensi **MIT** ([LICENSE](LICENSE)).

Terima kasih dan kredit penuh kepada proyek open-source yang menjadi dasar aplikasi ini:
- **[Jon2G/TiktokStreakSaver](https://github.com/Jon2G/TiktokStreakSaver)**
- **[eulfn/streak-tiktok](https://github.com/eulfn/streak-tiktok)** (arsitektur UI multi-halaman, `FloatingNavBar`, drawables, tema Inter)
- **[RusdiEneri/TiktokStreakSaver](https://github.com/RusdiEneri/TiktokStreakSaver)** (guard custom URL scheme & perbaikan density viewport WebView)
