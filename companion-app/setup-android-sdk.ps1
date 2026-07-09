<#
.SYNOPSIS
    One-time setup: installs Android SDK command-line tools and required SDK components.

.DESCRIPTION
    Run this script once after installing the prerequisites:
        winget install Microsoft.OpenJDK.17
        winget install Gradle.Gradle
    Restart your terminal first so JDK/Gradle are on PATH, then run:
        powershell -ExecutionPolicy Bypass -File companion-app\setup-android-sdk.ps1
    or via just:
        just setup-android-sdk
#>

$ErrorActionPreference = 'Stop'

# ── Prerequisites check ──────────────────────────────────────────────────────

if (-not (Get-Command java -ErrorAction SilentlyContinue)) {
    Write-Error "java not found. Run:  winget install Microsoft.OpenJDK.17  then restart terminal."
    exit 1
}
if (-not (Get-Command gradle -ErrorAction SilentlyContinue)) {
    Write-Error "gradle not found. Run:  winget install Gradle.Gradle  then restart terminal."
    exit 1
}

Write-Host "Java:   $(java -version 2>&1 | Select-Object -First 1)"
Write-Host "Gradle: $(gradle --version | Select-Object -First 1)"

# ── Paths ────────────────────────────────────────────────────────────────────

$androidHome     = "$env:LOCALAPPDATA\Android\Sdk"
$cmdlineToolsDir = "$androidHome\cmdline-tools\latest"
$sdkManager      = "$cmdlineToolsDir\bin\sdkmanager.bat"

# ── 1. Download Android command-line tools ───────────────────────────────────
# Version list: https://developer.android.com/studio#command-line-tools-only
# Update $cliToolsVersion when Google publishes a newer build.

if (-not (Test-Path $sdkManager)) {
    $cliToolsVersion = "11076708"
    $cliToolsUrl     = "https://dl.google.com/android/repository/commandlinetools-win-${cliToolsVersion}_latest.zip"
    $zipPath         = "$env:TEMP\android-cmdline-tools.zip"
    $extractDir      = "$env:TEMP\android-cmdline-tools-extract"

    Write-Host "Downloading Android command-line tools ($cliToolsVersion)..."
    Invoke-WebRequest -Uri $cliToolsUrl -OutFile $zipPath -UseBasicParsing

    if (Test-Path $extractDir) { Remove-Item $extractDir -Recurse -Force }
    Expand-Archive -Path $zipPath -DestinationPath $extractDir -Force

    # The zip contains a single 'cmdline-tools/' folder; move it to <sdk>/cmdline-tools/latest/
    New-Item -ItemType Directory -Force -Path $cmdlineToolsDir | Out-Null
    Copy-Item "$extractDir\cmdline-tools\*" -Destination $cmdlineToolsDir -Recurse -Force

    Remove-Item $zipPath       -Force -ErrorAction SilentlyContinue
    Remove-Item $extractDir    -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "Command-line tools installed at $cmdlineToolsDir"
} else {
    Write-Host "Command-line tools already present — skipping download."
}

# ── 2. Set ANDROID_HOME as a persistent user env var ────────────────────────

[Environment]::SetEnvironmentVariable("ANDROID_HOME", $androidHome, "User")
$env:ANDROID_HOME = $androidHome
Write-Host "ANDROID_HOME = $androidHome"

# ── 3. Accept SDK licenses ───────────────────────────────────────────────────

Write-Host "Accepting SDK licenses..."
# Pipe 'y' enough times to accept all license prompts non-interactively
("y`n" * 20) | & $sdkManager --licenses --sdk_root=$androidHome 2>&1 | Out-Null
Write-Host "Licenses accepted."

# ── 4. Install required SDK components ──────────────────────────────────────

Write-Host "Installing platforms;android-34 and build-tools;34.0.0..."
& $sdkManager --sdk_root=$androidHome "platforms;android-34" "build-tools;34.0.0"
Write-Host "SDK components installed."

# ── 5. Generate Gradle wrapper inside companion-app/ ────────────────────────
# The repo omits gradle-wrapper.jar (binary); generate it once with system Gradle.

Push-Location $PSScriptRoot
try {
    if (-not (Test-Path "gradle\wrapper\gradle-wrapper.jar")) {
        Write-Host "Generating Gradle wrapper (gradle-wrapper.jar)..."
        gradle wrapper --gradle-version 8.2
        Write-Host "Gradle wrapper generated."
    } else {
        Write-Host "Gradle wrapper already present."
    }
} finally {
    Pop-Location
}

Write-Host ""
Write-Host "Setup complete. Build the APK with:  just build-companion-apk"
