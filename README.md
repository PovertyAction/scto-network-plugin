# Network cell info

<p>
  <img src="extras/readme-images/ready.png" alt="The field before measuring: label, hint and a Measure Network button" width="300" align="top">
  &nbsp;
  <img src="extras/readme-images/result.png" alt="The field after measuring: SIM country, operator and operator ID; internet provider, connection type, ping, jitter, ping under load, download and upload speed, and servers reached" width="300" align="top">
</p>

_Before and after a measurement, on Android. Example values._

## Description

Measure the internet connection a device is using, from inside a form. One
tap records the operator and internet provider, connection type, ping,
jitter, packet loss, and download and upload speed. The result is stored as a
JSON string in a `text` field, and `calculate` fields extract individual
values.

It runs in SurveyCTO Collect for Android and iOS and in web forms. On Android,
the optional companion app adds the SIM operator.

Originally built by Innovations for Poverty Action (IPA) to measure network
quality at health facilities during data collection in Nigeria.

### Features

- Measured ping, jitter, packet loss, and download and upload speed against
  Cloudflare's speed-test server, with data and time caps
- Ping while the connection is busy (bufferbloat), connection set-up times,
  HTTP and TLS versions
- Connection type and the browser's speed estimates (Android)
- SIM operator through the optional Android companion app, internet provider
  and satellite flag through an opt-in IP lookup
- Wi-Fi login page (captive portal) detection and a reachability check for
  servers you name
- Optional automatic measurement when the field is shown, and 1–3 repeated
  runs stored as medians

### Data format

This field plug-in requires the `text` field type. Every value is text. A value the device or network can't provide is
`"unavailable"`, never empty.

| Field | Description | Platform availability |
| --- | --- | --- |
| `timestamp` | ISO 8601 capture time (device clock) | All |
| `plugin_version` | Plug-in version that took the measurement. Results from before 1.4.0 used a different method and are not directly comparable | All |
| `platform` | `android`, `ios`, `web` or `unknown` | All |
| `operator_source` | Where the `sim_*` fields came from: `sim` (companion app), `ip` (the internet provider, when the SIM can't be read and `isp_lookup='true'`) or `unavailable` | All |
| `sim_country` | SIM country (`sim`) or provider country code (`ip`) | All |
| `sim_operator` | SIM operator or internet provider name | All |
| `sim_operator_id` | MCC+MNC if `sim`, network number (ASN, e.g. `AS29465`) if `ip` | All |
| `isp_name` | Internet provider the test ran through, from the public IP address via ipinfo.io. Can differ from the SIM, e.g. on facility Wi-Fi. `skipped` unless `isp_lookup='true'` | All (requires internet, opt-in) |
| `isp_asn` | Provider network number, e.g. `AS29465` | All (requires internet, opt-in) |
| `isp_country` | Provider country code, e.g. `NG` | All (requires internet, opt-in) |
| `isp_is_satellite` | `true` if the provider is a known satellite internet provider (Starlink, Viasat, HughesNet, OneWeb, Avanti, Yahsat, Eutelsat, Intelsat) | All (requires internet, opt-in) |
| `connection_type` | Network type (`wifi`, `cellular`, etc.) | Android with Network Information API |
| `effective_type` | Speed class estimated by the browser (`4g`, `3g`, `2g`, `slow-2g`); not the radio technology | Android with Network Information API |
| `downlink_mbps` | OS estimate of downlink bandwidth in Mbps | Android with Network Information API |
| `rtt_ms` | OS estimate of round-trip time in milliseconds | Android with Network Information API |
| `save_data` | `true` if the user turned on data saver | Android with Network Information API |
| `network_changed` | `true` if the connection type changed during the capture (e.g. Wi-Fi to cellular); treat such results with care | Android with Network Information API |
| `ping_ms` | Measured network latency to the test server (median of 10 probes, server processing time excluded) | All (requires internet) |
| `jitter_ms` | Mean absolute difference between consecutive ping probes | All (requires internet) |
| `ping_loss_pct` | Percent of the 10 ping probes that got no answer | All (requires internet) |
| `server_colo` | Cloudflare data centre the test ran against (e.g. `LOS` = Lagos). Read `ping_ms` against this | All (requires internet) |
| `server_time` | Time reported by the test server, independent of the device clock | All (requires internet) |
| `clock_offset_s` | Device clock minus server clock, in seconds. Large values mean the device clock (and `timestamp`) is wrong | All (requires internet) |
| `download_mbps` | Measured sustained download speed in Mbps | All (requires internet) |
| `upload_mbps` | Measured sustained upload speed in Mbps | All (requires internet) |
| `capture_count` | How many times this field has been measured since it was last cleared | All |
| `capture_trigger` | `tap` (enumerator pressed the button) or `auto` (`auto='true'`) | All |
| `ping_loaded_down_ms`, `ping_loaded_up_ms` | Ping measured while the download / upload runs (median). Much higher than `ping_ms` means the link slows badly when busy ("bufferbloat"), which is what makes calls and syncing fail | All (requires internet) |
| `dns_ms` | Time to look up the test server's name. `0` means it was cached; `reused` (also in `connect_ms`, `tls_ms`) means the connection was already open, so nothing was measured | All (requires internet) |
| `connect_ms` | Time to open the connection, including `tls_ms` | All (requires internet) |
| `tls_ms` | Time for the encryption handshake | All (requires internet) |
| `http_protocol` | HTTP version used with the test server, e.g. `http/1.1`, `http/2`, `http/3` | All (requires internet) |
| `tls_version` | TLS version, e.g. `TLSv1.3` | All (requires internet) |
| `captive_portal` | `no`, `likely` (HTTPS failed everywhere but plain HTTP got an answer: usually a Wi-Fi login page), `offline` or `unknown`. `no` also when only the test server is blocked | All |
| `reach` | Each `targets` server and how long a request to it took in ms, or `fail`, e.g. `example.org=310 other.org=fail`. `skipped` without `targets`. `invalid=fail` means an entry in `targets` is not an http(s) URL | All |
| `reach_ok` | Servers reached out of those tried, e.g. `1/2` | All |

"Reached" means something answered at that address. The plug-in cannot read
the response, so a server that answers with an error page (e.g. 502) still
counts. With `captive_portal` = `likely`, a plain `http://` target is stored
as `fail`: the login page answers such requests itself, so the server was not
reached. Use `https://` targets where you can.

With `repeats` above 1, `ping_ms`, `jitter_ms`, `ping_loss_pct`,
`download_mbps` and `upload_mbps` are the median of the runs. If the first run
gets no answer from the test server, the other runs are skipped.

If the test server does not answer at all, the capture ends after two
timed-out requests (see `timeout_ms`) and the captive-portal check: ping
probes, download and upload are not tried, and the speeds are `unavailable`
(`download_error` = `server_unreachable`).

#### Metadata

The plug-in metadata (`plug-in-metadata()`) carries every value above, plus
details for checking test quality:

| Field | Description |
| --- | --- |
| `download_bytes`, `download_ms`, `upload_bytes`, `upload_ms` | Data and time each speed was computed from (last run). Use them to flag very short tests |
| `download_stop`, `upload_stop` | Why each direction ended: `stable` (results settled, stopped early), `cap` (byte cap reached), `time` (`duration_ms` used up), `error` or `skipped` |
| `download_error`, `upload_error` | Why a speed is missing (see below), `none` when measured |
| `ping_samples`, `ping_method` | Each ping probe in ms, and how probes were timed (`resource` or `elapsed`) |
| `ping_received` | Ping probes answered (of 10 sent) |
| `trace_country` | Country of the device's public IP address, as seen by Cloudflare |
| `repeats`, `ping_runs`, `download_runs`, `upload_runs` | Number of runs, and each run's value (space-separated) |
| `webview_version` | Browser engine version, e.g. `Chrome 120.0.6099.230`, to explain missing fields |
| `ping_loaded_down_n`, `ping_loaded_up_n` | Number of ping probes behind each loaded latency (last run) |
| `ping_loaded_down_method`, `ping_loaded_up_method` | How those probes were timed (`resource` or `elapsed`, as in `ping_method`). With `elapsed`, a probe that had to open a new connection includes the connection set-up time |
| `connection_reused` | `true` if the connection was already open, so `dns_ms`, `connect_ms` and `tls_ms` are `reused` |
| `portal_http`, `portal_https` | Results of the plain-HTTP and HTTPS captive-portal checks: `not_needed` (the test server answered over HTTPS), `answered` or `failed` |
| `sim_source` | Which SIM the companion app read: `data` (the SIM that carries mobile data), `default` (Android before 7.0, or app 1.0.0) or `unavailable` (SIM not read) |
| `reach_errors` | For each `targets` entry that failed, `host=<error>/<ms>`, e.g. `AbortError/10000` (timed out) or `TypeError/300` (refused at once); `none` if all answered, `skipped` without targets |
| `timing_detail` | Whether the browser gave detailed request timing: `full`, `no_detail` or `missing`. Explains `unavailable` set-up times and `elapsed` ping |
| `page_protocol` | Address scheme of the page the plug-in runs in, e.g. `https:` or `file:` |

`download_error` and `upload_error` are one of `network_error` (request failed,
e.g. blocked or offline), `http_<status>`, `timed_out`, `send_failed`,
`no_server_timing` (upload finished but the server's timing header was not
readable), `no_progress`, `burst` (download released all at once by a buffer,
e.g. antivirus HTTPS scanning), `too_short`, `server_unreachable` (the test
server did not answer, so no transfer was tried) or `unknown`. During a capture the
reason is also shown on screen, e.g. "too little data to measure (burst)".

---

## How to use

### Getting started

**To test the plug-in:**

1. Download the [sample form](https://github.com/PovertyAction/scto-network-plugin/releases/latest/download/network-cell-info-sample-form.xlsx)
   from the latest release and upload it to your SurveyCTO server.
2. Download the [network-cell-info.fieldplugin.zip](https://github.com/PovertyAction/scto-network-plugin/releases/latest/download/network-cell-info.fieldplugin.zip)
   file from the latest release, and attach it to the sample form on your
   SurveyCTO server.

Earlier versions are on the
[Releases](https://github.com/PovertyAction/scto-network-plugin/releases) page.
3. Open the form, tap **Measure Network**, and check the summary note.

**To add it to your own form:**

#### 1. Attach the plug-in to your form

In SurveyCTO Form Designer, go to **Attachments** and upload
`network-cell-info.fieldplugin.zip`.

#### 2. Add the capture field

In your form's XLSForm `survey` sheet, add a `text` field with:

| type | name | label | appearance |
| --- | --- | --- | --- |
| `text` | `cell_data_raw` | Capture network signal | `custom-network-cell-info` |

Add a `geopoint` field next to it if you want to link readings to coverage or
tower data later.

#### 3. Extract values (optional)

Add a `calculate` field for each value you need. SurveyCTO has no JSON
function, and `regex()` only returns `true`/`false`, so split the stored text
on `"` with `item-at()`: each value sits two items after its key.

```text
if(item-index('"', ${cell_data_raw}, 'download_mbps') >= 0, item-at('"', ${cell_data_raw}, item-index('"', ${cell_data_raw}, 'download_mbps') + 2), '')
```

Replace `download_mbps` with any field name from the table above. The lookup
is by name, so it doesn't depend on field order, and a field missing from an
older answer returns `''`. For metadata-only fields, first add a `calculate`
field `plugin_meta` with `plug-in-metadata(${cell_data_raw})`, and use
`${plugin_meta}` in place of `${cell_data_raw}`.

Values are text, and may be a status such as `unavailable` or
`insufficient_data`. Wrap them in `number()` only after checking for those.

`extras/sample-form/network-cell-info-sample-form.xlsx` is a test form that
extracts every field this way and shows them in a summary note.

#### 4. Companion app (optional, Android only)

`companion-app/` is a small Android app with no screen. When installed, the
plug-in asks it for the SIM operator (country, operator name, MCC+MNC) through
the `com.ipa.networkinfo.GET_SIM_INFO` intent. On a dual-SIM phone it reads
the SIM that carries mobile data (`sim_source = data` in the metadata). It needs
no permission (since app 1.1.0; 1.0.0 asked for `READ_PHONE_STATE`). Without
the app, the operator fields are `unavailable`, or the internet provider if
`isp_lookup='true'` (`operator_source = ip`).

**Upgrading from 1.4.x:** the IP lookup used to fill the operator fields by
default. Since 1.5.0 it is opt-in, so on web, iOS and Android without the
companion app the `sim_*` fields are `unavailable` unless the form sets
`isp_lookup='true'`.

Download `ipa-network-info.apk` from the [latest release](https://github.com/PovertyAction/scto-network-plugin/releases/latest/download/ipa-network-info.apk)
and install it by sideloading (Android asks to allow installing unknown apps)
or through your device management tool. It is signed with IPA's key; the
certificate's SHA-256 fingerprint is:

```text
SHA256_FINGERPRINT_PENDING
```

Check it with `apksigner verify --print-certs ipa-network-info.apk`.
**Phones with the debug build from v1.6.0 or earlier:** uninstall it once
before installing the signed app (Android refuses an update signed with a
different key). Later versions install over each other.

To build a debug APK yourself, use `just build-companion-apk` or the
`Build APK` GitHub Action.

### Default SurveyCTO feature support

| Feature / Property | Support |
| --- | --- |
| Supported field type(s) | `text` |
| Default values | No |
| Constraint message | Uses default behavior |
| Required message | Uses default behavior |
| Read only | Yes _(shows the saved measurement, hides the button)_ |
| media:image | No |
| media:audio | No |
| media:video | No |
| SurveyCTO Collect for Android | Yes |
| SurveyCTO Collect for iOS | Yes _(no connection type or SIM operator)_ |
| Web forms | Yes _(no SIM operator; captive portal is `unknown`)_ |

### Parameters

Pass parameters in the `appearance` column:

```text
custom-network-cell-info(speed_test='true', repeats='2')
```

| Parameter | Default | Description |
| --- | --- | --- |
| `speed_test` | `"true"` | Set `"false"` to skip the download and upload test (ping and provider lookup still run) |
| `speed_bytes` | `"10000000"` | Maximum download size per run, in bytes (data cap) |
| `upload_bytes` | `"5000000"` | Maximum upload size per run, in bytes (data cap) |
| `duration_ms` | `"8000"` | Maximum time for each of download and upload; on slow links the speed is computed from the data moved so far |
| `isp_lookup` | `"false"` | Set `"true"` to look up the internet provider (`isp_*` fields, satellite flag) from the device's public IP address via ipinfo.io. Off by default because it sends the IP address to a third party |
| `auto` | `"false"` | Set `"true"` to measure as soon as the field is first shown, without a tap. It never re-measures an existing answer (going back, resuming), and it starts only once: if the enumerator leaves the field before the measurement finishes, nothing is stored, and on return the field asks for a tap instead of starting again. Make the field required so the form cannot move on without an answer. Place the field at several points in a form to sample the connection across a visit |
| `targets` | (none) | Up to 5 server URLs, separated by spaces or commas, to check reachability, e.g. `targets='https://yourserver.surveycto.com https://dhis2.example.org'`. A user name and password in a URL are not sent |
| `early_stop` | `"true"` | Stop a direction once at least 2 s has been measured and the last two samples agree within 10%. Saves data; set `"false"` to always use the full cap or duration |
| `repeats` | `"1"` | Run the whole test 1–3 times and store the median. Multiplies time and data per capture |
| `timeout_ms` | `"15000"` | Per-request timeout for the ping probes and provider lookup, in milliseconds. Reading the SIM from the companion app has its own 30 s limit |

---

## Privacy and data use

Each capture makes requests from the device to these third-party services:

| Service | Used for | What it receives |
| --- | --- | --- |
| `speed.cloudflare.com` | Ping, download and upload test; server time and data centre | The device's public IP address, and test traffic |
| `ipinfo.io` | Internet provider name, network number and country. **Only with `isp_lookup='true'`** | The device's public IP address |
| `cp.cloudflare.com` | Captive-portal check over plain HTTP and HTTPS. **Only when the HTTPS test failed** | The device's public IP address |
| Servers in `targets` | Reachability check (one request each). **Only when set by the form** | The device's public IP address |

The public IP address is **not** stored in the answer or metadata. The stored
values identify the provider and country, not the device or person.

- **Mobile data:** with the defaults, one run uses up to about 10 MB download
  and 5 MB upload, times `repeats`. Early stop can use less. Set
  `speed_test='false'` on data-capped devices.
- **Consent:** tell respondents or facility staff that the device's
  connection will be tested and its internet provider recorded, as your
  protocol requires.
- **Third-party terms:** ipinfo.io is called without an account, under its
  free tier. Internet provider data is provided by
  [IPinfo](https://ipinfo.io). Check its current terms before large
  deployments.
- **Companion app:** reads only the SIM's country and operator. It does not
  read the phone number, SIM serial or subscriber ID.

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
  cap, `duration_ms`, or early. On fast links the default 10 MB download
  finishes in about 1–2 s; raise `speed_bytes` for a longer, steadier test at
  the cost of more data per capture.
- **Only the connection in use is measured.** Signal strength (bars, dBm),
  radio technology (LTE, 5G), other SIMs and nearby Wi-Fi networks are not
  available to a web page. See issue #36 for what the companion app could add.
- **`navigator.connection` values are estimates, not measurements.** The
  `connection_type`, `effective_type`, `downlink_mbps`, and `rtt_ms` fields come
  from the browser's Network Information API, which reports rounded estimates
  provided by the OS — not independently measured values. `ping_ms`,
  `jitter_ms`, `download_mbps` and `upload_mbps` are directly measured.
- **iOS and older Android WebViews** do not support `navigator.connection`, so
  `connection_type`, `effective_type`, `downlink_mbps`, `rtt_ms`, `save_data`
  and `network_changed` are `"unavailable"` there.
- **Captive-portal detection is a heuristic.** `likely` means HTTPS failed
  (to the test server and to `cp.cloudflare.com`) while plain HTTP answered,
  which is typical of a login page but also of a firewall that blocks all HTTPS. In web forms, browsers block plain HTTP from a
  secure page, so the result there is `unknown`.
- **Reachability measures a full request, not ping.** It includes name
  lookup and connection set-up, and the server's response can't be read, so
  it only shows whether the server answered and how long that took.
- **Satellite detection relies on a list of provider network numbers.** A
  satellite service resold under another provider's network number is not
  detected.

---

## Sync delay (no plug-in needed)

How long submissions take to reach the server is a passive measure of
connectivity over the whole working day, available for every submission
already collected. SurveyCTO exports include `SubmissionDate` (when the server
received the submission). Add an `end` field (named `endtime` in the sample
form) to record when the form was completed on the device, then:

```text
sync_delay = SubmissionDate - endtime
```

- Correct for a wrong device clock with the plug-in's `clock_offset_s`
  (device minus server, in seconds): `sync_delay = SubmissionDate - (endtime - clock_offset_s)`.
- The delay reflects sending habits as well as the network. Turn on automatic
  sending in SurveyCTO Collect and tell enumerators not to hold forms back,
  otherwise a long delay may only mean the form was sent at the end of the day.
- Compare delays per facility, enumerator and day; a long delay together with
  a good speed test points to intermittent connectivity rather than a slow
  link.

---

## More resources

- **Sample form**
  [network-cell-info-sample-form.xlsx](https://github.com/PovertyAction/scto-network-plugin/releases/latest/download/network-cell-info-sample-form.xlsx)
  (latest release; source in `extras/sample-form/`) extracts every answer and metadata value and shows them in a summary note.
- **Developer documentation**
  [Instructions and resources for developing your own field plug-ins.](https://github.com/surveycto/Field-plug-in-resources)
- **User documentation**
  [How to get started using field plug-ins in your SurveyCTO form.](https://docs.surveycto.com/02-designing-forms/03-advanced-topics/06.using-field-plug-ins.html)

---

## Building from source

```bash
just build-plugin
# Validates source/, writes network-cell-info.fieldplugin.zip, validates the zip
```

Requires [just](https://github.com/casey/just), [uv](https://docs.astral.sh/uv/)
and Node.js 18+. The up-to-date zip is committed at the repository root, so you
only need to build it if you change `source/`.

### Releases

Bump `version` in `source/manifest.json`, run `just build-plugin`, and merge
to `main`. The Release workflow then tags `v<version>` and publishes a GitHub
Release with the zip, the sample form and the companion app APK attached
(built by the `Build APK` workflow and signed with IPA's key, which it reads
from IPA's Azure Key Vault), with notes generated from
the merged pull requests. A merge without a version bump publishes nothing.
A sample-form-only change needs a version bump too, to be released.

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
harness) in a browser and click _Load folder…_ to load `source/`. It can switch
between `web-collect`, `android-collect` and `ios-collect`, set
`CURRENT_ANSWER` to test resume, toggle read-only, edit parameters, and call
`clearAnswer()` / `setFocus()`. Android intents are stubbed, so the operator
fields come from the IP lookup with `isp_lookup='true'`, and are
`unavailable` otherwise.

Final checks must happen in SurveyCTO's field plug-in console (Form Designer →
_Test_ → the plug-in field → console icon) and on real devices.

The screenshots at the top of this README are made the same way:
`just screenshots` renders `source/` in the harness with Playwright and an
invented answer, and writes `extras/readme-images/*.png`. Run it after a
change to the field's look. The first time, install the browser with
`uv run --with playwright playwright install chromium`.

---

## License

Copyright 2024-2026 Innovations for Poverty Action. Licensed under the
[Apache License, Version 2.0](LICENSE). See [NOTICE](NOTICE) for included
third-party material.
