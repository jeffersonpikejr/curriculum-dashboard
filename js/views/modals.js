// @ts-check
import { getViewingIso, todayIso } from '../core/dates.js';
import { getAutobalanceConfig, getBookNote, getCurrentPage, getEndWeek, getMeasuredCapacity, getShelfLists, getStartWeek, hasCustomNoteOverride, isBookComplete, isBookShelved } from '../core/engine.js';
import { syncEnabled } from '../core/io.js';
import { DEFAULT_CAPACITY, abEffectiveCapacity, loadBand } from '../core/plan.js';
import { computeRebalancePlan } from '../core/rebalance.js';
import { P, listBackups } from '../core/state.js';
import { escapeHtml } from '../core/util.js';
import { BOOK_PROGRESS, MF, MY, TIER, weekKey } from '../data.js';
import { closeModal, modalState } from '../ui/chrome.js';
import { weekLabel } from './books.js';

export function renderModal() {
  if (!modalState) return '';
  try {
    const type = modalState.type;
    let body = '';
    let title = '';
    let footer = '';

  if (type === 'log-session') {
    title = 'Log Study Session';
    const preselectBook = modalState.context?.book || '';
    const activeBooks = Object.entries(BOOK_PROGRESS).filter(([k]) => !isBookComplete(k));
    // Default to viewing date, but clamp to today (can't log future sessions)
    const viewIso = getViewingIso();
    const defaultDate = viewIso > todayIso() ? todayIso() : viewIso;
    const dateHelp = defaultDate === todayIso()
      ? 'Today (override to backdate)'
      : 'Backdated from header';
    const preBook = BOOK_PROGRESS[preselectBook] && !isBookComplete(preselectBook) ? BOOK_PROGRESS[preselectBook] : null;
    body = `
      <div class="form-group">
        <label class="form-label">Book / Resource</label>
        <select class="form-select" id="session-book">
          <option value="">— General / Notes only —</option>
          ${activeBooks.map(([k,b]) => `<option value="${k}" ${k===preselectBook?'selected':''}>${b.title} (p.${getCurrentPage(k)+1} / ${b.totalPages})${isBookShelved(k) ? ' · shelved' : ''}</option>`).join('')}
        </select>
      </div>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Date</label>
          <input type="date" class="form-input" id="session-date" value="${defaultDate}" max="${todayIso()}">
          <div class="form-help">${dateHelp}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Duration (min)</label>
          <input type="number" inputmode="numeric" class="form-input" id="session-duration" min="0">
          <div class="form-help">Optional</div>
        </div>
      </div>
      <div class="form-row">
        <div class="form-group" id="session-nowon-group" style="${preBook ? '' : 'display:none;'}">
          <label class="form-label">Now on page</label>
          <input type="number" inputmode="numeric" class="form-input" id="session-nowon" min="0">
          <div id="session-nowon-hint" style="font-size:10px;color:var(--text-muted);margin-top:3px;">${preBook ? `currently p.${getCurrentPage(preselectBook)} of ${preBook.totalPages}` : ''}</div>
        </div>
        <div class="form-group">
          <label class="form-label">Pages Read</label>
          <input type="number" inputmode="numeric" class="form-input" id="session-pages" min="0" placeholder="0">
          <div class="form-help">Adds to current progress</div>
        </div>
      </div>
      <div class="form-group">
        <label class="form-label">Notes</label>
        <textarea class="form-textarea" id="session-notes" placeholder="Key insight, what to revisit, atomic note seed..."></textarea>
      </div>
    `;
    footer = `
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="save-session">Save Session</button>
    `;
  } else if (type === 'edit-book') {
    const k = modalState.context && modalState.context.book;
    const book = k && BOOK_PROGRESS[k];
    if (!book) {
      title = 'Edit Book';
      body = `<div style="padding:20px;color:var(--accent-bad);font-size:12px;">Book not found.</div>`;
      footer = `<button class="btn" data-close-modal>Close</button>`;
    } else {
      const cur = getCurrentPage(k);
      const startWeek = getStartWeek(k);
      const endWeek = getEndWeek(k);
      const liveNote = getBookNote(k);
      const defaultNote = book.note || '';
      const startOverridden = startWeek !== book.startWeek;
      const endOverridden = endWeek !== book.endWeek;
      const noteOverridden = hasCustomNoteOverride(k);
      const anyOverride = startOverridden || endOverridden || noteOverridden;
      // Same default-date rule as Log Session: the viewing date, clamped to today.
      const countIso = getViewingIso() > todayIso() ? todayIso() : getViewingIso();
      title = `Edit: ${escapeHtml(book.title)}`;
      body = `
        <div class="form-group">
          <label class="form-label">Current Page</label>
          <input type="number" inputmode="numeric" class="form-input" id="edit-page" value="${cur}" min="0" max="${book.totalPages}">
          <div class="form-help">of ${book.totalPages}</div>
          <label style="display:flex;align-items:center;gap:6px;margin-top:6px;font-size:11px;color:var(--text-secondary);cursor:pointer;">
            <input type="checkbox" id="edit-count" checked>
            <span>Count the increase as reading <span style="color:var(--text-muted);">(${countIso === todayIso() ? 'today' : countIso})</span></span>
          </label>
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Target Start Week</label>
            <select class="form-select" id="edit-start">
              ${generateWeekOptions(startWeek)}
            </select>
            <div class="form-help">${startOverridden ? 'Overridden' : 'Default'}</div>
          </div>
          <div class="form-group">
            <label class="form-label">Target End Week</label>
            <select class="form-select" id="edit-end">
              ${generateWeekOptions(endWeek)}
            </select>
            <div class="form-help">${endOverridden ? 'Overridden' : 'Default'}</div>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Note</label>
          <textarea class="form-textarea" id="edit-note" rows="2" maxlength="240" placeholder="Optional · e.g. 'pushed from Jul W1 to relieve July peak'">${escapeHtml(liveNote)}</textarea>
          <div class="form-help">${noteOverridden ? 'Overridden' : 'Default'} · shown on the Reading List row</div>
        </div>
        <div style="font-size:11px;color:var(--text-muted);padding:8px 12px;background:var(--bg-card);border-radius:4px;margin-top:8px;font-family:var(--font-mono);display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
          <div>
            <div>Start default: ${escapeHtml(book.startWeek)}${startOverridden ? ` → <span style="color:var(--accent-warn);">${escapeHtml(startWeek)}</span>` : ''}</div>
            <div>End default: ${escapeHtml(book.endWeek)}${endOverridden ? ` → <span style="color:var(--accent-warn);">${escapeHtml(endWeek)}</span>` : ''}</div>
            ${noteOverridden ? `<div>Note default: ${escapeHtml(defaultNote || '(none)')} → <span style="color:var(--accent-warn);">${escapeHtml(liveNote || '(empty)')}</span></div>` : ''}
          </div>
          ${anyOverride ? `<button type="button" class="btn btn-small btn-ghost" id="edit-reset" data-book="${k}" title="Clear start, end, and note overrides">↺ Reset to default</button>` : ''}
        </div>
      `;
      footer = `
        <button class="btn" data-close-modal>Cancel</button>
        <button class="btn btn-primary" id="save-edit" data-book="${k}">Save</button>
      `;
    }
  } else if (type === 'data') {
    title = 'Backup and data';
    const backups = listBackups();
    const backupName = b => b.tag.startsWith('schema-') ? `Before the v31 upgrade` : b.tag.startsWith('daily:') ? `Daily snapshot, ${b.tag.slice(6)}` : b.tag.startsWith('before-') ? `Before the last ${b.tag.slice(7)}` : b.tag.startsWith('unreadable:') ? 'Unreadable save (kept as found)' : b.tag;
    body = `
      <div class="form-group">
        <label class="form-label">Export</label>
        <button class="btn" id="data-export" style="width:100%;">Download State as JSON</button>
        <div class="form-help">Save a backup of your progress (never includes your sync token)</div>
      </div>
      <div class="form-group">
        <label class="form-label">Import</label>
        <input type="file" class="form-input" id="data-import" accept="application/json" style="padding:6px;">
        <div class="form-help">Restore from a previous export. Your current state is snapshotted first.</div>
      </div>
      <div class="form-group">
        <label class="form-label">Snapshots on this device</label>
        ${backups.length ? backups.map(b => `
          <div class="backup-row">
            <div><b>${escapeHtml(backupName(b))}</b><span>${b.takenAt ? new Date(b.takenAt).toLocaleString() : ''} · ${Math.max(1, Math.round(b.bytes / 1024))} KB</span></div>
            ${b.tag.startsWith('unreadable:') ? '' : `<button class="btn btn-small" data-restore="${escapeHtml(b.key)}">Restore</button>`}
          </div>`).join('') : '<div class="form-help">None yet. One is taken each day, before every import, pull, reset or restore, and before a save is upgraded to a new version.</div>'}
      </div>
      <div class="form-group" style="margin-top:20px;padding-top:14px;border-top:1px solid var(--border);">
        <label class="form-label" style="color:var(--accent-bad);">Danger Zone</label>
        <button class="btn btn-danger" id="data-reset" style="width:100%;">Reset All Progress</button>
        <div class="form-help">Erases sessions, page progress, schedule changes, completion marks, card memory and XP. A snapshot is taken first, so it can be restored from the list above.</div>
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:14px;padding:10px;background:var(--bg-card);border-radius:10px;">
        Save format ${P.schema} · Sessions: ${P.sessions.length} · Pages logged: ${P.sessions.reduce((s,x)=>s+(x.pagesRead||0),0)} · Books complete: ${Object.keys(P.bookCompleted).length} · Cards met: ${Object.keys(P.srs).length} · XP: ${P.game.xp}
      </div>
    `;
    footer = `<button class="btn" data-close-modal>Close</button>`;
  } else if (type === 'sync') {
    title = 'GitHub Sync';
    const connected = syncEnabled();
    const lastPushLabel = P.sync.lastPushAt ? new Date(P.sync.lastPushAt).toLocaleString() : '—';
    const lastPullLabel = P.sync.lastPullAt ? new Date(P.sync.lastPullAt).toLocaleString() : '—';
    body = connected ? `
      <div style="padding:10px 12px;background:var(--bg-card);border-radius:5px;border-left:3px solid var(--accent-good);margin-bottom:14px;">
        <div style="font-size:11px;font-family:var(--font-mono);color:var(--accent-good);text-transform:uppercase;letter-spacing:0.08em;margin-bottom:4px;">Connected</div>
        <div style="font-size:12px;">Gist ID: <code style="font-family:var(--font-mono);font-size:11px;color:var(--text-secondary);">${escapeHtml(P.sync.gistId || '(creating…)')}</code></div>
        <div style="font-size:11px;color:var(--text-muted);margin-top:4px;font-family:var(--font-mono);">
          Last push: ${lastPushLabel}<br>
          Last pull: ${lastPullLabel}<br>
          Status: ${P.sync.status}${P.sync.lastError ? ' — ' + escapeHtml(P.sync.lastError) : ''}
        </div>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button class="btn btn-primary" id="sync-push" style="flex:1;">↑ Push Now</button>
        <button class="btn" id="sync-pull" style="flex:1;">↓ Pull Now</button>
      </div>
      <div style="margin-top:14px;padding-top:14px;border-top:1px solid var(--border);">
        <button class="btn btn-danger" id="sync-disconnect" style="width:100%;">Disconnect</button>
        <div class="form-help">Removes the token from this device only. Your gist stays in your GitHub account.</div>
      </div>
      <div style="font-size:10px;color:var(--text-muted);margin-top:12px;font-style:italic;line-height:1.5;">
        Auto-sync pushes 2 seconds after any change. To sync to another device, paste the same token there.
      </div>
    ` : `
      <div style="font-size:12px;line-height:1.5;color:var(--text-secondary);margin-bottom:14px;">
        Sync your progress across devices via a private GitHub Gist. Create a Personal Access Token with <strong>only</strong> the <code style="font-family:var(--font-mono);font-size:11px;color:var(--text-primary);background:var(--bg-card);padding:1px 4px;border-radius:2px;">gist</code> scope:
      </div>
      <a href="https://github.com/settings/tokens/new?description=Curriculum%20Dashboard&scopes=gist" target="_blank" class="btn btn-primary" style="display:block;text-align:center;text-decoration:none;margin-bottom:14px;">→ Create PAT on GitHub</a>
      <div class="form-group">
        <label class="form-label">Paste Token</label>
        <input type="password" class="form-input" id="sync-token-input" placeholder="ghp_..." autocomplete="off" style="font-family:var(--font-mono);">
        <div class="form-help">Stored in localStorage on this device. Has gist scope only — cannot access repos or account settings.</div>
      </div>
      ${P.sync.lastError ? `<div style="padding:8px 10px;background:var(--accent-bad)15;border-left:2px solid var(--accent-bad);border-radius:0 4px 4px 0;font-size:11px;color:var(--accent-bad);margin-bottom:10px;">Last error: ${escapeHtml(P.sync.lastError)}</div>` : ''}
    `;
    footer = connected
      ? `<button class="btn" data-close-modal>Close</button>`
      : `<button class="btn" data-close-modal>Cancel</button><button class="btn btn-primary" id="sync-connect">Connect</button>`;
  } else if (type === 'autobalance') {
    // P1 #1.5: propose → preview → explicit Apply. All live form state lives
    // on modalState.context so full innerHTML re-renders don't
    // wipe it. The plan is recomputed on every render from ctx — deterministic
    // solver, so toggling a lock or editing capacity refreshes the diff.
    title = '⚖ Rebalance Schedule';
    if (!modalState.context) modalState.context = {};
    const ctx = modalState.context;
    if (!ctx.init) {
      const ab = getAutobalanceConfig();
      ctx.init = true;
      ctx.measured = getMeasuredCapacity();
      ctx.capacityMode = ab.capacityMode;
      ctx.capacityInput = (ab.capacityMode === 'manual' && ab.manualCapacity)
        ? ab.manualCapacity
        : (ctx.measured.value != null ? ctx.measured.value : DEFAULT_CAPACITY);
      // Session locks seeded from persisted pins; stale keys dropped.
      ctx.locks = new Set(Object.keys(ab.pinned).filter(k => BOOK_PROGRESS[k] && !isBookShelved(k)));
    }
    const abCapacity = abEffectiveCapacity(ctx);
    const abSource = ctx.capacityMode === 'manual' ? 'manual' : (ctx.measured.value != null ? 'measured' : 'default');
    const plan = computeRebalancePlan({ capacity: abCapacity, capacitySource: abSource, locks: ctx.locks });
    ctx.plan = plan;

    const capacityHelp = ctx.capacityMode === 'manual'
      ? `Manual${ctx.measured.value != null ? ` · <a href="#" id="ab-use-measured">use measured (${ctx.measured.value} pp/wk)</a>` : ''}`
      : (ctx.measured.value != null
        ? `Measured: median ${ctx.measured.value} pp/wk over your last ${ctx.measured.weeksUsed} active week${ctx.measured.weeksUsed === 1 ? '' : 's'} (×0.9)`
        : `Default ${DEFAULT_CAPACITY} pp/wk: fewer than 2 reading weeks in the last 6. Edit to set your real pace.`);
    const lowNote = (ctx.capacityMode !== 'manual' && ctx.measured.low)
      ? `<div class="form-help" style="color:var(--accent-warn);">Measured pace is very low — consider entering a manual number.</div>` : '';

    const diffRows = plan.changes.map(ch => {
      const dotColor = `var(--t${+ch.topic || 2})`;
      // P2 #2.3 focus: a book may have its START slid (deferred) and/or its end
      // moved. Show each line only when that field actually changed, so a
      // deferred-only row doesn't render a redundant "ends X → X".
      const deferBadge = ch.deferred ? ` <span class="ab-defer" title="Paused now, resumes later so higher-priority books finish first">⏸ deferred</span>` : '';
      const startLine = (ch.toStart !== ch.fromStart)
        ? `<div class="ab-diff-meta">starts ${weekLabel(ch.fromStart)} → <strong>${weekLabel(ch.toStart)}</strong></div>` : '';
      const endLine = (ch.toEnd !== ch.fromEnd)
        ? `ends ${weekLabel(ch.fromEnd)} → <strong>${weekLabel(ch.toEnd)}</strong> · ` : '';
      return `
        <div class="ab-diff-row">
          <label class="ab-lock" title="Lock: never move this book (persists after Apply)">
            <input type="checkbox" data-ab-lock="${escapeHtml(ch.bookKey)}">🔒
          </label>
          <div class="ab-diff-main">
            <div class="ab-diff-title"><span class="dot" style="background:${dotColor};"></span>${escapeHtml(ch.title)} <span class="ab-tier">${TIER[ch.tier] || ''}</span>${deferBadge}</div>
            ${startLine}
            <div class="ab-diff-meta">${ch.remaining} pp left · ${endLine}~${ch.newRate} pp/wk while active</div>
          </div>
        </div>`;
    }).join('');

    const lockedRows = plan.locked.map(l => `
      <div class="ab-diff-row ab-locked">
        <label class="ab-lock" title="Unlock to let autobalance move this book">
          <input type="checkbox" data-ab-lock="${escapeHtml(l.bookKey)}" checked>🔒
        </label>
        <div class="ab-diff-main"><div class="ab-diff-title">${escapeHtml(l.title)}</div>
        <div class="ab-diff-meta">Pinned — consumes capacity, never moves</div></div>
      </div>`).join('');

    const warnings = [];
    if (plan.error === 'capacity-too-low') warnings.push('Capacity must be at least 10 pp/wk.');
    plan.unresolved.forEach(u => warnings.push(`<strong>${escapeHtml(u.title)}</strong> doesn't fit by Jun 2027 — needs ~${u.needsPagesPerWeek} pp/wk you don't have. Cut scope, raise capacity, or unpin something.`));
    plan.markDone.forEach(m => warnings.push(`<strong>${escapeHtml(m.title)}</strong> has 0 pages left — mark it done instead (checkbox stays the source of truth).`));
    plan.invalid.forEach(i => warnings.push(`<strong>${escapeHtml(i.title)}</strong> has invalid scheduling and was excluded.`));
    if (plan.peakWeekLoad > abCapacity) warnings.push(`Peak week ~${plan.peakWeekLoad} pp (${weekLabel(plan.peakWeek)})${plan.hotWeeks > 1 ? ` and ${plan.hotWeeks - 1} other week${plan.hotWeeks - 1 === 1 ? '' : 's'} run over ${abCapacity} pp/wk` : ' runs hot'} — from the books that don't fit above. Cut scope or raise capacity.`);
    if (P.sync.gistId) warnings.push(`Multi-device sync is on — Pull latest before applying if you've edited elsewhere.`);

    // P2 #2.1: one-click revert of the most recent apply.
    const lastRun = getAutobalanceConfig().lastRun;
    const undoRow = (lastRun && Array.isArray(lastRun.changes) && lastRun.changes.length)
      ? `<div class="ab-undo-row">
          <span>↺ Last rebalance moved <strong>${lastRun.changes.length}</strong> book${lastRun.changes.length === 1 ? '' : 's'}${lastRun.ts ? ` on ${new Date(lastRun.ts).toLocaleDateString('en-US',{month:'short',day:'numeric'})}` : ''}.</span>
          <button class="btn btn-small btn-ghost" id="ab-undo">Undo</button>
        </div>`
      : '';

    body = `
      ${undoRow}
      <div class="form-group">
        <label class="form-label">Weekly capacity (pages/week)</label>
        <div style="display:flex;gap:10px;align-items:flex-start;">
          <input type="number" class="form-input" id="ab-capacity" value="${abCapacity}" min="10" max="400" style="max-width:110px;">
          <div class="form-help" style="flex:1;margin-top:6px;">${capacityHelp}</div>
        </div>
        ${lowNote}
      </div>
      ${plan.changes.length === 0 && !plan.error ? `
        <div style="padding:24px 16px;text-align:center;color:var(--accent-good);font-size:13px;border:1px dashed var(--border);border-radius:6px;">
          ✓ Already balanced at ${abCapacity} pp/wk — nothing to move.
        </div>
      ` : `
        <div class="sec-title" style="margin-top:4px;">Proposed changes (${plan.changes.length})</div>
        <div class="ab-diff-table">${diffRows}</div>
      `}
      ${lockedRows ? `<div class="sec-title">Pinned (${plan.locked.length})</div><div class="ab-diff-table">${lockedRows}</div>` : ''}
      ${getShelfLists().shelved.length ? `<div class="ab-shelved-note">📚 Shelved (${getShelfLists().shelved.length}): not scheduled. Start reading one from This Week to add it to the plan.</div>` : ''}
      ${plan.unchanged.length ? `
        <details style="margin-top:10px;">
          <summary style="cursor:pointer;font-size:11px;color:var(--text-muted);font-family:var(--font-mono);">Unchanged (${plan.unchanged.length})</summary>
          <div style="font-size:11px;color:var(--text-secondary);padding:6px 2px;">${plan.unchanged.map(u => escapeHtml(u.title)).join(' · ')}</div>
        </details>
      ` : ''}
      ${warnings.length ? `<div class="ab-warnings">${warnings.map(w => `<div class="ab-warn">⚠ ${w}</div>`).join('')}</div>` : ''}
      <div style="font-size:10px;color:var(--text-muted);font-family:var(--font-mono);margin-top:12px;padding-top:10px;border-top:1px solid var(--border);">
        as of ${weekLabel(plan.asOf)} · overrides only — data.js defaults untouched, ◆ marks show drift · every move lands in the Schedule Changes audit log
      </div>
    `;
    footer = `
      <div style="flex:1;font-size:11px;font-family:var(--font-mono);color:var(--text-secondary);align-self:center;">
        Weekly load: ${plan.before} pp (${loadBand(plan.before).label}) → <strong>${plan.after} pp (${loadBand(plan.after).label})</strong>
      </div>
      <button class="btn" data-close-modal>Cancel</button>
      <button class="btn btn-primary" id="ab-apply" ${plan.changes.length === 0 || plan.error ? 'disabled' : ''}>Apply ${plan.changes.length} change${plan.changes.length === 1 ? '' : 's'}</button>
    `;
  }

    return `
      <div class="modal-backdrop" id="modal-backdrop">
        <div class="modal">
          <div class="modal-head">
            <div class="modal-title">${title}</div>
            <button class="modal-close" data-close-modal>×</button>
          </div>
          <div class="modal-body">${body}</div>
          <div class="modal-foot">${footer}</div>
        </div>
      </div>
    `;
  } catch (e) {
    console.error('renderModal error:', e);
    return `<div class="modal-backdrop" id="modal-backdrop"><div class="modal"><div class="modal-head"><div class="modal-title">Error</div><button class="modal-close" data-close-modal>×</button></div><div class="modal-body" style="color:var(--accent-bad);font-size:12px;">Modal failed: ${escapeHtml(e.message)}</div></div></div>`;
  }
}

export function generateWeekOptions(selected) {
  let opts = '';
  for (let m = 0; m < 14; m++) {
    for (let w = 1; w <= 4; w++) {
      const k = weekKey(m, w);
      const label = `${MF[m]} ${MY[m]} W${w}`;
      opts += `<option value="${k}" ${k===selected?'selected':''}>${label}</option>`;
    }
  }
  return opts;
}
