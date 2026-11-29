// @ts-check
// ── HTML FROM AN IMPORTED DECK, MADE SAFE ──
// Deck fields are HTML written by whoever made the deck. Nothing from them
// reaches the page except through sanitizeHtml(), which does not try to
// "clean" markup: it tokenizes it and writes its own. Only tags on the allow
// list come out, each rebuilt from scratch with at most the attributes named
// below, so event handlers, styles, scripts, frames and odd URL schemes have
// nowhere to survive. Text between tags has any stray "<" escaped.
//
// What survives, and how:
//   class      -> each name prefixed "ak-", so a deck's own classes can be
//                 styled (css/app.css) but can never collide with the app's
//   img src    -> data-ak-src="<file name>": the image is looked up in the
//                 imported media, never fetched from the network
//   a href     -> http(s) links only, opened in a new tab with no referrer
//   hr#answer  -> class "ak-answer": where the question ends on the back

const ALLOWED = new Set(['b', 'i', 'u', 'em', 'strong', 's', 'sub', 'sup', 'br', 'hr', 'p', 'div', 'span', 'ul', 'ol', 'li',
  'table', 'thead', 'tbody', 'tr', 'td', 'th', 'code', 'pre', 'blockquote', 'small', 'mark', 'img', 'a', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);
const VOID = new Set(['br', 'hr', 'img']);
const DROP_WITH_CONTENT = /<(script|style|iframe|object|embed|svg|math|template|noscript|head|title)\b[\s\S]*?<\/\1\s*>/gi;
const escAttr = s => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escText = s => s.replace(/</g, '&lt;');
// Attribute values are decoded before use and encoded on the way out, so a second pass changes nothing.
const unescAttr = s => String(s).replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');

/** @param {string} raw the inside of a tag after its name @returns {Record<string, string>} */
function attributes(raw) {
  /** @type {Record<string, string>} */
  const out = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  for (const m of raw.matchAll(re)) {
    const name = m[1].toLowerCase();
    if (!(name in out)) out[name] = m[2] !== undefined ? m[2] : m[3] !== undefined ? m[3] : (m[4] || '');
  }
  return out;
}

/** @param {string} html @returns {string} */
export function sanitizeHtml(html) {
  const src = String(html || '').replace(/<!--[\s\S]*?-->/g, '').replace(DROP_WITH_CONTENT, '');
  const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>/g;
  let out = '', last = 0;
  for (const m of src.matchAll(TAG)) {
    out += escText(src.slice(last, m.index));
    last = /** @type {number} */ (m.index) + m[0].length;
    const tag = m[2].toLowerCase();
    if (!ALLOWED.has(tag)) continue;
    if (m[1]) { if (!VOID.has(tag)) out += `</${tag}>`; continue; }
    const a = attributes(m[3]);
    let attrs = '';
    // Idempotent: sanitized HTML is sanitized again when it is drawn, so a class
    // that already carries the prefix, and an image already rewritten, pass through.
    const classes = String(a.class || '').split(/\s+/).filter(c => /^[A-Za-z][\w-]{0,30}$/.test(c)).slice(0, 4).map(c => (c.startsWith('ak-') ? c : 'ak-' + c));
    if (tag === 'hr' && a.id === 'answer' && !classes.includes('ak-answer')) classes.push('ak-answer');
    if (classes.length) attrs += ` class="${classes.join(' ')}"`;
    if (tag === 'img') {
      const name = String(a['data-ak-src'] || a.src || '');
      if (!name || /^[a-z][a-z0-9+.-]*:/i.test(name) || name.startsWith('//')) continue; // remote or data: images are not loaded
      let file = unescAttr(name);
      if (!a['data-ak-src']) { try { file = decodeURIComponent(file); } catch (_) { /* keep as written */ } }
      attrs += ` data-ak-src="${escAttr(file)}" alt=""`;
    } else if (tag === 'a') {
      const href = unescAttr(a.href || '');
      if (/^https?:\/\//i.test(href)) attrs += ` href="${escAttr(href)}" target="_blank" rel="noopener noreferrer"`;
    } else if (tag === 'td' || tag === 'th') {
      for (const k of ['colspan', 'rowspan']) if (/^\d{1,2}$/.test(a[k] || '')) attrs += ` ${k}="${a[k]}"`;
    }
    out += `<${tag}${attrs}>`;
  }
  return out + escText(src.slice(last));
}

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", mdash: '—', ndash: '–', hellip: '…', rarr: '→', larr: '←', times: '×', deg: '°', micro: 'µ', reg: '®', trade: '™', copy: '©' };

/** Plain text of some HTML, for search and for sizing a card face. */
export function htmlToText(html) {
  return String(html || '')
    .replace(DROP_WITH_CONTENT, '')
    .replace(/<(br|hr)\b[^>]*>|<\/(div|p|li|tr|h\d)>/gi, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([a-z]+);/gi, (m, n) => (ENTITIES[n.toLowerCase()] !== undefined ? ENTITIES[n.toLowerCase()] : m))
    .replace(/[ \t ]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{2,}/g, '\n').trim();
}
