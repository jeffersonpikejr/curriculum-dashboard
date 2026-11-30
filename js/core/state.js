// @ts-check
// ── PERSISTENT STATE ──
// P is everything that must survive: page progress, sessions, schedule
// overrides, the FSRS memory of every card, XP and streaks. It lives in
// localStorage under STORAGE_KEY as one JSON object with a `schema` number
// (see js/core/migrate.js) and mirrors to a private gist when sync is on.
//
// Never-wipe rules:
//   - the raw bytes are backed up before a migration first runs on them;
//   - unreadable JSON is copied aside, not overwritten in place;
//   - import, pull, reset and restore each snapshot the current state first;
//   - one rolling snapshot per day is kept for DAILY_BACKUPS days.
import { SCHEMA, migrateState, schemaOf } from './migrate.js';
import { defaultGame } from '../game/xp.js';
import { scheduleAutoSync } from './io.js';

/**
 * @typedef {import('../game/xp.js').GameState} GameState
 * @typedef {{ d: number, s: number, f: number, st: number, r: number, l: number, lr: number, ls: number, sd: number, x?: boolean }} SrsEntry
 *   Compact FSRS card: due (ms), stability, difficulty, state (0 new, 1 learning, 2 review,
 *   3 relearning), reps, lapses, last review (ms, 0 = never), learning step, scheduled days,
 *   x = suspended.
 * @typedef {{ id: string, f: string, b: string, t: number, ts: number }} CustomCard
 * @typedef {{ ts: number, bookKey: string, pagesRead: number, durationMin: number, notes: string, src?: string }} Session
 * @typedef {{
 *   schema: number,
 *   bookProgress: Record<string, number>, bookStartOverrides: Record<string, string>,
 *   bookEndOverrides: Record<string, string>, bookCompleted: Record<string, boolean>,
 *   bookShelved: Record<string, boolean>, cardDefers: Record<string, { until: string, at: number[] }>,
 *   pageBeforeDone: Record<string, number>, deliverablesDone: Record<string, boolean>,
 *   sessions: Session[], leverageLog: any[], scheduleLog: any[], customNotes: Record<string, string>,
 *   autobalance: any, sync: any,
 *   srs: Record<string, SrsEntry>, customCards: CustomCard[], game: GameState
 * }} Persistent
 */

export const STORAGE_KEY = 'curriculum_v4_state';
export const BACKUP_PREFIX = 'curriculum_backup:';
export const DAILY_BACKUPS = 3;
export const GIST_DESCRIPTION = 'Curriculum Dashboard State (do not delete)';
export const SYNC_DEBOUNCE_MS = 2000;

// Persistent state: book progress, completed deliverables, session log, leverage log,
// custom start/end weeks (overrides over data.js BOOK_PROGRESS defaults)
export const DEFAULT_PERSISTENT = {
  schema: SCHEMA,         // save format version (js/core/migrate.js)
  bookProgress: {},
  bookStartOverrides: {},
  bookEndOverrides: {},
  bookCompleted: {},
  bookShelved: {},        // v28 Now & Shelf: {bookKey: true} = out of the plan, no deadline
  cardDefers: {},         // v30: {cardId: {until: 'YYYY-MM-DD', at: [ts, ...]}} = a Today card swiped to a later day
  pageBeforeDone: {},     // v29: {bookKey: page} = the page a book was on when Mark Done overwrote it; Reopen restores it
  deliverablesDone: {},
  sessions: [],
  leverageLog: [],   // legacy: UI removed in v28; kept so older devices and the gist round-trip it
  // P4 #14: append-only audit trail of schedule overrides.
  // Each entry: {ts, bookKey, field: 'startWeek' | 'endWeek', from, to}
  // Written by the edit-book save handler and the reset-overrides handler.
  scheduleLog: [],
  customNotes: {},
  // P1 autobalance: capacity-fit rebalancer config + last-run record.
  // pinned books never move during a rebalance; dismissedUntilIdx suppresses
  // the behind banner until the given global week index (re-arms on the next
  // curriculum week rather than a wall-clock delay).
  autobalance: {
    capacityMode: 'auto',    // 'auto' (measured median) | 'manual'
    manualCapacity: null,    // pp/wk number when manual
    pinned: {},              // {bookKey: true} — persisted pins
    dismissedUntilIdx: null, // global week idx; banner hidden while curIdx < this
    lastRunTs: null,         // ms epoch of last Apply
    lastRun: null,           // {ts, capacity, capacitySource, changes:[{bookKey, from, to}]}
  },
  // v31 the deck. srs: FSRS memory per card id. customCards: the user's own
  // cards. game: XP, streak, daily goal, per-day stats, accepted quests.
  srs: {},
  customCards: [],
  game: defaultGame(),
  sync: {
    token: null,        // GitHub PAT with gist scope
    gistId: null,       // ID of the curriculum gist
    lastPushAt: null,   // ms timestamp of last successful push
    lastPullAt: null,
    lastError: null,    // last error message, if any
    status: 'idle',     // 'idle' | 'syncing' | 'error'
    lastKnownUpdatedAt: null, // P2 #2.4: remote gist updated_at as of our last push/pull — conflict baseline
  },
};

export function cloneDefault() {
  return JSON.parse(JSON.stringify(DEFAULT_PERSISTENT));
}

export function savePersistent() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(P));
    scheduleAutoSync();
  } catch (e) {
    console.warn("Failed to save state:", e);
  }
}

// Same as savePersistent but skips auto-sync — used by sync internals to avoid recursion
export function savePersistentLocalOnly() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(P));
  } catch (e) {
    console.warn("Failed to save state:", e);
  }
}

// ── NORMALIZE ──
// Per-field type guards, run on EVERY path that rebuilds P from untrusted
// JSON (localStorage, a pulled gist, an imported file, a restored backup): a
// malformed or hand-edited save must never land null/typo'd fields in P and
// crash the next render(). Mutates and returns `merged`.
const _isMap = v => !!v && typeof v === 'object' && !Array.isArray(v);
const _num = (v, fallback) => (typeof v === 'number' && isFinite(v) ? v : fallback);

/** @param {any} merged @returns {Persistent} */
export function normalizePersistent(merged) {
  if (!merged || typeof merged !== 'object') return cloneDefault();
  if (!merged.bookProgress || typeof merged.bookProgress !== 'object') merged.bookProgress = {};
  if (!merged.bookStartOverrides || typeof merged.bookStartOverrides !== 'object') merged.bookStartOverrides = {};
  if (!merged.bookEndOverrides || typeof merged.bookEndOverrides !== 'object') merged.bookEndOverrides = {};
  if (!merged.bookCompleted || typeof merged.bookCompleted !== 'object') merged.bookCompleted = {};
  // Rejects arrays too: keys set on an array vanish when it is saved as JSON.
  if (!_isMap(merged.bookShelved)) merged.bookShelved = {};
  if (!_isMap(merged.pageBeforeDone)) merged.pageBeforeDone = {};
  if (!_isMap(merged.cardDefers)) merged.cardDefers = {};
  if (!merged.deliverablesDone || typeof merged.deliverablesDone !== 'object') merged.deliverablesDone = {};
  if (!Array.isArray(merged.sessions)) merged.sessions = [];
  if (!Array.isArray(merged.leverageLog)) merged.leverageLog = [];
  if (!Array.isArray(merged.scheduleLog)) merged.scheduleLog = [];
  if (!merged.customNotes || typeof merged.customNotes !== 'object') merged.customNotes = {};
  if (!merged.autobalance || typeof merged.autobalance !== 'object') merged.autobalance = cloneDefault().autobalance;
  if (!merged.sync || typeof merged.sync !== 'object') merged.sync = cloneDefault().sync;
  // v31
  merged.schema = Math.max(SCHEMA, schemaOf(merged));
  if (!_isMap(merged.srs)) merged.srs = {};
  for (const id of Object.keys(merged.srs)) {
    const e = merged.srs[id];
    if (!_isMap(e) || typeof e.d !== 'number' || !isFinite(e.d)) { delete merged.srs[id]; continue; }
    e.s = _num(e.s, 0); e.f = _num(e.f, 0); e.st = [0, 1, 2, 3].includes(e.st) ? e.st : 0;
    e.r = _num(e.r, 0); e.l = _num(e.l, 0); e.lr = _num(e.lr, 0); e.ls = _num(e.ls, 0); e.sd = _num(e.sd, 0);
  }
  if (!Array.isArray(merged.customCards)) merged.customCards = [];
  merged.customCards = merged.customCards.filter(c => _isMap(c) && typeof c.id === 'string' && typeof c.f === 'string' && typeof c.b === 'string');
  const gd = defaultGame();
  const g = _isMap(merged.game) ? merged.game : (merged.game = gd);
  g.xp = Math.max(0, _num(g.xp, 0)); g.retroXp = Math.max(0, _num(g.retroXp, 0));
  g.goal = _num(g.goal, gd.goal) > 0 ? g.goal : gd.goal;
  g.newPerDay = _num(g.newPerDay, gd.newPerDay) >= 0 ? g.newPerDay : gd.newPerDay;
  g.retention = (_num(g.retention, 0) >= 0.7 && g.retention <= 0.97) ? g.retention : gd.retention;
  if (!_isMap(g.days)) g.days = {};
  if (!_isMap(g.streak)) g.streak = gd.streak;
  g.streak.count = Math.max(0, _num(g.streak.count, 0)); g.streak.best = Math.max(g.streak.count, _num(g.streak.best, 0));
  g.streak.freezes = Math.max(0, _num(g.streak.freezes, 0));
  if (typeof g.streak.lastDay !== 'string') g.streak.lastDay = null;
  if (!Array.isArray(g.streak.frozen)) g.streak.frozen = [];
  g.bestCombo = Math.max(0, _num(g.bestCombo, 0)); g.reviews = Math.max(0, _num(g.reviews, 0));
  if (!_isMap(g.badges)) g.badges = {};
  if (!_isMap(g.accepted)) g.accepted = {};
  if (!_isMap(g.paid)) g.paid = {};
  g.reviewsPerDay = _num(g.reviewsPerDay, 0) > 0 ? g.reviewsPerDay : gd.reviewsPerDay;
  if (!_isMap(g.decksOff)) g.decksOff = {};
  if (!_isMap(g.deckTopic)) g.deckTopic = {};
  if (!_isMap(g.sources)) g.sources = {};
  for (const k of Object.keys(g.sources)) if (typeof g.sources[k] !== 'boolean') delete g.sources[k];
  return merged;
}

/**
 * Adopt a parsed save from anywhere (storage, gist, file, backup): migrate it
 * to SCHEMA, lay it over the defaults, normalize. `sync` (this device's
 * connection) is never taken from the incoming object when one is supplied.
 *
 * `local` is the state being replaced. A save from before the deck (schema 1)
 * knows nothing about card memory, your own cards or XP, so adopting one
 * keeps the local ones instead of resetting them: pulling a gist last written
 * by v30, or importing an old export, must not cost you a streak.
 * @param {any} parsed @param {any} [sync] @param {Persistent} [local]
 * @returns {Persistent}
 */
export function adoptState(parsed, sync, local) {
  const copy = JSON.parse(JSON.stringify(parsed));
  const preDeck = schemaOf(copy) < 2;
  const { state } = migrateState(copy);
  const merged = { ...cloneDefault(), ...state };
  if (preDeck && local && local.game) {
    merged.game = JSON.parse(JSON.stringify(local.game));
    merged.srs = JSON.parse(JSON.stringify(local.srs || {}));
    merged.customCards = JSON.parse(JSON.stringify(local.customCards || []));
  }
  if (sync !== undefined) merged.sync = sync;
  return normalizePersistent(merged);
}

// ── BACKUPS ──
/** What happened at load, for the UI to report once. */
export const LOAD_INFO = { migratedFrom: /** @type {number|null} */ (null), retroXp: 0, corrupt: false, storage: true };

/**
 * Write a named snapshot of raw state JSON. Returns false when storage
 * refuses (quota, private mode); the caller carries on regardless.
 * @param {string} tag @param {string} raw @param {{ keepExisting?: boolean, fromSchema?: number }} [opts]
 */
export function writeBackup(tag, raw, opts) {
  const key = BACKUP_PREFIX + tag;
  try {
    if (opts && opts.keepExisting && localStorage.getItem(key)) return true;
    const body = JSON.stringify({ takenAt: Date.now(), tag, fromSchema: (opts && opts.fromSchema) || null, raw });
    try { localStorage.setItem(key, body); }
    catch (_) { pruneDailyBackups(0); localStorage.setItem(key, body); } // make room once, then retry
    return true;
  } catch (e) {
    console.warn('Backup failed:', e);
    return false;
  }
}

/** Every stored snapshot, newest first. @returns {{ key: string, tag: string, takenAt: number, bytes: number, fromSchema: number|null }[]} */
export function listBackups() {
  const out = [];
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(BACKUP_PREFIX)) continue;
      try {
        const b = JSON.parse(localStorage.getItem(key) || 'null');
        if (b && typeof b.raw === 'string') out.push({ key, tag: key.slice(BACKUP_PREFIX.length), takenAt: +b.takenAt || 0, bytes: b.raw.length, fromSchema: b.fromSchema || null });
      } catch (_) { /* unreadable snapshot: skip it, leave it in place */ }
    }
  } catch (_) {}
  return out.sort((a, b) => b.takenAt - a.takenAt);
}

function pruneDailyBackups(keep) {
  listBackups().filter(b => b.tag.startsWith('daily:')).slice(keep).forEach(b => {
    try { localStorage.removeItem(b.key); } catch (_) {}
  });
}

/** One snapshot of the stored state per local day, the newest DAILY_BACKUPS kept. Called at boot. */
export function rollDailyBackup(dayIso) {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return;
    if (writeBackup('daily:' + dayIso, raw, { keepExisting: true })) pruneDailyBackups(DAILY_BACKUPS);
  } catch (_) {}
}

/** Snapshot the live state before a destructive action (import, pull, reset, restore). */
export function snapshotBefore(action) {
  try { return writeBackup('before-' + action, JSON.stringify(P)); } catch (_) { return false; }
}

/**
 * Replace the live state with a stored snapshot. The current state is
 * snapshotted first, so a restore can itself be undone. This device's sync
 * connection is kept. Returns false when the snapshot is missing or unreadable.
 * @param {string} key
 */
export function restoreBackup(key) {
  try {
    const b = JSON.parse(localStorage.getItem(key) || 'null');
    if (!b || typeof b.raw !== 'string') return false;
    const parsed = JSON.parse(b.raw);
    if (!_isMap(parsed)) return false;
    snapshotBefore('restore');
    P = adoptState(parsed, P.sync, P);
    savePersistent();
    return true;
  } catch (e) {
    console.warn('Restore failed:', e);
    return false;
  }
}

// ── LOAD ──
/** @returns {Persistent} */
export function loadPersistent() {
  let raw = null;
  try { raw = localStorage.getItem(STORAGE_KEY); }
  catch (e) { LOAD_INFO.storage = false; console.warn('Storage unavailable:', e); return cloneDefault(); }
  if (!raw) return cloneDefault();
  let parsed;
  try { parsed = JSON.parse(raw); } catch (_) { parsed = null; }
  if (!_isMap(parsed)) {
    // Unreadable: keep the bytes where they can be recovered by hand, and
    // start from defaults WITHOUT having lost anything.
    LOAD_INFO.corrupt = true;
    writeBackup('unreadable:' + Date.now(), raw);
    console.warn('Saved state was unreadable; a copy was kept under ' + BACKUP_PREFIX + 'unreadable:*');
    return cloneDefault();
  }
  try {
    const from = schemaOf(parsed);
    if (from < SCHEMA) {
      // First run of a newer build on this save: snapshot the exact bytes
      // before touching them. keepExisting: a second tab or a re-run must not
      // replace the true pre-migration copy with an already-migrated one.
      writeBackup('schema-' + from, raw, { keepExisting: true, fromSchema: from });
      const next = adoptState(parsed);
      LOAD_INFO.migratedFrom = from;
      LOAD_INFO.retroXp = next.game.retroXp;
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(next)); } catch (e) { console.warn('Failed to save migrated state:', e); }
      return next;
    }
    return normalizePersistent({ ...cloneDefault(), ...parsed });
  } catch (e) {
    console.warn('Failed to load state:', e);
    writeBackup('unreadable:' + Date.now(), raw);
    LOAD_INFO.corrupt = true;
    return cloneDefault();
  }
}

// Loaded last: loadPersistent() needs every const above it.
/** @type {Persistent} */
export let P = loadPersistent();

// ES modules export a read-only binding: other modules replace the whole
// state (import, pull, reset) through this setter.
/** @param {Persistent} next */
export function setP(next) { P = next; }
