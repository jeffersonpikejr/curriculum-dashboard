// @ts-check
import { getBookNote, getCurrentPage, getEndWeek, getStartWeek, getTopicBookActiveMonths, hasCustomNoteOverride, isBookComplete, isBookShelved } from '../core/engine.js';
import { S } from '../core/ui-state.js';
import { escapeHtml } from '../core/util.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_OF_MONTH, MF, MY } from '../data.js';
import { progressBarColor } from './plan-view.js';

export function renderBookProgress(bookKey, book) {
  // Defensive guards
  if (!book || !bookKey) return '';
  const totalPages = Math.max(1, book.totalPages || 1);
  const currentPage = Math.max(0, Math.min(totalPages, getCurrentPage(bookKey)));
  const endWeek = getEndWeek(bookKey) || book.endWeek;
  const startWeek = getStartWeek(bookKey) || book.startWeek;

  // Parse weeks safely
  let endIdx, startIdx;
  try {
    const [em,ew] = endWeek.split('-W').map(Number);
    const [sm,sw] = startWeek.split('-W').map(Number);
    if (isNaN(em)||isNaN(ew)||isNaN(sm)||isNaN(sw)) throw new Error('bad week');
    endIdx = em * 4 + ew;
    startIdx = sm * 4 + sw;
  } catch (e) {
    return `<div class="reading-progress">⚠ Invalid scheduling for ${escapeHtml(book.title || bookKey)}</div>`;
  }

  const isComplete = isBookComplete(bookKey);
  const isShelved = !isComplete && isBookShelved(bookKey); // COMPLETE wins
  const pct = (currentPage / totalPages * 100);
  const remaining = Math.max(0, totalPages - currentPage);

  const curIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const weeksRemaining = Math.max(1, endIdx - curIdx + 1);
  const pagesPerWeek = Math.ceil(remaining / weeksRemaining);

  const totalWeeks = Math.max(1, endIdx - startIdx + 1);
  const weeksElapsed = curIdx - startIdx + 1;
  // Pages due by the START of this week, not its end: you have the whole
  // week to read this week's chunk. Measuring against the end of the week
  // flipped a just-started book to "PG BEHIND" on its first logged page
  // (CUR-019; the full fix, anchoring to the page at promotion, is P1-5).
  const expectedPage = Math.round((Math.max(0, weeksElapsed - 1) / totalWeeks) * totalPages);
  const hasStarted = weeksElapsed >= 1;
  // P3 #11: explicit "past target" state. Without this, weeksRemaining
  // floors to 1 forever and the pace label keeps showing "N PG BEHIND"
  // with the same expected denominator — useful telemetry but invisible
  // to the eye. Surface OVERDUE distinctly so it can't blend in.
  const weeksOverdue = (hasStarted && !isComplete && !isShelved) ? Math.max(0, curIdx - endIdx) : 0;
  const isOverdue = weeksOverdue > 0;

  let paceLabel, paceClass;
  if (isComplete) {
    paceLabel = 'COMPLETE ✓';
    paceClass = 'ahead';
  } else if (isShelved) {
    paceLabel = 'ON SHELF';
    paceClass = 'shelved';
  } else if (!hasStarted) {
    paceLabel = 'UPCOMING';
    paceClass = 'on-track';
  } else if (isOverdue) {
    paceLabel = `OVERDUE · ${weeksOverdue} WK${weeksOverdue === 1 ? '' : 'S'} PAST TARGET`;
    paceClass = 'overdue';
  } else if (currentPage === 0 && weeksElapsed <= 1) {
    paceLabel = 'STARTING';
    paceClass = 'on-track';
  } else if (currentPage >= expectedPage - 5) {
    paceLabel = currentPage > expectedPage + 10 ? 'AHEAD' : 'ON TRACK';
    paceClass = currentPage > expectedPage + 10 ? 'ahead' : 'on-track';
  } else {
    const behind = expectedPage - currentPage;
    paceLabel = `${behind} PG BEHIND`;
    paceClass = 'behind';
  }

  const topicColor = `var(--t${book.topic || 2})`;
  const scheduleLabel = isShelved ? 'On the shelf · no deadline'
    : isOverdue
    ? `Past target · ended ${weekLabel(endWeek)}`
    : hasStarted ? `Active · ends ${weekLabel(endWeek)}` : `Starts ${weekLabel(startWeek)}`;

  const goalText = isComplete ? 'Done — pick the next book.'
    : isShelved ? 'Not scheduled. Start reading to add it to your week.'
    : !hasStarted ? `Begins ${weekLabel(startWeek)} (${diffWeeks(curIdx, startIdx)} weeks from now)`
    : isOverdue ? `${remaining} pp left past target — finish ASAP or push the end week`
    : `read ~${pagesPerWeek} pages (${remaining} pp over ${weeksRemaining} weeks)`;

  const priorityNote = book.priorityChapters && book.priorityChapters.length ? `
    <div style="margin-top:8px;padding:8px 10px;background:var(--bg-card);border-radius:4px;border-left:2px solid ${topicColor};">
      <details>
        <summary style="cursor:pointer;font-size:10px;font-family:var(--font-mono);color:var(--text-secondary);text-transform:uppercase;letter-spacing:0.06em;">
          Priority cut · ${book.priorityChapters.length} ch · ${book.priorityTotalPages || totalPages} pp${book.skipChapters ? ` · ${book.skipChapters.length} skipped` : ''}
        </summary>
        <div style="margin-top:6px;display:flex;flex-direction:column;gap:3px;">
          ${book.priorityChapters.map(c => `
            <div style="display:flex;justify-content:space-between;gap:8px;font-size:10px;font-family:var(--font-mono);color:var(--text-secondary);">
              <span>Ch.${c.ch} ${escapeHtml(c.name)}</span>
              <span style="color:var(--text-muted);">pp.${escapeHtml(c.pages)} · ${c.count}</span>
            </div>
          `).join('')}
          ${book.secondaryChapters && book.secondaryChapters.length ? `
            <div style="margin-top:6px;padding-top:6px;border-top:1px dashed var(--border);font-size:9px;font-family:var(--font-mono);color:var(--text-dim);text-transform:uppercase;letter-spacing:0.05em;">Optional / deferred</div>
            ${book.secondaryChapters.map(c => `
              <div style="display:flex;justify-content:space-between;gap:8px;font-size:10px;font-family:var(--font-mono);color:var(--text-dim);">
                <span>Ch.${c.ch} ${escapeHtml(c.name)}</span>
                <span>pp.${escapeHtml(c.pages)} · ${c.count}</span>
              </div>
            `).join('')}
          ` : ''}
        </div>
      </details>
    </div>
  ` : '';

  return `
    <div class="reading-progress" style="border-left:3px solid ${topicColor};${(isComplete || isShelved)?'opacity:0.7;':''}">
      <div class="rp-head">
        <div>
          <div class="rp-title">${escapeHtml(book.title)}</div>
          <div class="rp-author">${escapeHtml(book.author || '')}${(() => {
            const liveNote = getBookNote(bookKey);
            if (!liveNote) return '';
            const drifted = hasCustomNoteOverride(bookKey) && liveNote !== (book.note || '');
            const driftMark = drifted ? ` <span class="when-drift" title="Default: ${escapeHtml(book.note || '(none)')}">◆</span>` : '';
            return ' · ' + escapeHtml(liveNote) + driftMark;
          })()}</div>
          <div style="font-size:9px;font-family:var(--font-mono);color:var(--text-muted);margin-top:2px;">${scheduleLabel}</div>
        </div>
        <div class="rp-stats">${currentPage} / ${totalPages} pp · ${Math.round(pct)}%</div>
      </div>
      ${(() => {
        // Weekly target overlay: a chunk inside the bar starting at the
        // current % and spanning the next pagesPerWeek's worth of pages.
        // Skip if not started or already complete — nothing to project.
        // For overdue books the chunk legitimately stretches to 100% (the
        // floored weeksRemaining=1 makes pagesPerWeek = all remaining).
        const showTarget = hasStarted && !isComplete && !isShelved && remaining > 0 && pagesPerWeek > 0;
        if (!showTarget) {
          return `<div class="rp-bar"><div class="rp-bar-fill" style="width:${pct}%;background:${progressBarColor(pct)};"></div></div>`;
        }
        const chunkPct = Math.min(100 - pct, (pagesPerWeek / totalPages) * 100);
        const targetTitle = `Weekly target: ${pagesPerWeek} pp (this week's chunk)`;
        return `<div class="rp-bar">
          <div class="rp-bar-fill" style="width:${pct}%;background:${progressBarColor(pct)};"></div>
          <div class="rp-bar-target" style="left:${pct}%;width:${chunkPct.toFixed(2)}%;" title="${targetTitle}"></div>
        </div>`;
      })()}
      <div class="rp-week-goal" title="Weekly target = remaining pages ÷ weeks remaining until target end date. Edit the book to push the end date if pace shifts.">
        <span><strong>This week:</strong> ${goalText}</span>
        <span class="rp-pace ${paceClass}">${paceLabel}</span>
      </div>
      ${priorityNote}
      <div class="rp-actions">
        ${!isComplete ? `<button class="btn btn-small btn-primary" data-modal="log-session" data-book="${bookKey}">+ Log Pages</button>` : ''}
        ${isShelved ? `<button class="btn btn-small btn-primary" data-start-reading="${bookKey}">Start reading</button>` : ''}
        <button class="btn btn-small" data-modal="edit-book" data-book="${bookKey}">Edit</button>
        ${!isComplete && !isShelved ? `<button class="btn btn-small btn-ghost" data-shelve="${bookKey}">Shelve</button>` : ''}
        ${!isComplete ? `<button class="btn btn-small btn-ghost" data-mark-complete="${bookKey}">Mark Done</button>` : `<button class="btn btn-small btn-ghost" data-mark-incomplete="${bookKey}">Reopen</button>`}
      </div>
    </div>
  `;
}

export function weekLabel(wk) {
  if (!wk) return '—';
  try {
    const [m,w] = wk.split('-W').map(Number);
    if (isNaN(m)||isNaN(w)||m<0||m>=MF.length) return wk;
    return `${MF[m]} ${MY[m]} W${w}`;
  } catch { return wk; }
}

export function diffWeeks(curIdx, targetIdx) {
  return Math.max(0, targetIdx - curIdx);
}

// Format a tracked book's schedule as a human-readable range, using the live
// (override-aware) accessors. Returns { text, drifted } where `drifted` is
// true iff the user has edited the start or end week away from the data.js
// default. Callers fall back to the hand-written r.when string if this
// returns null (unknown bookKey).
export function formatBookSchedule(bookKey) {
  const book = BOOK_PROGRESS[bookKey];
  if (!book) return null;
  if (isBookShelved(bookKey) && !isBookComplete(bookKey)) return { text: 'Shelved', drifted: false };
  const liveStart = getStartWeek(bookKey);
  const liveEnd   = getEndWeek(bookKey);
  if (!liveStart || !liveEnd) return null;
  const drifted = (liveStart !== book.startWeek) || (liveEnd !== book.endWeek);
  const text = (liveStart === liveEnd)
    ? weekLabel(liveStart)
    : `${weekLabel(liveStart)} – ${weekLabel(liveEnd)}`;
  return { text, drifted };
}

// Derive a topic's actual timeframe from the union of (a) its tracked books'
// live start/end weeks and (b) its sub-topics' declared month ranges. Returns
// { text } as a "May 2026 – Dec 2026" style string, or null if neither data
// source has anything to contribute (in which case the caller falls back to
// the hand-written t.tf string).
//
// Why both sources: some topics (e.g. Health) track only one book per quarter
// but have sub-topics spanning many months without books. Books alone would
// understate the span; sub-topic months alone would miss user-edited book
// pushes. Union gives the most honest range.
export function getDerivedTopicTimeframe(t) {
  if (!t) return null;
  let minIdx = null, maxIdx = null;
  const updateRange = (sIdx, eIdx) => {
    if (minIdx === null || sIdx < minIdx) minIdx = sIdx;
    if (maxIdx === null || eIdx > maxIdx) maxIdx = eIdx;
  };

  // (a) Books belonging to this topic — use live (override-aware) accessors.
  Object.entries(BOOK_PROGRESS).forEach(([k, b]) => {
    if (!b || b.topic !== t.id) return;
    if (isBookShelved(k) && !isBookComplete(k)) return; // a shelved book's stale dates don't stretch the topic
    const sw = getStartWeek(k);
    const ew = getEndWeek(k);
    if (!sw || !ew) return;
    try {
      const [sm, swk] = sw.split('-W').map(Number);
      const [em, ewk] = ew.split('-W').map(Number);
      if ([sm, swk, em, ewk].some(isNaN)) return;
      updateRange(sm * 4 + swk, em * 4 + ewk);
    } catch {}
  });

  // (b) Sub-topic declared month ranges (s.mo). Use month-start (W1) and
  // month-end (W4) for the first/last active month respectively.
  const subs = Array.isArray(t.subs) ? t.subs : [];
  subs.forEach(s => {
    if (!s) return;
    const sMo = Array.isArray(s.mo) ? s.mo : [];
    if (sMo.length === 0) return;
    const firstM = sMo[0];
    const lastM  = sMo[sMo.length - 1];
    if (isNaN(firstM) || isNaN(lastM)) return;
    updateRange(firstM * 4 + 1, lastM * 4 + 4);
  });

  if (minIdx === null || maxIdx === null) return null;
  const startM = Math.floor((/** @type {number} */ (minIdx) - 1) / 4);
  const endM   = Math.floor((/** @type {number} */ (maxIdx) - 1) / 4);
  if (startM < 0 || startM >= MF.length || endM < 0 || endM >= MF.length) return null;
  const startLabel = `${MF[startM]} ${MY[startM]}`;
  const endLabel   = `${MF[endM]} ${MY[endM]}`;
  const text = (startM === endM) ? startLabel : `${startLabel} – ${endLabel}`;
  return { text };
}

// Derive the union of declared topic months (t.mo) and months covered by the
// topic's live book schedules. Used by the Active Months mini-calendar on
// topic tabs to surface override-driven schedule drift without losing the
// declared baseline. Months added by the book schedule but absent from t.mo
// are rendered outlined (not filled); declared months keep the solid swatch.
//
// Returns:
//   declared : Set of t.mo month indices
//   fromBooks: Set of month indices covered by live book schedules
//   added    : fromBooks minus declared (the "derived-only" months)
//   drifted  : true when added.size > 0
export function getDerivedTopicActiveMonths(t) {
  const declared = new Set(Array.isArray(t && t.mo) ? t.mo : []);
  const fromBooks = (t && t.id) ? getTopicBookActiveMonths(t.id) : new Set();
  const added = new Set();
  fromBooks.forEach(m => { if (!declared.has(m)) added.add(m); });
  return { declared, fromBooks, added, drifted: added.size > 0 };
}

export function renderCluster(cluster, color) {
  return `
    <div class="cluster-box" style="border-left:3px solid ${color};">
      <div class="cluster-title" style="color:${color};">${cluster.title}</div>
      <div class="cluster-desc">${cluster.desc} <span style="color:var(--text-dim);">· ${cluster.span}</span></div>
      <div class="cluster-items">
        ${cluster.items.map(i => `
          <div class="cluster-item">
            <span class="cluster-item-title">${i.title}</span>
            <span class="cluster-item-meta">${i.meta}</span>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

