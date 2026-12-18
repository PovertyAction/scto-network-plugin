# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this project is

A SurveyCTO field plug-in that measures the internet connection a device is using (operator, internet provider, connection type, ping, jitter, loss, download/upload speed) inside SurveyCTO Collect (Android, iOS) and web forms. Originally built by IPA to measure network quality at health facilities in Nigeria. Public, Apache-2.0.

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

Mustache template rendered before `script.js` loads. SurveyCTO loads `style.css` and `script.js` itself — no `<link>`/`<script>` tags.

- Always triple-brace `{{{LABEL}}}` and `{{{HINT}}}` — they may contain HTML.
- Read `{{CURRENT_ANSWER}}` to seed UI on load/resume.
- Gate the capture button on `{{^READONLY}}…{{/READONLY}}`.
- Required DOM ids that `script.js` depends on exactly:
  - `#btn-capture` — capture trigger
  - `#status-msg` — status text
  - `#results-card` — card shown once there are values
  - `#plugin-version` — version badge
  - `#val-*` — one span per displayed value (`VAL_IDS` in `script.js`)
  - `test/check.mjs` fails if any of these is missing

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

Triggered when enumerator taps `#btn-capture`. Phases, in code order:

### Phase 1 — SIM operator and internet provider (in parallel)

- SIM: Android Collect only (`detectPlatform() === 'android'`). `launchIntent('com.ipa.networkinfo.GET_SIM_INFO')` (companion app in `companion-app/`, no permission; reads the SIM that carries mobile data, returns `sim_source` = `data`/`default`, stored in metadata). `readSim(cancel)` resolves to the SIM fields or null (also after `SIM_TIMEOUT_MS` = 30 s, in case the host never calls back; not `timeout_ms`, which is a network timeout; app 1.0.0 asked for a permission on first launch. Lower it to ~10 s if the field test shows Collect never calls back when the app isn't installed).
- ISP: **opt-in** (`isp_lookup='true'`, default off — it sends the IP address to a third party). `collectIspInfo` calls ipinfo.io only → `isp_name`, `isp_asn`, `isp_country`, `isp_is_satellite` (ASN in `SATELLITE_ASNS`, holder names checked in RIPEstat). Off → all `skipped`. Never store the IP address. Don't add other IP lookup services (ipapi.co's free tier is not for production use).
- If the SIM can't be read, `simFromIsp()` fills the `sim_*` fields from the ISP (`operator_source = 'ip'`) when a lookup succeeded, else `unavailable`; with the SIM, `'sim'`.

### Phase 2 — Web API

```js
var conn = navigator.connection;
// conn.type, conn.effectiveType, conn.downlink, conn.rtt, conn.saveData
```

Feature-detect — fields are `"unavailable"` if `navigator.connection` is undefined (iOS, old WebViews). `watchNetwork()` listens for `change` events during the capture and sets `network_changed` if `conn.type` changes.

### Phase 3 — Ping and speed test (measured), run `repeats` times

Ping: warm-up request to `/__down?bytes=0` (opens the connection; the only endpoint with `Timing-Allow-Origin`, so `setupTimings()` reads `dns_ms`, `connect_ms`, `tls_ms`, `connection_reused` from its Resource Timing entry; set-up times are `'reused'` when the connection was already open), then `/cdn-cgi/trace` over the same connection (each with its own `timeout_ms`, via `timed()`; `parseTrace()` keeps `colo`, `loc`, `ts`, `http`, `tls` → `server_colo`, `trace_country`, `server_time`, `clock_offset_s`, `http_protocol`, `tls_version`; ignores `ip`), then 10 probes to `/__down?bytes=0`. If neither the warm-up nor the trace got an answer, the probes are skipped, and `capture()` skips download and upload too (`UNREACHABLE`: speeds `unavailable`, `*_error` = `server_unreachable`) — otherwise a network that hangs HTTPS took ~3 minutes to reach the captive-portal check. `setupTimings()` is called after the probes, not right after the warm-up: on iOS the Resource Timing entry isn't ready when the response finishes. Each probe = Resource Timing `responseStart - requestStart` (or elapsed time if the entry isn't available) minus Server-Timing `cfSpeedEdge` + `cfSpeedWorker` (Cloudflare processing, ~25 ms to >100 ms; leaving it in inflated ping and jitter). `ping_ms` = median, `jitter_ms` = mean absolute difference of consecutive samples, `ping_loss_pct` = unanswered probes (`'unavailable'` if none answered). Metadata keeps `ping_samples`, `ping_method` (`resource`/`elapsed`), `ping_received`.

**Read Server-Timing from the response header** (`r.headers.get` / `xhr.getResponseHeader('server-timing')`; Cloudflare CORS-exposes it), not from Resource Timing `serverTiming`. On iOS Safari the Resource Timing entry wasn't usable when the response finished, so 1.4.0 got no upload timing at all ("too little data") on an iPhone.

Download (`/__down`) then upload (`/__up`), run **sequentially**, each as a series of chunks (100 kB, 1 MB, then 2.5 MB repeated) until `speed_bytes` / `upload_bytes` or `duration_ms` runs out, or early stop (`isStable()`: ≥ 2 s measured and last two sample rates within 10%; off with `early_stop='false'`). Once a rate is known, each chunk is sized to fit 70% of the time left. Each chunk gives at most one sample; speed = total sample bytes / total sample time (`summarise()`). The 100 kB warm-up chunk is never used (slow start). `<dir>_stop` records why a direction ended: `stable`, `cap`, `time`, `error`.

- Download sample: progress-event deltas, first progress event → last byte. If the budget ends or the request fails first, the window runs to that moment (not the last progress event), so stalls count. Rejected if the window is under 50 ms (one progress interval): that is a buffer releasing data, not the network. Antivirus HTTPS scanning (e.g. Bitdefender on the dev machine) holds the whole response and releases it in a few ms, so **browser download speed cannot be measured on such a machine** — it reports `insufficient_data`. Use a Node harness or a real device to test download.
- Upload sample: Server-Timing header `cfSpeedWorker` on `/__up` = the server's receive time for the body. Matched client transfer time within ~20 ms at 2/4/8 Mbps (`curl --limit-rate`). **Do not use upload progress events** — they count bytes put in the send buffer (a 4 MB body showed as sent in 150 ms while the server took ~1 s). An upload cut off by the budget gives no sample.
- **Never estimate a sample** (e.g. total time minus ping RTT). If samples total under 150 ms → `insufficient_data`; if no data moved → `unavailable`.
- Every chunk without a sample records a reason; the result carries the last one as `download_error` / `upload_error` in metadata (`none` on success) and the card shows it during capture, e.g. "too little data to measure (no server timing)". This is what makes a field screenshot diagnosable — keep it when changing failure paths.

Download and upload each run inside `pingDuring()`, which sends ping probes back to back (250 ms gap) while the transfer runs → `ping_loaded_down_ms`, `ping_loaded_up_ms` (median; probes that finish after the transfer are ignored). Metadata keeps `ping_loaded_*_n` and `ping_loaded_*_method`. Probes sent during the warm-up chunk don't count; over HTTP/1.1 those are the ones that open the second connection.

Speed test skipped if `speed_test='false'` (ping still runs; loaded pings `skipped`). With `repeats` > 1 (max 3), answer values are medians (`medianField()`: median only when most runs gave a number, else the status string, so failed runs aren't hidden); trace and set-up fields come from the first run whose trace succeeded. Further runs are skipped only when the **first** run got no answer at all over HTTPS (`moreRuns()`, `httpsFailed()`); stopping after a later failed run would leave `[number, 'unavailable']`, a tie that `medianField()` reports as a failure. Metadata keeps each run in `ping_runs`, `download_runs`, `upload_runs` and the last run's bytes/ms/stop/error.

### After the runs — captive portal and reachability

- Captive portal: only if HTTPS to the test server failed (`httpsFailed()`: no colo and no probe answered), `httpCheck()` fetches `cp.cloudflare.com/generate_204` over both plain HTTP and HTTPS with `mode: 'no-cors'` (no-cors requires `redirect: 'follow'`; the status is hidden, so any answer counts). `portalStatus(online, http, https)` → `no` (HTTPS works elsewhere, so only the test server is blocked) / `likely` (HTTP answers, HTTPS doesn't) / `offline` / `unknown`. `likely` also shows a warning in `#status-msg`. Metadata: `portal_http`, `portal_https`.
- Reachability: `targets` parameter (≤ 5 http(s) URLs, separated by spaces or commas, `parseTargets()`: credentials are stripped because `fetch` refuses URLs that carry them; an entry that isn't an http(s) URL becomes `invalid` → `invalid=fail`, so a form mistake is visible); one `no-cors` fetch each, timed → `reach` (`host=ms` or `host=fail`; `hostOf()` uses `URL.host`, so `user:password@` is never stored), `reach_ok` (`n/m`), `skipped` without targets; metadata `reach_errors` has `host=<error name>/<ms>` per failure (timeout vs refused at once; the field test on #45 got `fail` for a working site in Collect, cause still open). Any answer counts (the status is hidden), so `reachResults()` marks plain `http://` targets as `fail` when `captive_portal` is `likely` (the login page answered, not the server).

### Cancelling a capture

`capture()` creates an `AbortController` (`captureAbort`) and passes its signal (`cancel`) to every request helper (`timed()`, `probePingOnce`, `measureChunk`, `readSim`, …). `clearAnswer()` aborts it: requests in flight stop, later ones fail without being sent, and the capture writes nothing (`cancel.aborted` checks). Pass `cancel` on when adding a request, or a cleared capture keeps using mobile data and skews the next one. `timed()` also aborts its own signal as soon as `fn` settles, so a `no-cors` response body nobody reads (`httpCheck`, `reachOne`) stops downloading; inside `fn`, read everything needed before resolving.

### Phase 4 — Assemble and store

```js
setAnswer(JSON.stringify({
  timestamp, plugin_version, platform, operator_source,
  sim_country, sim_operator, sim_operator_id,
  connection_type, effective_type, downlink_mbps, rtt_ms,
  ping_ms, jitter_ms, server_colo, download_mbps, upload_mbps,
  isp_name, isp_asn, isp_country, isp_is_satellite, ping_loss_pct,
  server_time, clock_offset_s, network_changed, save_data, capture_count,
  capture_trigger, ping_loaded_down_ms, ping_loaded_up_ms, dns_ms, connect_ms,
  tls_ms, http_protocol, tls_version, captive_portal, reach, reach_ok
}));
// setMetaData(): ping diag + last run's speed details + trace_country,
// webview_version, repeats, *_runs, reach_errors, page_protocol, sim_source,
// timing_detail (in ping diag), then the answer fields (answer wins)
```

Keep existing answer keys and their meaning — downstream forms extract them by name. Add new keys at the end. `capture_count` is read from the previous `getMetaData()` and reset by `clearAnswer()` (which clears metadata).

On script load: if `fieldProperties.CURRENT_ANSWER` is non-empty, parse and populate `#results-card` immediately (resume/read-only restore). Answers from older versions lack the new keys; the card shows "—" for them.

Automatic capture: with `auto='true'`, `capture('auto')` runs at script load only if the field is editable (`#btn-capture` exists) and `CURRENT_ANSWER` is empty. This is the one deliberate exception to "never call `setAnswer` on initial load" — the form designer opted in, and the answer is a real measurement, not a default. It must never re-measure an existing answer. It also starts only once: before an auto capture, `capture()` writes `auto_started: 'true'` to the metadata; if the script loads again with that marker and no answer (enumerator left mid-measurement, or the host redrew the field after the companion-app intent), it shows "Measurement did not finish. Tap Measure Network." instead of starting again. The final `setMetaData` and `clearAnswer()` both remove the marker.

Pure helpers are exposed on `window.__nci` only when `window.__NCI_TEST__` is set; `test/check.mjs` loads `script.js` in a Node `vm` and unit-tests them. Add an assert there when adding a helper.

## Plug-in parameters

| Parameter | Default | Description |
| --- | --- | --- |
| `speed_test` | `"true"` | Set `"false"` to skip download/upload (ping and ISP lookup still run) |
| `speed_bytes` | `"10000000"` | Max download bytes per run (data cap) |
| `upload_bytes` | `"5000000"` | Max upload bytes per run (data cap) |
| `duration_ms` | `"8000"` | Max time per direction; partial transfer still yields a speed |
| `isp_lookup` | `"false"` | `"true"` looks up the ISP via ipinfo.io (sends the IP address) |
| `auto` | `"false"` | `"true"` measures on first display when there is no answer yet |
| `targets` | (none) | ≤ 5 URLs (spaces or commas) for the reachability check |
| `early_stop` | `"true"` | Stop a direction once results are stable (`isStable()`) |
| `repeats` | `"1"` | Run the test 1–3 times; answer stores medians |
| `timeout_ms` | `"15000"` | Per-request timeout for ping probes and ISP lookup (not the SIM read) |

Usage in form `appearance` column:

```text
custom-network-cell-info(speed_test='true', timeout_ms='10000')
```

## Key constraints — do not violate

1. **No subdirectories in the zip.** `just build-plugin` stores the four files by name only.
2. **No external dependencies.** No CDN links in runtime code. Plug-in must work offline (speed test degrades gracefully).
3. **`clearAnswer()` must always be defined** as a global in `script.js`.
4. **Never call `setAnswer` on initial load** when `CURRENT_ANSWER` is empty — except a completed measurement with `auto='true'` (see Automatic capture).
5. **Platform detection via document class**, not user-agent: use `detectPlatform()`. SurveyCTO puts `android-collect` etc. on `<body>` (field test, #45); the test harness puts it on `<html>`, so it checks both.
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
- [ ] Merged to `main`: the Release workflow publishes `v<version>` with the zip, sample form and the signed companion APK (`ipa-network-info.apk`; the key stays in GRDS's Key Vault, `signing_keys/` in ipa-infrastructure, read by the `release` environment via OIDC)
