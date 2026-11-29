// @ts-check
import { isDeliverableDone } from '../core/engine.js';
import { escapeHtml } from '../core/util.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_KEY, MF, ML, MY, SYNTOPIC_CLUSTERS, TIER, tierOf } from '../data.js';
import { formatBookSchedule, getDerivedTopicActiveMonths, getDerivedTopicTimeframe, renderBookProgress, renderCluster } from './books.js';

export function renderTopicPanel(t) {
  try {
    if (!t || !t.id) return `<div style="padding:20px;color:var(--accent-bad);">Topic not found.</div>`;
    const clusters = SYNTOPIC_CLUSTERS[t.id];
    const subs = Array.isArray(t.subs) ? t.subs : [];
    const readings = Array.isArray(t.readings) ? t.readings : [];

    // Derived "Timeframe" — computed from live book schedules + sub-topic mo
    // ranges. Fall back to hand-written t.tf if nothing to derive.
    const derivedTf  = getDerivedTopicTimeframe(t);
    const tfText     = derivedTf ? derivedTf.text : (t.tf || '');
    const tfTooltip  = (derivedTf && t.tf && derivedTf.text !== t.tf)
      ? ` title="Declared: ${escapeHtml(t.tf)}"` : '';

    // Derived Active Months — declared t.mo months render filled with the
    // topic color; months added by the live book schedule render outlined
    // (transparent bg, inset 1px topic-color rim) so the user can see drift.
    const dam = getDerivedTopicActiveMonths(t);
    const moDriftMark = dam.drifted
      ? `<span class="when-drift" title="Book schedule covers months beyond declared t.mo">◆</span>`
      : '';

    return `
      <div class="topic-head">
        <div class="topic-num" style="color:${t.color};">${t.id}</div>
        <div class="topic-meta">
          <h2>${escapeHtml(t.title || '')}</h2>
          <div style="font-size:12px;color:var(--text-secondary);margin-top:1px;">${escapeHtml(t.scope || '')}</div>
          <div class="badges">
            <span class="badge" style="background:${t.bg};color:${t.color};border:1px solid ${t.color}33;">${TIER[tierOf(t.id)] || ''}</span>
            <span class="badge" style="background:var(--bg-card);color:var(--text-secondary);border:1px solid var(--border);">${escapeHtml(t.burn || '')}</span>
          </div>
        </div>
      </div>

      <div class="info-grid">
        <div class="info-box"><div class="lb">Timeframe</div><div class="vl"${tfTooltip}>${escapeHtml(tfText)}</div></div>
        <div class="info-box"><div class="lb">Active Months ${moDriftMark}</div><div class="vl" style="display:flex;gap:2px;flex-wrap:wrap;">
          ${ML.map((m,i)=>{
            const curOutline = (i === CURRENT_MONTH_IDX) ? 'outline:1px solid var(--accent-good);' : '';
            let bg, fg, extra = '', title = '';
            if (dam.declared.has(i)) {
              bg = t.color; fg = '#fff';
            } else if (dam.added.has(i)) {
              bg = 'transparent'; fg = t.color;
              extra = `box-shadow:inset 0 0 0 1px ${t.color}99;`;
              title = ' title="Added by live book schedule"';
            } else {
              bg = 'var(--bg-card)'; fg = 'var(--text-dim)';
            }
            return `<span${title} style="display:inline-block;width:20px;height:20px;line-height:20px;text-align:center;border-radius:2px;font-size:9px;font-family:var(--font-mono);background:${bg};color:${fg};${extra}${curOutline}">${m||'?'}</span>`;
          }).join("")}
        </div></div>
      </div>

      ${clusters && clusters.length ? `
        <div class="sec-title" style="color:${t.color}">Syntopic Reading Clusters</div>
        ${clusters.map(c => renderCluster(c, t.color)).join('')}
      ` : ''}

      <div class="sec-title" style="color:${t.color}">Sub-Topics & Timeline</div>
      ${subs.map(s=>{
        if (!s) return '';
        const sMo = Array.isArray(s.mo) ? s.mo : [];
        const startMo = sMo.length ? (MF[sMo[0]] || '?') : '?';
        const startYr = sMo.length ? (MY[sMo[0]] || '') : '';
        const endMo = sMo.length > 1 ? (MF[sMo[sMo.length-1]] || '?') : '';
        const endYr = sMo.length > 1 ? (MY[sMo[sMo.length-1]] || '') : '';
        return `
        <div class="sub-item" style="border-left-color:${t.color};">
          <div class="sub-letter" style="color:${t.color};">${escapeHtml(s.l || '')}</div>
          <div style="flex:1;">
            <div class="sub-name">${escapeHtml(s.n || '')}</div>
            <div class="sub-focus">${escapeHtml(s.f || '')}</div>
            <div class="sub-timing">${startMo} ${startYr}${sMo.length>1?' – '+endMo+' '+endYr:''}</div>
          </div>
        </div>
      `;}).join("")}

      ${readings.some(r => r.progressKey) ? `
        <div class="sec-title" style="color:${t.color}">Reading Progress</div>
        ${readings.filter(r => r.progressKey && BOOK_PROGRESS[r.progressKey]).map(r => renderBookProgress(r.progressKey, BOOK_PROGRESS[r.progressKey])).join('')}
      ` : ''}

      <div class="sec-title" style="color:${t.color}">Study Plan</div>
      <div class="plan-wrap">
      <table class="plan-table">
        <thead><tr><th style="width:36px;">✓</th><th style="width:90px;">When</th><th style="width:50px;">Sub</th><th>Focus</th><th>Resource</th><th style="width:80px;">Pages</th><th>Deliverable</th></tr></thead>
        <tbody>
          ${subs.map(s=>{
            if (!s) return '';
            const weeks = Array.isArray(s.weeks) ? s.weeks : [];
            return weeks.map(w=>{
              if (!w) return '';
              const done = isDeliverableDone(t.id, s.l, w.wk);
              return `
              <tr class="${w.wk === CURRENT_WEEK_KEY ? 'current-week' : ''}" style="${done?'opacity:0.55;':''}">
                <td style="text-align:center;"><input type="checkbox" ${done?'checked':''} data-deliverable="${t.id}|${escapeHtml(s.l||'')}|${escapeHtml(w.wk||'')}" style="accent-color:var(--accent-good);cursor:pointer;"></td>
                <td class="plan-week">${escapeHtml(w.w||'')}${w.wk === CURRENT_WEEK_KEY ? ' ◀' : ''}</td>
                <td><span class="plan-sub" style="background:${t.bg};color:${t.color};">${escapeHtml(s.l||'')}</span></td>
                <td class="plan-focus" style="${done?'text-decoration:line-through;':''}">${escapeHtml(w.focus||'')}</td>
                <td class="plan-resource">${escapeHtml(w.res||'')}</td>
                <td class="plan-pages">${escapeHtml(w.pages || '—')}</td>
                <td class="plan-deliverable">${escapeHtml(w.del||'')}</td>
              </tr>
            `;}).join("");
          }).join("")}
        </tbody>
      </table>
      </div>

      <div class="sec-title" style="color:${t.color}">Reading List</div>
      <div style="background:var(--bg-surface);border:1px solid var(--border);border-radius:6px;overflow:hidden;">
        ${readings.map((r,i) => {
          // Tracked books: derive the "when" range from the live (override-aware)
          // accessors so it reflects any user edits. Untracked entries
          // (papers, case studies, etc.) keep their hand-written r.when.
          const sched     = r.progressKey ? formatBookSchedule(r.progressKey) : null;
          const whenText  = sched ? sched.text : (r.when || '');
          const drifted   = !!(sched && sched.drifted);
          // Tooltip preserves the original r.when which often carries annotations
          // (e.g., "priority ch. 1,3,4,5 + ch.8 skim") that the derived range loses.
          const tooltip   = (sched && r.when) ? `Original: ${r.when}` : '';
          const tooltipAttr = tooltip ? ` title="${escapeHtml(tooltip)}"` : '';
          const driftBadge = drifted
            ? ' <span class="when-drift" title="Live schedule differs from data.js default">◆</span>'
            : '';
          return `
            <div style="display:flex;gap:12px;padding:10px 14px;border-bottom:1px solid var(--border);align-items:flex-start;">
              <div style="font-family:var(--font-mono);font-size:11px;color:var(--text-muted);min-width:20px;padding-top:2px;">${i+1}</div>
              <div style="flex:1;"><div style="font-weight:500;font-size:13px;">${escapeHtml(r.t||'')}</div><div style="font-size:12px;color:var(--text-secondary);">${escapeHtml(r.a||'')}</div></div>
              <div style="text-align:right;">
                <div style="font-size:10px;font-family:var(--font-mono);color:var(--text-muted);padding:2px 6px;background:var(--bg-card);border-radius:3px;">${escapeHtml(r.type||'')}</div>
                <div style="font-size:9px;color:var(--text-dim);font-family:var(--font-mono);margin-top:2px;"${tooltipAttr}>${escapeHtml(whenText)}${driftBadge}</div>
              </div>
            </div>
          `;
        }).join("")}
      </div>

      <div class="sec-title" style="color:${t.color}">Practice Method</div>
      <div class="practice-box" style="border-color:${t.color}33;"><p>${escapeHtml(t.practice || '')}</p></div>

      ${t.notes?`<div class="notes-box" style="border-left-color:${t.color};"><p>${escapeHtml(t.notes)}</p></div>`:''}
    `;
  } catch (e) {
    console.error('renderTopicPanel error:', e);
    return `<div style="padding:20px;color:var(--accent-bad);font-family:monospace;">Topic panel error: ${escapeHtml(e.message)}</div>`;
  }
}

