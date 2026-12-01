(function () {
  'use strict';

  var PLUGIN_VERSION = '1.4.0';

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

  // Numeric speeds get a unit; status strings (unavailable/timeout/skipped) don't
  function fmtMbps(v) {
    if (!v) return 'unavailable';
    return isNaN(parseFloat(v)) ? v : v + ' Mbps';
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

  // Network-only latency of one request: time from sending the request to
  // the first response byte, minus the server's reported processing time.
  // Falls back to the plain elapsed time when Resource Timing is missing.
  function networkLatency(url, elapsedMs) {
    var e = timingEntry(url);
    if (!e || !e.requestStart || !e.responseStart) return elapsedMs;
    return Math.max(e.responseStart - e.requestStart - serverMs(e), 1);
  }

  // Cloudflare's reported processing time for a request, in ms
  function serverMs(entry) {
    var ms = 0;
    (entry.serverTiming || []).forEach(function (st) {
      if (SERVER_TIMING_NAMES.indexOf(st.name) !== -1) ms += st.duration || 0;
    });
    return ms;
  }

  function warmUp(timeoutMs) {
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
      fetch(url, { cache: 'no-store', signal: ctrl.signal })
        .then(function (r) { return r.arrayBuffer(); })
        .then(function () {
          clearTimeout(timer);
          resolve(networkLatency(url, performance.now() - t0));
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
    var i = 0;
    var colo = 'unavailable';

    function next() {
      if (i >= PING_PROBES) {
        if (samples.length === 0) {
          return Promise.resolve({ ping_ms: 'unavailable', jitter_ms: 'unavailable', rtt: null, server_colo: colo });
        }
        var jitter = 0;
        for (var k = 1; k < samples.length; k++) jitter += Math.abs(samples[k] - samples[k - 1]);
        if (samples.length > 1) jitter /= (samples.length - 1);
        var med = median(samples);
        return Promise.resolve({
          ping_ms:     String(Math.round(med)),
          jitter_ms:   String(Math.round(jitter)),
          rtt:         med,
          server_colo: colo,
        });
      }
      i++;
      return probePingOnce(timeoutMs).then(function (ms) {
        if (ms !== null) samples.push(ms);
        return next();
      });
    }

    return warmUp(timeoutMs).then(function (c) { colo = c; return next(); });
  }

  // ── Phase 4/5: Throughput (download / upload) ─────────────────────────────
  // Each direction runs as a series of requests ("chunks") of growing size,
  // CHUNK_SIZES then the last size repeated, until the byte cap or the time
  // budget (`duration_ms`) runs out. The first small chunk is a warm-up: it
  // gives slow links a quick reading and is left out of the result whenever
  // a later chunk was measured. Speed = total bytes / total measured time
  // across the chunks used, i.e. sustained throughput, not one burst.
  //
  // Download: the clock for each chunk runs from its first progress event to
  // its last byte, so request set-up and server processing are excluded.
  //
  // Upload: XHR upload progress events can't be used for timing. They count
  // bytes handed to the phone's send buffer, not bytes the server received;
  // in testing a single event reported a whole 4 MB body "sent" after 150 ms
  // while the server took ~1 s to receive it. Instead each chunk is timed
  // from Resource Timing: requestStart (request sent) to responseStart (the
  // server has received everything and replied), minus one round trip.
  // Server-Timing is NOT subtracted here: for /__up, cfSpeedWorker is the
  // time the server spent receiving the body, i.e. the transfer itself.
  // Without Resource Timing: send to load, minus one round trip.

  var MIN_WINDOW_MS = 150;
  var CHUNK_SIZES   = [100000, 1000000, 2500000];
  var MIN_CHUNK     = 10000;

  // Resolves to { bytes, ms, completed } or null when nothing was measured.
  function measureChunk(isUpload, size, maxMs, rttMs) {
    return new Promise(function (resolve) {
      var xhr    = new XMLHttpRequest();
      var source = isUpload ? xhr.upload : xhr;
      var tStart = performance.now();
      var tFirst = null, bFirst = 0, tLast = null, bLast = 0;
      var done   = false;
      var timer;

      function result(bytes, ms, completed) {
        return (bytes > 0 && ms > 0) ? { bytes: bytes, ms: ms, completed: completed } : null;
      }

      var url = isUpload
        ? SPEED_HOST + '/__up?r=' + Date.now() + '-' + (probeSeq++)
        : SPEED_HOST + '/__down?bytes=' + size + '&r=' + Date.now() + '-' + (probeSeq++);

      function finishLoaded() {
        var now = performance.now();
        if (isUpload) {
          var e    = timingEntry(url);
          var span = (e && e.requestStart && e.responseStart)
            ? e.responseStart - e.requestStart
            : now - tStart;
          return result(size, Math.max(span - (rttMs || 0), span * 0.25), true);
        }
        if (tFirst !== null && (now - tFirst) >= MIN_WINDOW_MS) {
          return result(size - bFirst, now - tFirst, true);
        }
        // Too few progress events: total time minus one round trip
        var elapsed = now - tStart;
        return result(size, Math.max(elapsed - (rttMs || 0), elapsed * 0.25), true);
      }

      function finish(loaded) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        if (loaded) return resolve(finishLoaded());
        // Stopped early: use the bytes moved so far
        if (tFirst !== null && (tLast - tFirst) >= MIN_WINDOW_MS) {
          return resolve(result(bLast - bFirst, tLast - tFirst, false));
        }
        resolve(null);
      }

      source.onprogress = function (e) {
        var now = performance.now();
        if (tFirst === null) { tFirst = now; bFirst = e.loaded; }
        tLast = now;
        bLast = e.loaded;
      };

      xhr.onload = function () {
        finish(xhr.status >= 200 && xhr.status < 300);
      };
      xhr.onerror   = function () { finish(false); };
      xhr.ontimeout = function () { finish(false); };

      timer = setTimeout(function () {
        finish(false);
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
        finish(false);
      }
    });
  }

  // Resolves to { mbps, bytes, ms }. mbps is a number string, or 'timeout'
  // (data moved but too little to measure) or 'unavailable' (no data moved).
  function runThroughput(isUpload, capBytes, durationMs, rttMs) {
    var deadline  = performance.now() + durationMs;
    var chunks    = [];
    var sent      = 0;
    var i         = 0;

    function summarise() {
      var used = chunks.length > 1 ? chunks.slice(1) : chunks;   // drop warm-up
      // An upload stopped mid-way still has unsent bytes in the send buffer
      // counted as sent, so prefer completed upload chunks when there are any.
      if (isUpload) {
        var whole = used.filter(function (c) { return c.completed; });
        if (whole.length) used = whole;
      }
      var bytes = 0, ms = 0;
      used.forEach(function (c) { bytes += c.bytes; ms += c.ms; });
      if (!bytes || !ms) {
        return { mbps: sent > 0 ? 'timeout' : 'unavailable', bytes: 'unavailable', ms: 'unavailable' };
      }
      return {
        mbps:  (bytes * 8 / (ms / 1000) / 1e6).toFixed(2),
        bytes: String(bytes),
        ms:    String(Math.round(ms)),
      };
    }

    function next() {
      var remainingMs = deadline - performance.now();
      var size = Math.min(CHUNK_SIZES[Math.min(i, CHUNK_SIZES.length - 1)], capBytes - sent);
      if (remainingMs < MIN_WINDOW_MS || size < MIN_CHUNK) return Promise.resolve(summarise());
      i++;
      sent += size;
      return measureChunk(isUpload, size, remainingMs, rttMs).then(function (c) {
        if (c) chunks.push(c);
        if (!c || !c.completed) return summarise();   // error or out of time
        return next();
      });
    }

    return next();
  }

  function runDownload(bytes, durationMs, rttMs) {
    return runThroughput(false, bytes, durationMs, rttMs).then(function (r) {
      return { download_mbps: r.mbps, download_bytes: r.bytes, download_ms: r.ms };
    });
  }

  function runUpload(bytes, durationMs, rttMs) {
    return runThroughput(true, bytes, durationMs, rttMs).then(function (r) {
      return { upload_mbps: r.mbps, upload_bytes: r.bytes, upload_ms: r.ms };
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
              { download_mbps: 'skipped', download_bytes: 'skipped', download_ms: 'skipped' },
              { upload_mbps:   'skipped', upload_bytes:   'skipped', upload_ms:   'skipped' }];
          }
          // Run sequentially so download and upload don't compete for the link
          setStatus('Measuring download…', 'working');
          return runDownload(speedBytes, durationMs, pingResult.rtt).then(function (dl) {
            showVal('val-download', fmtMbps(dl.download_mbps));
            setStatus('Measuring upload…', 'working');
            return runUpload(uploadBytes, durationMs, pingResult.rtt).then(function (ul) {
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

        showVal('val-download', fmtMbps(dlResult.download_mbps));
        showVal('val-upload',   fmtMbps(ulResult.upload_mbps));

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
            server_colo:     result.server_colo,
            download_mbps:   result.download_mbps,
            download_bytes:  dlResult.download_bytes,
            download_ms:     dlResult.download_ms,
            upload_mbps:     result.upload_mbps,
            upload_bytes:    ulResult.upload_bytes,
            upload_ms:       ulResult.upload_ms,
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
