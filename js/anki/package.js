// @ts-check
// ── ANKI PACKAGE -> CARDS ──
// Opens an Anki export (.apkg, or a whole-collection .colpkg) entirely on the
// device and turns it into cards this app can deal: each card's question and
// answer rendered from its note type's templates and sanitized, its deck
// path, its place in the new-card order, and its schedule converted from
// Anki's SM-2 numbers to an FSRS memory state.
//
// Both package layouts are read:
//   - current (Anki 2.1.50+): collection.anki21b, zstd-compressed, with note
//     types, fields, templates and decks in their own tables (protobuf
//     config blobs) and a protobuf media list;
//   - legacy: collection.anki21 / collection.anki2, with note types and
//     decks as JSON in the `col` row and a JSON media map.
// Pure apart from inflating deflated zip entries: no DOM, no storage.
import { decompress } from '../../vendor/fzstd/fzstd.js';
import { fromSm2 } from '../game/srs.js';
import { htmlToText, sanitizeHtml } from './sanitize.js';
import { openSqlite } from './sqlite.js';
import { renderTemplate } from './template.js';
import { zipEntries, zipRead } from './zip.js';

/**
 * @typedef {import('../core/state.js').SrsEntry} SrsEntry
 * @typedef {{
 *   id: string, nid: number, ord: number, deck: string, top: string, sub: string,
 *   frontHtml: string, backHtml: string, whole: boolean, front: string, back: string,
 *   tags: string, pos: number|null, srs: SrsEntry|null
 * }} AnkiCard
 *   id: 'a:' + Anki's card id (stable across re-imports). whole: the back is the
 *   complete answer side (cloze cards), not just what follows the question.
 *   pos: place in Anki's new-card order, for a card never studied.
 * @typedef {{ name: string, zipName: string }} AnkiMedia
 * @typedef {{ top: string, cards: number, studied: number, fresh: number, due: number, suspended: number }} AnkiDeckSummary
 * @typedef {{
 *   format: string, cards: AnkiCard[], media: AnkiMedia[], decks: AnkiDeckSummary[],
 *   notes: number, skipped: number, warnings: string[]
 * }} AnkiPackage
 */

const isZstd = b => b.length > 4 && b[0] === 0x28 && b[1] === 0xb5 && b[2] === 0x2f && b[3] === 0xfd;
const utf8 = new TextDecoder('utf-8');

/** Top-level fields of a protobuf message: [field number, varint value | bytes]. @returns {[number, any][]} */
export function protoFields(buf) {
  /** @type {[number, any][]} */
  const out = [];
  let i = 0;
  const varint = () => { let r = 0, s = 1; for (;;) { const b = buf[i++]; r += (b & 0x7f) * s; s *= 128; if (!(b & 0x80) || i >= buf.length) return r; } };
  while (i < buf.length) {
    const key = varint(), field = Math.floor(key / 8), wire = key % 8;
    if (wire === 0) out.push([field, varint()]);
    else if (wire === 2) { const n = varint(); out.push([field, buf.subarray(i, i + n)]); i += n; }
    else if (wire === 5) i += 4;
    else if (wire === 1) i += 8;
    else break;
  }
  return out;
}
const protoString = (buf, field) => { const f = protoFields(buf).find(x => x[0] === field && x[1] instanceof Uint8Array); return f ? utf8.decode(f[1]) : ''; };

/**
 * @param {Uint8Array} bytes the .apkg / .colpkg file
 * @param {number} [now] epoch ms (for "due now" counts and learning cards)
 * @returns {Promise<AnkiPackage>}
 */
export async function readAnkiPackage(bytes, now) {
  const t = typeof now === 'number' ? now : Date.now();
  const entries = zipEntries(bytes);
  const entry = name => entries.find(e => e.name === name);
  const pick = entry('collection.anki21b') || entry('collection.anki21') || entry('collection.anki2');
  if (!pick) throw new Error('This file has no Anki collection in it');
  let dbBytes = await zipRead(bytes, pick);
  if (isZstd(dbBytes)) dbBytes = decompress(dbBytes);
  const db = openSqlite(dbBytes);
  /** @type {string[]} */
  const warnings = [];
  const col = db.rows('col')[0] || {};
  const crt = +col.crt || 0;

  // Note types: name, whether cloze, field names in order, templates by ordinal.
  /** @type {Map<number, { name: string, cloze: boolean, fields: string[], templates: { ord: number, name: string, q: string, a: string }[] }>} */
  const types = new Map();
  /** @type {Map<number, string[]>} */
  const decks = new Map();
  if (db.has('notetypes')) {
    for (const r of db.rows('notetypes')) {
      const kind = protoFields(r.config || new Uint8Array()).find(f => f[0] === 1 && typeof f[1] === 'number');
      types.set(r.id, { name: r.name, cloze: !!kind && kind[1] === 1, fields: [], templates: [] });
    }
    for (const r of db.rows('fields').sort((a, b) => a.ord - b.ord)) { const nt = types.get(r.ntid); if (nt) nt.fields[r.ord] = r.name; }
    for (const r of db.rows('templates').sort((a, b) => a.ord - b.ord)) {
      const nt = types.get(r.ntid);
      if (nt) nt.templates.push({ ord: r.ord, name: r.name, q: protoString(r.config, 1), a: protoString(r.config, 2) });
    }
    for (const r of db.rows('decks')) decks.set(r.id, String(r.name).split('\x1f'));
  } else {
    let models = {}, deckJson = {};
    try { models = JSON.parse(col.models || '{}'); deckJson = JSON.parse(col.decks || '{}'); } catch (_) { throw new Error('This collection could not be read (note types are not valid JSON)'); }
    for (const m of Object.values(models)) {
      types.set(+m.id, {
        name: m.name, cloze: +m.type === 1,
        fields: (m.flds || []).slice().sort((a, b) => a.ord - b.ord).map(f => f.name),
        templates: (m.tmpls || []).slice().sort((a, b) => a.ord - b.ord).map(x => ({ ord: x.ord, name: x.name, q: x.qfmt || '', a: x.afmt || '' })),
      });
    }
    for (const d of Object.values(deckJson)) decks.set(+d.id, String(d.name).split('::'));
  }

  const noteRows = db.rows('notes');
  const notes = new Map(noteRows.map(n => [n.id, n]));
  /** @type {AnkiCard[]} */
  const cards = [];
  let skipped = 0;
  for (const c of db.rows('cards')) {
    const note = notes.get(c.nid);
    const nt = note && types.get(note.mid);
    if (!note || !nt) { skipped++; continue; }
    const tpl = nt.cloze ? nt.templates[0] : nt.templates.find(x => x.ord === c.ord);
    if (!tpl) { skipped++; continue; }
    const values = String(note.flds || '').split('\x1f');
    /** @type {Record<string, string>} */
    const fields = {};
    nt.fields.forEach((name, i) => { if (name) fields[name] = values[i] || ''; });
    const path = decks.get(c.odid || c.did) || decks.get(c.did) || ['Imported'];
    const special = { Tags: String(note.tags || '').trim(), Type: nt.name, Deck: path.join('::'), Subdeck: path[path.length - 1], Card: tpl.name, CardFlag: '' };
    const clozeOrd = c.ord + 1;
    const q = renderTemplate(tpl.q, fields, { side: 'q', clozeOrd, special });
    const a = renderTemplate(tpl.a, fields, { side: 'a', clozeOrd, special, frontSide: q });
    const frontHtml = sanitizeHtml(q).trim();
    const answer = sanitizeHtml(a);
    // The back of a card is what the answer side adds to the question: after
    // Anki's <hr id=answer>, or after a repeat of the front ({{FrontSide}}).
    // A cloze answer is the same sentence with the gap filled, so it stays whole.
    const MARK = '<hr class="ak-answer">';
    let cut = answer.indexOf(MARK), backHtml = answer.trim(), whole = true;
    if (cut >= 0) { backHtml = answer.slice(cut + MARK.length); whole = false; }
    else if (frontHtml && backHtml.startsWith(frontHtml) && backHtml.length > frontHtml.length) { backHtml = backHtml.slice(frontHtml.length).replace(/^\s*<hr>/, ''); whole = false; }
    backHtml = backHtml.trim();
    const front = htmlToText(frontHtml), back = htmlToText(backHtml);
    if (!front && !/data-ak-src=/.test(frontHtml)) { skipped++; continue; } // a template that renders nothing for this note
    cards.push({
      id: 'a:' + c.id, nid: c.nid, ord: c.ord,
      deck: path.join(' · '), top: path[0], sub: path.slice(1).join(' · '),
      frontHtml, backHtml, whole, front, back,
      tags: special.Tags, pos: c.type === 0 ? +c.due || 0 : null,
      srs: fromSm2(/** @type {any} */ (c), crt, t),
    });
  }

  // Media: only the files the imported cards actually show.
  const wanted = new Set();
  for (const c of cards) for (const m of (c.frontHtml + c.backHtml).matchAll(/data-ak-src="([^"]*)"/g)) wanted.add(htmlToText(m[1]));
  /** @type {AnkiMedia[]} */
  const media = [];
  const mediaEntry = entry('media');
  if (mediaEntry) {
    try {
      let raw = await zipRead(bytes, mediaEntry);
      /** @type {[string, string][]} name, zip entry name */
      let list = [];
      if (isZstd(raw)) {
        raw = decompress(raw);
        let i = 0;
        for (const [field, value] of protoFields(raw)) {
          if (field !== 1 || !(value instanceof Uint8Array)) continue;
          const legacy = protoFields(value).find(f => f[0] === 255 && typeof f[1] === 'number');
          list.push([protoString(value, 1), String(legacy ? legacy[1] : i)]);
          i++;
        }
      } else list = Object.entries(JSON.parse(utf8.decode(raw) || '{}')).map(([zipName, name]) => [String(name), zipName]);
      for (const [name, zipName] of list) if (wanted.has(name) && entry(zipName)) media.push({ name, zipName });
    } catch (e) { warnings.push('The media list could not be read; cards were imported without images.'); }
  }
  const missing = [...wanted].filter(n => !media.some(m => m.name === n)).length;
  if (missing) warnings.push(`${missing} image${missing === 1 ? '' : 's'} referenced by cards ${missing === 1 ? 'is' : 'are'} not in the file.`);
  if (skipped) warnings.push(`${skipped} card${skipped === 1 ? '' : 's'} had nothing on the front and ${skipped === 1 ? 'was' : 'were'} left out.`);

  /** @type {Map<string, AnkiDeckSummary>} */
  const summary = new Map();
  for (const c of cards) {
    let s = summary.get(c.top);
    if (!s) summary.set(c.top, s = { top: c.top, cards: 0, studied: 0, fresh: 0, due: 0, suspended: 0 });
    s.cards++;
    if (!c.srs) s.fresh++;
    else { s.studied++; if (c.srs.x) s.suspended++; else if (c.srs.d <= t) s.due++; }
  }
  return {
    format: pick.name.replace('collection.', ''), cards, media,
    decks: [...summary.values()].sort((a, b) => a.top.localeCompare(b.top)),
    notes: noteRows.length, skipped, warnings,
  };
}

/** One media file's bytes, decompressed. @param {Uint8Array} bytes @param {AnkiMedia} item */
export async function readAnkiMedia(bytes, item) {
  const e = zipEntries(bytes).find(x => x.name === item.zipName);
  if (!e) return null;
  const raw = await zipRead(bytes, e);
  return isZstd(raw) ? decompress(raw) : raw;
}

const MIME = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' };
/** MIME type for an image file name, or '' when it is not an image this app will show (no SVG: it can carry script). */
export function mediaType(name) {
  return MIME[String(name).split('.').pop().toLowerCase()] || '';
}
