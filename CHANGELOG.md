# Changelog

What changed in each version of the Network Cell Info plug-in, newest first.
Every answer stores the version that took it in `plugin_version`, so you can
match your data to this list.

"Data note" marks a change that affects how values compare across versions.

## 1.6.0 (not yet released)

### Added

- `auto` parameter: measure as soon as the field is first shown, without a
  tap. It never re-measures an existing answer, and it starts only once: if
  the enumerator leaves before it finishes, the field asks for a tap on
  return. `capture_trigger` records `tap` or `auto`.
- Ping while the download and upload run: `ping_loaded_down_ms`,
  `ping_loaded_up_ms`. Much higher than `ping_ms` means the link slows badly
  when busy.
- Connection set-up times: `dns_ms`, `connect_ms`, `tls_ms`.
- Protocol details: `http_protocol`, `tls_version`.
- Captive portal check: `captive_portal` (`no`, `likely`, `offline`,
  `unknown`), with an on-screen warning when a Wi-Fi login page is likely.
- `targets` parameter: check whether up to 5 of your own servers answer.
  Results in `reach` and `reach_ok`.
- Results card rows for ping under load and servers reached.
- README: how to measure sync delay from submission times.

### Changed

- When the test server does not answer at all, the capture ends in seconds
  instead of minutes: ping probes, download and upload are skipped and the
  speeds are `unavailable` (`download_error` = `server_unreachable`).
- Clearing the field during a measurement stops all its requests, so no
  mobile data is spent on a discarded result.
- Reading the SIM from the companion app has its own 30 s limit instead of
  using `timeout_ms`.

### Fixed

- With `repeats` above 1, one failed run after a good one no longer turns
  the whole result into `unavailable`.
- A plain `http://` target behind a Wi-Fi login page is no longer counted as
  reached.
- `targets` accepts commas as well as spaces, and shows a wrong entry as
  `invalid=fail` instead of dropping it silently.

## 1.5.0 (2026-12-04)

### Added

- Internet provider, stored separately from the SIM: `isp_name`, `isp_asn`,
  `isp_country`, `isp_is_satellite`. Off by default; turn it on with
  `isp_lookup='true'` (it sends the device's public IP address to ipinfo.io).
  The IP address itself is never stored.
- `ping_loss_pct`, `server_time`, `clock_offset_s`, `network_changed`,
  `save_data`, `capture_count`.
- `early_stop` parameter (on by default): stop a direction once the speed
  has settled, to save data on fast links.
- `repeats` parameter (1 to 3): run the test several times and store the
  median. Each run's values are kept in the metadata.
- Metadata: `ping_received`, `download_stop`, `upload_stop`,
  `trace_country`, `webview_version`.
- Results card: internet provider row, packet loss next to ping.
- README rewritten for public readers, with a privacy and data use section.
- Sample form: GPS point and a calculate field for every new value.

### Changed

- The SIM fields fall back to the internet provider only after a successful
  lookup (`operator_source` = `ip`).
- Label and hint follow the text direction of their language.

## 1.4.3 (2026-12-04)

No change to measurements or stored values.

### Changed

- Repository prepared for public release under the Apache License 2.0
  (previously MIT).
- The plug-in is built with `just build-plugin`, tested with SurveyCTO's own
  test harness, and checked automatically on every pull request.

## 1.4.2 (2026-12-01)

### Fixed

- iPhone (Safari and SurveyCTO Collect for iOS): upload always reported "too
  little data", and ping and jitter read several times too high. **Data
  note:** treat iOS ping, jitter and upload from 1.4.0 as unreliable.

### Added

- Why a speed is missing: `download_error` and `upload_error` in the
  metadata, also shown on the card during a capture, so a screenshot from
  the field is enough to diagnose it.
- Metadata: `ping_samples`, `ping_method`.

Version 1.4.1 was never distributed.

## 1.4.0 (2026-12-01)

**Data note:** results from before 1.4.0 used a different method and are not
directly comparable with later versions.

### Changed

- Ping and jitter no longer include the test server's own processing time
  (about 25 ms to over 100 ms per request). Ten probes instead of five.
- Upload speed is taken from the server's own receive time. Before, it was
  read from the browser's progress events, which report data as sent before
  it has left the device.
- Download and upload run as a series of chunks until the data cap or
  `duration_ms` is used up. The first, small chunk is not counted.
- Speeds are only ever measured, never estimated. Too little data gives
  `insufficient_data` (replacing `timeout`); no data moved gives
  `unavailable`.

### Added

- `plugin_version`, `platform`, `operator_source`, `server_colo`.
- Metadata: `download_bytes`, `download_ms`, `upload_bytes`, `upload_ms`.
- Sample form: a calculate field for each stored value.

### Fixed

- README examples for extracting values now use `item-at()`; the earlier
  `regex()` examples stored `true` instead of the value.

## 1.3.1 (2026-11-19)

### Fixed

- The speed test timed one small request from start to finish, so connection
  set-up dominated the result (5 Mbps where another test showed 29 Mbps on
  the same link). It now times only the data transfer.
- Download and upload ran at the same time and competed for the link. They
  now run one after the other.
- Ping and jitter included connection set-up. A warm-up request is now
  discarded, and ping is the median of the probes.

### Changed

- New defaults: `speed_bytes` 10 MB, `upload_bytes` 5 MB.
- New `duration_ms` parameter (default 8000): on slow links the speed is
  computed from the data moved so far instead of reporting a timeout.
- The connection type row shows "Not reported on iOS" where the device does
  not report it. Stored values are unchanged.

## 1.2.0 (2026-07-09)

### Added

- Companion Android app that reads the SIM's country, operator name and
  operator code. Without the app, the plug-in falls back to a lookup from
  the IP address.

## 1.1.0 (2026-06-30)

### Changed

- Improved results card.

### Fixed

- Missing SIM information.

## 1.0.0 (2026-06-24)

- First version.
