# py-format-lint Subagent

## Purpose

Automatically formats and lints Python code after edits, keeping the codebase consistently clean without requiring manual runs.

## Usage

### Automatic invocation

Invoked automatically by Claude Code after any Python file is written or modified.

### Manual invocation

```text
/py-format-lint
```

Or describe the task: "format and lint the Python files I just edited."

## What it does

1. Runs `just fmt-python` (`uv run ruff format`) — formats all Python files
2. Runs `just lint-py` (`uv run ruff check`) — auto-fixes linting issues
3. Reports remaining issues by severity (F > E > D > W > SIM)
4. Provides fix guidance for non-auto-fixable issues

## Project ruff configuration

| Setting | Value |
| --- | --- |
| Line length | 88 |
| Target Python | 3.12 |
| Rules | F, E, W, I, D, UP, SIM |
| Auto-fix | enabled |

Disabled rules: W191, E111, E114, E117, D206, D300, E501, D105, D100, D104, SIM110, TRY003, D205, D203, D213

**Active docstring rules (must be fixed):** D101, D102, D103, D400, D401, D415

## Most common remaining issues

| Code | Rule | Quick fix |
| --- | --- | --- |
| D400/D415 | Docstring ends without period | Add `.` to the first line |
| D401 | Non-imperative mood | Change "Returns X" → "Return X" |
| D101 | Missing class docstring | Add `"""One-line description."""` after `class` |
| D103 | Missing function docstring | Add `"""One-line description."""` after `def` |
| F841 | Unused variable | Replace with `_` or remove |

## Files affected

- `src/` — all application source modules
- `tests/` — all test files
- `scripts/` — field-map generation scripts
- `.claude/skills/*/scripts/` — skill helper scripts

## Integration

Works with: `uv`, `ruff`, `just`, `pre-commit`
