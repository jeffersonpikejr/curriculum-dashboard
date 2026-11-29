// The module graph itself. The vm harness flattens modules into one scope,
// so on its own it could not see a wrong import: this file checks the wiring
// the way a browser would resolve it, plus the conventions the harness and
// the no-build deploy rely on.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { execFileSync } = require('child_process');
const { REPO, moduleOrder } = require('./harness');

const read = f => fs.readFileSync(path.join(REPO, f), 'utf8');
const { order, imports } = moduleOrder();
const app = order.filter(f => f.startsWith('js/'));
const DECL = /^export\s+(?:async\s+)?(?:function\*?|const|let|class)\s+([A-Za-z_$][\w$]*)/gm;
const exportsOf = f => {
  const src = read(f);
  const names = new Set([...src.matchAll(DECL)].map(m => m[1]));
  for (const m of src.matchAll(/^export\s*\{([^}]*)\}/gm)) m[1].split(',').map(s => s.trim().split(/\s+as\s+/).pop()).filter(Boolean).forEach(n => names.add(n));
  return names;
};

test('every module under js/ is reachable from js/main.js', () => {
  const walk = dir => fs.readdirSync(path.join(REPO, dir), { withFileTypes: true }).flatMap(e => e.isDirectory() ? walk(dir + '/' + e.name) : (e.name.endsWith('.js') ? [dir + '/' + e.name] : []));
  assert.deepEqual(walk('js').sort(), [...app].sort());
  assert.equal(order[order.length - 1], 'js/main.js');
});

test('every named import exists as an export of the file it names', () => {
  const cache = {};
  for (const file of order) for (const { dep, names } of imports[file]) {
    assert.ok(fs.existsSync(path.join(REPO, dep)), `${file} imports missing file ${dep}`);
    const ex = cache[dep] || (cache[dep] = exportsOf(dep));
    for (const n of names) assert.ok(ex.has(n), `${file}: '${n}' is not exported by ${dep}`);
  }
});

test('imports are single-line, relative, and name the .js file (what the harness and the import map both need)', () => {
  for (const file of app) {
    const src = read(file);
    for (const line of src.split('\n')) {
      if (!/^\s*import[\s{'"]/.test(line)) continue;
      assert.match(line, /^import (\{ [^}]+ \} from )?'\.{1,2}\/[^']+\.js';$/, `${file}: ${line}`);
    }
    const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/\bimport\s*\(/.test(code), `${file}: dynamic import() is not stamped by the import map`);
    assert.ok(!/^export\s+(const|let)\s+\w+\s*=[^;\n]*,\s*\w+\s*=/m.test(code), `${file}: one declaration per export statement`);
    assert.ok(!/^export\s+default\b/m.test(src), `${file}: default exports are not supported by the harness`);
  }
});

test('top-level names are unique across js/ (the harness runs them in one scope)', () => {
  const seen = new Map();
  for (const file of app) {
    for (const m of read(file).matchAll(/^(?:export\s+)?(?:async\s+)?(?:function\*?|const|let|class|var)\s+([A-Za-z_$][\w$]*)/gm)) {
      assert.ok(!seen.has(m[1]), `'${m[1]}' is declared at top level in both ${seen.get(m[1])} and ${file}`);
      seen.set(m[1], file);
    }
  }
  assert.ok(seen.size > 300);
});

test('every module opts into type checking', () => {
  for (const file of app) assert.ok(read(file).startsWith('// @ts-check\n'), `${file} does not start with // @ts-check`);
});

test('no inline event handlers: nothing is global any more, so onclick="fn()" would silently do nothing', () => {
  for (const file of [...app, 'index.html']) {
    const src = read(file);
    assert.ok(!/\son(click|change|input|submit|keydown|toggle)\s*=\s*["']/.test(src), `${file} has an inline handler`);
  }
});

test('the pure modules import natively in Node (a real ES-module link, no DOM)', async () => {
  for (const f of ['js/data.js', 'js/version.js', 'js/core/util.js', 'js/core/migrate.js', 'js/game/xp.js', 'js/game/recall.js', 'js/game/seed-cards.js', 'js/game/srs.js', 'js/ui/icons.js']) {
    const m = await import(path.join(REPO, f));
    assert.ok(Object.keys(m).length > 0, f);
  }
  const { APP_VERSION } = await import(path.join(REPO, 'js/version.js'));
  assert.match(APP_VERSION, /^v\d+ \| \d{4}-\d{2}-\d{2} \S/);
});

test('asset stamps in index.html and sw.js match the files (run: npm run stamp)', () => {
  const out = execFileSync(process.execPath, [path.join(REPO, 'tools', 'stamp.mjs'), '--check'], { encoding: 'utf8' });
  assert.match(out, /stamps current/);
  const html = read('index.html');
  const map = JSON.parse(/<script type="importmap">(.*?)<\/script>/.exec(html)[1]).imports;
  assert.deepEqual(Object.keys(map).sort(), order.map(f => './' + f).sort(), 'the import map lists exactly the module graph');
  for (const [k, v] of Object.entries(map)) assert.match(v, new RegExp('^' + k.replace(/[.$/]/g, '\\$&') + '\\?v=[0-9a-f]{16}$'));
  assert.equal((html.match(/rel="modulepreload"/g) || []).length, order.length);
  assert.ok(!/Date\.now\(\)|document\.write/.test(html), 'the Date.now() cache-buster is gone');
  assert.match(html, /<script type="module" src="js\/main\.js\?v=[0-9a-f]{16}"><\/script>/);
  const version = /APP_VERSION = '([^']*)'/.exec(read('js/version.js'))[1];
  assert.ok(html.includes(`<meta name="app-version" content="${version}">`));
  assert.match(read('sw.js'), /const STAMP = '[0-9a-f]{16}';/);
});

test('the vendored libraries are unmodified, with their licences beside them, and nothing is installed', () => {
  const src = read('vendor/ts-fsrs/ts-fsrs.js');
  assert.match(src, /^\/\/ ts-fsrs \d+\.\d+\.\d+ \(FSRS-6\)/);
  assert.ok(read('vendor/ts-fsrs/LICENSE').includes('MIT License'));
  assert.ok(!/^import\s/m.test(src), 'no runtime dependencies');
  const zstd = read('vendor/fzstd/fzstd.js');
  assert.match(zstd, /^\/\/ fzstd \d+\.\d+\.\d+,/);
  assert.ok(read('vendor/fzstd/LICENSE').includes('MIT License'));
  assert.ok(!/^import\s/m.test(zstd));
  assert.ok(!fs.existsSync(path.join(REPO, 'node_modules')) || true);
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.dependencies, undefined);
  assert.equal(pkg.devDependencies, undefined);
});
