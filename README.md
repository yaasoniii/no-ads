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
- [Things worth knowing](#things-worth-knowing)
- [Development](#development)

## Install on your phone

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

The release build is signed with the debug key, which is fine for installing it yourself. For
the Play Store, set up a real signing key (or build with `eas build --platform android --profile
preview`).

The first launch takes a few seconds while the app unpacks Python. After that, paste a link
and tap **Download**, or share a video straight to No Ads from TikTok/Instagram.

## Settings

| Setting | Default | What it does |
| --- | --- | --- |
| Video quality | Best | Highest resolution to fetch (Best, 1080p, 720p, 480p), measured on the short side, so 720p is 720×1280 for a vertical video. If nothing that small is offered, you get the smallest size there is. On Best, resolution comes first and H.264 is preferred only at equal size, so some videos arrive as H.265 or VP9 (both play on any recent phone). |
| Update now | | Fetch the newest yt-dlp. **Try this first whenever downloads start failing.** |
| Update automatically | On | Check for a newer yt-dlp about once a day, a few seconds after launch. |
| Update channel | Stable | *Nightly* gets site fixes days sooner, with slightly more risk. |
| Cookies file | none | For Instagram posts that need a login; see below. |
| Download shared links automatically | On | Start as soon as a link is shared to the app. |

## Instagram posts that need a login

Public Reels usually work as-is. Some posts (private accounts you follow, age-restricted, or when
Instagram gets suspicious) need a logged-in session:

1. In a desktop browser where you're logged into Instagram, export your cookies in **Netscape
   format** (an extension such as "Get cookies.txt LOCALLY" does this).
2. Copy `cookies.txt` to your phone, then in the app: **Settings → Import cookies.txt**.

The file is copied into the app's private storage. **Treat it like a password**: it is your
login. Using a throwaway account is safer than your main one.

## Things worth knowing

- **App size.** The APK is large (Python + ffmpeg + yt-dlp for ARM phones, ~100 MB).
- **Where videos go.** A **No Ads** album in your gallery (the `Pictures/No Ads` folder on the
  phone).
- **Carousels and profiles.** A link to a carousel downloads its **first** item. A profile or
  playlist link downloads its first video. It never queues dozens of downloads.
- **Audio.** *Audio (MP3)* converts the sound track (best available source, 320 kbps MP3) and saves it to **Download/No Ads**, named
  after the video. It shows in My Files (Downloads and Audio files) and in music apps. On
  Android 9 and older it opens the share sheet instead.
- **Privacy.** Links go only from your phone to the site. There is no account, analytics, or
  tracking. Working files are deleted as soon as the video is saved.
- **Be a good citizen.** Download things you have the right to keep, such as your own posts,
  or content you have permission for. Respect creators and each platform's terms.

## Development

```
app/                        Expo (React Native + TypeScript) app, Expo Router
app/modules/noads-engine/   Native module: yt-dlp + ffmpeg on Android (Kotlin)
app/plugins/                Config plugins (ABI filters)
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
