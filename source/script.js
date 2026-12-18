(function () {
  'use strict';

  var PLUGIN_VERSION = '1.7.0';

  // ── Safe accessors ─────────────────────────────────────────────────────────

  function param(key, fallback) {
    var v = getPluginParameter(key);
    return (v != null && v !== '') ? v : fallback;
  }

  // ── DOM refs ───────────────────────────────────────────────────────────────

  var btnCapture  = document.getElementById('btn-capture');
  var btnIcon     = document.getElementById('btn-icon');
  var btnText     = document.getElementById('btn-text');
  var statusMsg   = document.getElementById('status-msg');
  var resultsCard = document.getElementById('results-card');

  // Stamp version badge immediately
  var versionEl = document.getElementById('plugin-version');
  if (versionEl) versionEl.textContent = 'v' + PLUGIN_VERSION;

  var VAL_IDS = ['val-country', 'val-operator', 'val-opid', 'val-isp',
    'val-type', 'val-ping', 'val-jitter', 'val-loaded', 'val-download', 'val-upload', 'val-reach'];

  // ── Status helpers ─────────────────────────────────────────────────────────

  function setStatus(msg, type) {
    if (!statusMsg) return;
    statusMsg.textContent = msg;
    statusMsg.className = type ? ('status-' + type) : '';
  }

  function setLoading(working) {
    if (!btnCapture) return;
    btnCapture.disabled = working;
    if (btnIcon) btnIcon.classList.toggle('spinning', working);
    if (btnText) btnText.textContent = working ? 'Measuring…' : 'Measure Network';
  }

  function showVal(id, text, isError) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'metric-value default-answer-text-size' + (isError ? ' has-error' : '');
  }

  function markLoading(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.textContent = '…';
    el.className = 'metric-value default-answer-text-size loading';
  }

  // Numeric speeds get a unit; status strings (unavailable/skipped/...) don't.
  // During a capture, a failed speed also shows why, e.g.
  // "too little data to measure (no server timing)", so a screenshot from
  // the field is enough to diagnose it. (Saved answers don't store the
  // reason; it is in the plug-in metadata.)
  function fmtMbps(v, reason) {
    if (!v) return 'unavailable';
    var why = (reason && reason !== 'none') ? ' (' + reason.replace(/_/g, ' ') + ')' : '';
    if (v === 'insufficient_data') return 'too little data to measure' + why;
    return isNaN(parseFloat(v)) ? v + why : v + ' Mbps';
  }

  // iOS WebKit (Safari, SurveyCTO Collect for iOS) has no Network Information
  // API, so connection type is never available there. Say so instead of
  // showing "unavailable / unavailable". Stored values are left unchanged.
  function fmtType(type, eff) {
    var noType = !type || type === 'unavailable';
    var noEff  = !eff  || eff  === 'unavailable';
    if (noType && noEff) {
      return detectPlatform() === 'ios'
        ? 'Not reported on iOS' : 'Not reported by device';
    }
    if (noType) return eff;
    if (noEff)  return type;
    return type + ' / ' + eff;
  }

  // SurveyCTO puts the platform class on <body> (as its own baseline-text
  // plug-in reads it); the test harness puts it on <html>.
  function detectPlatform() {
    var names = ((document.body && document.body.className) || '') + ' ' +
      ((document.documentElement && document.documentElement.className) || '');
    var m = /(?:^|\s)(android|ios|web)-collect(?:\s|$)/.exec(names);
    return m ? m[1] : 'unknown';
  }

  // Ping with the Cloudflare data centre it was measured to, and packet loss
  // when any probe was lost, e.g. "38 ms (LOS), 10% lost"
  function fmtPing(ms, colo, lossPct) {
    if (!ms || ms === 'unavailable') return 'unavailable';
    return ms + ' ms' + (colo && colo !== 'unavailable' ? ' (' + colo + ')' : '') +
      (parseFloat(lossPct) > 0 ? ', ' + lossPct + '% lost' : '');
  }

  // Ping while downloading / uploading, e.g. "down 220 ms, up 340 ms"
  function fmtLoaded(down, up) {
    var f = function (v) { return isNaN(parseFloat(v)) ? v : v + ' ms'; };
    if (down === 'skipped') return 'skipped';
    return 'down ' + f(down) + ', up ' + f(up);
  }

  // Reachability of the form's own servers, e.g. "2 of 3 (example.org=fail)"
  function fmtReach(ok, detail) {
    if (ok === 'skipped') return 'not set';
    var failed = String(detail || '').split(' ').filter(function (x) { return /=fail$/.test(x); });
    return ok.replace('/', ' of ') + ' reached' + (failed.length ? ' (' + failed.join(', ') + ')' : '');
  }

  // Internet provider seen by the speed test server, e.g. "Starlink (satellite)"
  function fmtIsp(name, satellite) {
    if (name === 'skipped') return 'not looked up';
    if (!name || name === 'unavailable') return 'unavailable';
    return name + (satellite === 'true' ? ' (satellite)' : '');
  }

  // ── Populate card from a stored result object ──────────────────────────────

  function populateCard(data) {
    if (!resultsCard) return;

    // SIM
    showVal('val-country',  data.sim_country      || '—');
    showVal('val-operator', data.sim_operator     || '—');
    showVal('val-opid',     data.sim_operator_id  || '—');
    showVal('val-isp',      data.isp_name ? fmtIsp(data.isp_name, data.isp_is_satellite) : '—');

    // Network type
    showVal('val-type', fmtType(data.connection_type, data.effective_type));

    // Latency
    showVal('val-ping',   fmtPing(data.ping_ms, data.server_colo, data.ping_loss_pct));
    showVal('val-jitter', data.jitter_ms && data.jitter_ms !== 'unavailable' ? data.jitter_ms + ' ms' : 'unavailable');
    showVal('val-loaded', data.ping_loaded_down_ms ? fmtLoaded(data.ping_loaded_down_ms, data.ping_loaded_up_ms) : '—');
    showVal('val-reach',  data.reach_ok ? fmtReach(data.reach_ok, data.reach) : '—');

    // Speed
    showVal('val-download', fmtMbps(data.download_mbps));
    showVal('val-upload',   fmtMbps(data.upload_mbps));

    resultsCard.style.display = 'block';
  }

  // ── Phase 1: SIM operator and internet provider ───────────────────────────
  // SIM: on Android, the IPA Network Info companion app reads the SIM's
  // operator via TelephonyManager. Not available on iOS/web or without the app.
  //
  // Internet provider (ISP): looked up from the public IP address via
  // ipinfo.io, only when the form opts in with isp_lookup='true' (it sends
  // the device's IP address to a third party). It records the network the
  // test really went through (e.g. facility Wi-Fi or satellite), which may
  // differ from the SIM. When the SIM can't be read, the ISP also fills the
  // SIM fields (operator_source = 'ip').

  var COMPANION_INTENT = 'com.ipa.networkinfo.GET_SIM_INFO';

  // Runs fn(signal), aborting after ms, or as soon as `cancel` (the
  // capture's AbortSignal, optional) aborts. Once fn settles the timer is
  // cleared and the signal is aborted anyway: a fetch that fn didn't read
  // to the end (the no-cors checks resolve on the response headers) must
  // not keep downloading its body. So fn must read all it needs before it
  // resolves.
  function timed(ms, fn, cancel) {
    var c = new AbortController();
    var abort = function () { c.abort(); };
    var t = setTimeout(abort, ms);
    var end = function () { clearTimeout(t); abort(); };
    if (cancel) {
      if (cancel.aborted) abort(); else cancel.addEventListener('abort', abort, { once: true });
    }
    return fn(c.signal).then(function (v) { end(); return v; },
      function (e) { end(); throw e; });
  }

  // Network numbers (ASNs) of satellite internet providers. Holder names
  // checked in RIPEstat (stat.ripe.net) on 2026-12-04.
  var SATELLITE_ASNS = {
    AS14593: 'Starlink (SpaceX)',
    AS7155: 'Viasat', AS7058: 'Viasat', AS7168: 'Viasat', AS16491: 'Viasat', AS40305: 'Viasat',
    AS6621: 'HughesNet',
    AS800: 'OneWeb',
    AS39356: 'Avanti', AS328306: 'Avanti South Africa',
    AS206283: 'Yahsat', AS208428: 'Yahsat',
    AS15829: 'Eutelsat', AS29137: 'Eutelsat', AS34444: 'Eutelsat',
    AS22351: 'Intelsat',
  };

  var ISP_LOOKUP_URL = 'https://ipinfo.io/json';

  // ipinfo.io response -> ISP fields. org: "AS20294 MTN Nigeria Communications Limited"
  function parseIsp(d) {
    var org = (d && d.org) || '';
    var asn = (org.match(/^(AS\d+)/) || [])[1] || '';
    return {
      isp_country:      (d && d.country) || 'unavailable',
      isp_name:         org.replace(/^AS\d+\s+/, '').trim() || 'unavailable',
      isp_asn:          asn || 'unavailable',
      isp_is_satellite: asn ? String(!!SATELLITE_ASNS[asn]) : 'unavailable',
    };
  }

  function ispAll(v) {
    return { isp_country: v, isp_name: v, isp_asn: v, isp_is_satellite: v };
  }

  // Resolves to the ISP fields: all 'skipped' when not opted in, all
  // 'unavailable' if the lookup fails. The IP address itself is never stored.
  function collectIspInfo(enabled, timeoutMs, cancel) {
    if (!enabled) return Promise.resolve(ispAll('skipped'));
    return timed(Math.min(timeoutMs, 8000), function (signal) {
      return fetch(ISP_LOOKUP_URL, { cache: 'no-store', signal: signal }).then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      });
    }, cancel).then(parseIsp, function () { return ispAll('unavailable'); });
  }

  // How long to wait for the companion app. Its own limit, not timeout_ms
  // (a network timeout): app 1.0.0 shows a permission prompt on first
  // launch, which takes the enumerator a few seconds to answer (1.1.0
  // needs no permission and answers at once).
  var SIM_TIMEOUT_MS = 30000;

  // Resolves to the SIM fields from the companion app, or null (also after
  // SIM_TIMEOUT_MS, in case the host never calls back, and when `cancel`
  // aborts).
  function readSim(cancel) {
    if (detectPlatform() !== 'android' || typeof launchIntent !== 'function') return Promise.resolve(null);

    return new Promise(function (resolve) {
      var timer = setTimeout(function () { resolve(null); }, SIM_TIMEOUT_MS);
      var done  = function (v) { clearTimeout(timer); resolve(v); };
      if (cancel) cancel.addEventListener('abort', function () { done(null); }, { once: true });
      try {
        launchIntent(COMPANION_INTENT, {}, function (error, result) {
          if (!error && result && result.status === 'ok') { // NOSONAR — optional chain avoided for old WebView compat
            done({
              sim_country:     result.sim_country      || 'unavailable',
              sim_operator:    result.sim_operator_name || 'unavailable',
              sim_operator_id: result.sim_operator      || 'unavailable',
              operator_source: 'sim',
              // 'data' (the SIM that carries mobile data) or 'default';
              // app 1.0.0 always read the default SIM and sent no sim_source
              sim_source:      result.sim_source        || 'default',
            });
          } else {
            done(null);
          }
        });
      } catch (e) {
        console.warn('[network-cell-info] companion intent unavailable:', e);
        done(null);
      }
    });
  }

  // SIM fields filled from the ISP lookup when the SIM can't be read. A
  // lookup that found only the country (or only the name) still counts.
  function simFromIsp(isp) {
    var known = function (v) { return v !== 'unavailable' && v !== 'skipped'; };
    var ok = known(isp.isp_name) || known(isp.isp_country);
    return {
      sim_country:     ok ? isp.isp_country : 'unavailable',
      sim_operator:    ok ? isp.isp_name    : 'unavailable',
      sim_operator_id: ok ? isp.isp_asn     : 'unavailable',
      operator_source: ok ? 'ip' : 'unavailable',
    };
  }

  // ── Phase 2: Web Network Info API ─────────────────────────────────────────

  function collectWebApi() {
    var conn = navigator.connection;
    if (!conn) {
      return { connection_type: 'unavailable', effective_type: 'unavailable', downlink_mbps: 'unavailable', rtt_ms: 'unavailable', save_data: 'unavailable' };
    }
    return {
      connection_type: conn.type            || 'unknown',
      effective_type:  conn.effectiveType   || 'unknown',
      downlink_mbps:   conn.downlink != null ? String(conn.downlink) : 'unavailable',
      rtt_ms:          conn.rtt      != null ? String(conn.rtt)      : 'unavailable',
      save_data:       conn.saveData != null ? String(conn.saveData) : 'unavailable',
    };
  }

  // ── Phase 3: Ping + Jitter ────────────────────────────────────────────────
  // A warm-up request to /__down?bytes=0 opens the TCP/TLS connection; a
  // request to /cdn-cgi/trace then reports which Cloudflare data centre
  // (colo) served the test, e.g. "LOS". PING_PROBES timed requests then
  // reuse the connection. If neither the warm-up nor the trace got an
  // answer, the probes are skipped (each would only wait for its timeout).
  // Ping = median,
  // jitter = mean absolute difference between consecutive samples.
  //
  // Each probe's time excludes Cloudflare's own processing time, which the
  // server reports in its Server-Timing header (cfSpeedEdge + cfSpeedWorker).
  // That processing alone is ~25 ms and sometimes >100 ms, so leaving it in
  // inflates both ping and jitter well above what native speed test apps show.
  //
  // Server-Timing is read from the response header itself (Cloudflare lists
  // it in Access-Control-Expose-Headers), not from Resource Timing: Safari
  // may not have the Resource Timing entry ready when the response finishes,
  // which left upload with no timing at all on iOS.

  var SPEED_HOST  = 'https://speed.cloudflare.com';
  var TRACE_URL   = SPEED_HOST + '/cdn-cgi/trace';
  var PING_PROBES = 10;
  var SERVER_TIMING_NAMES = ['cfSpeedEdge', 'cfSpeedWorker'];

  // Returns the Resource Timing entry for a URL, or null.
  function timingEntry(url) {
    try {
      var list = performance.getEntriesByName(url);
      return list.length ? list[list.length - 1] : null;
    } catch (e) { return null; }
  }

  // Parses a Server-Timing header into { name: durationMs }. Several headers
  // arrive joined by ", "; descriptions are quoted and may hold commas.
  function parseServerTiming(header) {
    var out = {};
    (String(header || '').match(/(?:[^,"]|"[^"]*")+/g) || []).forEach(function (part) {
      var name = part.split(';')[0].trim();
      var dur  = /;\s*dur=([\d.]+)/.exec(part.replace(/"[^"]*"/g, '""'));
      if (name) out[name] = dur ? parseFloat(dur[1]) : 0;
    });
    return out;
  }

  // Cloudflare's reported processing time for a request, in ms
  function serverMs(header) {
    var st = parseServerTiming(header), ms = 0;
    SERVER_TIMING_NAMES.forEach(function (n) { ms += st[n] || 0; });
    return ms;
  }

  // Network-only latency of one request: request sent to first response
  // byte (Resource Timing), or the plain elapsed time when that entry isn't
  // available, minus the server's processing time from the response header.
  // Returns { ms, method } so the method can be recorded for diagnosis.
  function networkLatency(url, elapsedMs, serverTimingHeader) {
    var e = timingEntry(url);
    var useRt = !!(e && e.requestStart && e.responseStart);
    var span  = useRt ? e.responseStart - e.requestStart : elapsedMs;
    return {
      ms:     Math.max(span - serverMs(serverTimingHeader), 1),
      method: useRt ? 'resource' : 'elapsed',
    };
  }

  // Reads the trace response ("key=value" lines). Only colo (data centre),
  // loc (country of the client IP), ts (server time, Unix seconds), http
  // (protocol, e.g. http/2, http/3) and tls (version) are kept; the client
  // IP it also contains is ignored.
  function parseTrace(txt, receivedAtMs) {
    var get = function (k) {
      var m = String(txt || '').match(new RegExp('^' + k + '=(.+)$', 'm'));
      return m ? m[1].trim() : '';
    };
    var ts = parseFloat(get('ts'));
    var ok = !isNaN(ts) && ts > 0;
    return {
      server_colo:    get('colo') || 'unavailable',
      trace_country:  get('loc')  || 'unavailable',
      server_time:    ok ? new Date(ts * 1000).toISOString() : 'unavailable',
      // Device clock minus server clock, in seconds (positive = device ahead)
      clock_offset_s: ok ? String(Math.round(receivedAtMs / 1000 - ts)) : 'unavailable',
      http_protocol:  get('http') || 'unavailable',
      tls_version:    get('tls')  || 'unavailable',
    };
  }

  // Connection set-up times from a Resource Timing entry: DNS lookup, TCP
  // connect, and the TLS handshake part of connect, in ms. All 'unavailable'
  // if the entry is missing or the server doesn't allow detailed timing.
  // connection_reused = 'true' when an already open connection was used;
  // the set-up times are then 'reused' (they would be 0 and say nothing
  // about the network).
  // Why set-up times or Resource Timing ping may be missing: 'missing' (no
  // entry: the WebView may handle requests itself), 'no_detail' (entry
  // without timings: origin or Timing-Allow-Origin problem) or 'full'.
  function timingDetail(e) {
    if (!e) return 'missing';
    return e.requestStart ? 'full' : 'no_detail';
  }

  function setupTimings(e) {
    if (!e || !e.requestStart) {
      return { dns_ms: 'unavailable', connect_ms: 'unavailable', tls_ms: 'unavailable', connection_reused: 'unavailable' };
    }
    if (e.connectEnd - e.connectStart === 0) {
      return { dns_ms: 'reused', connect_ms: 'reused', tls_ms: 'reused', connection_reused: 'true' };
    }
    var r = function (v) { return String(Math.max(0, Math.round(v))); };
    return {
      dns_ms:            r(e.domainLookupEnd - e.domainLookupStart),
      connect_ms:        r(e.connectEnd - e.connectStart),
      tls_ms:            e.secureConnectionStart > 0 ? r(e.connectEnd - e.secureConnectionStart) : '0',
      connection_reused: 'false',
    };
  }

  var probeSeq = 0;

  // Opens the connection with an empty /__down request (the endpoint that
  // allows detailed Resource Timing, so set-up times can be read), then
  // fetches the trace over it. Each request gets its own timeoutMs.
  // Resolves to { trace, warmUrl, answered }: the trace fields, the warm-up
  // URL (its Resource Timing entry is read later, see runPingJitter) and
  // whether either request got an answer.
  function openConnectionGetTrace(timeoutMs, cancel) {
    var warmUrl = SPEED_HOST + '/__down?bytes=0&w=' + Date.now() + '-' + (probeSeq++);
    var warmOk  = false;
    var out     = function (trace, traceOk) { return { trace: trace, warmUrl: warmUrl, answered: warmOk || traceOk }; };
    return timed(timeoutMs, function (signal) {
      return fetch(warmUrl, { cache: 'no-store', signal: signal }).then(function (r) { return r.arrayBuffer(); });
    }, cancel)
      .then(function () { warmOk = true; }, function () {})
      .then(function () {
        return timed(timeoutMs, function (signal) {
          return fetch(TRACE_URL, { cache: 'no-store', signal: signal }).then(function (r) { return r.text(); });
        }, cancel);
      })
      .then(function (txt) { return out(parseTrace(txt, Date.now()), true); },
        function () { return out(parseTrace('', 0), false); });
  }

  // One ping probe. Resolves to { ms, method }, or null if it got no answer.
  function probePingOnce(timeoutMs, cancel) {
    var url = SPEED_HOST + '/__down?bytes=0&p=' + Date.now() + '-' + (probeSeq++);
    var t0  = performance.now();
    var st  = '';
    return timed(timeoutMs, function (signal) {
      return fetch(url, { cache: 'no-store', signal: signal })
        .then(function (r) { st = r.headers.get('server-timing'); return r.arrayBuffer(); });
    }, cancel).then(function () { return networkLatency(url, performance.now() - t0, st); },
      function () { return null; });
  }

  function median(arr) {
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  // Packet loss in percent, or 'unavailable' if no probe got an answer
  // (offline or blocked: loss can't be told apart from no connection).
  function lossPct(sent, received) {
    return received > 0 ? String(Math.round((sent - received) / sent * 100)) : 'unavailable';
  }

  // Resolves to { ping_ms, jitter_ms, ping_loss_pct, trace, diag }.
  function runPingJitter(timeoutMs, cancel) {
    var samples = [];
    var methods = {};
    var i = 0;
    var trace, warmUrl;

    function next() {
      if (i >= PING_PROBES) {
        // Set-up times are read only now: Safari may not have the warm-up
        // request's Resource Timing entry ready when its response finishes
        var warmEntry = timingEntry(warmUrl);
        Object.assign(trace, setupTimings(warmEntry));
        // Individual probes and how they were timed, kept in metadata so an
        // unusual jitter value can be traced to its cause
        var diag = {
          ping_samples:  samples.map(function (v) { return Math.round(v); }).join(' ') || 'unavailable',
          ping_method:   Object.keys(methods).join(' ') || 'unavailable',
          ping_received: String(samples.length),
          timing_detail: timingDetail(warmEntry),
        };
        var out = { ping_ms: 'unavailable', jitter_ms: 'unavailable', ping_loss_pct: lossPct(PING_PROBES, samples.length), trace: trace, diag: diag };
        if (samples.length > 0) {
          var jitter = 0;
          for (var k = 1; k < samples.length; k++) jitter += Math.abs(samples[k] - samples[k - 1]);
          if (samples.length > 1) jitter /= (samples.length - 1);
          out.ping_ms   = String(Math.round(median(samples)));
          out.jitter_ms = String(Math.round(jitter));
        }
        return Promise.resolve(out);
      }
      i++;
      return probePingOnce(timeoutMs, cancel).then(function (r) {
        if (r !== null) { samples.push(r.ms); methods[r.method] = true; }
        return next();
      });
    }

    return openConnectionGetTrace(timeoutMs, cancel).then(function (t) {
      trace = t.trace;
      warmUrl = t.warmUrl;
      if (!t.answered) i = PING_PROBES;   // server unreachable: skip the probes
      return next();
    });
  }

  // ── Phase 4/5: Throughput (download / upload) ─────────────────────────────
  // Each direction runs as a series of requests ("chunks"): 100 kB, 1 MB,
  // then 2.5 MB repeated, until the byte cap or the time budget
  // (`duration_ms`) runs out. Once a speed is known, each chunk is also sized
  // to finish in the time left, so the last one isn't cut off. Each chunk
  // yields at most one sample: bytes moved over the time they took.
  //
  // Download sample: progress-event deltas, from the first progress event
  // (the baseline: connection set-up and server processing are already over)
  // to the last byte. If the time budget ends (or the request fails) first,
  // the window runs to that moment, so time spent stalled counts. A window shorter than MIN_SAMPLE_MS is rejected: browsers space
  // progress events ~50 ms apart, so a shorter window means the bytes came
  // out of a buffer in one burst, not off the network. (Seen in testing with
  // antivirus HTTPS scanning, which holds the whole response, then releases
  // it in a few ms; the same applies to any proxy that buffers responses.)
  //
  // Upload sample: the server's own receive time for the body (Server-Timing
  // header, cfSpeedWorker, on /__up), measured from when the body starts arriving to
  // when it has all arrived. Checked against curl --limit-rate at 2, 4 and
  // 8 Mbps: it matched client-side transfer time to within ~20 ms. Browser
  // upload progress events are NOT used: they count bytes handed to the
  // phone's send buffer, and in testing reported a 4 MB body finished after
  // 150 ms while the server took ~1 s to receive it. An upload cut off by the
  // time budget gives no sample, since how much of it arrived is unknown.
  //
  // No sample is estimated (e.g. by subtracting a ping RTT from total time).
  // The first (100 kB) chunk is a warm-up dominated by TCP slow start and is
  // never used. If the remaining samples add up to less than MIN_TOTAL_MS the
  // result is 'insufficient_data'.

  var CHUNK_SIZES   = [100000, 1000000, 2500000];
  var MIN_CHUNK     = 10000;
  var MIN_SAMPLE_MS = 50;    // one XHR progress interval
  var MIN_TOTAL_MS  = 150;   // three progress intervals
  var FIT_FRACTION = 0.7;   // size the next chunk to use 70% of the time left
  var STABLE_MS     = 2000;  // early stop: at least this much measured time...
  var STABLE_DIFF   = 0.10;  // ...and the last two sample rates within 10%

  // True when a direction's speed has settled: enough measured time, and the
  // last two samples agree. Used to stop early and save data on fast links.
  function isStable(samples) {
    var n = samples.length, total = 0;
    samples.forEach(function (s) { total += s.ms; });
    if (n < 2 || total < STABLE_MS) return false;
    var a = samples[n - 1].bytes / samples[n - 1].ms, b = samples[n - 2].bytes / samples[n - 2].ms;
    return Math.abs(a - b) / b < STABLE_DIFF;
  }

  // Resolves to { sample: {bytes, ms} | null, completed, progressed, stop,
  // reason, ended }.
  //   completed:  the request finished within the time budget
  //   progressed: any data was seen moving (to tell 'insufficient_data'
  //               from 'unavailable')
  //   stop:       later chunks can't produce a sample either
  //   reason:     why there is no sample (see FAILURE_REASONS), else null
  //   ended:      why the request ended early (e.g. 'timed_out'), even if
  //               a partial sample was kept; null if it completed normally
  function measureChunk(isUpload, size, maxMs, cancel) {
    return new Promise(function (resolve) {
      var url = isUpload
        ? SPEED_HOST + '/__up?r=' + Date.now() + '-' + (probeSeq++)
        : SPEED_HOST + '/__down?bytes=' + size + '&r=' + Date.now() + '-' + (probeSeq++);
      var xhr    = new XMLHttpRequest();
      var tFirst = null, bFirst = 0, tLast = null, bLast = 0;
      var progressed = false;
      var done   = false;
      var timer;

      function downloadSample() {
        var db = bLast - bFirst, dt = tLast - tFirst;
        return (tFirst !== null && db > 0 && dt >= MIN_SAMPLE_MS) ? { bytes: db, ms: dt } : null;
      }

      function uploadSample() {
        var header = '';
        try { header = xhr.getResponseHeader('server-timing'); } catch (e) {}
        var ms = parseServerTiming(header).cfSpeedWorker || 0;
        return ms > 0 ? { bytes: size, ms: ms } : null;
      }

      function finish(completed, reason) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        var sample = null, stop = false;
        if (isUpload) {
          if (completed) {
            sample = uploadSample();
            stop = !sample;   // Server-Timing header missing: no upload sample
            if (!sample) reason = 'no_server_timing';
          }
        } else {
          // Cut off by the deadline or an error: the window runs to now, so
          // a stall after the last progress event counts against the speed.
          if (!completed && tFirst !== null) tLast = performance.now();
          sample = downloadSample();
          if (!sample && !reason) reason = tFirst === null ? 'no_progress' : 'burst';
        }
        resolve({
          sample: sample, completed: completed, progressed: progressed || completed,
          stop: stop, reason: sample ? null : (reason || 'unknown'), ended: reason || null,
        });
      }

      if (isUpload) {
        xhr.upload.onprogress = function (e) { if (e.loaded > 0) progressed = true; };
      } else {
        xhr.onprogress = function (e) {
          var now = performance.now();
          if (e.loaded > 0) progressed = true;
          if (tFirst === null) { tFirst = now; bFirst = e.loaded; }
          tLast = now;
          bLast = e.loaded;
        };
      }

      xhr.onload = function () {
        var ok = xhr.status >= 200 && xhr.status < 300;
        if (ok && !isUpload && tFirst !== null) {
          // The last bytes may not have fired a progress event
          tLast = performance.now();
          bLast = (xhr.response && xhr.response.byteLength) || bLast;
        }
        finish(ok, ok ? null : 'http_' + xhr.status);
      };
      xhr.onerror   = function () { finish(false, 'network_error'); };
      xhr.ontimeout = function () { finish(false, 'timed_out'); };

      timer = setTimeout(function () {
        finish(false, 'timed_out');
        try { xhr.abort(); } catch (e) {}
      }, maxMs);

      // clearAnswer() during the capture: stop the transfer, send nothing more
      var onCancel = function () {
        finish(false, 'cancelled');
        try { xhr.abort(); } catch (e) {}
      };
      if (cancel) {
        if (cancel.aborted) { finish(false, 'cancelled'); return; }
        cancel.addEventListener('abort', onCancel, { once: true });
      }

      try {
        if (isUpload) {
          xhr.open('POST', url);
          xhr.setRequestHeader('Content-Type', 'application/octet-stream');
          xhr.send(new Uint8Array(size));
        } else {
          xhr.open('GET', url);
          xhr.responseType = 'arraybuffer';
          xhr.send();
        }
      } catch (e) {
        finish(false, 'send_failed');
      }
    });
  }

  // Resolves to { <prefix>_mbps, _bytes, _ms, _error } with prefix
  // 'download' or 'upload'. mbps is a number string, or
  // 'insufficient_data' (data moved but too little was measured) or
  // 'unavailable' (no data moved: offline, blocked or server error).
  // error is 'none' with a speed, else one of FAILURE_REASONS: the last
  // reason a chunk gave no sample, or 'too_short' if the samples were valid
  // but added up to less than MIN_TOTAL_MS.
  //
  // FAILURE_REASONS: network_error (request failed, e.g. CORS or offline),
  // http_<status>, timed_out, send_failed, no_server_timing (upload
  // finished but the Server-Timing header was missing), no_progress (no
  // download progress events), burst (download data arrived all at once from
  // a buffer, e.g. antivirus HTTPS scanning), too_short, server_unreachable
  // (the test server didn't answer the ping phase, so no transfer was
  // tried), cancelled (clearAnswer() during the capture; never stored),
  // unknown.
  // Combines a direction's samples into { mbps, bytes, ms, error }.
  function summarise(samples, progressed, lastReason) {
    var t = { bytes: 0, ms: 0 };
    samples.forEach(function (s) { t.bytes += s.bytes; t.ms += s.ms; });
    if (t.ms < MIN_TOTAL_MS || t.bytes <= 0) {
      var status = progressed ? 'insufficient_data' : 'unavailable';
      return { mbps: status, bytes: status, ms: status, error: lastReason || 'too_short' };
    }
    return {
      mbps:  (t.bytes * 8 / (t.ms / 1000) / 1e6).toFixed(2),
      bytes: String(t.bytes),
      ms:    String(Math.round(t.ms)),
      error: 'none',
    };
  }

  // onWarm (optional) is called once the warm-up chunk is done.
  function runThroughput(isUpload, capBytes, durationMs, earlyStop, onWarm, cancel) {
    var prefix     = isUpload ? 'upload' : 'download';
    var deadline   = performance.now() + durationMs;
    var samples    = [];   // excludes the warm-up chunk
    var lastRate   = null; // bytes/ms of the latest sample, warm-up included
    var requested  = 0;
    var progressed = false;
    var lastReason = null;
    var i          = 0;

    // stop: why the direction ended: 'stable' (early stop), 'cap' (byte cap
    // reached), 'time' (duration_ms used up) or 'error'
    function done(stop) {
      var r = summarise(samples, progressed, lastReason), out = {};
      r.stop = stop;
      ['mbps', 'bytes', 'ms', 'error', 'stop'].forEach(function (k) { out[prefix + '_' + k] = r[k]; });
      return out;
    }

    function next() {
      var remainingMs = deadline - performance.now();
      var size = Math.min(CHUNK_SIZES[Math.min(i, CHUNK_SIZES.length - 1)], capBytes - requested);
      // Fit the chunk to the time left, but never below MIN_CHUNK: on a slow
      // link a small chunk cut off by the deadline still beats stopping early
      if (lastRate !== null) {
        size = Math.min(size, Math.max(MIN_CHUNK, Math.floor(lastRate * remainingMs * FIT_FRACTION)));
      }
      if (capBytes - requested < MIN_CHUNK) return Promise.resolve(done('cap'));
      if (remainingMs <= 0) return Promise.resolve(done('time'));
      var isWarmUp = (i === 0);
      i++;
      requested += size;
      return measureChunk(isUpload, size, remainingMs, cancel).then(function (c) {
        if (c.progressed) progressed = true;
        if (c.reason) lastReason = c.reason;
        if (c.sample) {
          lastRate = c.sample.bytes / c.sample.ms;
          if (!isWarmUp) samples.push(c.sample);
        }
        if (isWarmUp && onWarm) onWarm();
        if (!c.completed || c.stop) return done(c.ended === 'timed_out' ? 'time' : 'error');
        if (earlyStop && isStable(samples)) return done('stable');
        return next();
      });
    }

    return next();
  }

  // ── Latency under load, captive portal, reachability ──────────────────────

  var LOADED_PROBE_GAP_MS = 250;

  // Runs ping probes, one after another, while a download or upload is in
  // progress. A link that is fine when idle but slow when busy
  // ("bufferbloat") shows up here. start(onWarm) starts the transfer and
  // returns its promise; only probes started after the warm-up chunk (TCP
  // slow start, link not yet busy) count. Probes still in flight when the
  // transfer ends are ignored. Resolves to the transfer's result with
  // <prefix>_ms (median), <prefix>_n (probe count) and <prefix>_method
  // (how the probes were timed, as in ping_method) added.
  //
  // Over HTTP/1.1 the transfer keeps the open connection busy, so a probe
  // has to open a second one. That happens during the warm-up chunk, whose
  // probes don't count; later probes reuse it. Timed by 'elapsed' (no
  // Resource Timing entry), a probe that did open a connection includes the
  // handshakes, which is why the method is recorded.
  function pingDuring(start, timeoutMs, prefix, cancel) {
    var samples = [], methods = {}, running = true, warm = false;
    var work = start(function () { warm = true; });
    (function loop() {
      if (!running) return;
      var counts = warm;
      probePingOnce(timeoutMs, cancel).then(function (r) {
        if (running && counts && r !== null) { samples.push(r.ms); methods[r.method] = true; }
        if (running) setTimeout(loop, LOADED_PROBE_GAP_MS);
      });
    }());
    return work.then(function (result) {
      running = false;
      result[prefix + '_ms'] = samples.length ? String(Math.round(median(samples))) : 'unavailable';
      result[prefix + '_n']  = String(samples.length);
      result[prefix + '_method'] = Object.keys(methods).join(' ') || 'unavailable';
      return result;
    }, function (e) { running = false; throw e; });
  }

  var PORTAL_CHECK_PATH = '://cp.cloudflare.com/generate_204';

  // The speed test server didn't answer over HTTPS at all: no trace and no
  // ping probe came back.
  function httpsFailed(ping) {
    return ping.trace.server_colo === 'unavailable' && ping.diag.ping_received === '0';
  }

  // Captive portal (e.g. a Wi-Fi login page), from the plain-HTTP and HTTPS
  // checks (each 'answered', 'failed', or 'not_needed' when the speed test
  // server answered over HTTPS):
  //   'no'      the speed test server answered, or HTTPS works to another
  //             host (only the speed test server is blocked)
  //   'offline' the device reports no network
  //   'likely'  plain HTTP answers but HTTPS doesn't: a login page answers
  //             plain HTTP itself (or redirects to a page that does) and
  //             breaks HTTPS
  //   'unknown' otherwise (no internet, or HTTP blocked too, e.g. by
  //             mixed-content rules in web forms)
  function portalStatus(online, http, https) {
    if (http === 'not_needed' || https === 'answered') return 'no';
    if (online === false) return 'offline';
    if (http === 'answered') return 'likely';
    return 'unknown';
  }

  // One portal check request. Resolves to 'answered' or 'failed'. no-cors
  // hides the status and requires redirects to be followed, so a 204 and a
  // portal page can't be told apart: any answer counts.
  function httpCheck(scheme, timeoutMs, cancel) {
    return timed(Math.min(timeoutMs, 8000), function (signal) {
      return fetch(scheme + PORTAL_CHECK_PATH, { mode: 'no-cors', cache: 'no-store', signal: signal });
    }, cancel).then(function () { return 'answered'; }, function () { return 'failed'; });
  }

  var INVALID_TARGET = 'invalid';

  // Up to 5 entries from the `targets` parameter (separated by spaces or
  // commas). Each is an http(s) URL with any user:password@ removed (fetch
  // refuses URLs that carry credentials), or INVALID_TARGET for an entry
  // that isn't an http(s) URL, so a mistake in the form shows up as
  // "invalid=fail" instead of going unnoticed.
  function parseTargets(v) {
    return String(v || '').split(/[\s,]+/).filter(Boolean).slice(0, 5).map(function (u) {
      try {
        var x = new URL(u);
        if (!/^https?:$/.test(x.protocol)) return INVALID_TARGET;
        x.username = '';
        x.password = '';
        return x.href;
      } catch (e) { return INVALID_TARGET; }
    });
  }

  // Stored name of a target: host[:port] only, never user:password@
  function hostOf(url) {
    try { return new URL(url).host; } catch (e) { return INVALID_TARGET; }
  }

  // Times one request to a target. The response isn't readable (no-cors:
  // no status, no body), so "reached" means something answered at that
  // address, with any status (a 502 from a proxy counts too), and the time
  // is the full request (DNS, connection and response), not ping.
  // A failed request also adds "host=<error name>/<ms>" to `errors`
  // (optional), e.g. AbortError/10000 = timed out, TypeError/300 = refused
  // at once, to tell a slow server from a request the WebView blocked.
  function reachOne(url, timeoutMs, cancel, errors) {
    if (url === INVALID_TARGET) return Promise.resolve(INVALID_TARGET + '=fail');
    var host = hostOf(url);
    var t0   = performance.now();
    var ms   = function () { return Math.round(performance.now() - t0); };
    return timed(Math.min(timeoutMs, 10000), function (signal) {
      return fetch(url, { mode: 'no-cors', cache: 'no-store', signal: signal });
    }, cancel).then(function () { return host + '=' + ms(); },
      function (e) {
        if (errors) errors.push(host + '=' + ((e && e.name) || 'Error') + '/' + ms());
        return host + '=fail';
      });
  }

  // Behind a Wi-Fi login page (captive_portal 'likely') the page itself
  // answers plain-HTTP requests to any address, so an http:// target that
  // "answered" was not reached: it is marked as failed. https:// targets
  // need no correction (a login page can't answer for them).
  function reachResults(results, targets, portal) {
    if (portal !== 'likely') return results;
    return results.map(function (r, i) {
      return /^http:/i.test(targets[i]) ? hostOf(targets[i]) + '=fail' : r;
    });
  }

  // ["a.org=120", "b.org=fail"] -> { reach: 'a.org=120 b.org=fail', reach_ok: '1/2' }
  function summariseReach(results) {
    if (!results.length) return { reach: 'skipped', reach_ok: 'skipped' };
    var ok = results.filter(function (x) { return !/=fail$/.test(x); }).length;
    return { reach: results.join(' '), reach_ok: ok + '/' + results.length };
  }

  // Resolves to one "host=ms" / "host=fail" string per target
  function runReach(targets, timeoutMs, cancel, errors) {
    return Promise.all(targets.map(function (u) { return reachOne(u, timeoutMs, cancel, errors); }));
  }

  // Whether to start another run. Only a first run that got no answer at
  // all stops the repeats: after a good run, a later failed one must not
  // end them early, or one brief outage would leave a tie that medianField
  // reports as a failure.
  function moreRuns(runs, repeats) {
    return runs.length < repeats && !httpsFailed(runs[0].ping);
  }

  // ── Capture orchestration ─────────────────────────────────────────────────

  // Median of the numeric values, formatted with `digits` decimals, when
  // most runs gave a number. Otherwise (e.g. 1 of 3 runs measured) returns
  // the last non-numeric value, so failed runs aren't hidden.
  function medianField(values, digits) {
    var nums = values.map(parseFloat).filter(function (v) { return !isNaN(v); });
    if (nums.length * 2 <= values.length) {
      return values.filter(function (v) { return isNaN(parseFloat(v)); }).pop();
    }
    return median(nums).toFixed(digits);
  }

  // Browser engine version, to explain missing fields, e.g. "Chrome 120.0.6099.230"
  function webviewVersion(ua) {
    var m = /Chrome\/([\d.]+)/.exec(ua) || /Version\/([\d.]+).*Safari/.exec(ua);
    if (!m) return 'unavailable';
    return (m[0].indexOf('Chrome') === 0 ? 'Chrome ' : 'Safari ') + m[1];
  }

  // Number of captures since the field was last cleared, from the previous
  // metadata (kept across save and resume).
  function nextCaptureCount() {
    return (parseInt(readMeta().capture_count, 10) || 0) + 1;
  }

  // The plug-in metadata as an object ({} if there is none)
  function readMeta() {
    try { return JSON.parse(getMetaData() || '{}') || {}; } catch (e) { return {}; }
  }

  // Watches for a change of connection type (e.g. Wi-Fi to cellular) during
  // the capture. stop() returns 'true', 'false' or 'unavailable'.
  function watchNetwork() {
    var conn = navigator.connection;
    if (!conn || !conn.type || !conn.addEventListener) return { stop: function () { return 'unavailable'; } };
    var start = conn.type, changed = false;
    var onChange = function () { if (conn.type !== start) changed = true; };
    conn.addEventListener('change', onChange);
    return {
      stop: function () {
        conn.removeEventListener('change', onChange);
        return String(changed || conn.type !== start);
      },
    };
  }

  // Speed fields of a run that made no transfer
  function noSpeed(v, error, stop) {
    return {
      download_mbps: v, download_bytes: v, download_ms: v, download_error: error, download_stop: stop,
      upload_mbps:   v, upload_bytes:   v, upload_ms:   v, upload_error:   error, upload_stop:   stop,
      ping_loaded_down_ms: v, ping_loaded_up_ms: v, ping_loaded_down_n: '0', ping_loaded_up_n: '0',
      ping_loaded_down_method: v, ping_loaded_up_method: v,
    };
  }

  var SKIPPED     = noSpeed('skipped', 'none', 'skipped');                   // speed_test='false'
  var UNREACHABLE = noSpeed('unavailable', 'server_unreachable', 'error');   // httpsFailed()

  // The running capture's AbortController. clearAnswer() aborts it: every
  // request of that capture stops, later ones fail without being sent, and
  // the capture must not write its result.
  var captureAbort = null;

  // trigger: 'tap' (button) or 'auto' (auto='true' on first display)
  function capture(trigger) {
    if (btnCapture && btnCapture.disabled) return;   // already measuring
    var cancel      = (captureAbort = new AbortController()).signal;
    var doSpeed     = param('speed_test',    'true')   !== 'false';
    var earlyStop   = param('early_stop',    'true')   !== 'false';
    var ispLookup   = param('isp_lookup',    'false')  === 'true';
    var speedBytes  = parseInt(param('speed_bytes',  '10000000'), 10);
    var uploadBytes = parseInt(param('upload_bytes', '5000000'),  10);
    var timeoutMs   = parseInt(param('timeout_ms',   '15000'),    10);
    var durationMs  = parseInt(param('duration_ms',  '8000'),     10);
    var repeats     = Math.min(Math.max(parseInt(param('repeats', '1'), 10) || 1, 1), 3);
    var targets     = parseTargets(param('targets', ''));
    var captureCount = nextCaptureCount();
    var network     = watchNetwork();
    var runs        = [];
    var reachErrors = [];
    // Leaving the field ends an unfinished capture without an answer
    var stay        = trigger === 'auto' ? ' Stay on this screen.' : '';

    // Room for the loaded-ping probes (default buffer is 250 entries)
    try { performance.clearResourceTimings(); performance.setResourceTimingBufferSize(1000); } catch (e) {}

    // Mark an automatic capture as started, so a field that is shown again
    // before it finished (enumerator left and came back, or the host redrew
    // the field after the companion app) doesn't start another on its own
    if (trigger === 'auto') {
      setMetaData(JSON.stringify({ capture_count: String(captureCount - 1), auto_started: 'true' }));
    }

    setLoading(true);
    setStatus('Measuring…' + stay, 'working');
    VAL_IDS.forEach(markLoading);
    if (resultsCard) resultsCard.style.display = 'block';

    // Progress updates, dropped once clearAnswer() has cancelled this capture
    var live   = function () { return !cancel.aborted; };
    var status = function (msg, type) { if (live()) setStatus(msg, type); };
    var show   = function (id, text) { if (live()) showVal(id, text); };

    function label(what, k) {
      return 'Measuring ' + what + (repeats > 1 ? ' (run ' + k + ' of ' + repeats + ')' : '') + '…' + stay;
    }

    // One run: ping, then download, then upload (sequential, so they don't
    // compete for the link)
    function runOnce(k) {
      status(label('ping', k), 'working');
      return runPingJitter(timeoutMs, cancel).then(function (ping) {
        show('val-ping',   fmtPing(ping.ping_ms, ping.trace.server_colo, ping.ping_loss_pct));
        show('val-jitter', ping.jitter_ms !== 'unavailable' ? ping.jitter_ms + ' ms' : 'unavailable');
        if (!doSpeed) return { ping: ping, speed: SKIPPED };
        // No answer from the test server: a transfer would only use up
        // duration_ms twice before failing as well
        if (httpsFailed(ping)) return { ping: ping, speed: UNREACHABLE };
        status(label('download', k), 'working');
        return pingDuring(function (onWarm) {
          return runThroughput(false, speedBytes, durationMs, earlyStop, onWarm, cancel);
        }, timeoutMs, 'ping_loaded_down', cancel).then(function (dl) {
          show('val-download', fmtMbps(dl.download_mbps, dl.download_error));
          status(label('upload', k), 'working');
          return pingDuring(function (onWarm) {
            return runThroughput(true, uploadBytes, durationMs, earlyStop, onWarm, cancel);
          }, timeoutMs, 'ping_loaded_up', cancel).then(function (ul) {
            show('val-upload', fmtMbps(ul.upload_mbps, ul.upload_error));
            show('val-loaded', fmtLoaded(dl.ping_loaded_down_ms, ul.ping_loaded_up_ms));
            return { ping: ping, speed: Object.assign({}, dl, ul) };
          });
        });
      });
    }

    // See moreRuns() for when further runs are skipped
    function runAll(k) {
      if (cancel.aborted) throw new Error('cancelled');
      return runOnce(k).then(function (r) {
        runs.push(r);
        return moreRuns(runs, repeats) ? runAll(k + 1) : runs;
      });
    }

    Promise.all([readSim(cancel), collectIspInfo(ispLookup, timeoutMs, cancel)])
      .then(function (both) {
        var isp     = both[1];
        var simInfo = both[0] || simFromIsp(isp);
        show('val-country',  simInfo.sim_country);
        show('val-operator', simInfo.sim_operator);
        show('val-opid',     simInfo.sim_operator_id);
        show('val-isp',      fmtIsp(isp.isp_name, isp.isp_is_satellite));

        var webInfo = collectWebApi();
        show('val-type', fmtType(webInfo.connection_type, webInfo.effective_type));

        return runAll(1).then(function () {
          var check = httpsFailed(runs[0].ping);
          var none  = Promise.resolve('not_needed');
          if (targets.length) status('Checking servers…', 'working');
          return Promise.all([
            check ? httpCheck('http', timeoutMs, cancel) : none,
            check ? httpCheck('https', timeoutMs, cancel) : none,
            runReach(targets, timeoutMs, cancel, reachErrors),
          ]);
        }).then(function (extra) { return [simInfo, isp, webInfo, extra[0], extra[1], extra[2]]; });
      })
      .then(function (parts) {
        var simInfo = parts[0], isp = parts[1], webInfo = parts[2];
        var portalHttp = parts[3], portalHttps = parts[4];
        var networkChanged = network.stop();
        if (cancel.aborted) return;   // cleared while measuring
        var last = runs[runs.length - 1];
        // Trace and set-up times from the first run whose trace succeeded
        // (a later run reuses the connection, so its set-up times are 'reused')
        var tr = (runs.filter(function (r) { return r.ping.trace.server_colo !== 'unavailable'; })[0] || runs[0]).ping.trace;
        var portal = portalStatus(navigator.onLine, portalHttp, portalHttps);
        var reach  = summariseReach(reachResults(parts[5], targets, portal));
        var col = function (f) { return runs.map(f); };
        var pingMs = medianField(col(function (r) { return r.ping.ping_ms; }), 0);
        var jitMs  = medianField(col(function (r) { return r.ping.jitter_ms; }), 0);
        var lossP  = medianField(col(function (r) { return r.ping.ping_loss_pct; }), 0);
        var dlMbps = medianField(col(function (r) { return r.speed.download_mbps; }), 2);
        var ulMbps = medianField(col(function (r) { return r.speed.upload_mbps; }), 2);
        var ldDown = medianField(col(function (r) { return r.speed.ping_loaded_down_ms; }), 0);
        var ldUp   = medianField(col(function (r) { return r.speed.ping_loaded_up_ms; }), 0);

        showVal('val-ping',     fmtPing(pingMs, tr.server_colo, lossP));
        showVal('val-jitter',   jitMs !== 'unavailable' ? jitMs + ' ms' : 'unavailable');
        showVal('val-download', fmtMbps(dlMbps, last.speed.download_error));
        showVal('val-upload',   fmtMbps(ulMbps, last.speed.upload_error));
        showVal('val-loaded',   fmtLoaded(ldDown, ldUp));
        showVal('val-reach',    fmtReach(reach.reach_ok, reach.reach));

        var result = {
          timestamp:        new Date().toISOString(),
          plugin_version:   PLUGIN_VERSION,
          platform:         detectPlatform(),
          operator_source:  simInfo.operator_source,
          sim_country:      simInfo.sim_country,
          sim_operator:     simInfo.sim_operator,
          sim_operator_id:  simInfo.sim_operator_id,
          connection_type:  webInfo.connection_type,
          effective_type:   webInfo.effective_type,
          downlink_mbps:    webInfo.downlink_mbps,
          rtt_ms:           webInfo.rtt_ms,
          ping_ms:          pingMs,
          jitter_ms:        jitMs,
          server_colo:      tr.server_colo,
          download_mbps:    dlMbps,
          upload_mbps:      ulMbps,
          isp_name:         isp.isp_name,
          isp_asn:          isp.isp_asn,
          isp_country:      isp.isp_country,
          isp_is_satellite: isp.isp_is_satellite,
          ping_loss_pct:    lossP,
          server_time:      tr.server_time,
          clock_offset_s:   tr.clock_offset_s,
          network_changed:  networkChanged,
          save_data:        webInfo.save_data,
          capture_count:    String(captureCount),
          capture_trigger:  trigger,
          ping_loaded_down_ms: ldDown,
          ping_loaded_up_ms:   ldUp,
          dns_ms:           tr.dns_ms,
          connect_ms:       tr.connect_ms,
          tls_ms:           tr.tls_ms,
          http_protocol:    tr.http_protocol,
          tls_version:      tr.tls_version,
          captive_portal:   portal,
          reach:            reach.reach,
          reach_ok:         reach.reach_ok,
        };

        setAnswer(JSON.stringify(result));

        // Metadata also carries how each value was measured: the ping probes,
        // the bytes, time, stop and failure reason behind each speed (last
        // run), and every run's values when repeats > 1. Answer fields last,
        // so medians win over the last run's values.
        setMetaData(JSON.stringify(Object.assign({}, last.ping.diag, last.speed, {
          trace_country:   tr.trace_country,
          connection_reused: tr.connection_reused,
          portal_http:     portalHttp,
          portal_https:    portalHttps,
          webview_version: webviewVersion(navigator.userAgent || ''),
          repeats:         String(repeats),
          ping_runs:       col(function (r) { return r.ping.ping_ms; }).join(' '),
          download_runs:   col(function (r) { return r.speed.download_mbps; }).join(' '),
          upload_runs:     col(function (r) { return r.speed.upload_mbps; }).join(' '),
          // Diagnostics for Collect's WebView (see timingDetail, reachOne)
          reach_errors:    targets.length ? (reachErrors.join(' ') || 'none') : 'skipped',
          page_protocol:   (typeof location !== 'undefined' && location.protocol) || 'unavailable',
          sim_source:      simInfo.sim_source || 'unavailable',
        }, result)));

        var portalMsg = portal === 'likely' ? '. Wi-Fi login page suspected: open a browser to sign in, then measure again.' : '';
        setStatus('Measured at ' + new Date().toLocaleTimeString() + portalMsg, portalMsg ? 'error' : 'success');
        setLoading(false);
      })
      .catch(function (err) {
        network.stop();
        if (cancel.aborted) return;
        setStatus('Error: ' + (err.message || err), 'error');
        setLoading(false);
      });
  }

  // ── Button listener ───────────────────────────────────────────────────────

  if (btnCapture) {
    btnCapture.addEventListener('click', function () { capture('tap'); });
  }

  // ── Required globals ──────────────────────────────────────────────────────

  function clearAnswer() {
    if (captureAbort) captureAbort.abort();   // stops a capture still running
    setLoading(false);
    VAL_IDS.forEach(function (id) {
      var el = document.getElementById(id);
      if (el) { el.textContent = '—'; el.className = 'metric-value default-answer-text-size'; }
    });
    if (resultsCard) resultsCard.style.display = 'none';
    setStatus('', '');
    setMetaData('');
  }

  function setFocus() {
    if (btnCapture && !btnCapture.disabled) btnCapture.focus();
  }

  window.clearAnswer = clearAnswer;
  window.setFocus    = setFocus;

  // ── Resume / read-only restore ────────────────────────────────────────────

  (function restoreOnLoad() {
    var saved = fieldProperties.CURRENT_ANSWER || '';
    if (!saved || saved.length < 2) return;
    try {
      var data = JSON.parse(saved);
      populateCard(data);
      setStatus('Measured at ' + (data.timestamp ? new Date(data.timestamp).toLocaleTimeString() : '?'), 'success');
    } catch (e) {}
  }());

  // ── Automatic capture ─────────────────────────────────────────────────────
  // With auto='true', measure as soon as the field is first shown (no tap).
  // Only when there is no answer yet and the field is editable, so going back
  // to the field or resuming a form never re-measures on its own.
  // And only once: if an automatic capture was started here before and left
  // no answer (see auto_started in capture()), the enumerator is asked to tap.
  if (param('auto', 'false') === 'true' && btnCapture && !(fieldProperties.CURRENT_ANSWER || '')) {
    if (readMeta().auto_started === 'true') {
      setStatus('Measurement did not finish. Tap Measure Network.', 'error');
    } else {
      capture('auto');
    }
  }

  // Pure helpers, exposed only when a test runner sets __NCI_TEST__
  if (window.__NCI_TEST__) {
    window.__nci = {
      parseServerTiming: parseServerTiming, serverMs: serverMs, median: median, summarise: summarise,
      parseTrace: parseTrace, lossPct: lossPct, isStable: isStable, medianField: medianField,
      parseIsp: parseIsp, simFromIsp: simFromIsp, webviewVersion: webviewVersion, runThroughput: runThroughput,
      setupTimings: setupTimings, portalStatus: portalStatus, parseTargets: parseTargets,
      summariseReach: summariseReach, fmtLoaded: fmtLoaded, fmtReach: fmtReach,
      fmtIsp: fmtIsp, hostOf: hostOf, httpsFailed: httpsFailed, pingDuring: pingDuring,
      timed: timed, runPingJitter: runPingJitter, readSim: readSim, moreRuns: moreRuns,
      reachResults: reachResults, reachOne: reachOne, detectPlatform: detectPlatform,
      timingDetail: timingDetail,
    };
  }

}());
