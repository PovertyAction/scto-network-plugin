(function () {
  'use strict';

  var PLUGIN_VERSION = '1.2.0';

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

  // ── Populate card from a stored result object ──────────────────────────────

  function populateCard(data) {
    if (!resultsCard) return;

    // SIM
    showVal('val-country',  data.sim_country      || '—');
    showVal('val-operator', data.sim_operator     || '—');
    showVal('val-opid',     data.sim_operator_id  || '—');

    // Network type
    var type = data.connection_type || '';
    var eff  = data.effective_type  || '';
    showVal('val-type', type && eff ? type + ' / ' + eff : (type || eff || 'unknown'));

    // Latency
    showVal('val-ping',   data.ping_ms   && data.ping_ms   !== 'unavailable' ? data.ping_ms   + ' ms' : 'unavailable');
    showVal('val-jitter', data.jitter_ms && data.jitter_ms !== 'unavailable' ? data.jitter_ms + ' ms' : 'unavailable');

    // Speed
    function fmtSpeed(v, unit) {
      return v && v !== 'unavailable' && v !== 'skipped' ? v + ' ' + unit : (v || 'unavailable');
    }
    showVal('val-download', fmtSpeed(data.download_mbps, 'Mbps'));
    showVal('val-upload',   fmtSpeed(data.upload_mbps,   'Mbps'));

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
    var unavailable = { sim_country: 'unavailable', sim_operator: 'unavailable', sim_operator_id: 'unavailable' };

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

  // ── Phase 3: Ping + Jitter (5 sequential 1-byte fetches) ──────────────────

  var PING_URL    = 'https://speed.cloudflare.com/__down?bytes=1';
  var PING_PROBES = 5;

  function probePingOnce(timeoutMs) {
    return new Promise(function (resolve) {
      var ctrl  = new AbortController();
      var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
      var t0    = performance.now();
      fetch(PING_URL, { cache: 'no-store', signal: ctrl.signal })
        .then(function (r) { return r.arrayBuffer(); })
        .then(function () { clearTimeout(timer); resolve(performance.now() - t0); })
        .catch(function () { clearTimeout(timer); resolve(null); });
    });
  }

  function runPingJitter(timeoutMs) {
    var samples = [];
    var i = 0;

    function next() {
      if (i >= PING_PROBES) {
        if (samples.length === 0) return Promise.resolve({ ping_ms: 'unavailable', jitter_ms: 'unavailable' });
        var mean     = samples.reduce(function (a, b) { return a + b; }, 0) / samples.length;
        var variance = samples.reduce(function (a, b) { return a + Math.pow(b - mean, 2); }, 0) / samples.length;
        return Promise.resolve({ ping_ms: String(Math.round(mean)), jitter_ms: String(Math.round(Math.sqrt(variance))) });
      }
      i++;
      return probePingOnce(timeoutMs).then(function (ms) {
        if (ms !== null) samples.push(ms);
        return next();
      });
    }

    return next();
  }

  // ── Phase 4: Download speed ───────────────────────────────────────────────

  function runDownload(bytes, timeoutMs) {
    var ctrl  = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    var t0    = performance.now();

    return fetch('https://speed.cloudflare.com/__down?bytes=' + bytes, { cache: 'no-store', signal: ctrl.signal })
      .then(function (r) { return r.arrayBuffer(); })
      .then(function (buf) {
        clearTimeout(timer);
        var elapsed = (performance.now() - t0) / 1000;
        return { download_mbps: ((buf.byteLength * 8) / elapsed / 1e6).toFixed(2) };
      })
      .catch(function (err) {
        clearTimeout(timer);
        return { download_mbps: err.name === 'AbortError' ? 'timeout' : 'unavailable' };
      });
  }

  // ── Phase 5: Upload speed ─────────────────────────────────────────────────

  function runUpload(bytes, timeoutMs) {
    var ctrl  = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    var t0    = performance.now();

    return fetch('https://speed.cloudflare.com/__up', {
      method: 'POST', body: new Uint8Array(bytes), cache: 'no-store', signal: ctrl.signal,
      headers: { 'Content-Type': 'application/octet-stream' },
    })
      .then(function (r) { return r.text(); })
      .then(function () {
        clearTimeout(timer);
        var elapsed = (performance.now() - t0) / 1000;
        return { upload_mbps: ((bytes * 8) / elapsed / 1e6).toFixed(2) };
      })
      .catch(function (err) {
        clearTimeout(timer);
        return { upload_mbps: err.name === 'AbortError' ? 'timeout' : 'unavailable' };
      });
  }

  // ── Capture orchestration ─────────────────────────────────────────────────

  function capture() {
    var doSpeed     = param('speed_test',    'true')   !== 'false';
    var speedBytes  = parseInt(param('speed_bytes',  '500000'), 10);
    var uploadBytes = parseInt(param('upload_bytes', '200000'), 10);
    var timeoutMs   = parseInt(param('timeout_ms',   '15000'),  10);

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
        showVal('val-type',
          webInfo.connection_type && webInfo.effective_type
            ? webInfo.connection_type + ' / ' + webInfo.effective_type
            : webInfo.connection_type || webInfo.effective_type || 'unknown');

        setStatus('Measuring ping…', 'working');
        return runPingJitter(timeoutMs).then(function (pingResult) {
          showVal('val-ping',   pingResult.ping_ms   !== 'unavailable' ? pingResult.ping_ms   + ' ms' : 'unavailable');
          showVal('val-jitter', pingResult.jitter_ms !== 'unavailable' ? pingResult.jitter_ms + ' ms' : 'unavailable');

          if (!doSpeed) {
            return [simInfo, webInfo, pingResult, { download_mbps: 'skipped' }, { upload_mbps: 'skipped' }];
          }
          setStatus('Measuring speed…', 'working');
          return Promise.all([runDownload(speedBytes, timeoutMs), runUpload(uploadBytes, timeoutMs)])
            .then(function (speeds) { return [simInfo, webInfo, pingResult, speeds[0], speeds[1]]; });
        });
      })
      .then(function (parts) {
        var simInfo    = parts[0];
        var webInfo    = parts[1];
        var pingResult = parts[2];
        var dlResult   = parts[3];
        var ulResult   = parts[4];

        showVal('val-download',
          dlResult.download_mbps !== 'unavailable' && dlResult.download_mbps !== 'skipped'
            ? dlResult.download_mbps + ' Mbps' : dlResult.download_mbps);
        showVal('val-upload',
          ulResult.upload_mbps !== 'unavailable' && ulResult.upload_mbps !== 'skipped'
            ? ulResult.upload_mbps + ' Mbps' : ulResult.upload_mbps);

        var result = {
          timestamp:       new Date().toISOString(),
          sim_country:     simInfo.sim_country,
          sim_operator:    simInfo.sim_operator,
          sim_operator_id: simInfo.sim_operator_id,
          connection_type: webInfo.connection_type,
          effective_type:  webInfo.effective_type,
          downlink_mbps:   webInfo.downlink_mbps,
          rtt_ms:          webInfo.rtt_ms,
          ping_ms:         pingResult.ping_ms,
          jitter_ms:       pingResult.jitter_ms,
          download_mbps:   dlResult.download_mbps,
          upload_mbps:     ulResult.upload_mbps,
        };

        setAnswer(JSON.stringify(result));

        if (typeof setMetaData === 'function') {
          setMetaData(JSON.stringify({
            timestamp:       result.timestamp,
            sim_country:     result.sim_country,
            sim_operator:    result.sim_operator,
            sim_operator_id: result.sim_operator_id,
            connection_type: result.connection_type,
            effective_type:  result.effective_type,
            ping_ms:         result.ping_ms,
            jitter_ms:       result.jitter_ms,
            download_mbps:   result.download_mbps,
            upload_mbps:     result.upload_mbps,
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
