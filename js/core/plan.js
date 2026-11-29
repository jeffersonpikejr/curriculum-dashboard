// @ts-check
import { getAutobalanceConfig, getCurrentPage, getEndWeek, getMeasuredCapacity, getSessionsInRange, getStartWeek, isBookInPlan, weekIdx } from './engine.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_OF_MONTH } from '../data.js';

// ── THIS WEEK ──

// P1 #1.2: the active-book predicate, extracted from renderThisWeek so the
// autobalance solver partitions books with the exact same rule the UI uses.
// P3 #11 semantics preserved: include overdue (cIdx > eIdx, not yet
// complete). Without this the This Week panel silently drops past-target
// books, hiding the very state the OVERDUE pill is supposed to surface.
export function getActiveBookEntries() {
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  return Object.entries(BOOK_PROGRESS).filter(([k, b]) => {
    if (!b) return false;
    if (!isBookInPlan(k)) return false;
    const sIdx = weekIdx(getStartWeek(k));
    const eIdx = weekIdx(getEndWeek(k));
    if (sIdx === null || eIdx === null) return false;
    return cIdx >= sIdx;
  });
}

// P1 #1.2: shared weekly-demand calculator — the weeklyTarget reduce from
// renderThisWeek, extracted verbatim so the autobalance solver's objective
// is bit-identical to the displayed load pill BY CONSTRUCTION rather than
// by copy discipline (this would otherwise have become the 9th inline copy
// of the pacing math). Same ceil(remaining / weeksRem) with the same
// weeksRemaining floor of 1 that renderBookProgress uses.
export function getWeeklyDemand() {
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const perBook = {};
  let total = 0;
  getActiveBookEntries().forEach(([k, b]) => {
    const eIdx = weekIdx(getEndWeek(k));
    if (eIdx === null) return;
    const weeksRem = Math.max(1, eIdx - cIdx + 1);
    const ppw = Math.ceil(Math.max(0, (b.totalPages || 0) - getCurrentPage(k)) / weeksRem);
    perBook[k] = ppw;
    total += ppw;
  });
  return { total, perBook };
}

// The reading queue: every active book, in the order you would read them.
// v29's Read Now rules, generalized from one book to a list:
//   1. books with a session in the last 14 days, most recent first
//   2. then non-overdue books, nearest end week first
//   3. then overdue books, fewest pages left first
// An overdue book's weeks-remaining floors at 1, so its plan rate is every
// page left; `aim` caps that at one focus lane, so it is always doable.
// getWeeklyDemand() itself is untouched: splitting rate from backlog is
// Session 2 (P1-5).
export function getReadingQueue() {
  const active = getActiveBookEntries();
  if (!active.length) return [];
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const left = k => Math.max(0, (BOOK_PROGRESS[k].totalPages || 0) - getCurrentPage(k));
  const lastTs = {};
  getSessionsInRange(14).forEach(s => {
    if (s && typeof s.ts === 'number' && s.ts > (lastTs[s.bookKey] || 0)) lastTs[s.bookKey] = s.ts;
  });
  const overdue = k => weekIdx(getEndWeek(k)) < cIdx;
  const by = fn => (a, b) => fn(a[0]) - fn(b[0]) || left(a[0]) - left(b[0]) || (a[0] < b[0] ? -1 : 1);
  const recent = active.filter(([k]) => lastTs[k]).sort(by(k => -lastTs[k]));
  const rest = active.filter(([k]) => !lastTs[k]);
  const onTime = rest.filter(([k]) => !overdue(k)).sort(by(k => weekIdx(getEndWeek(k))));
  const late = rest.filter(([k]) => overdue(k)).sort(by(left));
  const perBook = getWeeklyDemand().perBook;
  const lane = readingLanePace();
  const week = getSessionsInRange(7);
  return [...recent, ...onTime, ...late].map(([key, book]) => {
    const planRate = perBook[key] || 0;
    const logged = week.filter(s => s.bookKey === key).reduce((sum, s) => sum + (+s.pagesRead || 0), 0);
    return { key, book, currentPage: getCurrentPage(key), aim: Math.min(planRate, lane), planRate, lane, logged, left: left(key), overdue: overdue(key) };
  });
}

// v29's accessor, kept for its callers and tests: the head of the queue.
export function getReadNowSuggestion() {
  return getReadingQueue()[0] || null;
}

// autobalance modal footer (same numbers previously inlined in
// renderThisWeek).
export function loadBand(weeklyTarget) {
  if (weeklyTarget < 80)  return { label: 'LIGHT',      cls: 'on-track' };
  if (weeklyTarget < 140) return { label: 'MODERATE',   cls: 'on-track' };
  if (weeklyTarget < 180) return { label: 'HEAVY',      cls: 'behind' };
  return { label: 'OVERLOAD ⚠', cls: 'behind' };
}

// Fallback weekly capacity when there is no manual setting and no measured
// pace. 40 is close to the real active-period reading pace; the previous 120
// was about 2.5x that and turned every post-lapse rebalance into an
// unrealistic plan (CUR-002). Session 2 (P1-4) replaces it with an
// age-labelled all-time median.
export const DEFAULT_CAPACITY = 40;

// Weekly capacity for placing a book: manual setting, then measured pace,
// then DEFAULT_CAPACITY, clamped [10, 400]. Same source order as the behind
// banner, so the two never disagree.
export function readingCapacity() {
  const ab = getAutobalanceConfig();
  let c = (ab.capacityMode === 'manual' && ab.manualCapacity) ? ab.manualCapacity : null;
  if (c == null) { const m = getMeasuredCapacity(); if (m.value != null) c = m.value; }
  if (c == null || !isFinite(c) || c <= 0) c = DEFAULT_CAPACITY;
  return Math.max(10, Math.min(400, Math.round(c)));
}

// One focus lane = half the weekly capacity, the solver's laneRate. A book
// started at this pace is left alone by a later Rebalance at the same capacity.
export function readingLanePace() {
  return Math.max(1, Math.floor(readingCapacity() / 2));
}

// Effective capacity from the modal's context — clamped [10, 400]; falls
// back to measured, then DEFAULT_CAPACITY (labeled as such in the UI).
export function abEffectiveCapacity(ctx) {
  let v = Math.round(+ctx.capacityInput);
  if (isNaN(v) || v <= 0) v = (ctx.measured && ctx.measured.value != null) ? ctx.measured.value : DEFAULT_CAPACITY;
  return Math.max(10, Math.min(400, v));
}
