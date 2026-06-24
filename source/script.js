// ─── Constants and helpers ───────────────────────────────────────────────────

var SPEED_TEST_URL = 'https://speed.cloudflare.com/__down?bytes=500000';
var DEFAULT_TIMEOUT_MS = 15000;
var DEFAULT_SPEED_BYTES = 500000;

var KEY_LABELS = {
  timestamp:        'Captured at',
  connection_type:  'Connection type',
  effective_type:   'Network generation',
  downlink_mbps:    'Estimated downlink (Mbps)',
  rtt_ms:           'Estimated RTT (ms)',
  speed_mbps:       'Measured speed (Mbps)',
  wifi_ssid:        'Wi-Fi network',
  wifi_dbm:         'Wi-Fi signal (dBm)',
  cell_dbm:         'Cell signal (dBm)',
  operator:         'Operator'
};

function unavailable() { return 'unavailable'; }

function safeGet(obj, key) {
  try { return (obj && obj[key] != null) ? String(obj[key]) : unavailable(); }
  catch (e) { return unavailable(); }
}

// ─── populateTable ────────────────────────────────────────────────────────────

function populateTable(result) {
  var tbody = document.getElementById('results-table');
  if (!tbody) return;
  tbody.innerHTML = '';
  var container = document.getElementById('results-container');
  if (container) container.style.display = 'block';

  Object.keys(KEY_LABELS).forEach(function(key) {
    if (!(key in result)) return;
    var tr = document.createElement('tr');
    var tdLabel = document.createElement('td');
    tdLabel.textContent = KEY_LABELS[key];
    var tdValue = document.createElement('td');
    tdValue.className = 'default-answer-text-size';
    tdValue.textContent = result[key];
    tr.appendChild(tdLabel);
    tr.appendChild(tdValue);
    tbody.appendChild(tr);
  });
}

// ─── Resume / read-only state on load ────────────────────────────────────────

(function restoreOnLoad() {
  var saved = (typeof fieldProperties !== 'undefined')
              ? fieldProperties.CURRENT_ANSWER : '';
  if (saved && saved.length > 2) {
    try {
      populateTable(JSON.parse(saved));
    } catch (e) { /* ignore malformed */ }
  }
  if (typeof fieldProperties !== 'undefined' && fieldProperties.READONLY) {
    var btn = document.getElementById('btn-capture');
    if (btn) btn.style.display = 'none';
  }
})();

// ─── Phase 1: Web API ────────────────────────────────────────────────────────

function collectWebApi() {
  var conn = navigator.connection
             || navigator.mozConnection
             || navigator.webkitConnection
             || null;
  return {
    connection_type: safeGet(conn, 'type'),
    effective_type:  safeGet(conn, 'effectiveType'),
    downlink_mbps:   safeGet(conn, 'downlink'),
    rtt_ms:          safeGet(conn, 'rtt')
  };
}

// ─── Phase 2: Speed test ─────────────────────────────────────────────────────

function runSpeedTest(bytes, timeoutMs, callback) {
  var url = SPEED_TEST_URL.replace('500000', String(bytes || DEFAULT_SPEED_BYTES));
  var controller = new AbortController();
  var timer = setTimeout(function() { controller.abort(); }, timeoutMs);
  var t0 = Date.now();
  fetch(url, { signal: controller.signal, cache: 'no-store' })
    .then(function(res) { return res.blob(); })
    .then(function(blob) {
      clearTimeout(timer);
      var elapsed = (Date.now() - t0) / 1000;
      var mbps = ((blob.size * 8) / elapsed / 1e6).toFixed(2);
      callback(null, mbps);
    })
    .catch(function(err) {
      clearTimeout(timer);
      callback(err.name === 'AbortError' ? 'timeout' : err.message, null);
    });
}

// ─── Phase 3: Android intent ─────────────────────────────────────────────────

function collectAndroidIntent(callback) {
  var empty = {
    wifi_ssid: unavailable(),
    wifi_dbm:  unavailable(),
    cell_dbm:  unavailable(),
    operator:  unavailable()
  };

  if (!document.documentElement.classList.contains('android-collect')) {
    return callback(null, empty);
  }
  if (typeof launchIntent !== 'function') {
    return callback(null, empty);
  }

  launchIntent(
    'android.intent.action.MAIN',
    { 'package': 'com.wilysis.cellinfolite' },
    function(error, result) {
      // NCIL has no documented intent API; error is expected. Degrade gracefully.
      var extras = (result && typeof result === 'object') ? result : {};
      callback(null, {
        wifi_ssid: safeGet(extras, 'wifi_ssid'),
        wifi_dbm:  safeGet(extras, 'wifi_dbm'),
        cell_dbm:  safeGet(extras, 'cell_dbm'),
        operator:  safeGet(extras, 'operator')
      });
    }
  );
}

// ─── Capture button handler ───────────────────────────────────────────────────

document.getElementById('btn-capture').addEventListener('click', function() {
  var btn = document.getElementById('btn-capture');
  var statusEl = document.getElementById('status-msg');
  btn.disabled = true;
  statusEl.className = '';
  statusEl.textContent = 'Capturing…';

  var webData = collectWebApi();
  var speedEnabled = (typeof getPluginParameter === 'function')
                     ? getPluginParameter('speed_test') !== 'false'
                     : true;
  var speedBytes = parseInt(
    (typeof getPluginParameter === 'function' ? getPluginParameter('speed_bytes') : null)
    || DEFAULT_SPEED_BYTES, 10);
  var timeoutMs  = parseInt(
    (typeof getPluginParameter === 'function' ? getPluginParameter('timeout_ms') : null)
    || DEFAULT_TIMEOUT_MS, 10);

  function finish(speedMbps, androidData) {
    var now = new Date();
    var result = Object.assign(
      { timestamp: now.toISOString() },
      webData,
      { speed_mbps: speedMbps },
      androidData
    );
    setAnswer(JSON.stringify(result));
    populateTable(result);
    statusEl.textContent = 'Captured at '
      + ('0' + now.getHours()).slice(-2) + ':'
      + ('0' + now.getMinutes()).slice(-2);
    statusEl.className = 'status-success';
    btn.disabled = false;
  }

  function afterSpeed(speedMbps) {
    collectAndroidIntent(function(err, androidData) {
      finish(speedMbps, androidData);
    });
  }

  if (speedEnabled) {
    runSpeedTest(speedBytes, timeoutMs, function(err, mbps) {
      afterSpeed(err ? ('error: ' + err) : mbps);
    });
  } else {
    afterSpeed('disabled');
  }
});

// ─── Required globals ────────────────────────────────────────────────────────

function clearAnswer() {
  var tbody = document.getElementById('results-table');
  if (tbody) tbody.innerHTML = '';
  var container = document.getElementById('results-container');
  if (container) container.style.display = 'none';
  var statusEl = document.getElementById('status-msg');
  if (statusEl) { statusEl.textContent = ''; statusEl.className = ''; }
}

function setFocus() {
  var btn = document.getElementById('btn-capture');
  if (btn && !btn.disabled) btn.focus();
}
