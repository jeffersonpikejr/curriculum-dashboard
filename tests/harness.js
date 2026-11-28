// Test harness: loads the REAL data.js + app.js into a fresh vm context with a
// fixed clock, a minimal DOM stub and in-memory localStorage. Zero dependencies.
//
// A fresh context per simulated date is required: data.js freezes CURRENT_*
// at load, so one context can never be moved to another date. setNow() moves
// the live clock only, which is how a stale tab is simulated.
//
// Values created inside the vm belong to another realm, so node:assert's
// deepEqual rejects them. Compare with h.json(expr), which round-trips
// through JSON.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');

const REPO = path.resolve(__dirname, '..');
const SRC = {
  data: fs.readFileSync(path.join(REPO, 'data.js'), 'utf8'),
  app: fs.readFileSync(path.join(REPO, 'app.js'), 'utf8'),
};

const el = () => ({
  innerHTML: '', value: '', className: '', textContent: '', style: {}, dataset: {}, checked: false,
  addEventListener() {}, appendChild() {}, removeChild() {}, remove() {}, click() {}, focus() {},
  select() {}, scrollIntoView() {},
  querySelectorAll() { return []; }, querySelector() { return null; },
  classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
});

function load({ now, state, ui } = {}) {
  const storage = {};
  // `ui` seeds the separate view-state key (curriculum_ui); strings go in raw.
  if (ui !== undefined) storage.curriculum_ui = typeof ui === 'string' ? ui : JSON.stringify(ui);
  if (state !== undefined) {
    storage.curriculum_v4_state = typeof state === 'string' ? state : JSON.stringify(state);
  }
  let fixed = new Date(now || '2026-09-23T12:00:00').getTime();
  const FixedDate = class extends Date {
    constructor(...a) { if (a.length === 0) super(fixed); else super(...a); }
    static now() { return fixed; }
  };
  const errors = [];
  const exported = [];
  let writes = 0;
  const ctx = {
    console: { log() {}, info() {}, warn() {}, error: (...a) => errors.push(a.map(String).join(' ')) },
    Date: FixedDate, Math, JSON, Object, Array, Number, String, Set, Map,
    isNaN, isFinite, parseInt, parseFloat, Promise,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { writes++; storage[k] = String(v); },
      removeItem: k => { delete storage[k]; },
    },
    document: {
      getElementById: () => el(), querySelectorAll: () => [], querySelector: () => null,
      createElement: () => el(), addEventListener() {}, visibilityState: 'visible',
      body: { appendChild() {}, classList: { toggle() {}, add() {}, remove() {} } },
    },
    window: { addEventListener() {}, innerWidth: 1200, _syncBadgeRefresh: 1, scrollTo() {} },
    location: { reload() {} },
    navigator: {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    confirm: () => true,
    fetch: () => Promise.reject(new Error('network disabled in tests')),
    URL: { createObjectURL: () => '', revokeObjectURL() {} },
    // Export writes through Blob: capture the bytes.
    Blob: function (parts) { exported.push((parts || []).join('')); },
    // Import reads through FileReader: pass {text} as the "file".
    FileReader: function () {
      this.readAsText = function (file) { if (this.onload) this.onload({ target: { result: file.text } }); };
    },
  };
  vm.createContext(ctx);
  vm.runInContext(SRC.data, ctx, { filename: 'data.js' });
  vm.runInContext(SRC.app, ctx, { filename: 'app.js' });
  const run = code => vm.runInContext(code, ctx);
  return {
    ctx, run, errors, storage, exported,
    json: expr => JSON.parse(run(`JSON.stringify(${expr})`)),
    writes: () => writes,
    setNow: t => { fixed = new Date(t).getTime(); },
    setFetch: fn => { ctx.fetch = fn; },
  };
}

module.exports = { load, REPO, SRC };
