// Project checks that the SurveyCTO validator does not cover.
// Usage: node test/check.mjs   (Node 18+, no dependencies)
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = (f) => readFileSync(new URL(`../source/${f}`, import.meta.url), 'utf8');
const script = src('script.js');

// 1. Version in script.js matches manifest.json (devices cache by version)
const manifest = JSON.parse(src('manifest.json'));
const m = script.match(/PLUGIN_VERSION\s*=\s*'([^']+)'/);
assert.ok(m, 'PLUGIN_VERSION not found in script.js');
assert.equal(m[1], manifest.version, 'PLUGIN_VERSION must equal manifest.json version');

// 2. DOM ids script.js depends on
const template = src('template.html');
for (const id of ['btn-capture', 'status-msg', 'results-card', 'plugin-version', 'val-isp', 'val-loaded', 'val-reach']) {
  assert.ok(template.includes(`id="${id}"`), `template.html is missing id="${id}"`);
}

// 3. Pure helpers, loaded in a sandbox with a minimal host stub
const clock = { now: 0 };
// Download that streams a little, then never finishes (cut off by duration_ms)
class FakeXhr {
  open() {}
  setRequestHeader() {}
  abort() {}
  send() {
    clock.now += 10; this.onprogress({ loaded: 1000 });
    clock.now += 10; this.onprogress({ loaded: 2000 });
  }
}
// Fake timers: once the current synchronous work is done, the earliest due
// timer fires with the clock moved to its due time; cleared timers never fire.
const timers = [];
let timerId = 0;
function setTimeout(fn, ms) {
  const id = ++timerId;
  timers.push({ id, due: clock.now + (ms || 0), fn });
  Promise.resolve().then(runNextTimer);
  return id;
}
function clearTimeout(id) {
  const i = timers.findIndex((x) => x.id === id);
  if (i >= 0) timers.splice(i, 1);
}
function runNextTimer() {
  if (!timers.length) return;
  timers.sort((a, b) => a.due - b.due);
  const next = timers.shift();
  clock.now = Math.max(clock.now, next.due);
  next.fn();
}
const window = { __NCI_TEST__: true };
let platform = '';   // e.g. 'android-collect'
const perf = { now: () => clock.now };
const ctx = vm.createContext({
  window,
  document: {
    getElementById: () => null,
    // SurveyCTO puts the platform class on <body>
    get body() { return { className: platform }; },
    documentElement: { className: '' },
  },
  navigator: {},
  performance: perf,
  setTimeout,
  clearTimeout,
  XMLHttpRequest: FakeXhr,
  AbortController,
  URL,
  fieldProperties: { CURRENT_ANSWER: '' },
  getPluginParameter: () => null,
  setAnswer: () => {},
  setMetaData: () => {},
});
vm.runInContext(script, ctx);
const t = window.__nci;
assert.ok(t, 'script.js did not expose test helpers');

// parseServerTiming / serverMs: Cloudflare header, quoted commas, missing dur
const st = t.parseServerTiming('cfL4;desc="?proto=TCP&rtt=1,2", cfSpeedEdge;dur=12.5, cfSpeedWorker;dur=7,other');
assert.equal(st.cfSpeedEdge, 12.5);
assert.equal(st.cfSpeedWorker, 7);
assert.equal(st.other, 0);
assert.equal(t.serverMs('cfSpeedEdge;dur=12.5, cfSpeedWorker;dur=7'), 19.5);
assert.equal(t.serverMs(null), 0);

// median
assert.equal(t.median([3, 1, 2]), 2);
assert.equal(t.median([4, 1, 3, 2]), 2.5);

// summarise: 1 MB in 1 s = 8.00 Mbps; too little time; nothing moved
const ok = t.summarise([{ bytes: 500000, ms: 500 }, { bytes: 500000, ms: 500 }], true, null);
assert.equal(ok.mbps, '8.00');
assert.equal(ok.bytes, '1000000');
assert.equal(ok.ms, '1000');
assert.equal(ok.error, 'none');
const short = t.summarise([{ bytes: 1000, ms: 100 }], true, null);
assert.equal(short.mbps, 'insufficient_data');
assert.equal(short.error, 'too_short');
const none = t.summarise([], false, 'network_error');
assert.equal(none.mbps, 'unavailable');
assert.equal(none.error, 'network_error');

// parseTrace: keeps colo, loc, ts; never the IP; device clock offset
const tr = t.parseTrace('fl=1\nh=speed.cloudflare.com\nip=203.0.113.9\nts=1764878400.123\ncolo=LOS\nloc=NG\n', 1764878405000);
assert.equal(tr.server_colo, 'LOS');
assert.equal(tr.trace_country, 'NG');
assert.equal(tr.server_time, '2025-12-04T20:00:00.123Z');
assert.equal(tr.clock_offset_s, '5');
assert.ok(!JSON.stringify(tr).includes('203.0.113.9'), 'trace IP must not be kept');
const noTrace = t.parseTrace('', 0);
assert.equal(noTrace.server_colo, 'unavailable');
assert.equal(noTrace.server_time, 'unavailable');

// lossPct
assert.equal(t.lossPct(10, 10), '0');
assert.equal(t.lossPct(10, 7), '30');
assert.equal(t.lossPct(10, 0), 'unavailable');

// isStable: needs >= 2 s measured and last two rates within 10%
assert.equal(t.isStable([{ bytes: 1e6, ms: 1000 }, { bytes: 1.05e6, ms: 1000 }]), true);
assert.equal(t.isStable([{ bytes: 1e6, ms: 1000 }, { bytes: 1.5e6, ms: 1000 }]), false);
assert.equal(t.isStable([{ bytes: 1e6, ms: 900 }, { bytes: 1e6, ms: 900 }]), false);
assert.equal(t.isStable([{ bytes: 1e6, ms: 3000 }]), false);

// medianField: median when most runs are numeric; else a status string
assert.equal(t.medianField(['10.00', '30.00', '20.00'], 2), '20.00');
assert.equal(t.medianField(['40', 'unavailable', '60'], 0), '50');
assert.equal(t.medianField(['40', 'unavailable', 'unavailable'], 0), 'unavailable');
assert.equal(t.medianField(['insufficient_data', '0.40', 'unavailable'], 2), 'unavailable');
assert.equal(t.medianField(['insufficient_data', 'unavailable'], 2), 'unavailable');
assert.equal(t.medianField(['7'], 0), '7');

// ISP: parse ipinfo.io, satellite flag from ASN; SIM fallback only from a real lookup
const sat = t.parseIsp({ country: 'NG', org: 'AS14593 Space Exploration Technologies Corporation', ip: '203.0.113.9' });
assert.deepEqual({ ...sat }, { isp_country: 'NG', isp_name: 'Space Exploration Technologies Corporation', isp_asn: 'AS14593', isp_is_satellite: 'true' });
assert.equal(t.parseIsp({ country: 'NG', org: 'AS29465 MTN Nigeria' }).isp_is_satellite, 'false');
const noIsp = t.parseIsp({});
assert.deepEqual([noIsp.isp_name, noIsp.isp_asn, noIsp.isp_is_satellite], ['unavailable', 'unavailable', 'unavailable']);
assert.equal(t.simFromIsp(sat).operator_source, 'ip');
assert.equal(t.simFromIsp(sat).sim_operator_id, 'AS14593');
assert.equal(t.simFromIsp(noIsp).operator_source, 'unavailable');
const skipped = { isp_country: 'skipped', isp_name: 'skipped', isp_asn: 'skipped', isp_is_satellite: 'skipped' };
assert.deepEqual({ ...t.simFromIsp(skipped) }, { sim_country: 'unavailable', sim_operator: 'unavailable', sim_operator_id: 'unavailable', operator_source: 'unavailable' });
// a lookup that found only the country keeps it
const countryOnly = t.parseIsp({ country: 'NG' });
assert.deepEqual({ ...t.simFromIsp(countryOnly) }, { sim_country: 'NG', sim_operator: 'unavailable', sim_operator_id: 'unavailable', operator_source: 'ip' });

// fmtIsp
assert.equal(t.fmtIsp('skipped', 'skipped'), 'not looked up');
assert.equal(t.fmtIsp('unavailable', 'unavailable'), 'unavailable');
assert.equal(t.fmtIsp('Starlink', 'true'), 'Starlink (satellite)');
assert.equal(t.fmtIsp('MTN Nigeria', 'false'), 'MTN Nigeria');

// webviewVersion
assert.equal(t.webviewVersion('Mozilla/5.0 (Linux; Android 13; wv) AppleWebKit/537.36 Version/4.0 Chrome/120.0.6099.230 Mobile Safari/537.36'), 'Chrome 120.0.6099.230');
assert.equal(t.webviewVersion('Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1'), 'Safari 17.4');
assert.equal(t.webviewVersion(''), 'unavailable');

// runThroughput: a download cut off by duration_ms ends as 'time', even
// though the cut-off chunk still gave a valid partial sample
const dl = await t.runThroughput(false, 10e6, 8000, true);
assert.equal(dl.download_stop, 'time');

// runThroughput on a slow link: after the warm-up, the rate-fitted chunk
// would be under MIN_CHUNK (10 kB); it still sends one instead of stopping
// with most of the budget left
const sizes = [];
let warmed = false;
ctx.XMLHttpRequest = class extends FakeXhr {
  open(method, url) { sizes.push(Number(/bytes=(\d+)/.exec(url)[1])); }
  send() {
    // 1.5 bytes/ms: first progress after 10 ms, then 10 kB over 6.7 s
    clock.now += 10; this.onprogress({ loaded: 1 });
    clock.now += 6667; this.onprogress({ loaded: 10001 });
    this.response = { byteLength: 10001 }; this.status = 200; this.onload();
  }
};
const slow = await t.runThroughput(false, 10e6, 8000, false, () => { warmed = true; });
assert.ok(sizes.length >= 2, 'slow link must send a chunk after the warm-up');
assert.equal(sizes[1], 10000);
assert.ok(warmed, 'onWarm must be called after the warm-up chunk');
assert.equal(slow.download_stop, 'time');
ctx.XMLHttpRequest = FakeXhr;

// pingDuring: stops probing when the transfer fails, and rethrows
let probes = 0;
ctx.fetch = () => { probes++; return Promise.reject(new Error('offline')); };
await assert.rejects(t.pingDuring(() => Promise.reject(new Error('boom')), 1000, 'x'), /boom/);
const before = probes;
for (let i = 0; i < 20; i++) await new Promise((r) => globalThis.setTimeout(r, 0));
assert.ok(probes <= before + 1, 'loaded pings must stop after a failed transfer');

// parseTrace: protocol details
const tr2 = t.parseTrace('colo=LOS\nhttp=http/3\ntls=TLSv1.3\n', 0);
assert.equal(tr2.http_protocol, 'http/3');
assert.equal(tr2.tls_version, 'TLSv1.3');

// setupTimings: new connection, reused connection, no detailed timing
// timingDetail: why set-up times may be missing
assert.equal(t.timingDetail(null), 'missing');
assert.equal(t.timingDetail({ requestStart: 0 }), 'no_detail');
assert.equal(t.timingDetail({ requestStart: 12 }), 'full');
const fresh = t.setupTimings({ requestStart: 300, domainLookupStart: 10, domainLookupEnd: 60, connectStart: 60, secureConnectionStart: 140, connectEnd: 280, nextHopProtocol: 'h2' });
assert.deepEqual({ ...fresh }, { dns_ms: '50', connect_ms: '220', tls_ms: '140', connection_reused: 'false' });
const reused = t.setupTimings({ requestStart: 5, domainLookupStart: 5, domainLookupEnd: 5, connectStart: 5, secureConnectionStart: 0, connectEnd: 5, nextHopProtocol: 'h2' });
assert.deepEqual({ ...reused }, { dns_ms: 'reused', connect_ms: 'reused', tls_ms: 'reused', connection_reused: 'true' });
assert.equal(t.setupTimings({ requestStart: 0 }).dns_ms, 'unavailable');
assert.equal(t.setupTimings(null).connect_ms, 'unavailable');

// portalStatus(online, http, https)
assert.equal(t.portalStatus(true, 'not_needed', 'not_needed'), 'no');
assert.equal(t.portalStatus(true, 'answered', 'answered'), 'no');      // only the speed host blocked
assert.equal(t.portalStatus(false, 'failed', 'failed'), 'offline');
assert.equal(t.portalStatus(true, 'answered', 'failed'), 'likely');
assert.equal(t.portalStatus(true, 'failed', 'failed'), 'unknown');

// httpsFailed: no trace and no probe answered
assert.equal(t.httpsFailed({ trace: { server_colo: 'unavailable' }, diag: { ping_received: '0' } }), true);
assert.equal(t.httpsFailed({ trace: { server_colo: 'unavailable' }, diag: { ping_received: '3' } }), false);
assert.equal(t.httpsFailed({ trace: { server_colo: 'LOS' }, diag: { ping_received: '0' } }), false);

// hostOf: never keeps user:password@
assert.equal(t.hostOf('https://api:secret@server.example.org/health'), 'server.example.org');
assert.equal(t.hostOf('http://example.org:8080/x?y'), 'example.org:8080');

// targets and reachability
// at most 5; an entry that isn't an http(s) URL is kept as 'invalid'
assert.deepEqual([...t.parseTargets('https://a.org  http://b.org/x ftp://c.org notaurl https://d.org https://e.org')],
  ['https://a.org/', 'http://b.org/x', 'invalid', 'invalid', 'https://d.org/']);
// commas separate too; credentials are removed so the request can be sent
assert.deepEqual([...t.parseTargets('https://a.org,https://api:secret@b.org/health')],
  ['https://a.org/', 'https://b.org/health']);
assert.equal(t.parseTargets('').length, 0);
// an invalid target fails without a request
let reachFetches = 0;
ctx.fetch = () => { reachFetches++; return Promise.resolve({}); };
assert.equal(await t.reachOne('invalid', 1000), 'invalid=fail');
assert.equal(reachFetches, 0);
// a failed request records why and after how long, e.g. TypeError/300
const reachErrs = [];
ctx.fetch = () => Promise.reject(new TypeError('Failed to fetch'));
assert.equal(await t.reachOne('https://a.org/', 1000, null, reachErrs), 'a.org=fail');
assert.equal(reachErrs.length, 1);
assert.match(reachErrs[0], /^a\.org=TypeError\/\d+$/);
// behind a login page, a plain-http target that "answered" was not reached
assert.deepEqual([...t.reachResults(['a.org=35', 'b.org=40'], ['http://a.org/', 'https://b.org/'], 'likely')], ['a.org=fail', 'b.org=40']);
assert.deepEqual([...t.reachResults(['a.org=35'], ['http://a.org/'], 'no')], ['a.org=35']);
assert.deepEqual({ ...t.summariseReach(['a.org=120', 'b.org=fail']) }, { reach: 'a.org=120 b.org=fail', reach_ok: '1/2' });
assert.deepEqual({ ...t.summariseReach([]) }, { reach: 'skipped', reach_ok: 'skipped' });
assert.equal(t.fmtReach('1/2', 'a.org=120 b.org=fail'), '1 of 2 reached (b.org=fail)');
assert.equal(t.fmtReach('skipped', 'skipped'), 'not set');

// fmtLoaded
assert.equal(t.fmtLoaded('220', '340'), 'down 220 ms, up 340 ms');
assert.equal(t.fmtLoaded('skipped', 'skipped'), 'skipped');
assert.equal(t.fmtLoaded('220', 'unavailable'), 'down 220 ms, up unavailable');

const ticks = async (n) => { for (let i = 0; i < n; i++) await new Promise((r) => globalThis.setTimeout(r, 0)); };

// moreRuns: only a failed first run stops the repeats
const run = (colo, received) => ({ ping: { trace: { server_colo: colo }, diag: { ping_received: received } } });
assert.equal(t.moreRuns([run('unavailable', '0')], 3), false);
assert.equal(t.moreRuns([run('LOS', '10'), run('unavailable', '0')], 3), true);
assert.equal(t.moreRuns([run('LOS', '10'), run('LOS', '10'), run('LOS', '10')], 3), false);

// cancel (clearAnswer during a capture): nothing more is sent
assert.equal(await t.timed(1000, (signal) => Promise.resolve(signal.aborted), AbortSignal.abort()), true);
// timed() aborts its signal once fn settles, so a response body that fn
// didn't read (no-cors checks) stops downloading. Timer disabled here, so
// only the settle can have aborted it.
let settled;
ctx.setTimeout = () => 0;
await t.timed(1000, (signal) => { settled = signal; return Promise.resolve(1); });
ctx.setTimeout = setTimeout;
assert.equal(settled.aborted, true, 'timed() must abort its signal when fn settles');
let opened = 0;
ctx.XMLHttpRequest = class extends FakeXhr { open() { opened++; } };
const cut = await t.runThroughput(false, 10e6, 8000, true, null, AbortSignal.abort());
assert.equal(opened, 0, 'a cancelled capture must not start a transfer');
assert.equal(cut.download_stop, 'error');
ctx.XMLHttpRequest = FakeXhr;

// runPingJitter, server unreachable: warm-up and trace only, no probes
let calls = 0;
ctx.fetch = () => { calls++; return Promise.reject(new Error('offline')); };
const dead = await t.runPingJitter(1000);
assert.equal(calls, 2, 'probes must be skipped when warm-up and trace both fail');
assert.equal(dead.diag.ping_received, '0');
assert.equal(t.httpsFailed(dead), true);
assert.equal(dead.trace.dns_ms, 'unavailable');

// runPingJitter: set-up times are read after the probes (on iOS the
// warm-up's Resource Timing entry isn't ready when its response finishes)
let probed = 0;
ctx.fetch = (url) => {
  if (url.includes('&p=')) probed++;
  return Promise.resolve({ headers: { get: () => '' }, arrayBuffer: async () => new ArrayBuffer(0), text: async () => 'colo=LOS\n' });
};
perf.getEntriesByName = (url) => (url.includes('&w=') && probed === 10 ? [{ requestStart: 300, domainLookupStart: 10, domainLookupEnd: 60, connectStart: 60, secureConnectionStart: 140, connectEnd: 280 }] : []);
const alive = await t.runPingJitter(1000);
assert.equal(alive.diag.ping_received, '10');
assert.equal(alive.trace.server_colo, 'LOS');
assert.equal(alive.trace.dns_ms, '50');
delete perf.getEntriesByName;

// pingDuring: records how the loaded probes were timed
const idle = await t.pingDuring(() => Promise.resolve({}), 1000, 'x');
assert.equal(idle.x_method, 'unavailable');
assert.equal(idle.x_n, '0');
await ticks(5);

// readSim: waits SIM_TIMEOUT_MS (not timeout_ms) for the companion app,
// clears its timer when the app answers, and gives up on cancel
// platform: class on <body> (SurveyCTO) or <html> (test harness)
assert.equal(t.detectPlatform(), 'unknown');
ctx.document.documentElement.className = 'web-collect';   // test harness
assert.equal(t.detectPlatform(), 'web');
ctx.document.documentElement.className = '';
platform = 'language-default ios-collect';
assert.equal(t.detectPlatform(), 'ios');
platform = 'android-collect';
assert.equal(t.detectPlatform(), 'android');
timers.length = 0;
ctx.launchIntent = () => {};
const simStart = clock.now;
assert.equal(await t.readSim(), null);
assert.equal(clock.now - simStart, 30000);
ctx.launchIntent = (name, params, cb) => cb(null, { status: 'ok', sim_country: 'NG', sim_operator_name: 'MTN', sim_operator: '62130' });
assert.equal((await t.readSim()).sim_operator, 'MTN');
// app 1.0.0 sends no sim_source: it read the default SIM
assert.equal((await t.readSim()).sim_source, 'default');
assert.equal(timers.length, 0, 'readSim must clear its timer');
ctx.launchIntent = () => {};
const simCancel = new AbortController();
const simPending = t.readSim(simCancel.signal);
simCancel.abort();
assert.equal(await simPending, null);
assert.equal(timers.length, 0, 'a cancelled readSim must clear its timer');
platform = '';

// Automatic capture, loaded in its own context with auto='true'
async function loadAuto(meta) {
  const s = { fetches: 0, meta, answer: null, status: { textContent: '', className: '' } };
  const btn = { disabled: false, addEventListener() {}, focus() {} };
  vm.runInContext(script, vm.createContext({
    window: {},
    document: {
      getElementById: (id) => ({ 'btn-capture': btn, 'status-msg': s.status })[id] || null,
      documentElement: { classList: { contains: () => false } },
    },
    navigator: {},
    performance: perf,
    setTimeout,
    clearTimeout,
    AbortController,
    URL,
    fieldProperties: { CURRENT_ANSWER: '' },
    getPluginParameter: (k) => (k === 'auto' ? 'true' : null),
    getMetaData: () => s.meta,
    setMetaData: (v) => { s.meta = v; },
    setAnswer: (v) => { s.answer = JSON.parse(v); },
    fetch: () => { s.fetches++; return Promise.reject(new Error('offline')); },
  }));
  s.metaAtStart = s.meta;
  await ticks(50);
  return s;
}
// first display: starts, and marks itself as started straight away. With
// the server unreachable it ends after warm-up, trace and the two portal
// checks, without trying a transfer
const first = await loadAuto('');
assert.equal(JSON.parse(first.metaAtStart).auto_started, 'true');
assert.equal(first.fetches, 4);
assert.equal(first.answer.capture_trigger, 'auto');
assert.equal(first.answer.capture_count, '1');
assert.equal(first.answer.download_mbps, 'unavailable');
assert.equal(JSON.parse(first.meta).download_error, 'server_unreachable');
assert.equal(JSON.parse(first.meta).auto_started, undefined);
// shown again after an automatic capture that left no answer: no new one
const again = await loadAuto('{"capture_count":"0","auto_started":"true"}');
assert.equal(again.fetches, 0, 'auto capture must not start twice');
assert.equal(again.answer, null);
assert.match(again.status.textContent, /did not finish/);

console.log('OK: test/check.mjs');
