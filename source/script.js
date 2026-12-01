(function () {
  'use strict';

  var PLUGIN_VERSION = '1.4.2';

  // ── Safe accessors ─────────────────────────────────────────────────────────

  function param(key, fallback) {
    try {
      var v = (typeof getPluginParameter === 'function') ? getPluginParameter(key) : null;
      return (v != null && v !== '') ? v : fallback;
    } catch (e) { return fallback; }
  }

  function currentAnswer() {
    try { return fieldProperties.CURRENT_ANSWER || ''; } catch (e) { return ''; }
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

  function $val(id) { return document.getElementById(id); }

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
    var el = $val(id);
    if (!el) return;
    el.textContent = text;
    el.className = 'metric-value default-answer-text-size' + (isError ? ' has-error' : '');
  }

  function markLoading(id) {
    var el = $val(id);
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
      return document.documentElement.classList.contains('ios-collect')
        ? 'Not reported on iOS' : 'Not reported by device';
    }
    if (noType) return eff;
    if (noEff)  return type;
    return type + ' / ' + eff;
  }

  function detectPlatform() {
    var cl = document.documentElement.classList;
    if (cl.contains('android-collect')) return 'android';
    if (cl.contains('ios-collect'))     return 'ios';
    if (cl.contains('web-collect'))     return 'web';
    return 'unknown';
  }

  // Ping with the Cloudflare data centre it was measured to, e.g. "38 ms (LOS)"
  function fmtPing(ms, colo) {
    if (!ms || ms === 'unavailable') return 'unavailable';
    return ms + ' ms' + (colo && colo !== 'unavailable' ? ' (' + colo + ')' : '');
  }

  // ── Populate card from a stored result object ──────────────────────────────

  function populateCard(data) {
    if (!resultsCard) return;

    // SIM
    showVal('val-country',  data.sim_country      || '—');
    showVal('val-operator', data.sim_operator     || '—');
    showVal('val-opid',     data.sim_operator_id  || '—');

    // Network type
    showVal('val-type', fmtType(data.connection_type, data.effective_type));

    // Latency
    showVal('val-ping',   fmtPing(data.ping_ms, data.server_colo));
    showVal('val-jitter', data.jitter_ms && data.jitter_ms !== 'unavailable' ? data.jitter_ms + ' ms' : 'unavailable');

    // Speed
    showVal('val-download', fmtMbps(data.download_mbps));
    showVal('val-upload',   fmtMbps(data.upload_mbps));

    resultsCard.style.display = 'block';
  }

  // ── Phase 1: Carrier info ─────────────────────────────────────────────────
  // Android: try the IPA Network Info companion APK first (real MCC/MNC via
  // TelephonyManager). Falls back to IP lookup if the APK is not installed.
  // Web/iOS: IP lookup only.

  var COMPANION_INTENT = 'com.ipa.networkinfo.GET_SIM_INFO';

  var IP_LOOKUP_ENDPOINTS = [
    {
      url: 'https://ipinfo.io/json',
      parse: function (d) {
        // org: "AS20294 MTN Nigeria Communications Limited"
        var org = d.org || '';
        var asn = (org.match(/^(AS\d+)/) || [])[1] || '';
        return {
          sim_country:     d.country    || 'unavailable',
          sim_operator:    org.replace(/^AS\d+\s+/, '').trim() || 'unavailable',
          sim_operator_id: asn          || 'unavailable',
        };
      },
    },
    {
      url: 'https://ipapi.co/json/',
      parse: function (d) {
        // org: "MTN Nigeria Communications Limited" (no ASN prefix)
        return {
          sim_country:     d.country_name || d.country_code || 'unavailable',
          sim_operator:    d.org          || 'unavailable',
          sim_operator_id: d.asn          || 'unavailable',
        };
      },
    },
  ];

  function collectSimInfoIp(timeoutMs) {
    var perEndpointMs = Math.min(timeoutMs, 8000);
    var unavailable = { sim_country: 'unavailable', sim_operator: 'unavailable', sim_operator_id: 'unavailable', operator_source: 'unavailable' };

    function tryEndpoint(i) {
      if (i >= IP_LOOKUP_ENDPOINTS.length) return Promise.resolve(unavailable);
      var ep   = IP_LOOKUP_ENDPOINTS[i];
      var ctrl  = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, perEndpointMs);

      return fetch(ep.url, { cache: 'no-store', signal: ctrl.signal })
        .then(function (r) {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.json();
        })
        .then(function (data) {
          clearTimeout(timer);
          var result = ep.parse(data);
          if (result.sim_operator === 'unavailable' && result.sim_country === 'unavailable') {
            return tryEndpoint(i + 1);
          }
          // From the public IP: this is the ISP, which may differ from the SIM
          result.operator_source = 'ip';
          return result;
        })
        .catch(function () {
          clearTimeout(timer);
          return tryEndpoint(i + 1);
        });
    }

    return tryEndpoint(0);
  }

  function collectSimInfo(timeoutMs) {
    const isAndroid = document.documentElement.classList.contains('android-collect');
    if (!isAndroid || typeof launchIntent !== 'function') {
      return collectSimInfoIp(timeoutMs);
    }

    return new Promise(function (resolve) {
      try {
        launchIntent(COMPANION_INTENT, {}, function (error, result) {
          if (!error && result && result.status === 'ok') { // NOSONAR — optional chain avoided for old WebView compat
            resolve({
              sim_country:     result.sim_country      || 'unavailable',
              sim_operator:    result.sim_operator_name || 'unavailable',
              sim_operator_id: result.sim_operator      || 'unavailable',
              operator_source: 'sim',
            });
          } else {
            collectSimInfoIp(timeoutMs).then(resolve);
          }
        });
      } catch (e) {
        console.warn('[network-cell-info] companion intent unavailable:', e);
        collectSimInfoIp(timeoutMs).then(resolve);
      }
    });
  }

  // ── Phase 2: Web Network Info API ─────────────────────────────────────────

  function collectWebApi() {
    var conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
    if (!conn) {
      return { connection_type: 'unavailable', effective_type: 'unavailable', downlink_mbps: 'unavailable', rtt_ms: 'unavailable' };
    }
    return {
      connection_type: conn.type            || 'unknown',
      effective_type:  conn.effectiveType   || 'unknown',
      downlink_mbps:   conn.downlink != null ? String(conn.downlink) : 'unavailable',
      rtt_ms:          conn.rtt      != null ? String(conn.rtt)      : 'unavailable',
    };
  }

  // ── Phase 3: Ping + Jitter ────────────────────────────────────────────────
  // A warm-up request to /cdn-cgi/trace opens the TCP/TLS connection and
  // reports which Cloudflare data centre (colo) served the test, e.g. "LOS".
  // PING_PROBES timed requests then reuse the connection. Ping = median,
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

  function openConnectionGetColo(timeoutMs) {
    var ctrl  = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    return fetch(TRACE_URL, { cache: 'no-store', signal: ctrl.signal })
      .then(function (r) { return r.text(); })
      .then(function (txt) {
        clearTimeout(timer);
        var m = txt.match(/^colo=(\w+)$/m);
        return m ? m[1] : 'unavailable';
      })
      .catch(function () { clearTimeout(timer); return 'unavailable'; });
  }

  var probeSeq = 0;

  function probePingOnce(timeoutMs) {
    return new Promise(function (resolve) {
      var url   = SPEED_HOST + '/__down?bytes=0&p=' + Date.now() + '-' + (probeSeq++);
      var ctrl  = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
      var t0    = performance.now();
      var st    = '';
      fetch(url, { cache: 'no-store', signal: ctrl.signal })
        .then(function (r) { st = r.headers.get('server-timing'); return r.arrayBuffer(); })
        .then(function () {
          clearTimeout(timer);
          resolve(networkLatency(url, performance.now() - t0, st));
        })
        .catch(function () { clearTimeout(timer); resolve(null); });
    });
  }

  function median(arr) {
    var s = arr.slice().sort(function (a, b) { return a - b; });
    var m = Math.floor(s.length / 2);
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
  }

  function runPingJitter(timeoutMs) {
    var samples = [];
    var methods = {};
    var i = 0;
    var colo = 'unavailable';

    function next() {
      if (i >= PING_PROBES) {
        // Individual probes and how they were timed, kept in metadata so an
        // unusual jitter value can be traced to its cause
        var diag = {
          ping_samples: samples.map(function (v) { return Math.round(v); }).join(' ') || 'unavailable',
          ping_method:  Object.keys(methods).join(' ') || 'unavailable',
        };
        if (samples.length === 0) {
          return Promise.resolve({ ping_ms: 'unavailable', jitter_ms: 'unavailable', server_colo: colo, diag: diag });
        }
        var jitter = 0;
        for (var k = 1; k < samples.length; k++) jitter += Math.abs(samples[k] - samples[k - 1]);
        if (samples.length > 1) jitter /= (samples.length - 1);
        var med = median(samples);
        return Promise.resolve({
          ping_ms:     String(Math.round(med)),
          jitter_ms:   String(Math.round(jitter)),
          server_colo: colo,
          diag:        diag,
        });
      }
      i++;
      return probePingOnce(timeoutMs).then(function (r) {
        if (r !== null) { samples.push(r.ms); methods[r.method] = true; }
        return next();
      });
    }

    return openConnectionGetColo(timeoutMs).then(function (c) { colo = c; return next(); });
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

  // Resolves to { sample: {bytes, ms} | null, completed, progressed, stop,
  // reason }.
  //   completed:  the request finished within the time budget
  //   progressed: any data was seen moving (to tell 'insufficient_data'
  //               from 'unavailable')
  //   stop:       later chunks can't produce a sample either
  //   reason:     why there is no sample (see FAILURE_REASONS), else null
  function measureChunk(isUpload, size, maxMs) {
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
          stop: stop, reason: sample ? null : (reason || 'unknown'),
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

  // Resolves to { mbps, bytes, ms, error }. mbps is a number string, or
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
  // a buffer, e.g. antivirus HTTPS scanning), too_short, unknown.
  function runThroughput(isUpload, capBytes, durationMs) {
    var deadline   = performance.now() + durationMs;
    var samples    = [];   // excludes the warm-up chunk
    var lastRate   = null; // bytes/ms of the latest sample, warm-up included
    var requested  = 0;
    var progressed = false;
    var lastReason = null;
    var i          = 0;

    function summarise() {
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

    function next() {
      var remainingMs = deadline - performance.now();
      var size = Math.min(CHUNK_SIZES[Math.min(i, CHUNK_SIZES.length - 1)], capBytes - requested);
      if (lastRate !== null) {
        size = Math.min(size, Math.floor(lastRate * remainingMs * FIT_FRACTION));
      }
      if (remainingMs <= 0 || size < MIN_CHUNK) return Promise.resolve(summarise());
      var isWarmUp = (i === 0);
      i++;
      requested += size;
      return measureChunk(isUpload, size, remainingMs).then(function (c) {
        if (c.progressed) progressed = true;
        if (c.reason) lastReason = c.reason;
        if (c.sample) {
          lastRate = c.sample.bytes / c.sample.ms;
          if (!isWarmUp) samples.push(c.sample);
        }
        if (!c.completed || c.stop) return summarise();   // out of time, error, or no timing
        return next();
      });
    }

    return next();
  }

  function runDownload(bytes, durationMs) {
    return runThroughput(false, bytes, durationMs).then(function (r) {
      return { download_mbps: r.mbps, download_bytes: r.bytes, download_ms: r.ms, download_error: r.error };
    });
  }

  function runUpload(bytes, durationMs) {
    return runThroughput(true, bytes, durationMs).then(function (r) {
      return { upload_mbps: r.mbps, upload_bytes: r.bytes, upload_ms: r.ms, upload_error: r.error };
    });
  }

  // ── Capture orchestration ─────────────────────────────────────────────────

  function capture() {
    var doSpeed     = param('speed_test',    'true')   !== 'false';
    var speedBytes  = parseInt(param('speed_bytes',  '10000000'), 10);
    var uploadBytes = parseInt(param('upload_bytes', '5000000'),  10);
    var timeoutMs   = parseInt(param('timeout_ms',   '15000'),    10);
    var durationMs  = parseInt(param('duration_ms',  '8000'),     10);

    try { performance.clearResourceTimings(); } catch (e) {}

    setLoading(true);
    setStatus('Measuring…', 'working');
    ['val-country', 'val-operator', 'val-opid',
     'val-type', 'val-ping', 'val-jitter', 'val-download', 'val-upload'].forEach(markLoading);
    if (resultsCard) resultsCard.style.display = 'block';

    collectSimInfo(timeoutMs)
      .then(function (simInfo) {
        showVal('val-country',  simInfo.sim_country);
        showVal('val-operator', simInfo.sim_operator);
        showVal('val-opid',     simInfo.sim_operator_id);

        var webInfo = collectWebApi();
        showVal('val-type', fmtType(webInfo.connection_type, webInfo.effective_type));

        setStatus('Measuring ping…', 'working');
        return runPingJitter(timeoutMs).then(function (pingResult) {
          showVal('val-ping',   fmtPing(pingResult.ping_ms, pingResult.server_colo));
          showVal('val-jitter', pingResult.jitter_ms !== 'unavailable' ? pingResult.jitter_ms + ' ms' : 'unavailable');

          if (!doSpeed) {
            return [simInfo, webInfo, pingResult,
              { download_mbps: 'skipped', download_bytes: 'skipped', download_ms: 'skipped', download_error: 'none' },
              { upload_mbps:   'skipped', upload_bytes:   'skipped', upload_ms:   'skipped', upload_error:   'none' }];
          }
          // Run sequentially so download and upload don't compete for the link
          setStatus('Measuring download…', 'working');
          return runDownload(speedBytes, durationMs).then(function (dl) {
            showVal('val-download', fmtMbps(dl.download_mbps, dl.download_error));
            setStatus('Measuring upload…', 'working');
            return runUpload(uploadBytes, durationMs).then(function (ul) {
              return [simInfo, webInfo, pingResult, dl, ul];
            });
          });
        });
      })
      .then(function (parts) {
        var simInfo    = parts[0];
        var webInfo    = parts[1];
        var pingResult = parts[2];
        var dlResult   = parts[3];
        var ulResult   = parts[4];

        showVal('val-download', fmtMbps(dlResult.download_mbps, dlResult.download_error));
        showVal('val-upload',   fmtMbps(ulResult.upload_mbps,   ulResult.upload_error));

        var result = {
          timestamp:       new Date().toISOString(),
          plugin_version:  PLUGIN_VERSION,
          platform:        detectPlatform(),
          operator_source: simInfo.operator_source,
          sim_country:     simInfo.sim_country,
          sim_operator:    simInfo.sim_operator,
          sim_operator_id: simInfo.sim_operator_id,
          connection_type: webInfo.connection_type,
          effective_type:  webInfo.effective_type,
          downlink_mbps:   webInfo.downlink_mbps,
          rtt_ms:          webInfo.rtt_ms,
          ping_ms:         pingResult.ping_ms,
          jitter_ms:       pingResult.jitter_ms,
          server_colo:     pingResult.server_colo,
          download_mbps:   dlResult.download_mbps,
          upload_mbps:     ulResult.upload_mbps,
        };

        setAnswer(JSON.stringify(result));

        // Metadata also carries the bytes and time each speed was computed
        // from, for checking test quality (e.g. flagging very short tests).
        if (typeof setMetaData === 'function') {
          setMetaData(JSON.stringify({
            timestamp:       result.timestamp,
            plugin_version:  result.plugin_version,
            platform:        result.platform,
            operator_source: result.operator_source,
            sim_country:     result.sim_country,
            sim_operator:    result.sim_operator,
            sim_operator_id: result.sim_operator_id,
            connection_type: result.connection_type,
            effective_type:  result.effective_type,
            ping_ms:         result.ping_ms,
            jitter_ms:       result.jitter_ms,
            ping_samples:    pingResult.diag.ping_samples,
            ping_method:     pingResult.diag.ping_method,
            server_colo:     result.server_colo,
            download_mbps:   result.download_mbps,
            download_bytes:  dlResult.download_bytes,
            download_ms:     dlResult.download_ms,
            download_error:  dlResult.download_error,
            upload_mbps:     result.upload_mbps,
            upload_bytes:    ulResult.upload_bytes,
            upload_ms:       ulResult.upload_ms,
            upload_error:    ulResult.upload_error,
          }));
        }

        setStatus('Measured at ' + new Date().toLocaleTimeString(), 'success');
        setLoading(false);
      })
      .catch(function (err) {
        setStatus('Error: ' + (err.message || err), 'error');
        setLoading(false);
      });
  }

  // ── Button listener ───────────────────────────────────────────────────────

  if (btnCapture) {
    btnCapture.addEventListener('click', capture);
  }

  // ── Required globals ──────────────────────────────────────────────────────

  function clearAnswer() {
    ['val-country', 'val-operator', 'val-opid',
     'val-type', 'val-ping', 'val-jitter', 'val-download', 'val-upload'].forEach(function (id) {
      var el = $val(id);
      if (el) { el.textContent = '—'; el.className = 'metric-value default-answer-text-size'; }
    });
    if (resultsCard) resultsCard.style.display = 'none';
    setStatus('', '');
    if (typeof setMetaData === 'function') setMetaData('');
  }

  function setFocus() {
    if (btnCapture && !btnCapture.disabled) btnCapture.focus();
  }

  window.clearAnswer = clearAnswer;
  window.setFocus    = setFocus;

  // ── Resume / read-only restore ────────────────────────────────────────────

  (function restoreOnLoad() {
    var saved = currentAnswer();
    if (!saved || saved.length < 2) return;
    try {
      var data = JSON.parse(saved);
      populateCard(data);
      setStatus('Measured at ' + (data.timestamp ? new Date(data.timestamp).toLocaleTimeString() : '?'), 'success');
    } catch (e) {}
  }());

}());
