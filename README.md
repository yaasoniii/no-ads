# No Ads

Paste a link (or hit **Share → No Ads** in TikTok / Instagram), and the video lands in your
gallery. No ads, no feed, no autoplay, nothing between you and the clip.

It works with any site [yt-dlp](https://github.com/yt-dlp/yt-dlp) supports (1,000+), with
TikTok and Instagram as the main targets.

```
 phone (No Ads app, Android)
 ┌───────────────────────────────────────────────────────────┐
 │ paste / Share → yt-dlp + ffmpeg (inside the app) fetch    │
 │ the video from the site → saved to your gallery           │
 └───────────────────────────────────────────────────────────┘
```

**No server.** The app carries its own yt-dlp, Python and ffmpeg (through
[youtubedl-android](https://github.com/JunkFood02/youtubedl-android)) and downloads straight from
the site on your phone's own connection. yt-dlp updates itself inside the app, so when TikTok or
Instagram change something, a fix arrives without a new APK.

**Android only.** iOS doesn't allow an app to run yt-dlp this way.

## Contents

- [Install on your phone](#install-on-your-phone)
- [Settings](#settings)
- [Instagram posts that need a login](#instagram-posts-that-need-a-login)
- [WhatsApp statuses](#whatsapp-statuses)
- [Things worth knowing](#things-worth-knowing)
- [Build from source](#build-from-source)
- [Releasing an APK](#releasing-an-apk)
- [Development](#development)

## Install on your phone

1. On your Android phone, open the [latest release](https://github.com/yaasoniii/no-ads/releases/latest)
   and download **NoAds-x.y.z.apk** (about 117 MB).
2. Open the downloaded file. If Android asks, allow your browser or file manager to
   **install unknown apps**, then tap **Install**.
3. Open No Ads. The first launch takes a few seconds while it unpacks its downloader.

Then paste a link and tap **Download**, or share a video straight to No Ads from TikTok or
Instagram.

**Updating:** download the newer APK from Releases and install it over the old one. Your
history and settings stay. (yt-dlp, the part that talks to the sites, updates itself inside
the app, so you only need a new APK for new app features.)

Want to build it yourself instead? See [Build from source](#build-from-source).

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Video quality | Best | Highest resolution to fetch (Best, 1080p, 720p, 480p), measured on the short side, so 720p is 720×1280 for a vertical video. If nothing that small is offered, you get the smallest size there is. On Best, resolution comes first and H.264 is preferred only at equal size, so some videos arrive as H.265 or VP9 (both play on any recent phone). |
| Cookies file | none | For Instagram posts that need a login; see below. |
| Download shared links automatically | On | Start as soon as a link is shared to the app. |

yt-dlp needs no settings: it updates itself to the newest **nightly** build (which gets site
fixes days before a stable release) every time the app starts, and again when you come back to
it after 6 hours or more. If there's no connection it tries again next time. The running version
is shown at the bottom of Settings.

## Instagram posts that need a login

Public Reels usually work as-is. Some posts (private accounts you follow, age-restricted, or when
Instagram gets suspicious) need a logged-in session:

1. In a desktop browser where you're logged into Instagram, export your cookies in **Netscape
   format** (an extension such as "Get cookies.txt LOCALLY" does this).
2. Copy `cookies.txt` to your phone, then in the app: **Settings → Import cookies.txt**.

The file is copied into the app's private storage. **Treat it like a password**: it is your
login. Using a throwaway account is safer than your main one.

## WhatsApp statuses

The **Status** tab shows the photos and videos from WhatsApp statuses you've viewed, and saves
the ones you pick to the same **No Ads** album as your downloads.

1. View some statuses in WhatsApp. Only statuses you've opened are on your phone, and WhatsApp
   deletes them after 24 hours.
2. In No Ads, open **Status** → **Allow access**. Android opens WhatsApp's statuses folder:
   tap **Use this folder**, then **Allow**. This is needed once.
3. Pick **Photos** or **Videos**. Tap a status to see it full screen and swipe through the
   others, then **Save to gallery** (or the share button, top right, to send it to any app).
   Saved ones get a check mark.
4. To save several at once, hold a status to start selecting, tap the others (or **Select
   all**), then **Save** or **Share** them together.

WhatsApp Business works the same way (**Use WhatsApp Business**, or **Also show WhatsApp
Business** at the bottom of the grid). The tab refreshes when you open it, when you come back
from WhatsApp, and when you pull down.

## Things worth knowing

- **App size.** The APK is large (Python + ffmpeg + yt-dlp for ARM phones, ~117 MB).
- **Which phones.** Android 7 or newer, on ARM (practically every phone). Phones that run with
  16 KB memory pages (a developer option on some Pixels, and some newer devices) may fail to
  convert MP3s or merge videos: the ffmpeg build from youtubedl-android 0.18.1 links WebP
  libraries that aren't 16 KB-aligned. Upstream needs to fix this.
- **Where videos go.** A **No Ads** album in your gallery (the `Pictures/No Ads` folder on the
  phone).
- **Carousels and profiles.** A link to a carousel downloads its **first** item. A profile or
  playlist link downloads its first video. It never queues dozens of downloads.
- **Audio.** *Audio (MP3)* converts the sound track (best available source, 320 kbps MP3) and saves it to **Download/No Ads**, named
  after the video. It shows in My Files (Downloads and Audio files) and in music apps. On
  Android 9 and older it opens the share sheet instead.
- **Privacy.** Links go only from your phone to the site. There is no account, analytics, or
  tracking. Working files are deleted as soon as the video is saved. App data (including an
  imported cookies file) is never included in Android's cloud backup.
- **Be a good citizen.** Download things you have the right to keep, such as your own posts,
  or content you have permission for. Respect creators and each platform's terms.

## Build from source

You need [Node.js](https://nodejs.org) 20+, Android Studio (for the SDK and its JDK), and a phone
with USB debugging on.

**Windows, one-time setup.** React Native's C++ build uses paths longer than Windows allows by
default, so:

1. In an *Administrator* PowerShell:
   `New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem" -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force`
2. Android Studio → Settings → Languages & Frameworks → Android SDK → SDK Tools → tick
   *Show Package Details* → install **CMake 3.31** or newer.

**Easiest: one click.** Open the repo folder in Android Studio and pick **No Ads: release to
phone** in the Run menu (or run `npm run phone` in `app/`). It runs `app/scripts/android.ps1`,
which finds the SDK/JDK, generates `app/android` if needed, builds, installs on the connected
phone, and launches the app. Other configurations: *debug to phone* (+ *Metro*), *clean
rebuild*, and *checks* (typecheck, lint, tests).

**By hand:**

```bash
cd app
npm install
npx expo prebuild --platform android      # generates app/android from app.json
cd android
./gradlew assembleRelease                 # APK: app/build/outputs/apk/release/app-release.apk
adb install -r app/build/outputs/apk/release/app-release.apk
```

Set `ANDROID_HOME` to your SDK (e.g. `%LOCALAPPDATA%\Android\Sdk`) and `JAVA_HOME` to Android
Studio's JDK (`C:\Program Files\Android\Android Studio\jbr`) first. `npx expo run:android
--variant release` does all of the above in one step.

## Releasing an APK

Release builds are signed with a private key, so people who install the APK can later install
updates over it. Android refuses an update signed with a different key: the only way back is
uninstalling, which wipes the app's history and settings.

**One-time setup** (already done on the main build PC):

1. Create the key, outside the repo:
   ```powershell
   mkdir $HOME\keys -Force
   & "C:\Program Files\Android\Android Studio\jbr\bin\keytool.exe" -genkeypair -keystore $HOME\keys\noads-release.jks -alias noads -keyalg RSA -keysize 4096 -validity 36500 -dname "CN=No Ads"
   ```
2. Tell Gradle where it is, in your user-level `%USERPROFILE%\.gradle\gradle.properties` (never
   in this repo):
   ```properties
   NOADS_RELEASE_STORE_FILE=C:/Users/you/keys/noads-release.jks
   NOADS_RELEASE_KEY_ALIAS=noads
   NOADS_RELEASE_STORE_PASSWORD=...
   NOADS_RELEASE_KEY_PASSWORD=...
   ```
3. **Back up the `.jks` file and its password somewhere other than this PC.** If either is lost,
   no update can ever be installed over existing copies.

`app/plugins/withReleaseSigning.js` wires this into the generated Gradle project. Without those
properties, the release build still works but is signed with the debug key, and Gradle warns
about it.

**Each release:**

1. In `app/app.json`, raise `android.versionCode` by one (it must always go up) and set
   `version` (e.g. `1.0.1` for fixes, `1.1.0` for new features), which is what users see.
2. Build: **No Ads: release to phone** (or `npm run phone`), or `app/scripts/android.ps1
   -NoInstall` to build without installing.
3. Copy `app/android/app/build/outputs/apk/release/app-release.apk` out and rename it (e.g.
   `NoAds-1.0.1.apk`); the next build overwrites it.
4. Optional check that it carries the release key:
   `apksigner verify --print-certs app-release.apk` (in the SDK's `build-tools`) should show
   `CN=No Ads`.
5. Commit, tag and publish it on GitHub, with the APK attached:
   ```bash
   git tag -a v1.0.1 -m "No Ads 1.0.1" && git push origin v1.0.1
   gh release create v1.0.1 NoAds-1.0.1.apk --title "No Ads 1.0.1" --notes-file notes.md --verify-tag
   ```
   The [latest release](https://github.com/yaasoniii/no-ads/releases/latest) link in
   [Install on your phone](#install-on-your-phone) always points to the newest one.

## Development

```
app/                        Expo (React Native + TypeScript) app, Expo Router
app/modules/noads-engine/   Native module: yt-dlp + ffmpeg on Android (Kotlin)
app/plugins/                Config plugins (ABI filters, release signing)
```

```bash
cd app
npm install
npm run typecheck
npm run lint
npm test
```

`app/android` is generated by `npx expo prebuild` and not committed: change native settings in
`app.json` or a config plugin, never by hand. The native module runs yt-dlp with `--print` lines
for the title/thumbnail and final file path, and a `--progress-template` for byte counts; see
`NoAdsEngineModule.kt`.
