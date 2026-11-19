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
| `connection_type` | Network type (`wifi`, `cellular`, etc.) | Android/Chrome with Network Information API |
| `effective_type` | Effective network generation (`4g`, `3g`, `2g`, `slow-2g`) | Android/Chrome with Network Information API |
| `downlink_mbps` | Estimated downlink bandwidth in Mbps | Android/Chrome with Network Information API |
| `rtt_ms` | Estimated round-trip time in milliseconds | Android/Chrome with Network Information API |
| `speed_mbps` | Measured download speed in Mbps (live fetch test) | All (requires internet) |
| `wifi_ssid` | Wi-Fi network name | Android intent (best-effort; usually `"unavailable"`) |
| `wifi_dbm` | Wi-Fi signal strength in dBm | Android intent (best-effort; usually `"unavailable"`) |
| `cell_dbm` | Cellular signal strength in dBm | Android intent (best-effort; usually `"unavailable"`) |
| `operator` | Mobile network operator name | Android intent (best-effort; usually `"unavailable"`) |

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

Add `calculate` fields to parse individual metrics from the stored JSON string:

```text
if(string-length(${cell_data_raw})>2, regex(${cell_data_raw}, '"effective_type":"([^"]+)"'), '')
if(string-length(${cell_data_raw})>2, regex(${cell_data_raw}, '"speed_mbps":"([^"]+)"'), '')
if(string-length(${cell_data_raw})>2, regex(${cell_data_raw}, '"timestamp":"([^"]+)"'), '')
```

See `extras/sample-form/network-cell-info-sample-form.xlsx` for a complete
working example.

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

- **Speed test requires internet.** If the device is offline, `speed_mbps` is
  set to `"error: Failed to fetch"` (or `"disabled"` if `speed_test='false'`).
  The capture still completes with the remaining fields.
- **Android intent data is best-effort.** Network Cell Info Lite does not expose
  a documented Android intent API. The `wifi_ssid`, `wifi_dbm`, `cell_dbm`, and
  `operator` fields will almost always return `"unavailable"`. This is by design
  and not an error.
- **`navigator.connection` values are estimates, not measurements.** The
  `connection_type`, `effective_type`, `downlink_mbps`, and `rtt_ms` fields come
  from the browser's Network Information API, which reports rounded estimates
  provided by the OS — not independently measured values. Only `speed_mbps` is
  directly measured.
- **Older Android WebViews** may not support `navigator.connection`. Affected
  fields degrade to `"unavailable"` silently.

---

## Building from source

```bash
bash build.sh
# Produces: network-cell-info.fieldplugin.zip
```

Requires Bash and either `zip` (Linux/macOS) or Python 3 (Windows fallback).

---

## Validation

```bash
# Validate source files
node test/validate.mjs source/

# Validate packaged zip
node test/validate.mjs network-cell-info.fieldplugin.zip
```

Requires Node.js 18+. Exit code 0 = pass, 1 = error.

---

## Testing in the browser

Open `test/preview.html` via a local HTTP server (required for `fetch()` to
work across files):

```bash
npx serve .
# then open http://localhost:3000/test/preview.html
```

The harness allows you to toggle between `web-collect` and `android-collect`
platforms, set `CURRENT_ANSWER` to test resume state, toggle read-only mode,
and call `clearAnswer()` / `setFocus()` directly.
