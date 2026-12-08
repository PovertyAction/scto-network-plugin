# network-cell-info — SurveyCTO Field Plug-in

A SurveyCTO field plug-in that captures cellular and Wi-Fi signal metrics inside
SurveyCTO Collect on Android — no external app required. Designed for IPA
Nigeria's MNCNH project to measure network quality at health facilities during
data collection. Signal data is stored as a JSON string and extracted by
downstream `calculate` fields.

---

## Data collected

| Field | Description | Platform availability |
| --- | --- | --- |
| `timestamp` | ISO 8601 capture time | All |
| `plugin_version` | Plug-in version that took the measurement. Results from before 1.4.0 used a different method and are not directly comparable | All |
| `platform` | `android`, `ios`, `web` or `unknown` | All |
| `operator_source` | Where the operator fields came from: `sim` (IPA Network Info companion app) or `ip` (public IP lookup, i.e. the ISP, which may differ from the SIM) | All |
| `sim_country` | Country | All (requires internet if `ip`) |
| `sim_operator` | Operator or ISP name | All (requires internet if `ip`) |
| `sim_operator_id` | MCC+MNC if `sim`, ASN (e.g. `AS29465`) if `ip` | All (requires internet if `ip`) |
| `connection_type` | Network type (`wifi`, `cellular`, etc.) | Android with Network Information API |
| `effective_type` | Effective network generation (`4g`, `3g`, `2g`, `slow-2g`) | Android with Network Information API |
| `downlink_mbps` | OS estimate of downlink bandwidth in Mbps | Android with Network Information API |
| `rtt_ms` | OS estimate of round-trip time in milliseconds | Android with Network Information API |
| `ping_ms` | Measured network latency to the test server (median of 10 probes, server processing time excluded) | All (requires internet) |
| `jitter_ms` | Mean absolute difference between consecutive ping probes | All (requires internet) |
| `server_colo` | Cloudflare data centre the test ran against (e.g. `LOS` = Lagos). Read `ping_ms` against this | All (requires internet) |
| `download_mbps` | Measured sustained download speed in Mbps | All (requires internet) |
| `upload_mbps` | Measured sustained upload speed in Mbps | All (requires internet) |

The plug-in metadata (`plug-in-metadata()`) carries the same values plus
`download_bytes`, `download_ms`, `upload_bytes` and `upload_ms`: the data and
time each speed was computed from. Use them to flag very short tests. It also
carries `ping_samples` (each probe in ms, space-separated) and `ping_method`
(`resource` or `elapsed`, how the probes were timed), to trace an unusual
jitter value to its cause.

`download_error` and `upload_error` (metadata only) say why a speed is missing:
`none` when it was measured, otherwise one of `network_error` (request failed,
e.g. blocked or offline), `http_<status>`, `timed_out`, `send_failed`,
`no_server_timing` (upload finished but the server's timing header was not
readable), `no_progress`, `burst` (download released all at once by a buffer,
e.g. antivirus HTTPS scanning), `too_short` or `unknown`. During a capture the
reason is also shown on screen, e.g. "too little data to measure (burst)".

Fields marked `"unavailable"` are never null — they degrade gracefully when
the platform or API is not accessible.

---

## How to deploy

### 1. Attach the plug-in to your form

In SurveyCTO Form Designer, go to **Attachments** and upload
`network-cell-info.fieldplugin.zip`.

### 2. Add the capture field

In your form's XLSForm `survey` sheet, add a `text` field with:

| type | name | label | appearance |
| --- | --- | --- | --- |
| `text` | `cell_data_raw` | Capture network signal | `custom-network-cell-info` |

### 3. Extract values (optional)

Add a `calculate` field for each value you need. SurveyCTO has no JSON
function, and `regex()` only returns `true`/`false`, so split the stored text
on `"` with `item-at()`: each value sits two items after its key.

```text
if(item-index('"', ${cell_data_raw}, 'download_mbps') >= 0, item-at('"', ${cell_data_raw}, item-index('"', ${cell_data_raw}, 'download_mbps') + 2), '')
```

Replace `download_mbps` with any field name from the table above. The lookup
is by name, so it doesn't depend on field order, and a field missing from an
older answer returns `''`. For the metadata-only fields (`download_bytes`,
`download_ms`, `upload_bytes`, `upload_ms`), first add a `calculate` field
`plugin_meta` with `plug-in-metadata(${cell_data_raw})`, and use `${plugin_meta}`
in place of `${cell_data_raw}`.

Values are text, and may be a status such as `unavailable` or
`insufficient_data`. Wrap them in `number()` only after checking for those.

See `extras/sample-form/network-cell-info-sample-form.xlsx` for every field
extracted this way.

---

## Parameters

Pass parameters in the `appearance` column:

```text
custom-network-cell-info(speed_test='true', timeout_ms='10000')
```

| Parameter | Default | Description |
| --- | --- | --- |
| `speed_test` | `"true"` | Set `"false"` to skip the fetch speed test (useful for offline-only deployments) |
| `speed_bytes` | `"10000000"` | Maximum download size per capture, in bytes (data cap) |
| `upload_bytes` | `"5000000"` | Maximum upload size per capture, in bytes (data cap) |
| `duration_ms` | `"8000"` | Maximum time for each of download and upload; on slow links the speed is computed from the data moved so far |
| `timeout_ms` | `"15000"` | Per-request timeout for the ping probes and carrier lookup, in milliseconds |

---

## Known limitations

- **Speed test requires internet.** If the device is offline, `ping_ms`,
  `download_mbps` and `upload_mbps` are `"unavailable"` (or `"skipped"` if
  `speed_test='false'`). The capture still completes with the remaining fields.
- **`insufficient_data` means data moved but too little was timed to give a
  speed.** It happens when `duration_ms` or the byte cap is too small, and on
  devices whose antivirus or proxy scans HTTPS traffic: these hold each
  download until it is complete, so its speed can't be seen from the browser.
  Upload is timed by the server and is not affected.
- **Speed is single-connection and capped.** Each direction stops at the byte
  cap or `duration_ms`. On fast links the default 10 MB download finishes in
  about 1–2 s; raise `speed_bytes` for a longer, steadier test at the cost of
  more data per capture.
- **Signal strength is not captured.** Bars, dBm and network icon are not
  available to a web page. Record them as separate survey questions.
- **`navigator.connection` values are estimates, not measurements.** The
  `connection_type`, `effective_type`, `downlink_mbps`, and `rtt_ms` fields come
  from the browser's Network Information API, which reports rounded estimates
  provided by the OS — not independently measured values. `ping_ms`,
  `jitter_ms`, `download_mbps` and `upload_mbps` are directly measured.
- **Older Android WebViews and iOS** do not support `navigator.connection`.
  Affected fields degrade to `"unavailable"` silently.

---

## Building from source

```bash
just build-plugin
# Validates source/, writes network-cell-info.fieldplugin.zip, validates the zip
```

Requires [just](https://github.com/casey/just), [uv](https://docs.astral.sh/uv/)
and Node.js 18+. The up-to-date zip is committed at the repository root, so you
only need to build it if you change `source/`.

---

## Validation and tests

```bash
just validate
```

Runs SurveyCTO's static validator on `source/` and `test/check.mjs` (version
match between `script.js` and `manifest.json`, required template ids, and unit
checks on the timing and speed calculations). `just build-plugin` also
validates the zip. CI runs the same checks on every pull request, fails if the
committed zip does not match `source/`, and fails if `source/` changed without
a version bump. Requires Node.js 18+.

---

## Testing in the browser

Open `.claude/skills/surveycto-skill/assets/field-plugin-test-harness/preview.html` (SurveyCTO's test
harness) in a browser and click *Load folder…* to load `source/`. It can switch
between `web-collect`, `android-collect` and `ios-collect`, set
`CURRENT_ANSWER` to test resume, toggle read-only, edit parameters, and call
`clearAnswer()` / `setFocus()`. Android intents are stubbed, so the SIM lookup
falls back to the IP lookup.

Final checks must happen in SurveyCTO's field plug-in console (Form Designer →
*Test* → the plug-in field → console icon) and on real devices.

---

## License

Copyright 2024-2026 Innovations for Poverty Action. Licensed under the
[Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for included
third-party material.
