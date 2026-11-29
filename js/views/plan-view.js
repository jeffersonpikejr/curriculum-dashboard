// @ts-check
import { isViewingToday, localDayKey } from '../core/dates.js';
import { getAutobalanceConfig, getCurrentPage, getEndWeek, getMeasuredCapacity, getPagesByDay, getSessionsInRange, getShelfLists, getStartWeek, getStreakDays, isBookInPlan, planStartReading, weekIdx } from '../core/engine.js';
import { getActiveBookEntries, getWeeklyDemand, loadBand } from '../core/plan.js';
import { P } from '../core/state.js';
import { S } from '../core/ui-state.js';
import { escapeHtml } from '../core/util.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_OF_MONTH, MF, MY, SYNTOPIC_CLUSTERS, T } from '../data.js';
import { renderBookProgress, renderCluster, weekLabel } from './books.js';

export function renderThisWeek() {
  // Reading progress for current week (P1 #1.2: shared predicate)
  const activeBooks = getActiveBookEntries();

  // Upcoming books (start within next 4 weeks)
  const upcomingBooks = Object.entries(BOOK_PROGRESS).filter(([k,b]) => {
    if (!isBookInPlan(k)) return false;
    const startWeek = getStartWeek(k);
    if (!startWeek) return false;
    try {
      const [sm,sw] = startWeek.split('-W').map(Number);
      const sIdx = sm * 4 + sw;
      const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
      return sIdx > cIdx && sIdx <= cIdx + 4;
    } catch { return false; }
  });

  // Stats
  const last7 = getSessionsInRange(7);
  const last30 = getSessionsInRange(30);
  const pagesThisWeek = last7.reduce((sum,s) => sum + (s.pagesRead || 0), 0);
  const minThisWeek = last7.reduce((sum,s) => sum + (s.durationMin || 0), 0);
  const sessionsThisWeek = last7.length;
  const streak = getStreakDays();

  // Weekly target total (P1 #1.2: shared calculator — same math, one home)
  const weeklyTarget = getWeeklyDemand().total;

  // Load assessment (P1 #1.5: shared thresholds via loadBand)
  const { label: loadLabel, cls: loadClass } = loadBand(weeklyTarget);

  // P1 #1.6: capacity-relative behind detection. Computed fresh on every
  // render, never stored, never auto-fires — the banner only OFFERS the
  // rebalance. Capacity-relative predicate adapts to the actual reader
  // (demand > 1.25× measured pace); the OVERLOAD band stays as an absolute
  // backstop when there's no measured pace to compare against. Snooze is a
  // week index, not a wall-clock delay — it re-arms next curriculum week.
  const abConf = getAutobalanceConfig();
  const abMeasured = getMeasuredCapacity();
  const abCap = (abConf.capacityMode === 'manual' && abConf.manualCapacity) ? abConf.manualCapacity : abMeasured.value;
  const curIdxNow = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const overdueCount = activeBooks.reduce((n, [k]) => {
    const e = weekIdx(getEndWeek(k));
    return n + (e !== null && curIdxNow > e ? 1 : 0);
  }, 0);
  const behind = overdueCount > 0 || (abCap != null && weeklyTarget > abCap * 1.25) || weeklyTarget >= 180;
  const snoozed = abConf.dismissedUntilIdx !== null && curIdxNow < abConf.dismissedUntilIdx;
  const showRebalanceBanner = behind && !snoozed && activeBooks.length > 0;
  // v28 Now & Shelf: with more than 2 books in the plan, the fix is scope,
  // not dates, so the banner's main action becomes Right-size.
  const shelf = getShelfLists();

  // v30: everything below the deck that isn't today's action sits behind a
  // <details>, closed by default. Open state lives in S.sections and is saved
  // with the per-device view state, never in P. data-rendered-open lets the
  // toggle listener tell a user click from the toggle that inserting
  // <details open> fires by itself.
  const clusters = getActiveClusters();
  const section = (key, title, count, body) => `
    <details class="tw-section" data-section="${key}" data-rendered-open="${S.sections[key] ? 1 : 0}"${S.sections[key] ? ' open' : ''}>
      <summary class="tw-summary"><span>${title}</span><span class="tw-count">${count}</span></summary>
      <div class="tw-body">${body}</div>
    </details>`;

  return `
    ${showRebalanceBanner ? `
      <div class="rebalance-banner">
        <div class="rebalance-banner-text">
          <strong>Plan asks ${weeklyTarget} pp/wk</strong>${abCap != null ? ` · your measured pace is ~${abCap} pp/wk` : ' · no recent reading pace'}${overdueCount ? ` · ${overdueCount} overdue` : ''}
        </div>
        <div class="rebalance-banner-actions">
          ${shelf.inPlan.length > 2
            ? '<button class="btn btn-small btn-primary" data-shelf-open>📚 Right-size</button>'
            : '<button class="btn btn-small btn-primary" data-modal="autobalance">⚖ Rebalance</button>'}
          <button class="btn btn-small btn-ghost" id="ab-snooze" title="Hide until next curriculum week">Snooze</button>
        </div>
      </div>
    ` : ''}

    ${renderPlayNote()}

    <div class="stats-strip">
      <div class="stat-card">
        <div class="stat-label">Streak</div>
        <div class="stat-value">${streak}<span style="font-size:12px;color:var(--text-muted);font-weight:400;"> days</span></div>
        <div class="stat-sub desktop-only">consecutive study days</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Pages · 7d</div>
        <div class="stat-value">${pagesThisWeek}<span style="font-size:11px;color:var(--text-muted);font-weight:400;"> / ~${weeklyTarget}</span></div>
        <div class="stat-sub"><span class="desktop-only">target this week · </span><span class="rp-pace ${loadClass}" style="padding:1px 5px;font-size:9px;">${loadLabel}</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Sessions · 7d</div>
        <div class="stat-value">${sessionsThisWeek}</div>
        <div class="stat-sub">${minThisWeek} min<span class="desktop-only"> total</span></div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Books Active</div>
        <div class="stat-value">${activeBooks.length}</div>
        <div class="stat-sub"><span class="desktop-only">${Object.keys(P.bookCompleted).length} completed · ${upcomingBooks.length} upcoming${shelf.shelved.length ? ` · ${shelf.shelved.length} shelved` : ''}</span><span class="mobile-only">${Object.keys(P.bookCompleted).length}✓ · ${upcomingBooks.length}↗</span></div>
      </div>
    </div>

    ${renderShelfPanel(activeBooks.length)}

    ${section('books', 'Books in play', `${activeBooks.length} active · ${upcomingBooks.length} upcoming`, `
      ${activeBooks.length > 0 ? `
        <div class="sec-title"><span class="desktop-only">Active Reading — This Week's Pace</span><span class="mobile-only">Active Reading</span></div>
        ${activeBooks.map(([k,b]) => renderBookProgress(k, b)).join('')}
      ` : ''}
      ${upcomingBooks.length > 0 ? `
        <div class="sec-title"><span class="desktop-only">Upcoming — Starts in Next 4 Weeks</span><span class="mobile-only">Upcoming (4 wks)</span></div>
        ${upcomingBooks.map(([k,b]) => renderBookProgress(k, b)).join('')}
      ` : ''}
      ${activeBooks.length + upcomingBooks.length === 0 ? '<div class="tw-empty">No books active or starting in the next 4 weeks.</div>' : ''}
    `)}

    ${section('streak', 'Last 35 days', `${last30.reduce((s,x)=>s+(x.pagesRead||0),0)} pages logged`, `
      <div class="streak-wrap">${renderStreakGrid()}</div>
    `)}

    ${section('clusters', 'Active clusters', `${clusters.length}`, `
      ${clusters.length ? clusters.map(({c, color}) => renderCluster(c, color)).join('') : '<div class="tw-empty">No syntopic cluster is active this month.</div>'}
    `)}
  `;
}

// v28 Now & Shelf panel on This Week: every unfinished book, one move each.
// In-plan books can be shelved; shelved books show where they would land and
// can be started. Open state: S.shelfOpen null = auto (open when more than 2
// books are in the plan or none is active); otherwise the user's last toggle.
export function renderShelfPanel(activeCount) {
  const { inPlan, shelved } = getShelfLists();
  if (inPlan.length + shelved.length === 0) return '';
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const auto = inPlan.length > 2 || activeCount === 0;
  const open = S.shelfOpen === null ? auto : S.shelfOpen;
  const left = k => Math.max(0, (BOOK_PROGRESS[k].totalPages || 0) - getCurrentPage(k));
  const row = (k, meta, button) => `
    <div class="shelf-row">
      <span class="shelf-dot" style="background:var(--t${+BOOK_PROGRESS[k].topic || 2});"></span>
      <div class="shelf-row-main">
        <div class="shelf-row-title">${escapeHtml(BOOK_PROGRESS[k].title)}</div>
        <div class="shelf-row-meta">${meta}</div>
      </div>
      ${button}
    </div>`;
  const planRows = inPlan.map(k => {
    const s = weekIdx(getStartWeek(k));
    const when = s !== null && s > cIdx ? `starts ${weekLabel(getStartWeek(k))}` : `ends ${weekLabel(getEndWeek(k))}`;
    return row(k, `${left(k)} pp left · ${when}`,
      `<button class="btn btn-small btn-ghost shelf-btn" data-shelve="${escapeHtml(k)}">Shelve</button>`);
  }).join('');
  const shelfRows = shelved.map(k => {
    const plan = planStartReading(k);
    const meta = plan.refuse === 'done' ? 'All pages read · use Mark Done'
      : plan.refuse === 'stale' ? 'The week changed · reload to start'
      : plan.refuse ? `${left(k)} pp left`
      : `${left(k)} pp left · would end ${weekLabel(plan.end)} at ~${plan.lanePace} pp/wk`;
    const button = plan.refuse
      ? '<button class="btn btn-small shelf-btn" disabled>Start reading</button>'
      : `<button class="btn btn-small btn-primary shelf-btn" data-start-reading="${escapeHtml(k)}">Start reading</button>`;
    return row(k, meta, button);
  }).join('');
  const over = inPlan.length > 2 ? ' <span class="shelf-warn">· your syllabus caps deep reads at 2</span>' : '';
  return `
    <details class="shelf-panel" id="shelf-details" data-rendered-open="${open ? 1 : 0}"${open ? ' open' : ''}>
      <summary class="shelf-summary">
        <span>📚 Now &amp; Shelf</span>
        <span class="shelf-counts">Now ${inPlan.length} · Shelf ${shelved.length}${over}</span>
      </summary>
      <div class="shelf-body">
        ${inPlan.length ? `
          <div class="shelf-group-head">
            <span>In the plan</span>
            ${inPlan.length > 1 ? '<button class="btn btn-small btn-ghost" data-shelve-all>Shelve all</button>' : ''}
          </div>${planRows}` : ''}
        ${shelved.length ? `
          <div class="shelf-group-head"><span>On the shelf · no deadline</span></div>${shelfRows}` : ''}
      </div>
    </details>`;
}

// Parse a syntopic-cluster span string into curriculum-month indices.
// Handles all current shapes:
//   "May–Jul 2026"        → both months 2026 (left inherits right year)
//   "Jul W3–Dec 2026"     → W-suffix on left ignored for month resolution
//   "Sep 2026–Feb 2027"   → year wraps; both halves carry explicit years
//   "May–Jun 2026"        → short shared-year form
// Tolerant of en-dash (U+2013) and ASCII hyphen. Returns
// {startMonthIdx, endMonthIdx} as positions in the MF/MY arrays, or null
// if the span can't be resolved (caller treats null clusters as inactive).
//
// Why this replaces substring matching: the old getActiveClusters did
// c.span.includes(MF[cur]) which silently fails on year wraps (e.g. a
// Nov 2026 cur month never appears literally in "Sep 2026–Feb 2027" so
// that cluster was incorrectly hidden). Parsing once at activation time
// is O(clusters) per render — negligible.
export function parseClusterSpan(span) {
  if (!span || typeof span !== 'string') return null;
  const parts = span.replace(/–/g, '-').split('-');
  if (parts.length !== 2) return null;
  const monthRe = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/;
  const yearRe  = /(20\d{2})/;
  const parseHalf = (s) => ({
    month: (monthRe.exec(s) || [])[1] || null,
    year:  (yearRe.exec(s)  || [])[1] ? +(yearRe.exec(s)[1]) : null
  });
  const L = parseHalf(parts[0]);
  const R = parseHalf(parts[1]);
  if (!L.month || !R.month) return null;
  const lYear = (L.year !== null) ? L.year : R.year;
  const rYear = (R.year !== null) ? R.year : L.year;
  if (lYear === null || rYear === null) return null;
  const findIdx = (name, year) => {
    for (let i = 0; i < MF.length; i++) {
      if (MF[i] === name && MY[i] === year) return i;
    }
    return -1;
  };
  const startMonthIdx = findIdx(L.month, lYear);
  const endMonthIdx   = findIdx(R.month, rYear);
  if (startMonthIdx < 0 || endMonthIdx < 0) return null;
  if (endMonthIdx < startMonthIdx) return null;
  return { startMonthIdx, endMonthIdx };
}

export function getActiveClusters() {
  // A cluster is "active" when its parsed month range overlaps the
  // current-month + next-two-months window. Window matches the prior
  // behavior; the difference is overlap-vs-substring, which now correctly
  // surfaces clusters that wrap across the year boundary.
  const cur = CURRENT_MONTH_IDX;
  const windowEnd = cur + 2;
  const result = [];
  // v28: a cluster whose topic has shelved books and none in the plan is
  // hidden, so This Week never names books the reader has set aside.
  const { inPlan, shelved } = getShelfLists();
  const planTopics = new Set(inPlan.map(k => BOOK_PROGRESS[k].topic));
  const shelfTopics = new Set(shelved.map(k => BOOK_PROGRESS[k].topic));
  Object.entries(SYNTOPIC_CLUSTERS).forEach(([tid, clusters]) => {
    if (shelfTopics.has(+tid) && !planTopics.has(+tid)) return;
    const topic = T.find(t => t.id === +tid);
    const color = topic ? topic.color : 'var(--text-muted)';
    clusters.forEach(c => {
      const range = parseClusterSpan(c.span);
      if (!range) return;
      if (range.startMonthIdx <= windowEnd && range.endMonthIdx >= cur) {
        result.push({c, color});
      }
    });
  });
  return result;
}

export function renderStreakGrid() {
  const pagesByDay = getPagesByDay(35);
  const today = new Date();
  today.setHours(0,0,0,0);
  let cells = '';
  for (let i = 34; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(d.getDate() - i);
    const k = localDayKey(d);
    const pages = pagesByDay[k] || 0;
    let level = '';
    if (pages > 0) {
      if (pages < 5) level = 'l1';
      else if (pages < 15) level = 'l2';
      else if (pages < 30) level = 'l3';
      else level = 'l4';
    }
    const isToday = i === 0;
    cells += `<div class="streak-cell ${level} ${isToday?'today':''}" title="${k}: ${pages} pp"></div>`;
  }
  return `<div class="streak-grid">${cells}</div>`;
}

// Progress-state color ramp: light gray (early) → deep green (complete).
// Hue fixed at the green family; saturation and lightness interpolate so the
// bar reads as "fading in" toward completion. Replaces the old topic-color
// fill so the bar carries progress signal rather than topic identity (the
// topic color still lives on the card's left border and the timeline).
export function progressBarColor(pct) {
  const t = Math.max(0, Math.min(1, (pct || 0) / 100));
  const sat   = 5  + (60 - 5)  * t;
  const light = 80 - (80 - 35) * t;
  return `hsl(140, ${sat.toFixed(1)}%, ${light.toFixed(1)}%)`;
}

// What used to sit under the v30 deck on This Week: how many books are in
// play beyond the two the syllabus allows, or what to do when none is.
// (The deck itself is the landing screen now: js/ui/deck.js.)
export function renderPlayNote() {
  const cIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH;
  const active = getActiveBookEntries().length;
  const nextUp = getShelfLists().inPlan
    .filter(k => (weekIdx(getStartWeek(k)) || 0) > cIdx)
    .sort((a, b) => weekIdx(getStartWeek(a)) - weekIdx(getStartWeek(b)))[0];
  const nothing = active === 0
    ? `<div class="deck-nothing">Nothing in play this week.${nextUp ? ` Next up: <strong>${escapeHtml(BOOK_PROGRESS[nextUp].title)}</strong> starts ${weekLabel(getStartWeek(nextUp))}.` : ''} <button class="btn btn-small btn-primary" data-shelf-open style="margin-left:6px;">Pick your next book</button></div>`
    : '';
  const more = active > 2
    ? `<div class="deck-more">${active - 2} more book${active - 2 === 1 ? '' : 's'} in play · <button class="deck-link" data-shelf-open>Right-size</button></div>`
    : '';
  const backdated = !isViewingToday() ? '<div class="deck-note">Viewing another day. Log Session backdates to it; the deck always follows today.</div>' : '';
  return `${backdated}${more}${nothing}`;
}
