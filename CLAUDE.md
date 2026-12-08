# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

A SurveyCTO field plug-in that collects cellular and Wi-Fi signal metrics inside SurveyCTO Collect on Android. Built for IPA Nigeria's MNCNH project to measure network quality at health facilities during data collection.

Form designers attach `network-cell-info.fieldplugin.zip` to a form and set a `text` field's `appearance` to `custom-network-cell-info`. The plug-in captures signal data and stores it as a JSON string; downstream `calculate` fields in the form extract individual metrics.

## Repository layout

```text
network-cell-info/
├── Justfile                           ← `just build-plugin` packages source/ → .fieldplugin.zip
├── network-cell-info.fieldplugin.zip  ← final artifact, committed (SurveyCTO convention)
├── source/                            ← the four required plug-in files
│   ├── manifest.json
│   ├── template.html
│   ├── style.css
│   └── script.js
├── extras/
│   └── sample-form/
│       └── network-cell-info-sample-form.xlsx
├── test/
│   └── check.mjs         ← project checks: version match, template ids, unit checks (Node 18+, no deps)
└── .claude/skills/surveycto-skill/assets/field-plugin-test-harness/
    ├── validate.mjs      ← SurveyCTO static validator (upstream, do not edit)
    └── preview.html      ← SurveyCTO browser harness (upstream, do not edit)
```

## Build and validation

```bash
# Build (validates source/, zips, validates the zip)
just build-plugin

# Validate + project checks only (run after every change)
just validate
```

Exit code 0 = pass. Exit code 1 = error; do not upload.

Common validator errors:

| Error | Fix |
| --- | --- |
| `clearAnswer not found` | Define `function clearAnswer() { … }` as a global in `script.js` |
| `setAnswer not called` | Call `setAnswer(value)` somewhere in `script.js` |
| `manifest missing required key` | Check `name`, `author`, `version`, `supportedFieldTypes` all present |
| `subdirectory in zip` | Build with `just build-plugin`, which stores files by name only; no subdirs allowed |

## Dev tooling

Prerequisites (Windows): `winget install Casey.Just astral-sh.uv GitHub.cli OpenJS.NodeJS` + `npm install -g markdownlint-cli`

```powershell
just get-started   # install dev tools (codespell, pre-commit) and git hooks
```

| Task | Command |
| ------ | ------- |
| Validate plug-in source | `just validate` |
| Build and validate zip | `just build-plugin` |
| Run pre-commit hooks | `just pre-commit-run` |

`pyproject.toml` only pins dev tools (codespell, pre-commit); there is no Python code. `.claude/skills/surveycto-skill/` is the vendored upstream SurveyCTO skill (Apache-2.0); keep it verbatim and update it from upstream releases.

## Source file responsibilities

### `manifest.json`

`supportedFieldTypes` must include `"text"` and only `"text"`. No `externalCss` or `externalJs` — zero external dependencies for offline safety.

### `template.html`

Mustache template rendered before `script.js` loads.

- Always triple-brace `{{{LABEL}}}` and `{{{HINT}}}` — they may contain HTML.
- Read `{{CURRENT_ANSWER}}` to seed UI on load/resume.
- Gate the capture button on `{{^READONLY}}…{{/READONLY}}`.
- Required DOM ids that `script.js` depends on exactly:
  - `#btn-capture` — capture trigger
  - `#status-msg` — status text
  - `#results-table` — `<tbody>` where metric rows are injected

### `style.css`

- Use SurveyCTO utility classes: `default-question-text-size`, `default-hint-text-size`, `default-answer-text-size`.
- Platform guards: `.android-collect .foo { … }` for Android-specific layout.
- Read-only: the template omits `#btn-capture` via `{{^READONLY}}`; no CSS guard needed.
- Status colours: green `#2e7d32` on success, red `#c62828` on error.
- No external fonts, images, or CDN links.

### `script.js`

Required globals the host calls:

- `clearAnswer()` — **must** be defined; host calls it to reset the field.
- `setFocus()` — optional but recommended.

Host-provided globals (do not redefine): `setAnswer(value)`, `launchIntent(intentName, params, callback)`, `fieldProperties`, `getPluginParameter(key)`.

Read parameters with `getPluginParameter('key')`, not `fieldProperties.PARAMETERS[i]`.

## Signal collection logic

Triggered when enumerator taps `#btn-capture`. Four phases:

### Phase 1 — Web API (always available)

```js
var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
// conn.type, conn.effectiveType, conn.downlink, conn.rtt
```

Feature-detect before reading — mark fields `"unavailable"` if `navigator.connection` is undefined.

### Phase 2 — Speed test (measured)

Ping: warm-up request to `speed.cloudflare.com/cdn-cgi/trace` (opens the connection and gives `server_colo`), then 10 probes to `/__down?bytes=0`. Each probe = Resource Timing `responseStart - requestStart` (or elapsed time if the entry isn't available) minus Server-Timing `cfSpeedEdge` + `cfSpeedWorker` (Cloudflare processing, ~25 ms to >100 ms; leaving it in inflated ping and jitter). `ping_ms` = median, `jitter_ms` = mean absolute difference of consecutive samples. Metadata keeps `ping_samples` and `ping_method` (`resource`/`elapsed`) for diagnosis.

**Read Server-Timing from the response header** (`r.headers.get` / `xhr.getResponseHeader('server-timing')`; Cloudflare CORS-exposes it), not from Resource Timing `serverTiming`. On iOS Safari the Resource Timing entry wasn't usable when the response finished, so 1.4.0 got no upload timing at all ("too little data") on an iPhone.

Download (`/__down`) then upload (`/__up`), run **sequentially**, each as a series of chunks (100 kB, 1 MB, then 2.5 MB repeated) until `speed_bytes` / `upload_bytes` or `duration_ms` runs out. Once a rate is known, each chunk is sized to fit 70% of the time left. Each chunk gives at most one sample; speed = total sample bytes / total sample time. The 100 kB warm-up chunk is never used (slow start).

- Download sample: progress-event deltas, first progress event → last byte. If the budget ends or the request fails first, the window runs to that moment (not the last progress event), so stalls count. Rejected if the window is under 50 ms (one progress interval): that is a buffer releasing data, not the network. Antivirus HTTPS scanning (e.g. Bitdefender on the dev machine) holds the whole response and releases it in a few ms, so **browser download speed cannot be measured on such a machine** — it reports `insufficient_data`. Use a Node harness or a real device to test download.
- Upload sample: Server-Timing header `cfSpeedWorker` on `/__up` = the server's receive time for the body. Matched client transfer time within ~20 ms at 2/4/8 Mbps (`curl --limit-rate`). **Do not use upload progress events** — they count bytes put in the send buffer (a 4 MB body showed as sent in 150 ms while the server took ~1 s). An upload cut off by the budget gives no sample.
- **Never estimate a sample** (e.g. total time minus ping RTT). If samples total under 150 ms → `insufficient_data`; if no data moved → `unavailable`.
- Every chunk without a sample records a reason; the result carries the last one as `download_error` / `upload_error` in metadata (`none` on success) and the card shows it during capture, e.g. "too little data to measure (no server timing)". This is what makes a field screenshot diagnosable — keep it when changing failure paths.

Skipped if `speed_test='false'`.

### Phase 3 — Android intent (Android Collect only)

Branch on `document.documentElement.classList.contains('android-collect')`. Attempt `launchIntent('com.ipa.networkinfo.GET_SIM_INFO')` (companion app in `companion-app/`) for SIM operator; if it fails, fall back to an IP lookup (ipinfo.io, then ipapi.co). `operator_source` records which (`sim` / `ip`). Signal bars/dBm are not collected — the survey asks for them separately.

### Phase 4 — Assemble and store

```js
setAnswer(JSON.stringify({
  timestamp, plugin_version, platform, operator_source,
  sim_country, sim_operator, sim_operator_id,
  connection_type, effective_type, downlink_mbps, rtt_ms,
  ping_ms, jitter_ms, server_colo, download_mbps, upload_mbps
}));
// setMetaData() carries the same plus download_bytes/_ms, upload_bytes/_ms
```

On script load: if `fieldProperties.CURRENT_ANSWER` is non-empty, parse and populate `#results-table` immediately (resume/read-only restore).

## Plug-in parameters

| Parameter | Default | Description |
| --- | --- | --- |
| `speed_test` | `"true"` | Set `"false"` to skip fetch speed test |
| `speed_bytes` | `"10000000"` | Max download bytes per capture (data cap) |
| `upload_bytes` | `"5000000"` | Max upload bytes per capture (data cap) |
| `duration_ms` | `"8000"` | Max time per direction; partial transfer still yields a speed |
| `timeout_ms` | `"15000"` | Per-request timeout for ping probes and carrier lookup |

Usage in form `appearance` column:

```text
custom-network-cell-info(speed_test='true', timeout_ms='10000')
```

## Key constraints — do not violate

1. **No subdirectories in the zip.** `just build-plugin` stores the four files by name only.
2. **No external dependencies.** No CDN links in runtime code. Plug-in must work offline (speed test degrades gracefully).
3. **`clearAnswer()` must always be defined** as a global in `script.js`.
4. **Never call `setAnswer` on initial load** when `CURRENT_ANSWER` is empty.
5. **Platform detection via document class**, not user-agent: `document.documentElement.classList.contains('android-collect')`.
6. **Triple braces for `{{{LABEL}}}` and `{{{HINT}}}`** in `template.html` — double braces HTML-escape them.
7. **Bump `manifest.json` → `version`** on every build that will be re-uploaded. Devices cache plug-in assets aggressively.
8. **Never rename the zip** without updating the `custom-network-cell-info` appearance reference in downstream forms.

## Deployment checklist

- [ ] `just validate` passes (validator + `test/check.mjs`)
- [ ] `just build-plugin` produces and validates the zip; commit the zip
- [ ] Tested in harness `preview.html` with `web-collect`, `android-collect` and `ios-collect`
- [ ] Resume state: paste JSON into `CURRENT_ANSWER` fixture, reload → table repopulates
- [ ] `clearAnswer()`: table and status clear
- [ ] Read-only: button hidden, table shows saved values
- [ ] `speed_test='false'` parameter skips fetch
- [ ] Tested in SurveyCTO field plug-in console (required before deploy)
- [ ] Tested on real Android device running SurveyCTO Collect
- [ ] `manifest.json` version bumped if re-uploading
