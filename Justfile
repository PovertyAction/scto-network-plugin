# Set the shell to use
# set shell := ["nu", "-c"]
# Set shell for Windows

set windows-shell := ["powershell.exe", "-NoLogo", "-Command"]

# Set path to virtual environment's python

venv_dir := ".venv"
python := venv_dir + if os_family() == "windows" { "/Scripts/python.exe" } else { "/bin/python3" }

# Display system information
system-info:
    @echo "CPU architecture: {{ arch() }}"
    @echo "Operating system type: {{ os_family() }}"
    @echo "Operating system: {{ os() }}"

# Clean venv
clean:
    rm -rf .venv

# Setup environment
get-started: pre-install venv

# Update project software versions in requirements
update-reqs:
    uv lock
    pre-commit autoupdate

# create virtual environment
venv:
    uv sync
    uv tool install pre-commit
    uv run pre-commit install

activate-venv:
    uv shell

# launch jupyter lab
lab:
    uv run jupyter lab

# Preview the quarto project
preview-docs:
    quarto preview

# Build the quarto project
build-docs:
    quarto render

# Build and validate the field plug-in zip
build-plugin:
    node test/validate.mjs source/
    Compress-Archive -LiteralPath 'source\manifest.json', 'source\template.html', 'source\style.css', 'source\script.js' -DestinationPath 'network-cell-info.fieldplugin.zip' -Force
    node test/validate.mjs network-cell-info.fieldplugin.zip

# Lint python code
lint-py:
    uv run ruff check

# Format python code
fmt-python:
    uv run ruff format

# Format a single python file, "f"
fmt-py f:
    uv run ruff format {{ f }}

# Lint sql scripts
lint-sql:
    uv run sqlfluff fix --dialect duckdb

# Format all markdown and config files
fmt-markdown:
    uv run mdformat .

# Format a single markdown file, "f"
fmt-md f:
    uv run mdformat {{ f }}

# Check format of all markdown files
fmt-check-markdown:
    uv run mdformat --check .

fmt-all: lint-py fmt-python lint-sql fmt-markdown

# Run pre-commit hooks
pre-commit-run:
    pre-commit run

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
    winget install Casey.Just astral-sh.uv GitHub.cli Posit.Quarto OpenJS.NodeJS Microsoft.OpenJDK.17 Gradle.Gradle
    npm install -g markdownlint-cli
    iwr -useb get.scoop.sh | iex
    scoop install gradle

[linux]
pre-install:
    brew install just uv gh markdownlint-cli

[macos]
pre-install:
    brew install just uv gh markdownlint-cli
    brew install --cask quarto
