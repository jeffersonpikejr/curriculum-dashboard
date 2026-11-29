// @ts-check
import { DETAIL_DESC } from '../core/dates.js';
import { getTopicBookActiveMonths, getTopicBookActiveWeekKeys } from '../core/engine.js';
import { S } from '../core/ui-state.js';
import { escapeHtml } from '../core/util.js';
import { CURRENT_MONTH_IDX, CURRENT_WEEK_KEY, CURRENT_WEEK_OF_MONTH, MF, ML, MY, T, TIER, tierOf, weekKey } from '../data.js';

export function renderTimeline() {
  const selectedTopics = (S.topicFilter instanceof Set) ? S.topicFilter : null;
  const totalTopics = T.length;
  const selectedCount = selectedTopics ? selectedTopics.size : totalTopics;
  const filterLabel = selectedTopics ? `${selectedCount}/${totalTopics}` : 'All';
  return `
    <div class="controls">
      <div class="control-group"><span class="control-label">Zoom</span><div class="toggle-group">
        <button class="toggle-btn ${S.zoom==='monthly'?'active':''}" data-z="monthly">Month</button>
        <button class="toggle-btn ${S.zoom==='weekly'?'active':''}" data-z="weekly">Week</button>
      </div></div>
      <div class="control-group"><span class="control-label">Focus</span><div class="toggle-group">
        ${["all","1","2","3","4"].map(v=>`<button class="toggle-btn ${S.tier===v?'active':''}" data-f="${v}">${v==='all'?'All':TIER[v]}</button>`).join("")}
      </div></div>
      <div class="control-group"><span class="control-label">Detail</span>
        <div class="toggle-group">
          ${[1,2,3,4,5].map(v=>`<button class="toggle-btn ${S.detail===v?'active':''}" data-detail="${v}" title="${DETAIL_DESC[v]}">${v}</button>`).join("")}
        </div>
        <span class="detail-desc">${DETAIL_DESC[S.detail]}</span>
      </div>
      <div class="control-group"><span class="control-label">Overlay</span><div class="toggle-group">
        <button class="toggle-btn ${S.bookOverlay?'active':''}" data-overlay="books" title="Show live book schedules (from current start/end, reflects edits)">📚 Books</button>
      </div></div>
      <div class="control-group"><span class="control-label">Topics</span>
        <details class="topic-filter" id="topic-filter-details"${S.topicFilterOpen ? ' open' : ''}>
          <summary class="toggle-btn" title="Choose which topics to show in the Gantt">${filterLabel} ▾</summary>
          <div class="topic-filter-menu">
            <div class="topic-filter-actions">
              <button type="button" class="btn btn-small btn-ghost" data-topic-filter-action="all">Select all</button>
              <button type="button" class="btn btn-small btn-ghost" data-topic-filter-action="none">Clear all</button>
            </div>
            ${T.map(t => {
              const isOn = !selectedTopics || selectedTopics.has(t.id);
              return `<label class="topic-filter-row">
                <input type="checkbox" data-topic-filter="${t.id}" ${isOn ? 'checked' : ''}>
                <span class="topic-filter-dot" style="background:${t.color};"></span>
                <span class="topic-filter-id">${t.id}</span>
                <span class="topic-filter-title">${escapeHtml(t.title || '')}</span>
              </label>`;
            }).join('')}
          </div>
        </details>
      </div>
    </div>
    ${gantt()}
  `;
}

export function gantt() {
  let fT = S.tier==='all' ? T : T.filter(t=>String(tierOf(t.id))===S.tier);
  // Topic filter (null = all). Layered after the tier filter so the two
  // controls compose: e.g. Focus=Tier 1 + manually deselect a single topic.
  if (S.topicFilter instanceof Set) {
    fT = fT.filter(t => S.topicFilter.has(t.id));
  }
  if (S.zoom === 'weekly') return weeklyGantt(fT);
  return monthlyGantt(fT);
}

export function monthlyGantt(fT) {
  try {
    const extraCols = [];
    if (S.detail >= 2) extraCols.push({label:'Sub'});
    if (S.detail >= 3) extraCols.push({label:'Resource'});
    if (S.detail >= 4) extraCols.push({label:'Deliverable'});

    const yrCols = `<th class="yr" colspan="8">2026</th><th class="yr" colspan="6">2027</th>`;
    let yrRow = `<tr><th class="g-label" style="z-index:3;"></th>${extraCols.map(()=>'<th></th>').join('')}${yrCols}</tr>`;
    let hdRow = `<tr><th class="g-label" style="z-index:3;">Topic</th>${extraCols.map(c=>`<th class="g-label">${c.label}</th>`).join('')}`;
    for (let i = 0; i < 14; i++) hdRow += `<th class="g-cell ${i===CURRENT_MONTH_IDX?'g-today':''}">${ML[i]||'?'}</th>`;
    hdRow += '</tr>';

    let bodyRows = '';
    fT.forEach(t => {
      if (!t || !Array.isArray(t.subs) || t.subs.length === 0) return;
      const subs = t.subs;
      const tTitle = escapeHtml(t.title || '');
      const tMo = Array.isArray(t.mo) ? t.mo : [];
      // Topic-scoped live book-schedule coverage (reflects start/end overrides).
      // Null when overlay is off so the cell loop skips the work entirely.
      const bookMonths = S.bookOverlay ? getTopicBookActiveMonths(t.id) : null;

      if (S.detail === 1) {
        let row = `<tr><td class="g-label topic" data-tab="t${t.id}" style="z-index:2;">
          <span style="color:${t.color};margin-right:4px;font-family:var(--font-mono);">${t.id}</span>${tTitle}</td>`;
        for (let m = 0; m < 14; m++) {
          const act = tMo.includes(m);
          const bookHere = bookMonths && bookMonths.has(m);
          const bar = act ? `<div class="g-bar" style="background:${t.color}"></div>` : '';
          const overlay = bookHere ? `<div class="g-bar-book" style="background:${t.color}"></div>` : '';
          row += `<td class="g-cell ${m===CURRENT_MONTH_IDX?'g-today':''}">${bar}${overlay}</td>`;
        }
        bodyRows += row + '</tr>';
      } else if (S.detail <= 4) {
        subs.forEach((s, si) => {
          if (!s) return;
          const sMo = Array.isArray(s.mo) ? s.mo : [];
          bodyRows += '<tr>';
          if (si === 0) {
            bodyRows += `<td class="g-label topic" rowspan="${subs.length}" data-tab="t${t.id}" style="z-index:2;">
              <span style="color:${t.color};margin-right:4px;font-family:var(--font-mono);">${t.id}</span>${tTitle}</td>`;
          }
          bodyRows += `<td class="g-label sub">${escapeHtml(s.l||'')}) ${escapeHtml(s.n||'')}</td>`;
          if (S.detail >= 3) {
            bodyRows += `<td class="g-label sub">${escapeHtml(truncate(getCurrentResource(s), 40))}</td>`;
          }
          if (S.detail >= 4) {
            bodyRows += `<td class="g-label sub">${escapeHtml(truncate(getCurrentDeliverable(s), 35))}</td>`;
          }
          // Topic-scoped overlay shows on the FIRST sub-topic row only — same
          // info repeated on every row of a topic would be visual noise.
          const showOverlayHere = bookMonths && si === 0;
          for (let m = 0; m < 14; m++) {
            const act = sMo.includes(m);
            const bookHere = showOverlayHere && bookMonths.has(m);
            const bar = act ? `<div class="g-bar" style="background:${t.color}"></div>` : '';
            const overlay = bookHere ? `<div class="g-bar-book" style="background:${t.color}"></div>` : '';
            bodyRows += `<td class="g-cell ${m===CURRENT_MONTH_IDX?'g-today':''}">${bar}${overlay}</td>`;
          }
          bodyRows += '</tr>';
        });
      } else {
        // Level 5: sub-topic header rows + individual week rows
        // Compute total rows precisely
        let totalRows = 0;
        subs.forEach(s => {
          if (!s) return;
          const weeks = Array.isArray(s.weeks) ? s.weeks : [];
          totalRows += 1 + weeks.length;
        });
        if (totalRows === 0) return;

        let topicCellAdded = false;
        subs.forEach((s, si) => {
          if (!s) return;
          const sMo = Array.isArray(s.mo) ? s.mo : [];
          const weeks = Array.isArray(s.weeks) ? s.weeks : [];

          // Sub-topic header row
          bodyRows += '<tr>';
          if (!topicCellAdded) {
            bodyRows += `<td class="g-label topic" rowspan="${totalRows}" data-tab="t${t.id}" style="z-index:2;">
              <span style="color:${t.color};margin-right:4px;font-family:var(--font-mono);">${t.id}</span>${tTitle}</td>`;
            topicCellAdded = true;
          }
          bodyRows += `<td class="g-label sub" style="font-weight:600;color:${t.color};">${escapeHtml(s.l||'')}) ${escapeHtml(s.n||'')}</td>`;
          bodyRows += `<td class="g-label sub" style="font-style:italic;font-size:10px;">${escapeHtml(s.f||'')}</td>`;
          const moStart = sMo.length ? (MF[sMo[0]] || '?') : '?';
          const moEnd = sMo.length ? (MF[sMo[sMo.length-1]] || '?') : '?';
          bodyRows += `<td class="g-label sub" style="font-size:9px;font-family:var(--font-mono);color:var(--text-muted);">${moStart} – ${moEnd}</td>`;
          // Show book overlay only on the FIRST sub-topic header row of the topic
          // (si === 0). Per-week rows below skip the overlay — it would just
          // smear a topic-scoped indicator across every individual week.
          const showOverlayHere = bookMonths && si === 0;
          for (let m = 0; m < 14; m++) {
            const act = sMo.includes(m);
            const bookHere = showOverlayHere && bookMonths.has(m);
            const bar = act ? `<div class="g-bar" style="background:${t.color}"></div>` : '';
            const overlay = bookHere ? `<div class="g-bar-book" style="background:${t.color}"></div>` : '';
            bodyRows += `<td class="g-cell ${m===CURRENT_MONTH_IDX?'g-today':''}">${bar}${overlay}</td>`;
          }
          bodyRows += '</tr>';

          // Individual week rows
          weeks.forEach(wk => {
            if (!wk || !wk.wk) return;
            const isCurrent = wk.wk === CURRENT_WEEK_KEY;
            let wkMonth;
            try {
              wkMonth = +wk.wk.split('-W')[0];
              if (isNaN(wkMonth)) wkMonth = -1;
            } catch { wkMonth = -1; }

            bodyRows += `<tr style="${isCurrent ? 'background:rgba(16,185,129,0.05);' : ''}">`;
            bodyRows += `<td class="g-label sub" style="padding-left:28px!important;font-family:var(--font-mono);font-size:9px;color:${isCurrent?'var(--accent-good)':'var(--text-dim)'};">${escapeHtml(wk.w||'')}${isCurrent ? ' ◀' : ''}</td>`;
            bodyRows += `<td class="g-label sub" style="font-size:10px;">${escapeHtml(truncate(wk.res||'', 40))}</td>`;
            bodyRows += `<td class="g-label sub" style="font-size:10px;">${escapeHtml(truncate(wk.del||'', 35))}</td>`;
            for (let m = 0; m < 14; m++) {
              const act = m === wkMonth;
              bodyRows += `<td class="g-cell ${m===CURRENT_MONTH_IDX?'g-today':''}">${act?`<div class="g-bar" style="background:${t.color};height:6px;opacity:0.5;"></div>`:''}</td>`;
            }
            bodyRows += '</tr>';
          });
        });
      }
    });

    return `<div class="gantt-wrap"><table class="gantt"><thead>${yrRow}${hdRow}</thead><tbody>${bodyRows}</tbody></table></div>`;
  } catch (e) {
    console.error('monthlyGantt error:', e);
    return `<div style="padding:16px;color:var(--accent-bad);font-family:monospace;font-size:11px;">Timeline render error at detail level ${S.detail}: ${escapeHtml(e.message)}. <button class="btn btn-small" data-detail="${Math.max(1, S.detail - 1)}">Reduce Detail</button></div>`;
  }
}

export function weeklyGantt(fT) {
  try {
    // P2 #2.5: dynamic month window instead of a hardcoded 6-month cap. Span
    // from curriculum start (month 0) through the last month with content for
    // the filtered topics — declared t.mo / sub-topic mo, plus live book
    // schedules when the overlay is on (this is what surfaces rebalanced ends
    // pushed past Oct 2026, which the old m<6 cap silently clipped). Floor of
    // 5 keeps the original ≥6-month width; ceiling 13 is the domain end.
    let maxM = 5;
    const bumpMax = m => { if (Number.isInteger(m) && m > maxM) maxM = m; };
    fT.forEach(t => {
      if (!t) return;
      (Array.isArray(t.mo) ? t.mo : []).forEach(bumpMax);
      (Array.isArray(t.subs) ? t.subs : []).forEach(s => (Array.isArray(s && s.mo) ? s.mo : []).forEach(bumpMax));
      if (S.bookOverlay) getTopicBookActiveWeekKeys(t.id).forEach(wk => bumpMax(+wk.split('-W')[0]));
    });
    maxM = Math.min(13, Math.max(5, maxM));
    let weeks = [];
    for (let m = 0; m <= maxM; m++) for (let w = 1; w <= 4; w++) weeks.push({m, w});

    const extraCols = [];
    if (S.detail >= 2) extraCols.push('Sub');
    if (S.detail >= 3) extraCols.push('Resource');
    if (S.detail >= 4) extraCols.push('Deliverable');

    let monthCounts = {};
    weeks.forEach(w => { monthCounts[w.m] = (monthCounts[w.m] || 0) + 1; });

    let mRow = `<tr><th class="g-label" style="z-index:3;"></th>${extraCols.map(()=>'<th></th>').join('')}`;
    Object.keys(monthCounts).forEach(m => {
      mRow += `<th class="yr" colspan="${monthCounts[m]}">${MF[m]||'?'} ${MY[m]||''}</th>`;
    });
    mRow += '</tr>';

    let wRow = `<tr><th class="g-label" style="z-index:3;">Topic</th>${extraCols.map(c=>`<th class="g-label">${c}</th>`).join('')}`;
    weeks.forEach(w => {
      const isCur = w.m === CURRENT_MONTH_IDX && w.w === CURRENT_WEEK_OF_MONTH;
      wRow += `<th class="g-cell ${isCur?'g-today':''}" style="min-width:24px;font-size:8px;">W${w.w}</th>`;
    });
    wRow += '</tr>';

    let bodyRows = '';
    fT.forEach(t => {
      if (!t || !Array.isArray(t.subs) || t.subs.length === 0) return;
      const tTitle = escapeHtml(t.title || '');
      const tMo = Array.isArray(t.mo) ? t.mo : [];
      // Topic-scoped live book-schedule coverage at week granularity. Reflects
      // any user-edited start/end overrides.
      const bookWeeks = S.bookOverlay ? getTopicBookActiveWeekKeys(t.id) : null;

      if (S.detail === 1) {
        bodyRows += `<tr><td class="g-label topic" data-tab="t${t.id}" style="z-index:2;"><span style="color:${t.color};margin-right:4px;font-family:var(--font-mono);">${t.id}</span>${tTitle}</td>`;
        weeks.forEach(w => {
          const act = tMo.includes(w.m);
          const isCur = w.m === CURRENT_MONTH_IDX && w.w === CURRENT_WEEK_OF_MONTH;
          const wkK = weekKey(w.m, w.w);
          const bookHere = bookWeeks && bookWeeks.has(wkK);
          const bar = act ? `<div class="g-bar" style="background:${t.color};height:10px;"></div>` : '';
          const overlay = bookHere ? `<div class="g-bar-book" style="background:${t.color}"></div>` : '';
          bodyRows += `<td class="g-cell ${isCur?'g-today':''}">${bar}${overlay}</td>`;
        });
        bodyRows += '</tr>';
      } else {
        t.subs.forEach((s, si) => {
          if (!s) return;
          const sMo = Array.isArray(s.mo) ? s.mo : [];
          const sWeeks = Array.isArray(s.weeks) ? s.weeks : [];
          bodyRows += '<tr>';
          if (si === 0) {
            bodyRows += `<td class="g-label topic" rowspan="${t.subs.length}" data-tab="t${t.id}" style="z-index:2;"><span style="color:${t.color};margin-right:4px;font-family:var(--font-mono);">${t.id}</span>${tTitle}</td>`;
          }
          bodyRows += `<td class="g-label sub">${escapeHtml(s.l||'')}) ${escapeHtml(s.n||'')}</td>`;
          if (S.detail >= 3) bodyRows += `<td class="g-label sub">${escapeHtml(truncate(getCurrentResource(s), 40))}</td>`;
          if (S.detail >= 4) bodyRows += `<td class="g-label sub">${escapeHtml(truncate(getCurrentDeliverable(s), 35))}</td>`;
          // Overlay on first sub-row only (topic-scoped info, avoid repetition).
          const showOverlayHere = bookWeeks && si === 0;
          weeks.forEach(w => {
            const act = sMo.includes(w.m);
            const wkK = weekKey(w.m, w.w);
            const isThisWk = sWeeks.some(x => x && x.wk === wkK);
            const isCur = w.m === CURRENT_MONTH_IDX && w.w === CURRENT_WEEK_OF_MONTH;
            const bookHere = showOverlayHere && bookWeeks.has(wkK);
            const bar = act ? `<div class="g-bar" style="background:${t.color};height:${isThisWk?12:8}px;opacity:${isThisWk?0.9:0.4};"></div>` : '';
            const overlay = bookHere ? `<div class="g-bar-book" style="background:${t.color}"></div>` : '';
            bodyRows += `<td class="g-cell ${isCur?'g-today':''}">${bar}${overlay}</td>`;
          });
          bodyRows += '</tr>';
        });
      }
    });

    return `<div class="gantt-wrap"><table class="gantt"><thead>${mRow}${wRow}</thead><tbody>${bodyRows}</tbody></table></div>`;
  } catch (e) {
    console.error('weeklyGantt error:', e);
    return `<div style="padding:16px;color:var(--accent-bad);font-family:monospace;font-size:11px;">Weekly view error: ${escapeHtml(e.message)}. <button class="btn btn-small" data-z="monthly">Switch to Month View</button></div>`;
  }
}

export function getCurrentResource(sub) {
  if (!sub) return '—';
  const weeks = Array.isArray(sub.weeks) ? sub.weeks : [];
  const cw = weeks.find(w => w && w.wk === CURRENT_WEEK_KEY);
  if (cw) return cw.res || '—';
  const cm = weeks.find(w => w && typeof w.wk === 'string' && w.wk.startsWith(CURRENT_MONTH_IDX + '-'));
  if (cm) return cm.res || '—';
  return (weeks[0] && weeks[0].res) ? weeks[0].res : '—';
}

export function getCurrentDeliverable(sub) {
  if (!sub) return '—';
  const weeks = Array.isArray(sub.weeks) ? sub.weeks : [];
  const cw = weeks.find(w => w && w.wk === CURRENT_WEEK_KEY);
  if (cw) return cw.del || '—';
  const cm = weeks.find(w => w && typeof w.wk === 'string' && w.wk.startsWith(CURRENT_MONTH_IDX + '-'));
  if (cm) return cm.del || '—';
  return (weeks[0] && weeks[0].del) ? weeks[0].del : '—';
}

export function truncate(s, n) {
  if (s === null || s === undefined) return '';
  const str = String(s);
  return str.length > n ? str.slice(0, n) + '…' : str;
}

