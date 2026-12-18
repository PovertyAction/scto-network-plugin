set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

plugin_zip := "network-cell-info.fieldplugin.zip"
validator := ".claude/skills/surveycto-skill/assets/field-plugin-test-harness/validate.mjs"

# Setup environment
get-started: pre-install venv

# Install dev tools and git hooks
venv:
    uv sync
    uv run pre-commit install

# Update locked dev tool versions
update-reqs:
    uv lock --upgrade
    uv run pre-commit autoupdate

# Validate the plug-in source files and run project checks
validate:
    node {{ validator }} source/
    node test/check.mjs

# Build and validate the field plug-in zip (files at the zip root, no subdirectories)
build-plugin: validate
    uv run python -m zipfile -c {{ plugin_zip }} source/manifest.json source/template.html source/style.css source/script.js
    node {{ validator }} {{ plugin_zip }}

# Regenerate the README screenshots (first run: uv run --with playwright playwright install chromium)
screenshots:
    uv run --with playwright python extras/readme-images/screenshots.py

# Run pre-commit hooks on all files
pre-commit-run:
    uv run pre-commit run --all-files

# One-time setup: install Android SDK CLI tools and required SDK components
# Prerequisites: winget install Microsoft.OpenJDK.17   &&   winget install Gradle.Gradle
setup-android-sdk:
    powershell -ExecutionPolicy Bypass -File companion-app\setup-android-sdk.ps1

# Build the companion Android APK (requires setup-android-sdk to have been run once)
build-companion-apk:
    cd companion-app && gradle assembleDebug
    @echo "APK: companion-app\app\build\outputs\apk\debug\app-debug.apk"

[windows]
pre-install:
    winget install Casey.Just astral-sh.uv GitHub.cli OpenJS.NodeJS Microsoft.OpenJDK.17 Gradle.Gradle
    npm install -g markdownlint-cli

[linux]
pre-install:
    brew install just uv gh node markdownlint-cli

[macos]
pre-install:
    brew install just uv gh node markdownlint-cli
