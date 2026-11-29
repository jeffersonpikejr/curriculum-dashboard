// @ts-check
// ── ANKI CARD TEMPLATES ──
// A note is a row of fields; a card is one of its note type's templates
// applied to them. This renders the subset of the template language that
// decks actually use: {{Field}}, {{#Field}}...{{/Field}}, {{^Field}}...,
// {{FrontSide}}, {{cloze:Field}} with {{c1::answer::hint}} deletions, and
// the text:/hint:/type: filters. Output is HTML and is NOT yet safe: it goes
// through sanitizeHtml() before it is stored or shown.

/** A field counts as empty when nothing but whitespace and bare line-break markup is in it. */
export function fieldIsEmpty(html) {
  return String(html || '').replace(/<\/?(br|div|p|span)\b[^>]*>/gi, '').replace(/&nbsp;/gi, ' ').trim() === '';
}

const CLOZE = /\{\{c(\d+)::([\s\S]*?)\}\}/g;

/** The deletion numbers present in a cloze text, ascending. @returns {number[]} */
export function clozeNumbers(text) {
  const out = new Set();
  for (const m of String(text || '').matchAll(CLOZE)) out.add(+m[1]);
  return [...out].sort((a, b) => a - b);
}

/**
 * @param {string} text a cloze field @param {number} n the deletion this card asks for (1-based)
 * @param {'q'|'a'} side
 */
export function renderCloze(text, n, side) {
  return String(text || '').replace(CLOZE, (_, num, body) => {
    const cut = body.indexOf('::');
    const answer = cut >= 0 ? body.slice(0, cut) : body;
    const hint = cut >= 0 ? body.slice(cut + 2) : '';
    if (+num !== n) return answer;
    return side === 'q'
      ? `<span class="cloze-blank">[${hint || '...'}]</span>`
      : `<span class="cloze-answer">${answer}</span>`;
  });
}

const stripTags = s => String(s || '').replace(/<[^>]*>/g, '');

/**
 * @param {string} tpl the question or answer format
 * @param {Record<string, string>} fields field name -> HTML
 * @param {{ side: 'q'|'a', frontSide?: string, clozeOrd?: number, special?: Record<string, string> }} ctx
 * @returns {string} HTML
 */
export function renderTemplate(tpl, fields, ctx) {
  const lookup = new Map(Object.entries(fields).map(([k, v]) => [k.toLowerCase(), v]));
  const get = name => lookup.get(String(name).trim().toLowerCase());
  let src = String(tpl || '');
  // Conditional sections, innermost first.
  const SECTION = /\{\{([#^])\s*([^{}]+?)\s*\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\s*\2\s*\}\}/;
  for (let guard = 0; guard < 500; guard++) {
    const m = SECTION.exec(src);
    if (!m) break;
    const name = m[2].replace(/^c\d+$/i, x => x);
    const empty = fieldIsEmpty(get(name));
    const keep = m[1] === '#' ? !empty : empty;
    src = src.slice(0, m.index) + (keep ? m[3] : '') + src.slice(m.index + m[0].length);
  }
  // Replacements: one pass over the template, so field content is never re-scanned.
  return src.replace(/\{\{\s*([^{}#^/][^{}]*?)\s*\}\}/g, (_, token) => {
    const parts = String(token).split(':').map(s => s.trim());
    const name = /** @type {string} */ (parts.pop());
    const filters = parts.map(f => f.toLowerCase());
    if (name === 'FrontSide') return ctx.frontSide || '';
    if (ctx.special && Object.prototype.hasOwnProperty.call(ctx.special, name)) return ctx.special[name];
    let value = get(name);
    if (value === undefined) return '';
    for (const f of filters.reverse()) {
      if (f === 'cloze') value = renderCloze(value, ctx.clozeOrd || 1, ctx.side);
      else if (f === 'text') value = stripTags(value);
      else if (f === 'hint') value = ctx.side === 'a' ? value : '';
      else if (f === 'type' || f.startsWith('tts')) value = '';
      // furigana:, kanji:, kana: and unknown filters: show the field as it is.
    }
    return value;
  });
}
