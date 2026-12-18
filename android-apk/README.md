# Nepefy Android APK

A thin native WebView shell around the Nepefy web app. It loads the live site, so
there is no duplicated UI code and every web deploy is picked up instantly.

## How the app stays in sync with the server

Two independent layers keep the installed app up to date:

1. **Web content (automatic).** `MainActivity` polls
   `GET {serverUrl}/api/public/app-version` every 30 s while the app is in the
   foreground (and immediately on `onResume`). The server answers with a
   fingerprint of the current web bundle (the `dist/index.html` hash, or the
   `APP_BUILD_VERSION` env var). When the value changes the shell unregisters the
   stale service worker, clears the WebView cache, and reloads the live site — so
   a deploy on the PC/server reaches the phone with no manual refresh and without
   shipping a new APK.
2. **Native shell (optional OTA).** When the shell's own version is older than
   `androidApkVersion` in `/api/public/settings`, the app offers to download and
   install the newer APK (`androidApkUrl`).

The APK defaults to whatever `-ServerUrl` was baked at build time, and the URL can
be changed in-app without rebuilding whenever the page fails to load (the app
then offers **Server URL**).

## Launch behavior

The installed app always opens on `{serverUrl}/login` — the public marketing
landing page is never rendered inside the shell. Pressing Android back on the
sign-in screen backgrounds the app instead of walking WebView history back to
the landing page. The shell is detected by its `NepefyAndroid/<version>` user
agent, and the web bundle forces the sign-in view for it even on wide screens.

## Current build

| Item | Value |
| --- | --- |
| Application ID | `com.nepefy.exchange` |
| Version | `2.9.11` (versionCode 301) |
| Min / target SDK | 23 / 34 |
| Baked server URL | `https://nepefy-exchange-0rsp.onrender.com` |
| Output | `android-apk/dist/Nepefy-Exchange.apk` |
| Served at | `/downloads/nepefy.apk` (when published into `public/downloads/`) |

The build script patches `versionCode`/`versionName` into a build-time copy of
`AndroidManifest.xml`; `aapt2`'s `--version-code`/`--version-name` flags alone
are ignored while the manifest declares them.

## Rebuild

```powershell
# Production domain (default)
powershell -NoProfile -ExecutionPolicy Bypass -File android-apk/build-apk.ps1

# LAN / local server
powershell -NoProfile -ExecutionPolicy Bypass -File android-apk/build-apk.ps1 -ServerUrl "http://192.168.0.105:3000" -VersionName "1.2.0" -VersionCode 3
```

The script needs a JDK 17+ and the Android SDK (`platforms;android-34`,
`build-tools;34.0.0`). It auto-detects both, then compiles resources with `aapt2`,
dexes with `d8`, aligns with `zipalign`, and signs with a local keystore in
`android-apk/keystore/` (created on first run).

**Keep `android-apk/keystore/nepefy-release.jks` and its passwords.** Android only
accepts updates signed with the same key, so losing it means users must uninstall
before installing a newer build.

The build also copies the APK to `public/downloads/nepefy.apk`, which is what the
Home page download button and `GET /downloads/nepefy.apk` serve.

## What the shell handles

- JavaScript, DOM storage, cookies (session stays logged in)
- File pickers (`<input type="file">`) for KYC, deposit proofs, P2P receipts
- `alert` / `confirm` / `prompt`, console messages
- External links open in the real browser; same-host links stay in the app
- Back button navigates history before offering exit / server URL
- Cleartext HTTP allowed for LAN testing (`usesCleartextTraffic`)

## Notes

- Debuggable WebView is enabled (`WebView.setWebContentsDebuggingEnabled`), which
  helps with `chrome://inspect`. Turn it off for a public release build.
- For a Play Store release, target SDK 35+, bundle as AAB, and disable cleartext
  traffic (HTTPS only).
