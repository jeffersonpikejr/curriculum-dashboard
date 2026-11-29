// @ts-check
// ── SPACED REPETITION ──
// Scheduling is FSRS-6 via the vendored ts-fsrs (vendor/ts-fsrs, MIT). This
// file only adapts it: P.srs stores each card in a compact form (one short
// key per field, times as epoch ms) and this converts to and from the
// library's Card. Pure: every function takes `now`.
import { Rating, State, createEmptyCard, fsrs } from '../../vendor/ts-fsrs/ts-fsrs.js';

/** @typedef {import('../core/state.js').SrsEntry} SrsEntry */

export const AGAIN = 1;
export const HARD = 2;
export const GOOD = 3;
export const EASY = 4;
export const GRADE_NAMES = { 1: 'Again', 2: 'Hard', 3: 'Good', 4: 'Easy' };
/** A card counts as mature once its memory is expected to last three weeks. */
export const MATURE_DAYS = 21;
/** Learning cards due within this window are shown rather than waited for. */
export const LEARN_AHEAD_MS = 20 * 60 * 1000;

const _schedulers = new Map();
/** One scheduler per target retention. Fuzz spreads reviews so cards learned together drift apart. */
function scheduler(retention) {
  const r = (typeof retention === 'number' && retention >= 0.7 && retention <= 0.97) ? retention : 0.9;
  if (!_schedulers.has(r)) _schedulers.set(r, fsrs({ request_retention: r, enable_fuzz: true, enable_short_term: true, maximum_interval: 3650 }));
  return _schedulers.get(r);
}

/** @param {SrsEntry|undefined|null} e @param {number} now */
function toCard(e, now) {
  if (!e) return createEmptyCard(new Date(now));
  return {
    due: new Date(e.d), stability: e.s, difficulty: e.f, elapsed_days: 0, scheduled_days: e.sd || 0,
    learning_steps: e.ls || 0, reps: e.r || 0, lapses: e.l || 0, state: /** @type {any} */ (e.st || State.New),
    last_review: e.lr ? new Date(e.lr) : undefined,
  };
}

/** @param {any} c @param {SrsEntry|undefined|null} prev @returns {SrsEntry} */
function fromCard(c, prev) {
  /** @type {SrsEntry} */
  const e = {
    d: c.due.getTime(), s: +c.stability.toFixed(4), f: +c.difficulty.toFixed(4), st: c.state,
    r: c.reps, l: c.lapses, lr: c.last_review ? c.last_review.getTime() : 0, ls: c.learning_steps || 0, sd: c.scheduled_days || 0,
  };
  if (prev && prev.x) e.x = true;
  return e;
}

/**
 * Apply a grade. Returns the new entry; the caller stores it.
 * @param {SrsEntry|undefined|null} entry undefined = a card never seen
 * @param {1|2|3|4} grade @param {number} now @param {number} [retention]
 * @returns {SrsEntry}
 */
export function rate(entry, grade, now, retention) {
  // A clock that went backwards (time zone, manual change) must not break a
  // review: FSRS rejects a review dated before the previous one.
  const at = Math.max(now, (entry && entry.lr) || 0);
  const res = scheduler(retention).next(toCard(entry, at), new Date(at), /** @type {any} */ (grade));
  return fromCard(res.card, entry);
}

/**
 * When each grade would bring the card back, for the button labels.
 * @param {SrsEntry|undefined|null} entry @param {number} now @param {number} [retention]
 * @returns {Record<number, { due: number, label: string }>}
 */
export function preview(entry, now, retention) {
  now = Math.max(now, (entry && entry.lr) || 0);
  const p = scheduler(retention).repeat(toCard(entry, now), new Date(now));
  /** @type {Record<number, { due: number, label: string }>} */
  const out = {};
  for (const g of [Rating.Again, Rating.Hard, Rating.Good, Rating.Easy]) {
    const due = p[g].card.due.getTime();
    out[g] = { due, label: intervalLabel(due - now) };
  }
  return out;
}

/** Chance of recalling the card right now, 0..1 (1 for a card not yet in review). */
export function retrievability(entry, now, retention) {
  if (!entry || entry.st !== State.Review) return 1;
  try { return scheduler(retention).get_retrievability(toCard(entry, now), new Date(now), false); } catch (_) { return 1; }
}

/** @param {number} ms */
export function intervalLabel(ms) {
  const min = ms / 60000;
  if (min < 1) return '<1m';
  if (min < 60) return Math.round(min) + 'm';
  const h = min / 60;
  if (h < 24) return Math.round(h) + 'h';
  const d = h / 24;
  if (d < 30.5) return Math.round(d) + 'd';
  if (d < 365) return (d / 30.44).toFixed(d < 91 ? 1 : 0).replace(/\.0$/, '') + 'mo';
  return (d / 365.25).toFixed(1).replace(/\.0$/, '') + 'y';
}

/** @param {SrsEntry|undefined|null} e */
export function isLearning(e) { return !!e && (e.st === State.Learning || e.st === State.Relearning); }
/** @param {SrsEntry|undefined|null} e */
export function isReview(e) { return !!e && e.st === State.Review; }
/** @param {SrsEntry|undefined|null} e */
export function isMature(e) { return !!e && e.st === State.Review && e.s >= MATURE_DAYS; }

/** A short status for the card library: New, Learning, Due, or the time until due. */
export function statusLabel(e, now) {
  if (!e) return 'New';
  if (e.x) return 'Suspended';
  if (isLearning(e)) return 'Learning';
  if (e.d <= now) return 'Due';
  return 'In ' + intervalLabel(e.d - now);
}
