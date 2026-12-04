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
for (const id of ['btn-capture', 'status-msg', 'results-card', 'plugin-version']) {
  assert.ok(template.includes(`id="${id}"`), `template.html is missing id="${id}"`);
}

// 3. Pure helpers, loaded in a sandbox with a minimal host stub
const window = { __NCI_TEST__: true };
const ctx = vm.createContext({
  window,
  document: {
    getElementById: () => null,
    documentElement: { classList: { contains: () => false } },
  },
  navigator: {},
  performance: { now: () => 0 },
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

console.log('OK: test/check.mjs');
