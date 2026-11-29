// @ts-check
import { localDayKey } from './dates.js';
import { readingLanePace } from './plan.js';
import { P, cloneDefault, savePersistent } from './state.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_KEY, CURRENT_WEEK_OF_MONTH, T, dateToMonthIdx, dateToWeekOfMonth, weekKey } from '../data.js';

export function getCurrentPage(bookKey) {
  if (P.bookProgress[bookKey] !== undefined) return P.bookProgress[bookKey];
  return BOOK_PROGRESS[bookKey] ? BOOK_PROGRESS[bookKey].currentPage : 0;
}

export function getStartWeek(bookKey) {
  if (P.bookStartOverrides[bookKey]) return P.bookStartOverrides[bookKey];
  return BOOK_PROGRESS[bookKey] ? BOOK_PROGRESS[bookKey].startWeek : null;
}

export function getEndWeek(bookKey) {
  if (P.bookEndOverrides[bookKey]) return P.bookEndOverrides[bookKey];
  return BOOK_PROGRESS[bookKey] ? BOOK_PROGRESS[bookKey].endWeek : null;
}

export function hasScheduleOverride(bookKey) {
  return !!(P.bookStartOverrides[bookKey] || P.bookEndOverrides[bookKey] || hasCustomNoteOverride(bookKey));
}

export function resetScheduleOverride(bookKey) {
  delete P.bookStartOverrides[bookKey];
  delete P.bookEndOverrides[bookKey];
  delete P.customNotes[bookKey];
}

// P3 #12: per-book free-text note override. Default note lives on
// BOOK_PROGRESS[k].note (hand-written authorial context like "Priority
// chapters only · full book is 537 pp"). User override replaces the default
// in any UI surface that displays it (currently the Reading List author
// line via renderBookProgress).
export function getBookNote(bookKey) {
  if (Object.prototype.hasOwnProperty.call(P.customNotes, bookKey)) {
    return P.customNotes[bookKey];
  }
  return (BOOK_PROGRESS[bookKey] && BOOK_PROGRESS[bookKey].note) || '';
}

export function hasCustomNoteOverride(bookKey) {
  return Object.prototype.hasOwnProperty.call(P.customNotes, bookKey);
}

// P4 #14: append an audit entry when a schedule field changes. Caller is
// responsible for capturing the "from" value BEFORE writing the override and
// the "to" value AFTER. Skips no-op transitions so the log only records real
// edits. Newest-first via unshift.
// P1: optional `source` tag ('autobalance' | 'autobalance-undo') distinguishes
// automated writes from manual edits in the audit trail. Spread only when
// truthy so manual entries keep their pre-P1 shape (backward compatible —
// old clients round-trip unknown fields through the gist unharmed).
export function logScheduleChange(bookKey, field, from, to, source) {
  if (from === to) return;
  P.scheduleLog.unshift({
    ts: Date.now(),
    bookKey,
    field,
    from: from || null,
    to:   to   || null,
    ...(source ? { source } : {})
  });
}

// ── WEEK INDEX HELPERS (P1 #1.1) ──
// Global week index = monthIdx*4 + weekOfMonth — the same m*4+w convention
// as the inline pacing math in renderThisWeek / renderBookProgress (P3 #3.1
// migrates those sites here). Domain: "0-W1" (May 2026 W1) = 1 through
// "13-W4" (Jun 2027 W4) = 56 = MAX_WEEK_IDX, matching generateWeekOptions.
export const MAX_WEEK_IDX = 14 * 4; // "13-W4" — end of the curriculum horizon

export function weekIdx(wk) {
  if (!wk || typeof wk !== 'string') return null;
  const [m, w] = wk.split('-W').map(Number);
  if (isNaN(m) || isNaN(w)) return null;
  return m * 4 + w;
}

// Inverse of weekIdx. Caller guarantees idx is in [1, MAX_WEEK_IDX].
export function idxToWeekKey(idx) {
  const m = Math.floor((idx - 1) / 4);
  const w = idx - m * 4;
  return weekKey(m, w);
}

// The curriculum "now" (CURRENT_MONTH_IDX / CURRENT_WEEK_OF_MONTH / CURRENT_WEEK_KEY)
// is frozen in data.js at page load. A tab left open across a week boundary
// therefore shows stale pacing everywhere. P2 #2.6: detect that drift so the
// UI can prompt a reload; the autobalance apply path uses the same check to
// abort a write against a phantom week.
export function liveWeekIdx() {
  const d = new Date();
  return dateToMonthIdx(d) * 4 + dateToWeekOfMonth(d);
}
export function isWeekStale() {
  return liveWeekIdx() !== CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
}

// ── AUTOBALANCE STATE ACCESSORS (P1 #1.1) ──
// pullFromGist and importState rebuild P via {...cloneDefault(), ...parsed}
// WITHOUT the per-field type guards in loadPersistent, so a malformed remote
// autobalance object can land in P as-is. All reads go through this
// normalizing accessor; writers call ensureAutobalanceState() first so the
// write target is always well-formed.
export function getAutobalanceConfig() {
  const d = cloneDefault().autobalance;
  const raw = (P.autobalance && typeof P.autobalance === 'object') ? P.autobalance : {};
  // Spread raw FIRST so unknown fields written by a newer client survive this
  // round-trip (ensureAutobalanceState replaces P.autobalance with this result
  // and it gets synced), then normalize the known fields on top.
  return {
    ...raw,
    capacityMode: raw.capacityMode === 'manual' ? 'manual' : d.capacityMode,
    manualCapacity: (typeof raw.manualCapacity === 'number' && isFinite(raw.manualCapacity) && raw.manualCapacity > 0)
      ? raw.manualCapacity : d.manualCapacity,
    pinned: (raw.pinned && typeof raw.pinned === 'object') ? raw.pinned : {},
    dismissedUntilIdx: (typeof raw.dismissedUntilIdx === 'number' && isFinite(raw.dismissedUntilIdx))
      ? raw.dismissedUntilIdx : d.dismissedUntilIdx,
    lastRunTs: (typeof raw.lastRunTs === 'number') ? raw.lastRunTs : d.lastRunTs,
    lastRun: (raw.lastRun && typeof raw.lastRun === 'object') ? raw.lastRun : d.lastRun,
  };
}

export function ensureAutobalanceState() {
  P.autobalance = getAutobalanceConfig();
  return P.autobalance;
}

// ── BOOK SCHEDULE → TIMELINE OVERLAY HELPERS ──
// These derive "live" schedule coverage for the timeline overlay. They read
// through getStartWeek/getEndWeek so any user-edited overrides are reflected.
// Completed books are excluded — the overlay is meant to show *upcoming/active*
// work, not history.

export function getTopicBookActiveMonths(topicId) {
  const months = new Set();
  Object.entries(BOOK_PROGRESS).forEach(([k, b]) => {
    if (!b || b.topic !== topicId) return;
    if (!isBookInPlan(k)) return;
    const startWeek = getStartWeek(k);
    const endWeek = getEndWeek(k);
    if (!startWeek || !endWeek) return;
    try {
      const sm = +startWeek.split('-W')[0];
      const em = +endWeek.split('-W')[0];
      if (isNaN(sm) || isNaN(em)) return;
      for (let m = sm; m <= em; m++) months.add(m);
    } catch {}
  });
  return months;
}

export function getTopicBookActiveWeekKeys(topicId) {
  const weeks = new Set();
  Object.entries(BOOK_PROGRESS).forEach(([k, b]) => {
    if (!b || b.topic !== topicId) return;
    if (!isBookInPlan(k)) return;
    const startWeek = getStartWeek(k);
    const endWeek = getEndWeek(k);
    if (!startWeek || !endWeek) return;
    try {
      const [sm, sw] = startWeek.split('-W').map(Number);
      const [em, ew] = endWeek.split('-W').map(Number);
      if ([sm, sw, em, ew].some(isNaN)) return;
      for (let m = sm; m <= em; m++) {
        const wStart = m === sm ? sw : 1;
        const wEnd   = m === em ? ew : 4;
        for (let w = wStart; w <= wEnd; w++) weeks.add(weekKey(m, w));
      }
    } catch {}
  });
  return weeks;
}

export function isBookComplete(bookKey) {
  return P.bookCompleted[bookKey] === true;
}

// v29: Mark Done asks first and remembers the page it overwrites, so Reopen
// can give it back. Returns false when the user declines. One save.
export function markBookDone(bookKey) {
  const book = BOOK_PROGRESS[bookKey];
  if (!book) return false;
  const total = book.totalPages;
  if (!confirm(`Mark "${book.title}" done? Progress jumps to ${total}/${total} pp.`)) return false;
  const cur = getCurrentPage(bookKey);
  if (cur < total) P.pageBeforeDone[bookKey] = cur;
  P.bookCompleted[bookKey] = true;
  P.bookProgress[bookKey] = total;
  savePersistent();
  return true;
}

// Reopen: clear the flag and restore the stashed page. Returns that page, or
// null when there is no usable stash (books completed before v29, or finished
// by reading to the last page), in which case the page is left as it is.
export function reopenBook(bookKey) {
  delete P.bookCompleted[bookKey];
  const book = BOOK_PROGRESS[bookKey];
  const stash = P.pageBeforeDone[bookKey];
  delete P.pageBeforeDone[bookKey];
  let restored = null;
  if (book && typeof stash === 'number' && isFinite(stash) && stash >= 0 && stash < book.totalPages) {
    // Write-or-delete, as in save-edit: no override when it equals the default.
    if (stash === book.currentPage) delete P.bookProgress[bookKey];
    else P.bookProgress[bookKey] = stash;
    restored = stash;
  }
  savePersistent();
  return restored;
}

// ── NOW & SHELF (v28, council P1-3) ──
// The right-size tool. A shelved book leaves the plan entirely: no deadline,
// no weekly demand, no overdue, no solver lane, no timeline overlay. It stays
// loggable. COMPLETE wins: a finished book is complete whatever its shelf
// flag says, and reopening it returns it to the shelf. All mutation goes
// through the named functions below so tests can drive them; bind() only
// wires buttons to them.
export function isBookShelved(bookKey) {
  return !!(P.bookShelved && P.bookShelved[bookKey] === true);
}

export function isBookInPlan(bookKey) {
  return !isBookComplete(bookKey) && !isBookShelved(bookKey);
}

// Unfinished books split into the plan (active or upcoming) and the shelf.
// Completed books appear in neither list.
export function getShelfLists() {
  const inPlan = [], shelved = [];
  Object.entries(BOOK_PROGRESS).forEach(([k, b]) => {
    if (!b || isBookComplete(k)) return;
    (isBookShelved(k) ? shelved : inPlan).push(k);
  });
  return { inPlan, shelved };
}

// Move books onto the shelf. Dates are left alone: they mean nothing while
// shelved, and Start reading rewrites them. Each book's autobalance pin is
// cleared, since a shelved book has no schedule to protect. With
// {clearLastRun: true} ("Shelve all") the last rebalance can no longer be
// undone; undoing it would only rewrite shelved books' dates. One save.
export function shelveBooks(keys, opts) {
  const ab = ensureAutobalanceState();
  let n = 0;
  (keys || []).forEach(k => {
    if (!BOOK_PROGRESS[k] || isBookComplete(k) || isBookShelved(k)) return;
    P.bookShelved[k] = true;
    delete ab.pinned[k];
    logScheduleChange(k, 'shelf', 'now', 'shelf', 'shelf');
    n++;
  });
  if (n) {
    if (opts && opts.clearLastRun) { ab.lastRun = null; ab.lastRunTs = null; }
    savePersistent();
  }
  return n;
}

// Where a book would land if started now. Pure: no writes.
// start = this curriculum week; end = enough weeks to finish at one focus
// lane (half the weekly capacity, the solver's laneRate), clamped to the
// horizon. Returns {start, end, lanePace, weeks} or {refuse: reason}.
export function planStartReading(bookKey) {
  const b = BOOK_PROGRESS[bookKey];
  if (!b) return { refuse: 'unknown' };
  if (isBookComplete(bookKey)) return { refuse: 'complete' };
  if (isWeekStale()) return { refuse: 'stale' };
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  if (!isBookShelved(bookKey)) {
    const sIdx = weekIdx(getStartWeek(bookKey));
    if (sIdx !== null && sIdx <= cIdx) return { refuse: 'active' }; // already being read: keep its history
  }
  const remaining = Math.max(0, (b.totalPages || 0) - getCurrentPage(bookKey));
  if (remaining === 0) return { refuse: 'done' };
  const lanePace = readingLanePace();
  const weeks = Math.max(1, Math.ceil(remaining / lanePace));
  const endIdx = Math.min(MAX_WEEK_IDX, cIdx + weeks - 1);
  return { start: CURRENT_WEEK_KEY, end: idxToWeekKey(endIdx), lanePace, weeks };
}

// Take a book off the shelf and write its planned window with the save-edit
// discipline: capture prev via the accessors, store an override or delete it
// when it equals the data.js default (keeps the ◆ drift badges truthful), log
// each change, save once. Returns the plan, or {refuse} without writing.
export function startReading(bookKey) {
  const plan = planStartReading(bookKey);
  if (plan.refuse) return plan;
  const b = BOOK_PROGRESS[bookKey];
  const prevStart = getStartWeek(bookKey), prevEnd = getEndWeek(bookKey);
  const wasShelved = isBookShelved(bookKey);
  delete P.bookShelved[bookKey];
  if (plan.start === b.startWeek) delete P.bookStartOverrides[bookKey];
  else P.bookStartOverrides[bookKey] = plan.start;
  if (plan.end === b.endWeek) delete P.bookEndOverrides[bookKey];
  else P.bookEndOverrides[bookKey] = plan.end;
  if (wasShelved) logScheduleChange(bookKey, 'shelf', 'shelf', 'now', 'shelf');
  logScheduleChange(bookKey, 'startWeek', prevStart, getStartWeek(bookKey), 'shelf');
  logScheduleChange(bookKey, 'endWeek', prevEnd, getEndWeek(bookKey), 'shelf');
  savePersistent();
  return plan;
}

export function deliverableKey(topicId, subLetter, weekId) {
  return `${topicId}-${subLetter}-${weekId}`;
}

// P3 #13: small helper to find a week object by (topicId, subLetter, weekId)
// without walking the whole T tree at every call site. Used by
// isDeliverableDone to read the static `done:true` default that replaced
// the old inline ✓ glyphs in del strings.
export function findWeek(topicId, subLetter, weekId) {
  const topic = T.find(t => t && t.id === topicId);
  if (!topic) return null;
  const sub = (topic.subs || []).find(s => s && s.l === subLetter);
  if (!sub) return null;
  return (sub.weeks || []).find(w => w && w.wk === weekId) || null;
}

// Three-state truth table:
//   P.deliverablesDone[k] === true   → user-checked
//   P.deliverablesDone[k] === false  → user-explicitly-unchecked (overrides data default)
//   key not in P.deliverablesDone    → fall back to data-side `done` flag
// Why three states: stripping inline ✓ from data.js would lose historical
// completion markers; the data flag preserves them while letting the user
// override either way going forward.
export function isDeliverableDone(topicId, subLetter, weekId) {
  const k = deliverableKey(topicId, subLetter, weekId);
  if (Object.prototype.hasOwnProperty.call(P.deliverablesDone, k)) {
    return P.deliverablesDone[k] === true;
  }
  const w = findWeek(topicId, subLetter, weekId);
  return !!(w && w.done === true);
}

export function toggleDeliverable(topicId, subLetter, weekId) {
  // Explicit set (not delete) so an explicit "unchecked" survives the
  // data-side default. Prior implementation used delete-vs-set which
  // can't represent "user unchecked a default-done item".
  const k = deliverableKey(topicId, subLetter, weekId);
  P.deliverablesDone[k] = !isDeliverableDone(topicId, subLetter, weekId);
  savePersistent();
}

// ── SESSION LOGGING ──
export function logSession(bookKey, pagesRead, durationMin, notes, isoDate, src) {
  // Default to now; if an ISO date (YYYY-MM-DD) is provided, anchor the session
  // to noon local time on that day so backdated logs slot cleanly into the streak.
  let ts;
  if (isoDate && /^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    const d = new Date(isoDate + 'T12:00:00');
    ts = isNaN(d.getTime()) ? Date.now() : d.getTime();
  } else {
    ts = Date.now();
  }
  const pages = Math.max(0, +pagesRead || 0);
  const dur = Math.max(0, +durationMin || 0);
  const safeBookKey = (bookKey && BOOK_PROGRESS[bookKey]) ? bookKey : '';
  // v30: optional `src` ('card') tags where the session came from. Spread only
  // when given, so modal sessions keep their shape.
  P.sessions.push({ ts, bookKey: safeBookKey, pagesRead: pages, durationMin: dur, notes: notes || '', ...(src ? { src } : {}) });
  if (safeBookKey && pages > 0) {
    const book = BOOK_PROGRESS[safeBookKey];
    const cur = getCurrentPage(safeBookKey);
    const total = book.totalPages || 999;
    const newPage = Math.min(total, cur + pages);
    P.bookProgress[safeBookKey] = newPage;
    if (newPage >= total) {
      P.bookCompleted[safeBookKey] = true;
      delete P.pageBeforeDone[safeBookKey]; // finished by reading: nothing to give back
    }
  }
  savePersistent();
}

export function deleteSession(idx) {
  const session = P.sessions[idx];
  if (session && session.bookKey && session.pagesRead) {
    const cur = getCurrentPage(session.bookKey);
    P.bookProgress[session.bookKey] = Math.max(0, cur - session.pagesRead);
    if (P.bookCompleted[session.bookKey] && P.bookProgress[session.bookKey] < (BOOK_PROGRESS[session.bookKey]?.totalPages || 0)) {
      delete P.bookCompleted[session.bookKey];
    }
  }
  P.sessions.splice(idx, 1);
  savePersistent();
}

// ── STATS ──
export function getSessionsInRange(daysBack) {
  const cutoff = Date.now() - daysBack * 86400000;
  return P.sessions.filter(s => s.ts >= cutoff);
}

// P1 #1.3: measured weekly capacity — median pages per curriculum week over
// the last 6 COMPLETED weeks (idx in [cIdx-6, cIdx-1]) that contain at least
// one logged session, scaled by 0.9 as a sustainability haircut. Median over
// session-containing weeks only: a vacation week doesn't drag the estimate
// down (the month-gap scenario), while a single binge week doesn't inflate
// it (the mean would). Requires ≥2 qualifying weeks; otherwise returns
// {value: null} and the caller shows an honestly-labeled default.
// Only READING sessions count: a notes/duration-only session (0 pages) does
// not make its week a "reading week", so it never enters the median — else a
// week of pure reflection notes would count as a 0 and drag measured pace
// toward zero (which would floor the plan at 10 pp/wk and over-compress it).
// Pages coerced to a number (a corrupted import/gist could carry a string;
// app-logged sessions are already numeric). Weeks bucket via the SAME
// quartile anchor as cIdx (dateToMonthIdx*4 + dateToWeekOfMonth), never a
// nearest-midpoint snap, so a late-month session can't leak into the next
// month's W1. Date methods are local-time, honoring the
// app.js:31 local-day invariant (never toISOString).
export function getMeasuredCapacity() {
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const sums = {};
  P.sessions.forEach(s => {
    if (!s || typeof s.ts !== 'number') return;
    const pages = +s.pagesRead || 0;
    if (pages <= 0) return; // notes/duration-only session — not a reading week
    const d = new Date(s.ts);
    const idx = dateToMonthIdx(d) * 4 + dateToWeekOfMonth(d);
    sums[idx] = (sums[idx] || 0) + pages;
  });
  const qualifying = [];
  for (let i = Math.max(1, cIdx - 6); i <= cIdx - 1; i++) {
    if (Object.prototype.hasOwnProperty.call(sums, i)) qualifying.push(sums[i]);
  }
  if (qualifying.length < 2) {
    return { value: null, weeksUsed: qualifying.length, reason: 'insufficient-history' };
  }
  const sorted = [...qualifying].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const value = Math.round(0.9 * median);
  // `low` cues the modal to suggest a manual number instead of trusting a
  // very thin measured pace (< 25 pp/wk).
  return { value, weeksUsed: qualifying.length, low: value < 25 };
}

export function getStreakDays() {
  if (P.sessions.length === 0) return 0;
  const dayKeys = new Set(P.sessions.map(s => localDayKey(s.ts)));
  let streak = 0;
  let d = new Date();
  while (true) {
    const k = localDayKey(d);
    if (dayKeys.has(k)) {
      streak++;
      d.setDate(d.getDate() - 1);
    } else {
      // Allow one-day gap from today (haven't logged yet today)
      if (streak === 0) {
        d.setDate(d.getDate() - 1);
        const k2 = localDayKey(d);
        if (dayKeys.has(k2)) continue;
      }
      break;
    }
  }
  return streak;
}

export function getPagesByDay(daysBack) {
  const result = {};
  const cutoff = Date.now() - daysBack * 86400000;
  P.sessions.forEach(s => {
    if (s.ts < cutoff) return;
    const k = localDayKey(s.ts);
    result[k] = (result[k] || 0) + (s.pagesRead || 0);
  });
  return result;
}
