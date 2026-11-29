// Asset versioning, without a build step.
//
// The site is served straight from the repo: no bundler, nothing compiled.
// This script only writes version stamps. For every file under js/, css/ and
// vendor/ it takes a SHA-256 of the bytes and writes into index.html:
//   - <link rel="stylesheet" href="css/app.css?v=<hash>">
//   - an import map sending each module URL to itself + ?v=<hash>
//   - a modulepreload for each module, so the graph loads in parallel
//   - <script type="module" src="js/main.js?v=<hash>">
// and into sw.js a STAMP derived from all of them.
//
// A file's URL therefore changes exactly when its bytes do: unchanged
// modules stay cached across releases, changed ones can never be served
// stale, and the page can be cached hard. (The old loader appended
// Date.now(), which re-downloaded everything on every visit.)
//
//   node tools/stamp.mjs          rewrite the stamps
//   node tools/stamp.mjs --check  exit 1 if they are out of date (pre-commit, tests)
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HASH_LEN = 16;

/** @param {string} dir @param {(f: string) => boolean} keep @returns {string[]} repo-relative posix paths, sorted */
function walk(dir, keep) {
  /** @type {string[]} */
  const out = [];
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) return out;
  for (const e of fs.readdirSync(full, { withFileTypes: true })) {
    const rel = dir + '/' + e.name;
    if (e.isDirectory()) out.push(...walk(rel, keep));
    else if (keep(rel)) out.push(rel);
  }
  return out.sort();
}

/** @param {string} rel */
export function hashOf(rel) {
  return createHash('sha256').update(fs.readFileSync(path.join(ROOT, rel))).digest('hex').slice(0, HASH_LEN);
}

export function assets() {
  const modules = [...walk('js', f => f.endsWith('.js')), ...walk('vendor', f => f.endsWith('.js'))];
  const styles = ['css/legacy.css', 'css/app.css'].filter(f => fs.existsSync(path.join(ROOT, f)));
  return { modules, styles };
}

export function render() {
  const { modules, styles } = assets();
  const v = Object.fromEntries([...modules, ...styles].map(f => [f, hashOf(f)]));
  const versionSrc = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8');
  const appVersion = (/APP_VERSION = '([^']*)'/.exec(versionSrc) || [])[1] || '';
  const stamp = createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, HASH_LEN);
  const imports = Object.fromEntries(modules.map(f => ['./' + f, `./${f}?v=${v[f]}`]));
  const head = [
    `  <meta name="app-version" content="${appVersion}">`,
    `  <meta name="app-stamp" content="${stamp}">`,
    ...styles.map(f => `  <link rel="stylesheet" href="${f}?v=${v[f]}">`),
    `  <script type="importmap">${JSON.stringify({ imports })}</script>`,
    ...modules.map(f => `  <link rel="modulepreload" href="${f}?v=${v[f]}">`),
  ].join('\n');
  const entry = `  <script type="module" src="js/main.js?v=${v['js/main.js']}"></script>`;

  let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  html = html.replace(/( *<!-- stamp:begin[^>]*-->)[\s\S]*?( *<!-- stamp:end -->)/, (_, a, b) => `${a}\n${head}\n${b}`);
  html = html.replace(/( *<!-- stamp:entry -->)(\n *<script type="module"[^\n]*)?/, (_, a) => `${a}\n${entry}`);

  let sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
  sw = sw.replace(/const STAMP = '[^']*';/, `const STAMP = '${stamp}';`);
  return { html, sw, stamp, appVersion, count: modules.length + styles.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const out = render();
  const htmlPath = path.join(ROOT, 'index.html'), swPath = path.join(ROOT, 'sw.js');
  const stale = fs.readFileSync(htmlPath, 'utf8') !== out.html || fs.readFileSync(swPath, 'utf8') !== out.sw;
  if (process.argv.includes('--check')) {
    if (stale) { console.error('Asset stamps are out of date. Run: npm run stamp'); process.exit(1); }
    console.log(`stamps current: ${out.stamp} (${out.count} files)`);
  } else {
    fs.writeFileSync(htmlPath, out.html);
    fs.writeFileSync(swPath, out.sw);
    console.log(`${stale ? 'stamped' : 'already current'}: ${out.appVersion} · ${out.stamp} · ${out.count} files`);
  }
}
