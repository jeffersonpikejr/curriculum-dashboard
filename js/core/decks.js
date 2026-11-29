// @ts-check
// ── IMPORTED DECKS (on-device store) ──
// The text and images of decks imported from Anki live in IndexedDB on this
// device: they can be megabytes, they never change after import, and they do
// not belong in the save that is written on every swipe and mirrored to the
// gist. What does belong there is your memory of each card, so an imported
// card's FSRS state is in P.srs like any other, keyed by 'a:' + Anki's own
// card id. Import the same file on a second device and the synced schedule
// lines up with it.
//
// Everything is loaded into memory once at boot (a few thousand small
// records); images are fetched one at a time when a card that shows one is
// drawn.
import { P } from './state.js';

/**
 * @typedef {import('../game/recall.js').RecallCard} RecallCard
 * @typedef {import('../anki/package.js').AnkiCard} AnkiCard
 * @typedef {{ top: string, cards: number, color: string }} ImportedDeck
 */

const DB_NAME = 'curriculum_decks';
/** @type {RecallCard[]} */
let _imported = [];
/** @type {ImportedDeck[]} */
let _importedDecks = [];
/** @type {Map<string, string>} */
const _mediaUrls = new Map();

export function decksSupported() {
  try { return typeof indexedDB !== 'undefined' && !!indexedDB; } catch (_) { return false; }
}

/** @returns {Promise<IDBDatabase>} */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('media')) db.createObjectStore('media', { keyPath: 'name' });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Could not open the deck store'));
    req.onblocked = () => reject(new Error('The deck store is open in another tab'));
  });
}
/** @param {IDBTransaction} tx @returns {Promise<void>} */
const txDone = tx => new Promise((resolve, reject) => {
  tx.oncomplete = () => resolve();
  tx.onerror = () => reject(tx.error || new Error('Deck store write failed'));
  tx.onabort = () => reject(tx.error || new Error('Deck store write was aborted'));
});
/** @template T @param {IDBRequest<T>} req @returns {Promise<T>} */
const reqDone = req => new Promise((resolve, reject) => { req.onsuccess = () => resolve(req.result); req.onerror = () => reject(req.error); });

/** A stable colour for a deck, from its name. */
export function deckColor(top) {
  let h = 0x811c9dc5;
  for (let i = 0; i < top.length; i++) { h ^= top.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return `hsl(${(h >>> 0) % 360} 34% 54%)`; // muted, like the topic colours
}

/** The topic a deck has been filed under (0 = none), from the synced settings. */
export function deckTopic(top) {
  const map = P.game && P.game.deckTopic;
  return (map && +map[top]) || 0;
}
export function deckPaused(top) {
  const map = P.game && P.game.decksOff;
  return !!(map && map[top]);
}

/**
 * Turn stored rows into the cards the deck deals, and decide each one's place
 * in the new-card order: within a deck Anki's own order is kept (sub-deck,
 * then position), and `rank` spreads every deck evenly across the same -1..0
 * range the built-in cards are shuffled over, so decks advance side by side.
 * @param {AnkiCard[]} rows
 */
export function adoptImported(rows) {
  /** @type {Map<string, AnkiCard[]>} */
  const byTop = new Map();
  for (const r of rows) { if (!byTop.has(r.top)) byTop.set(r.top, []); /** @type {AnkiCard[]} */ (byTop.get(r.top)).push(r); }
  /** @type {RecallCard[]} */
  const cards = [];
  /** @type {ImportedDeck[]} */
  const decks = [];
  for (const [top, list] of [...byTop.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    list.sort((a, b) => a.deck.localeCompare(b.deck) || (a.pos === null ? 1e12 : a.pos) - (b.pos === null ? 1e12 : b.pos) || (a.id < b.id ? -1 : 1));
    const color = deckColor(top);
    decks.push({ top, cards: list.length, color });
    list.forEach((r, k) => cards.push({
      id: r.id, kind: 'anki', topic: deckTopic(top), kicker: r.sub || top,
      front: r.front, back: r.back, frontHtml: r.frontHtml, backHtml: r.backHtml, whole: !!r.whole,
      at: 0, weight: 2, rank: -1 + (k + 0.5) / list.length, deck: top, deckPath: r.deck, color,
    }));
  }
  _imported = cards;
  _importedDecks = decks;
  return cards.length;
}

/** Every imported card, paused decks included. */
export function importedCards() { return _imported; }
export function importedDecks() { return _importedDecks; }

/** After a deck's topic changes: re-file its cards without touching the store. */
export function refileImported() {
  for (const c of _imported) c.topic = deckTopic(c.deck || '');
}

/** Read every imported card from the device into memory. Resolves with the count (0 when there is no store). */
export async function loadImportedDecks() {
  if (!decksSupported()) return 0;
  try {
    const db = await openDb();
    const rows = await reqDone(db.transaction('cards').objectStore('cards').getAll());
    db.close();
    return adoptImported(/** @type {AnkiCard[]} */ (rows));
  } catch (e) {
    console.warn('Imported decks could not be loaded:', e);
    return 0;
  }
}

/**
 * Write imported cards and their images to the device, replacing any earlier
 * copy of the same cards (a re-import updates text, never duplicates).
 * @param {AnkiCard[]} cards @param {{ name: string, type: string, data: ArrayBuffer }[]} media
 */
export async function storeImported(cards, media) {
  if (!decksSupported()) throw new Error('This browser has no on-device storage for decks');
  const db = await openDb();
  const tx = db.transaction(['cards', 'media'], 'readwrite');
  const cs = tx.objectStore('cards'), ms = tx.objectStore('media');
  for (const c of cards) cs.put({ id: c.id, nid: c.nid, ord: c.ord, deck: c.deck, top: c.top, sub: c.sub, frontHtml: c.frontHtml, backHtml: c.backHtml, whole: c.whole, front: c.front, back: c.back, tags: c.tags, pos: c.pos });
  for (const m of media) ms.put(m);
  await txDone(tx);
  db.close();
  for (const m of media) { const old = _mediaUrls.get(m.name); if (old) { try { URL.revokeObjectURL(old); } catch (_) {} _mediaUrls.delete(m.name); } }
  return loadImportedDecks();
}

/** Remove a deck's cards from the device. Your review history for them stays in the save. */
export async function removeImportedDeck(top) {
  if (!decksSupported()) return 0;
  const db = await openDb();
  const tx = db.transaction('cards', 'readwrite');
  const store = tx.objectStore('cards');
  for (const c of _imported) if (c.deck === top) store.delete(c.id);
  await txDone(tx);
  db.close();
  return loadImportedDecks();
}

/** An object URL for an imported image, or null. Cached for the life of the page. */
export async function mediaUrl(name) {
  if (_mediaUrls.has(name)) return _mediaUrls.get(name) || null;
  if (!decksSupported()) return null;
  try {
    const db = await openDb();
    const row = await reqDone(db.transaction('media').objectStore('media').get(name));
    db.close();
    if (!row || !row.data || !row.type) return null;
    const url = URL.createObjectURL(new Blob([row.data], { type: row.type }));
    _mediaUrls.set(name, url);
    return url;
  } catch (_) { return null; }
}
