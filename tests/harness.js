// Test harness: loads the REAL ES modules under js/ into a fresh vm context
// with a fixed clock, a minimal DOM stub and in-memory localStorage. Zero
// dependencies.
//
// The app ships as native ES modules. node:vm has no stable module API, and
// the engine tests need a fresh, synchronous realm per simulated date
// (js/data.js freezes CURRENT_* at load), so the harness flattens the module
// graph: it walks the imports from js/main.js depth-first (the order the
// browser evaluates them), strips the import/export syntax and runs the
// result as one script. Consequences, both enforced by tests/modules.test.js:
//   - top-level names must be unique across js/ (one shared scope here);
//   - imports must be single-line `import { a, b } from './x.js';`.
// Third-party files under vendor/ are wrapped in a function so only the names
// the app imports leak into that scope. tests/modules.test.js also imports
// the graph natively, so a bad import fails there, not in the browser.
//
// setNow() moves the live clock only, which is how a stale tab is simulated.
//
// Values created inside the vm belong to another realm, so node:assert's
// deepEqual rejects them. Compare with h.json(expr), which round-trips
// through JSON.
'use strict';
const fs = require('fs'), vm = require('vm'), path = require('path');

const REPO = path.resolve(__dirname, '..');
const ENTRY = 'js/main.js';
const IMPORT_RE = /^import\s+(?:\{([^}]*)\}\s+from\s+)?['"]([^'"]+)['"];?[ \t]*$/gm;

// Post-order DFS over the import graph = ES module evaluation order.
function moduleOrder(entry = ENTRY) {
  const seen = new Set(), order = [], imports = {};
  const visit = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const src = fs.readFileSync(path.join(REPO, file), 'utf8');
    imports[file] = [];
    for (const m of src.matchAll(IMPORT_RE)) {
      const dep = path.posix.join(path.posix.dirname(file), m[2]);
      imports[file].push({ dep, names: (m[1] || '').split(',').map(s => s.trim()).filter(Boolean) });
      visit(dep);
    }
    order.push(file);
  };
  visit(entry);
  return { order, imports };
}

function flatten(entry = ENTRY) {
  const { order, imports } = moduleOrder(entry);
  // Names the app pulls from each vendor file.
  const vendorNames = {};
  for (const file of order) for (const { dep, names } of imports[file]) {
    if (dep.startsWith('vendor/')) (vendorNames[dep] = vendorNames[dep] || new Set(names)) && names.forEach(n => vendorNames[dep].add(n));
  }
  return order.map(file => {
    let src = fs.readFileSync(path.join(REPO, file), 'utf8');
    if (file.startsWith('vendor/')) {
      const names = [...(vendorNames[file] || [])];
      // Vendor files export in any style: `export { a, b };`, `export function f`, `export var v`.
      const exported = [];
      src = src.replace(/^export\s*\{([\s\S]*?)\};?\s*$/gm, (_, list) => { exported.push(...list.split(',').map(s => s.trim()).filter(Boolean)); return ''; });
      src = src.replace(/^export\s+(?=(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*))/gm, (_, name) => { exported.push(name); return ''; });
      return `// ── ${file} (wrapped) ──\nconst { ${names.join(', ')} } = (() => {\n${src}\nreturn { ${exported.join(', ')} };\n})();\n`;
    }
    src = src.replace(IMPORT_RE, '').replace(/^export\s+(?=(?:async\s+)?(?:function|const|let|class)\b)/gm, '');
    return `// ── ${file} ──\n${src}\n`;
  }).join('\n');
}

const SRC = { app: flatten() };

const el = () => ({
  innerHTML: '', value: '', className: '', textContent: '', style: { setProperty() {}, removeProperty() {} }, dataset: {}, checked: false,
  addEventListener() {}, removeEventListener() {}, appendChild() {}, insertBefore() {}, removeChild() {}, remove() {}, click() {}, focus() {}, blur() {},
  firstChild: null, hidden: false,
  select() {}, scrollIntoView() {}, setAttribute() {}, removeAttribute() {}, getAttribute() { return null; },
  insertAdjacentHTML() {}, animate() { return { finished: Promise.resolve(), cancel() {}, onfinish: null }; },
  getBoundingClientRect() { return { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 }; },
  querySelectorAll() { return []; }, querySelector() { return null; }, closest() { return null; },
  classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
  offsetWidth: 0, offsetHeight: 0, scrollHeight: 0, clientHeight: 0, children: [], firstElementChild: null,
});

function load({ now, state, ui, extraStorage, view } = {}) {
  const storage = { ...(extraStorage || {}) };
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
    Date: FixedDate, Math, JSON, Object, Array, Number, String, Set, Map, Error, RegExp, Symbol, Boolean,
    Uint8Array, Uint16Array, Uint32Array, Int16Array, Int32Array, DataView, ArrayBuffer, TextDecoder, TextEncoder, TypeError, RangeError,
    isNaN, isFinite, parseInt, parseFloat, Promise,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    localStorage: {
      getItem: k => (k in storage ? storage[k] : null),
      setItem: (k, v) => { writes++; storage[k] = String(v); },
      removeItem: k => { delete storage[k]; },
      key: i => Object.keys(storage)[i] || null,
      get length() { return Object.keys(storage).length; },
    },
    document: {
      getElementById: () => el(), querySelectorAll: () => [], querySelector: () => null,
      createElement: () => el(), addEventListener() {}, removeEventListener() {}, visibilityState: 'visible',
      body: { appendChild() {}, classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } }, style: {} },
      documentElement: { style: { setProperty() {} }, classList: { toggle() {}, add() {}, remove() {} }, dataset: {} },
    },
    window: { addEventListener() {}, removeEventListener() {}, innerWidth: 1200, innerHeight: 800, _syncBadgeRefresh: 1, scrollTo() {} },
    location: { reload() {}, search: '', hash: '' },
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
  vm.runInContext(SRC.app, ctx, { filename: 'app.flat.js' });
  const run = code => vm.runInContext(code, ctx);
  // The app boots onto the deck. Tests written against the pages behind the
  // menu (most of them) ask for the page view; deck tests pass view: 'deck'.
  if (view !== 'deck') run("S.view = 'page'");
  // Boot raises the how-it-works sheet (first run, or a save just migrated).
  // Dismiss it and forget that it was seen, so each test starts clean.
  run('closeSheet(); S.intro = false;');
  if (ui === undefined) delete storage.curriculum_ui;
  else storage.curriculum_ui = typeof ui === 'string' ? ui : JSON.stringify(ui);
  return {
    ctx, run, errors, storage, exported,
    json: expr => JSON.parse(run(`JSON.stringify(${expr})`)),
    writes: () => writes,
    setNow: t => { fixed = new Date(t).getTime(); },
    setFetch: fn => { ctx.fetch = fn; },
  };
}

module.exports = { load, REPO, SRC, moduleOrder, flatten };
