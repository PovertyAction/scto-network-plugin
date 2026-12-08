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

# The upstream validator reads zips with system `unzip`, which Windows lacks, so the
# zip is extracted with Python's zipfile and the folder validated (CI validates the zip itself).
# Build and validate the field plug-in zip (files at the zip root, no subdirectories)
build-plugin: validate
    uv run python -m zipfile -c {{ plugin_zip }} source/manifest.json source/template.html source/style.css source/script.js
    uv run python -c "import zipfile, tempfile, subprocess, sys; d = tempfile.mkdtemp(); zipfile.ZipFile('{{ plugin_zip }}').extractall(d); sys.exit(subprocess.call(['node', '{{ validator }}', d]))"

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
