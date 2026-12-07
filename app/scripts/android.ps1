<#
.SYNOPSIS
  Build No Ads for Android, install it on the connected phone, and launch it.

.DESCRIPTION
  Used by the "No Ads" run configurations in Android Studio, or run it directly:
    powershell -NoProfile -ExecutionPolicy Bypass -File app\scripts\android.ps1 [-Variant release|debug] [-NoInstall] [-Clean]

  It finds the Android SDK and Android Studio's JDK, generates app\android when it's missing,
  points the build at a CMake new enough for long Windows paths, then runs Gradle with
  generous network timeouts and retries.
#>
param(
  [ValidateSet('release', 'debug')] [string]$Variant = 'release',
  [switch]$NoInstall,
  [switch]$Clean
)

$ErrorActionPreference = 'Stop'
$PackageName = 'com.yaasoniii.noads'
$MinCmake = [version]'3.31.0'
$AppDir = Split-Path -Parent $PSScriptRoot
$AndroidDir = Join-Path $AppDir 'android'

function Write-Step($text) { Write-Host "`n==> $text" -ForegroundColor Cyan }
function Stop-WithHelp($text) { Write-Host "`n$text" -ForegroundColor Red; exit 1 }

# --- Toolchain ------------------------------------------------------------------------------
Write-Step 'Checking the toolchain'

$sdk = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk')) |
  Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
if (-not $sdk) { Stop-WithHelp 'Android SDK not found. Install Android Studio, or set ANDROID_HOME.' }
$env:ANDROID_HOME = $sdk

$jdk = @('C:\Program Files\Android\Android Studio\jbr', $env:JAVA_HOME) |
  Where-Object { $_ -and (Test-Path (Join-Path $_ 'bin\java.exe')) } | Select-Object -First 1
if (-not $jdk) { Stop-WithHelp "Android Studio's JDK not found. Set JAVA_HOME to a JDK 17-21." }
$env:JAVA_HOME = $jdk

$adb = Join-Path $sdk 'platform-tools\adb.exe'
Write-Host "SDK:  $sdk"
Write-Host "JDK:  $jdk"

# React Native's C++ build writes object files at paths ~320 characters long.
$longPaths = (Get-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem' -Name LongPathsEnabled -ErrorAction SilentlyContinue).LongPathsEnabled
if ($longPaths -ne 1) {
  Stop-WithHelp @'
Windows long paths are off, and the React Native C++ build needs them.
Run this once in an *Administrator* PowerShell, then try again:

  New-ItemProperty -Path "HKLM:\SYSTEM\CurrentControlSet\Control\FileSystem" -Name LongPathsEnabled -Value 1 -PropertyType DWORD -Force
'@
}

# The SDK's default CMake (3.22) ships a ninja that can't use long paths; 3.31+ can.
$cmake = Get-ChildItem (Join-Path $sdk 'cmake') -Directory -ErrorAction SilentlyContinue |
  Where-Object { ($_.Name -as [version]) -and ([version]$_.Name -ge $MinCmake) } |
  Sort-Object { [version]$_.Name } -Descending | Select-Object -First 1
if (-not $cmake) {
  Stop-WithHelp @"
CMake $MinCmake or newer is needed. In Android Studio:
  Settings > Languages & Frameworks > Android SDK > SDK Tools
  tick "Show Package Details", expand CMake, tick 3.31.x (or newer), Apply.
"@
}
Write-Host "CMake: $($cmake.FullName)"

# --- Native project -------------------------------------------------------------------------
Push-Location $AppDir
try {
  if (-not (Test-Path (Join-Path $AppDir 'node_modules'))) {
    Write-Step 'Installing JavaScript dependencies'
    npm install
    if ($LASTEXITCODE) { Stop-WithHelp 'npm install failed.' }
  }
  if ($Clean -or -not (Test-Path $AndroidDir)) {
    Write-Step 'Generating the Android project (expo prebuild)'
    npx expo prebuild --platform android --clean --no-install
    if ($LASTEXITCODE) { Stop-WithHelp 'expo prebuild failed.' }
  }
} finally { Pop-Location }

# local.properties is machine-specific and generated, so (re)write it every run.
$props = @(
  "sdk.dir=$($sdk -replace '\\', '/')",
  "cmake.dir=$($cmake.FullName -replace '\\', '/')"
)
Set-Content -Path (Join-Path $AndroidDir 'local.properties') -Value $props -Encoding ascii

# --- Build ----------------------------------------------------------------------------------
$task = if ($Variant -eq 'release') { 'assembleRelease' } else { 'assembleDebug' }
Write-Step "Building ($task)"
$gradleArgs = @(
  $task, '--console=plain',
  # Flaky DNS/IPv6 made Maven downloads fail; prefer IPv4 and retry patiently.
  '-Djava.net.preferIPv4Stack=true',
  '-Dorg.gradle.internal.http.socketTimeout=180000',
  '-Dorg.gradle.internal.http.connectionTimeout=180000',
  '-Dorg.gradle.internal.repository.max.retries=8',
  '-Dorg.gradle.internal.repository.initial.backoff=2000'
)
Push-Location $AndroidDir
try {
  & (Join-Path $AndroidDir 'gradlew.bat') @gradleArgs
  if ($LASTEXITCODE) { Stop-WithHelp 'Gradle build failed (see the output above).' }
} finally { Pop-Location }

$apk = Join-Path $AndroidDir "app\build\outputs\apk\$Variant\app-$Variant.apk"
if (-not (Test-Path $apk)) { Stop-WithHelp "Build finished but no APK at $apk" }
$sizeMb = [math]::Round((Get-Item $apk).Length / 1MB, 1)
Write-Host "APK:  $apk ($sizeMb MB)" -ForegroundColor Green
if ($NoInstall) { exit 0 }

# --- Install + launch -----------------------------------------------------------------------
Write-Step 'Installing on the phone'
$devices = & $adb devices | Select-String -Pattern "`tdevice$"
if (-not $devices) { Stop-WithHelp 'No phone found. Plug it in with USB debugging on and accept the prompt on the phone.' }

& $adb install -r $apk
if ($LASTEXITCODE) {
  Stop-WithHelp @"
Install failed. If it says INSTALL_FAILED_UPDATE_INCOMPATIBLE, an older copy signed with another
key is installed: uninstall it with
  & '$adb' uninstall $PackageName
"@
}

if ($Variant -eq 'debug') {
  # Let the phone reach Metro on this PC over the USB cable.
  & $adb reverse tcp:8081 tcp:8081 | Out-Null
}

Write-Step 'Launching'
& $adb shell monkey -p $PackageName -c android.intent.category.LAUNCHER 1 | Out-Null
Write-Host 'No Ads is running on your phone.' -ForegroundColor Green
if ($Variant -eq 'debug') {
  Write-Host 'Debug builds load JavaScript from Metro: run "npx expo start" in app\ (or the "No Ads: Metro" configuration).'
}
