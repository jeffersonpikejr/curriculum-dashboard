// @ts-check
import { MAX_WEEK_IDX, ensureAutobalanceState, getCurrentPage, getEndWeek, getStartWeek, idxToWeekKey, isBookComplete, isBookInPlan, isWeekStale, logScheduleChange, weekIdx } from './engine.js';
import { getWeeklyDemand } from './plan.js';
import { P, savePersistent } from './state.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_KEY, CURRENT_WEEK_OF_MONTH, tierOf } from '../data.js';
import { closeModal, toast } from '../ui/chrome.js';

// ── AUTOBALANCE SOLVER — FOCUS MODE (P2 #2.3) ──
// Pure and deterministic: no Date.now(), no randomness, no writes.
//
// Philosophy (replaces P1's spread/water-fill): rather than give every active
// book a thin weekly slice — which trickled low-priority books to Jun 2027 at
// 2–5 pp/wk — FOCUS fully funds books in priority order and SEQUENCES the
// rest. It walks a per-week load timeline and places each book, in priority
// order, into the earliest contiguous window (from its earliest legal start)
// where it can read at a real "lane" pace without pushing any week over
// capacity. Two lanes run concurrently (laneRate = floor(capacity/2)), so ~2
// books are in flight at once and lower-priority books DEFER — their start
// slides to when a leader finishes and frees a lane. Each book's start AND end
// are derived from its placement, so this subsumes P2's start-slides
// (deferrals slide the start) and ahead-compression (a funded leader's end is
// pulled in to its fast-pace finish).
//
// Priority order: tier asc (Sprint→Core→…), earlier live end, larger
// remaining, bookKey tiebreak — deterministic, so same state → same plan.
//
// Guarantees:
// - No week exceeds capacity by construction (every placement is fit-tested).
// - IDEMPOTENT: post-apply each book's live start/end equals its placement, so
//   a rerun re-derives the identical schedule and returns an empty plan.
// - Never starts a book EARLIER than max(today, its live start) — active books
//   can pause-and-resume (start slides later) but are never pulled into the
//   past; upcoming books never jump ahead of their planned start.
// - UNRESOLVED means genuine saturation — no capacity-respecting window exists
//   before Jun 2027 even at the reduced horizon rate.
//
// locks: Set<bookKey> (session locks ∪ persisted pins). Locked books never
// move and PRE-CHARGE their live even-spread load, so pinning an overdue
// monster honestly consumes lanes and pushes everything else later.
export function computeRebalancePlan(opts) {
  const capacity = Math.round(+((opts && opts.capacity)) || 0);
  const capacitySource = (opts && opts.capacitySource) || 'manual';
  const lockSet = (opts && opts.locks instanceof Set) ? opts.locks : new Set();
  if (!isFinite(capacity) || capacity < 10) {
    return { error: 'capacity-too-low', capacity, capacitySource, changes: [], unresolved: [], markDone: [], invalid: [], locked: [], unchanged: [], asOf: CURRENT_WEEK_KEY };
  }
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const EPS = 1e-6;

  // POOL — every non-complete book, via the live accessors.
  const pool = [], markDone = [], invalid = [];
  Object.entries(BOOK_PROGRESS).forEach(([k, b]) => {
    if (!b || !isBookInPlan(k)) return; // complete or shelved: not scheduled
    const sIdx = weekIdx(getStartWeek(k));
    const eIdx = weekIdx(getEndWeek(k));
    if (sIdx === null || eIdx === null) {
      // Mirrors the "⚠ Invalid scheduling" card path — excluded but listed.
      invalid.push({ bookKey: k, title: b.title || k });
      return;
    }
    const remaining = Math.max(0, (b.totalPages || 0) - getCurrentPage(k));
    if (remaining === 0) {
      // Finished reading but checkbox not ticked. Completion is the
      // checkbox's job (P3 #13) — never write bookCompleted from here.
      markDone.push({ bookKey: k, title: b.title || k });
      return;
    }
    pool.push({ k, b, sIdx, eIdx, remaining, tier: tierOf(b.topic) });
  });

  const locked      = pool.filter(x => lockSet.has(x.k));
  const schedulable = pool.filter(x => !lockSet.has(x.k)); // active + upcoming, focus-sequenced

  // PRE-CHARGE — locked books consume capacity across their live window but
  // never move. (Upcoming books are NOT pre-charged here — focus schedules
  // them below, sliding their start when the near-term is saturated.)
  const load = new Array(MAX_WEEK_IDX + 1).fill(0);
  locked.forEach(x => {
    const w0 = Math.max(x.sIdx, cIdx);
    const w1 = Math.min(Math.max(x.eIdx, w0), MAX_WEEK_IDX);
    const rate = x.remaining / (w1 - w0 + 1);
    for (let t = w0; t <= w1; t++) load[t] += rate;
  });

  // FOCUS PLACEMENT — priority order, earliest capacity-respecting window.
  schedulable.sort((a, b) =>
    a.tier - b.tier || a.eIdx - b.eIdx || b.remaining - a.remaining || (a.k < b.k ? -1 : 1));
  // laneRate = floor(capacity/2): two full lanes fit (2·floor ≤ capacity), so
  // ~2 books run at once; a smaller book uses less and lets a third squeeze in.
  const laneRate = Math.max(1, Math.floor(capacity / 2));

  const changes = [], unresolved = [], unchanged = [];
  // Projected This Week demand AFTER applying, computed with the SAME
  // spread-to-end model + active predicate as getWeeklyDemand / the This Week
  // pill (ceil(remaining / (end − today + 1)) over books whose start ≤ today).
  // This is what the pill will show post-apply, so the footer's before→after
  // is apples-to-apples and matches reality — deferred books drop out here
  // because their start moves into the future (they stop being "active").
  let afterDemand = 0;
  const projectDemand = (remaining, endIdx) => Math.ceil(remaining / Math.max(1, endIdx - cIdx + 1));
  locked.forEach(x => { if (x.sIdx <= cIdx) afterDemand += projectDemand(x.remaining, x.eIdx); });
  schedulable.forEach(x => {
    const earliest = Math.max(cIdx, x.sIdx); // never before today or its planned start
    const rate = Math.min(x.remaining, laneRate);
    const duration = Math.max(1, Math.ceil(x.remaining / rate));
    // Slide the start forward to the first window [s, s+duration-1] that fits
    // under capacity given everything placed so far.
    let s0 = null;
    for (let s = earliest; s + duration - 1 <= MAX_WEEK_IDX; s++) {
      let fits = true;
      for (let t = s; t <= s + duration - 1; t++) {
        if (load[t] + rate > capacity + EPS) { fits = false; break; }
      }
      if (fits) { s0 = s; break; }
    }
    // Reading window [readFrom, readTo] is where load is committed. The
    // RECORDED start only moves when the book is DEFERRED to begin later than
    // now — an active book that keeps reading from this week retains its
    // historical (possibly past) start, so it doesn't spuriously read as
    // "starting now". Upcoming books record wherever they were placed.
    let readFrom, eFinal, placedRate;
    if (s0 !== null) {
      readFrom = s0; eFinal = s0 + duration - 1; placedRate = rate;
    } else {
      // Saturated — no full-lane window fits by the horizon. Fall back to the
      // widest honest window (earliest → Jun 2027) at the reduced even rate;
      // flagged unresolved. May run some weeks hot (surfaced via peakWeek).
      readFrom = Math.min(earliest, MAX_WEEK_IDX);
      eFinal = MAX_WEEK_IDX;
      placedRate = x.remaining / (eFinal - readFrom + 1);
      unresolved.push({ bookKey: x.k, title: x.b.title || x.k, needsPagesPerWeek: Math.ceil(placedRate) });
    }
    for (let t = readFrom; t <= eFinal; t++) load[t] += placedRate;
    const sFinal = (x.sIdx <= cIdx && readFrom <= cIdx) ? x.sIdx : readFrom;
    if (sFinal <= cIdx) afterDemand += projectDemand(x.remaining, eFinal); // still active post-apply

    const startMoved = sFinal !== x.sIdx;
    const endMoved   = eFinal !== x.eIdx;
    if (startMoved || endMoved) {
      changes.push({
        bookKey: x.k, title: x.b.title || x.k, topic: x.b.topic, tier: x.tier,
        remaining: x.remaining,
        fromStart: idxToWeekKey(x.sIdx), toStart: idxToWeekKey(sFinal),
        fromEnd: idxToWeekKey(x.eIdx),   toEnd: idxToWeekKey(eFinal),
        startDelta: sFinal - x.sIdx,
        endDelta: eFinal - x.eIdx,
        // deferred = an active book pushed to start in the future (paused)
        deferred: x.sIdx <= cIdx && sFinal > cIdx,
        oldRate: Math.ceil(x.remaining / Math.max(1, x.eIdx - cIdx + 1)),
        newRate: Math.ceil(placedRate),
      });
    } else {
      unchanged.push({ bookKey: x.k, title: x.b.title || x.k });
    }
  });

  // Peak committed week + count of weeks running over capacity. Only the
  // unresolved fallback (or pins) can push weeks hot; when it happens it can be
  // MANY weeks, not just the peak, so surface the count too (honest — the
  // fallback comment used to imply peakWeek covered it).
  let peakLoad = 0, peakIdx = cIdx, hotWeeks = 0;
  for (let t = cIdx; t <= MAX_WEEK_IDX; t++) {
    if (load[t] > peakLoad) { peakLoad = load[t]; peakIdx = t; }
    if (load[t] > capacity + EPS) hotWeeks++;
  }

  return {
    changes, unresolved, markDone, invalid, unchanged,
    locked: locked.map(x => ({ bookKey: x.k, title: x.b.title || x.k })),
    before: getWeeklyDemand().total,
    after: afterDemand, // projected This Week pill value (matches post-apply)
    peakWeekLoad: Math.round(peakLoad),
    peakWeek: idxToWeekKey(peakIdx),
    hotWeeks,
    capacity, capacitySource,
    asOf: CURRENT_WEEK_KEY,
  };
}

// Load-band thresholds — single source for the This Week pill and the

// ── AUTOBALANCE APPLY (P1 #1.5) ──
// The ONLY write path for autobalance. Follows the save-edit discipline
// (app.js save-edit handler): capture prev via accessor BEFORE mutating,
// write-or-DELETE-when-equal-to-default so ◆ drift badges and
// hasScheduleOverride stay truthful, one audit entry per real change
// (source-tagged), ONE savePersistent() per batch → one debounced gist push.
// `prefs` ({capacityMode, manualCapacity, pinned}) persists the modal's
// capacity choice and pins alongside a SUCCESSFUL apply only.
export function applyRebalancePlan(plan, prefs) {
  if (!plan || !Array.isArray(plan.changes) || plan.changes.length === 0) {
    toast('Nothing to apply');
    return;
  }
  // Week-drift abort: the plan was computed against the page-load week
  // anchor (CURRENT_* frozen in data.js). If the real week rolled over while
  // the tab sat open, every pace number on screen is stale — reload rather
  // than write against a phantom week. (P2 #2.6: same check the banner uses.)
  if (isWeekStale()) {
    toast('Week changed since page load — reload before applying', true);
    return;
  }
  const applied = [];
  let skipped = 0;
  plan.changes.forEach(ch => {
    const book = BOOK_PROGRESS[ch.bookKey];
    if (!book || !isBookInPlan(ch.bookKey)) { skipped++; return; }
    const prevStart = getStartWeek(ch.bookKey);
    const prevEnd   = getEndWeek(ch.bookKey);
    // Per-change staleness guard: a gist pull or second-tab edit under the
    // open modal degrades to partial-apply-with-explanation, never a blind
    // overwrite of state the user hasn't seen. Focus mode moves start AND end,
    // so both must still match what the plan was computed against.
    if (prevStart !== ch.fromStart || prevEnd !== ch.fromEnd) { skipped++; return; }
    // Write-or-delete-when-equal-to-default so ◆ drift badges stay truthful.
    if (ch.toStart === book.startWeek) delete P.bookStartOverrides[ch.bookKey];
    else P.bookStartOverrides[ch.bookKey] = ch.toStart;
    if (ch.toEnd === book.endWeek) delete P.bookEndOverrides[ch.bookKey];
    else P.bookEndOverrides[ch.bookKey] = ch.toEnd;
    logScheduleChange(ch.bookKey, 'startWeek', prevStart, getStartWeek(ch.bookKey), 'autobalance');
    logScheduleChange(ch.bookKey, 'endWeek',   prevEnd,   getEndWeek(ch.bookKey),   'autobalance');
    applied.push({ bookKey: ch.bookKey, fromStart: ch.fromStart, toStart: ch.toStart, fromEnd: ch.fromEnd, toEnd: ch.toEnd });
  });
  const ab = ensureAutobalanceState();
  if (prefs) {
    ab.capacityMode = prefs.capacityMode === 'manual' ? 'manual' : 'auto';
    if (prefs.capacityMode === 'manual' && typeof prefs.manualCapacity === 'number') {
      ab.manualCapacity = prefs.manualCapacity;
    }
    if (prefs.pinned && typeof prefs.pinned === 'object') ab.pinned = prefs.pinned;
  }
  ab.lastRunTs = Date.now();
  ab.lastRun = { ts: ab.lastRunTs, capacity: plan.capacity, capacitySource: plan.capacitySource, changes: applied };
  savePersistent();
  closeModal(); // closes + re-renders: every surface re-derives via the accessors
  const parts = [`⚖ Rebalanced ${applied.length} ${applied.length === 1 ? 'book' : 'books'}`];
  if (skipped) parts.push(`${skipped} skipped (state changed)`);
  if (plan.unresolved.length) parts.push(`${plan.unresolved.length} can't fit by Jun 2027`);
  toast(parts.join(' · '));
}

// ── AUTOBALANCE UNDO (P2 #2.1) ──
// Reverse the most recent apply through the SAME write path: restore each
// book's start AND end to its pre-rebalance value (delete-when-equal-to-default
// so drift badges stay truthful), audit-tagged 'autobalance-undo'. Per-change
// guard: only revert a book whose start+end are still where the rebalance left
// them, so a manual edit made after the rebalance is respected, not clobbered.
// The run is consumed (lastRun cleared) so undo can't double-apply. Handles
// both the focus-mode change shape (start+end) and any legacy P1 end-only run.
export function undoLastRebalance() {
  const ab = ensureAutobalanceState();
  const run = ab.lastRun;
  if (!run || !Array.isArray(run.changes) || run.changes.length === 0) { toast('Nothing to undo'); return; }
  if (isWeekStale()) { toast('Week changed since page load — reload before undoing', true); return; }
  let reverted = 0, skipped = 0;
  run.changes.forEach(ch => {
    const book = BOOK_PROGRESS[ch.bookKey];
    if (!book || isBookComplete(ch.bookKey)) { skipped++; return; } // symmetry with apply
    // Normalize legacy {from,to} (end-only) to the start+end shape.
    const fromStart = ch.fromStart, toStart = ch.toStart;
    const fromEnd = ch.fromEnd !== undefined ? ch.fromEnd : ch.from;
    const toEnd   = ch.toEnd   !== undefined ? ch.toEnd   : ch.to;
    const hasStart = fromStart !== undefined && toStart !== undefined;
    // Guard: end must match; if the run moved the start too, that must match as well.
    if (getEndWeek(ch.bookKey) !== toEnd) { skipped++; return; }
    if (hasStart && getStartWeek(ch.bookKey) !== toStart) { skipped++; return; }
    if (hasStart) {
      const prevStart = getStartWeek(ch.bookKey);
      if (fromStart === book.startWeek) delete P.bookStartOverrides[ch.bookKey];
      else P.bookStartOverrides[ch.bookKey] = fromStart;
      logScheduleChange(ch.bookKey, 'startWeek', prevStart, getStartWeek(ch.bookKey), 'autobalance-undo');
    }
    const prevEnd = getEndWeek(ch.bookKey);
    if (fromEnd === book.endWeek) delete P.bookEndOverrides[ch.bookKey];
    else P.bookEndOverrides[ch.bookKey] = fromEnd;
    logScheduleChange(ch.bookKey, 'endWeek', prevEnd, getEndWeek(ch.bookKey), 'autobalance-undo');
    reverted++;
  });
  ab.lastRun = null;
  ab.lastRunTs = null;
  savePersistent();
  closeModal();
  const parts = [`↺ Reverted ${reverted} ${reverted === 1 ? 'book' : 'books'}`];
  if (skipped) parts.push(`${skipped} skipped (changed since)`);
  toast(parts.join(' · '));
}
