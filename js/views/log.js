// @ts-check
import { getStreakDays } from '../core/engine.js';
import { P } from '../core/state.js';
import { escapeHtml } from '../core/util.js';
import { BOOK_PROGRESS } from '../data.js';
import { weekLabel } from './books.js';

export function renderLog() {
  const sessions = [...P.sessions].sort((a,b) => b.ts - a.ts);
  const totalPages = sessions.reduce((s,x) => s + (x.pagesRead || 0), 0);
  const totalMin = sessions.reduce((s,x) => s + (x.durationMin || 0), 0);

  return `
    <div class="sec-title">Session Log</div>
    <div class="stats-strip">
      <div class="stat-card">
        <div class="stat-label">All-Time Pages</div>
        <div class="stat-value">${totalPages}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">All-Time Minutes</div>
        <div class="stat-value">${totalMin}</div>
        <div class="stat-sub">${Math.round(totalMin/60*10)/10} hours</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Sessions</div>
        <div class="stat-value">${sessions.length}</div>
      </div>
      <div class="stat-card">
        <div class="stat-label">Current Streak</div>
        <div class="stat-value">${getStreakDays()}<span style="font-size:12px;color:var(--text-muted);font-weight:400;"> d</span></div>
      </div>
    </div>

    <div class="action-bar">
      <span class="action-bar-label">Sessions</span>
      <button class="btn btn-primary btn-small" data-modal="log-session">+ New Session</button>
    </div>

    ${sessions.length === 0 ? `
      <div style="padding:30px;text-align:center;color:var(--text-muted);font-size:13px;border:1px dashed var(--border);border-radius:6px;">
        No sessions logged yet. Click "+ Log Session" to track your first study block.
      </div>
    ` : sessions.map((s, idx) => {
      const date = new Date(s.ts);
      const book = BOOK_PROGRESS[s.bookKey];
      return `
        <div class="log-entry">
          <div class="log-entry-head">
            <div>
              <div class="log-entry-book">${escapeHtml(book ? book.title : (s.bookKey || 'General study'))}</div>
              <div class="log-entry-meta">${date.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})} · ${date.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})} · ${s.pagesRead || 0} pp · ${s.durationMin || 0} min</div>
            </div>
            <button class="btn btn-small btn-ghost btn-danger" data-delete-session="${P.sessions.indexOf(s)}" title="Delete session">×</button>
          </div>
          ${s.notes ? `<div class="log-entry-notes">${escapeHtml(s.notes)}</div>` : ''}
        </div>
      `;
    }).join('')}

    <div class="sec-title" style="margin-top:24px;">Schedule Changes</div>
    <div class="action-bar">
      <span class="action-bar-label">Override Audit Trail</span>
      <span style="font-size:11px;color:var(--text-muted);">${P.scheduleLog.length} ${P.scheduleLog.length === 1 ? 'entry' : 'entries'}</span>
    </div>
    ${P.scheduleLog.length === 0 ? `
      <div style="padding:30px;text-align:center;color:var(--text-muted);font-size:13px;border:1px dashed var(--border);border-radius:6px;">
        No schedule overrides yet. Edit a book's start or end week to begin tracking drift.
      </div>
    ` : P.scheduleLog.map(e => {
      const d = new Date(e.ts);
      const book = BOOK_PROGRESS[e.bookKey];
      const title = book ? book.title : (e.bookKey || '?');
      const fieldLabel = e.field === 'startWeek' ? 'Start' : e.field === 'endWeek' ? 'End'
        : e.field === 'shelf' ? (e.to === 'shelf' ? 'Moved to Shelf' : 'Back in the plan') : e.field;
      // P1 #1.6: provenance chip — automated writes are visually distinct
      // from manual edits.
      const sourceChip = e.source === 'autobalance' ? '<span class="auto-chip">⚖ auto</span>'
        : e.source === 'autobalance-undo' ? '<span class="auto-chip">⚖ undo</span>'
        : e.source === 'shelf' ? '<span class="auto-chip">📚 shelf</span>' : '';
      return `
        <div class="log-entry">
          <div class="log-entry-head">
            <div>
              <div class="log-entry-book">${escapeHtml(title)} · ${escapeHtml(fieldLabel)}${sourceChip}</div>
              <div class="log-entry-meta">${d.toLocaleDateString('en-US',{weekday:'short',month:'short',day:'numeric'})} · ${d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'})} · ${escapeHtml(weekLabel(e.from))} → ${escapeHtml(weekLabel(e.to))}</div>
            </div>
          </div>
        </div>
      `;
    }).join('')}
  `;
}
