// @ts-check
import { creditDeliverable, creditReading } from '../game/session.js';
import { go, render } from '../ui/shell.js';
import { getViewingIso, shiftViewingDate, todayIso } from '../core/dates.js';
import { deleteSession, deliverableKey, ensureAutobalanceState, getAutobalanceConfig, getCurrentPage, getEndWeek, getShelfLists, getStartWeek, hasScheduleOverride, isBookShelved, isDeliverableDone, logScheduleChange, logSession, markBookDone, reopenBook, resetScheduleOverride, shelveBooks, startReading, toggleDeliverable } from '../core/engine.js';
import { connectSync, disconnectSync, exportState, importState, pullFromGist, pushToGist, resetState, syncEnabled, updateSyncBadge } from '../core/io.js';
import { DEFAULT_CAPACITY, abEffectiveCapacity } from '../core/plan.js';
import { applyRebalancePlan, computeRebalancePlan, undoLastRebalance } from '../core/rebalance.js';
import { P, restoreBackup, savePersistent } from '../core/state.js';
import { S, saveUiState, setSectionOpen } from '../core/ui-state.js';
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_OF_MONTH, T } from '../data.js';
import { closeModal, modalState, onModalKeydown, openModal, toast } from '../ui/chrome.js';
import { weekLabel } from './books.js';

// Typed shortcuts: the handlers below read .value, .checked, .dataset and
// .files off elements looked up by id or selector.
/** @param {string} sel @returns {any[]} */
const $$ = sel => [...document.querySelectorAll(sel)];
/** @param {string} id @returns {any} */
const byId = id => document.getElementById(id);
/** @type {any} */
const _win = typeof window !== 'undefined' ? window : {};

export function bind() {
  try {
    $$('[data-tab]').forEach(el => {
      el.addEventListener('click', () => {
        try { go(el.dataset.tab); }
        catch (e) { console.error('tab nav error:', e); }
      });
    });
    $$('[data-z]').forEach(el => {
      el.addEventListener('click', () => { S.zoom = el.dataset.z; saveUiState(); render(); });
    });
    $$('[data-f]').forEach(el => {
      el.addEventListener('click', () => { S.tier = el.dataset.f; render(); });
    });
    $$('[data-detail]').forEach(el => {
      el.addEventListener('click', () => { S.detail = +el.dataset.detail; saveUiState(); render(); });
    });
    $$('[data-overlay]').forEach(el => {
      el.addEventListener('click', () => {
        // For now there's only one overlay (books). If more get added, switch on dataset.overlay.
        S.bookOverlay = !S.bookOverlay;
        render();
      });
    });
    // Topic filter — per-checkbox toggle + Select all / Clear all actions.
    // Null S.topicFilter means "all"; we hydrate it into an explicit Set on
    // the first deselection so the user's choice survives across renders.
    $$('[data-topic-filter]').forEach(el => {
      el.addEventListener('change', () => {
        const id = +el.dataset.topicFilter;
        if (isNaN(id)) return;
        if (!(S.topicFilter instanceof Set)) {
          S.topicFilter = new Set(T.map(t => t.id));
        }
        if (el.checked) S.topicFilter.add(id);
        else            S.topicFilter.delete(id);
        // If they've re-checked everything, drop back to the null sentinel
        // so the label reads "All" and gantt() skips the filter check.
        if (S.topicFilter.size === T.length) S.topicFilter = null;
        render();
      });
    });
    $$('[data-topic-filter-action]').forEach(el => {
      el.addEventListener('click', () => {
        const a = el.dataset.topicFilterAction;
        if (a === 'all')  S.topicFilter = null;
        if (a === 'none') S.topicFilter = new Set();
        render();
      });
    });
    // Track <details> open state so render()-driven rebuilds don't snap the
    // dropdown shut after a checkbox click. The native toggle event fires
    // AFTER the open attribute changes; we mirror it into S and skip the
    // implicit render so the user's click doesn't trigger a full re-paint.
    const topicDetails = byId('topic-filter-details');
    if (topicDetails) {
      topicDetails.addEventListener('toggle', () => {
        S.topicFilterOpen = topicDetails.open;
      });
    }
    // P2 #2.6: stale-week reload
    const staleReload = byId('stale-reload');
    if (staleReload) staleReload.addEventListener('click', () => location.reload());

    // Date navigation
    const dnPrev = byId('dn-prev');
    if (dnPrev) dnPrev.addEventListener('click', () => { shiftViewingDate(-1); render(); });
    const dnNext = byId('dn-next');
    if (dnNext) dnNext.addEventListener('click', () => { shiftViewingDate(1); render(); });
    const dnLabel = byId('dn-label');
    if (dnLabel) dnLabel.addEventListener('click', () => {
      if (S.viewDate) { S.viewDate = null; render(); }
    });
    const dnPicker = byId('dn-picker');
    const dnInput = byId('dn-date-input');
    if (dnPicker && dnInput) {
      dnPicker.addEventListener('click', () => {
        try { dnInput.showPicker(); }
        catch (_) { dnInput.focus(); dnInput.click(); }
      });
      dnInput.addEventListener('change', () => {
        const v = dnInput.value;
        if (!v) return;
        S.viewDate = (v === todayIso()) ? null : v;
        render();
      });
    }

    // Modal triggers
    $$('[data-modal]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        openModal(el.dataset.modal, { book: el.dataset.book });
      });
    });

    // Modal backdrop close: only a tap on the backdrop itself, not one
    // that bubbles up from inside the modal.
    const backdrop = byId('modal-backdrop');
    if (backdrop) backdrop.addEventListener('click', e => { if (!e || !e.target || e.target === backdrop) closeModal(); });
    $$('[data-close-modal]').forEach(el => el.addEventListener('click', e => { if (e && e.stopPropagation) e.stopPropagation(); closeModal(); }));
    // v31: restore a snapshot (Backup and data).
    $$('[data-restore]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Replace your current state with this snapshot? The current state is snapshotted first.')) return;
        const ok = restoreBackup(el.dataset.restore);
        closeModal();
        toast(ok ? 'Snapshot restored' : 'That snapshot could not be read', !ok);
      });
    });

    // Deliverable checkboxes
    $$('[data-deliverable]').forEach(el => {
      el.addEventListener('change', () => {
        try {
          const parts = (el.dataset.deliverable || '').split('|');
          if (parts.length !== 3) return;
          const [tid, sublet, wk] = parts;
          // v31: a deliverable ticked here pays the same XP as a quest, once.
          // Credited before the toggle, whose save then carries both.
          const credit = !isDeliverableDone(+tid, sublet, wk) ? creditDeliverable(deliverableKey(+tid, sublet, wk)) : { xp: 0 };
          toggleDeliverable(+tid, sublet, wk);
          render();
          if (credit.xp) toast(`Done · +${credit.xp} XP`);
        } catch (e) { console.error('deliverable toggle error:', e); }
      });
    });

    // Mark book complete / reopen
    $$('[data-mark-complete]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const k = el.dataset.markComplete;
        const book = BOOK_PROGRESS[k];
        if (!book) { toast('Book not found', true); return; }
        if (!markBookDone(k)) return;
        toast(`${book.title} marked complete`);
        render();
      });
    });
    $$('[data-mark-incomplete]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const k = el.dataset.markIncomplete;
        const page = reopenBook(k);
        if (page !== null) toast(`Reopened at p.${page}${isBookShelved(k) ? ' · back on the Shelf' : ''}`);
        else if (isBookShelved(k)) toast('Reopened: back on the Shelf');
        render();
      });
    });

    // v28 Now & Shelf. These buttons use data-shelve / data-start-reading,
    // never data-modal: the generic modal handler would claim them.
    $$('[data-shelve]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const k = el.dataset.shelve;
        if (shelveBooks([k])) toast(`${BOOK_PROGRESS[k].title}: moved to the Shelf`);
        render();
      });
    });
    $$('[data-start-reading]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const k = el.dataset.startReading;
        const r = startReading(k);
        if (r.refuse === 'stale') toast('The week changed since this page loaded. Reload first.', true);
        else if (r.refuse === 'done') toast('All pages read: use Mark Done instead.', true);
        else if (r.refuse) toast('Could not start this book.', true);
        else toast(`Reading ${BOOK_PROGRESS[k].title}: ~${r.lanePace} pp/wk, ends ${weekLabel(r.end)}`);
        render();
      });
    });
    $$('[data-shelve-all]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        const keys = getShelfLists().inPlan;
        if (!confirm(`Move all ${keys.length} books in the plan to the Shelf? Then start up to 2 you'll actually read. The last rebalance can no longer be undone.`)) return;
        shelveBooks(keys, { clearLastRun: true });
        S.shelfOpen = true;
        render();
      });
    });
    $$('[data-shelf-open]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        S.shelfOpen = true;
        render();
        const panel = byId('shelf-details');
        if (panel && panel.scrollIntoView) panel.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    });
    // v30: This Week sections remember their open state (see setSectionOpen).
    $$('[data-section]').forEach(el => {
      el.addEventListener('toggle', () => {
        if (el.open === (el.dataset.renderedOpen === '1')) return;
        el.dataset.renderedOpen = el.open ? '1' : '0';
        setSectionOpen(el.dataset.section, el.open);
      });
    });
    // Inserting <details open> fires 'toggle' by itself, so only record a
    // toggle that differs from what was rendered (i.e. a real user click).
    const shelfDetails = byId('shelf-details');
    if (shelfDetails) shelfDetails.addEventListener('toggle', () => {
      const rendered = shelfDetails.dataset.renderedOpen === '1';
      if (shelfDetails.open !== rendered) S.shelfOpen = shelfDetails.open;
    });

    // Delete session
    $$('[data-delete-session]').forEach(el => {
      el.addEventListener('click', e => {
        e.stopPropagation();
        if (!confirm('Delete this session and revert page progress?')) return;
        const idx = +el.dataset.deleteSession;
        if (isNaN(idx) || idx < 0 || idx >= P.sessions.length) { toast('Invalid session', true); return; }
        deleteSession(idx);
        render();
      });
    });

    // v29: Log Session takes the page you stopped on. Now on page and Pages
    // Read fill each other; the book select updates the hint. These set
    // sibling values directly: a render() here would kill focus and typing.
    const sBook = byId('session-book');
    const sPages = byId('session-pages');
    const sNow = byId('session-nowon');
    if (sBook && sPages && sNow) {
      const selected = () => BOOK_PROGRESS[sBook.value] || null;
      const pagesToNow = () => {
        const b = selected();
        if (!b) { sNow.value = ''; return; }
        const p = +sPages.value;
        sNow.value = (sPages.value !== '' && p > 0) ? Math.min(b.totalPages, getCurrentPage(sBook.value) + p) : '';
      };
      sPages.addEventListener('input', pagesToNow);
      sNow.addEventListener('input', () => {
        if (!selected()) return;
        const n = +sNow.value, cur = getCurrentPage(sBook.value);
        sPages.value = (sNow.value !== '' && n > cur) ? n - cur : '';
      });
      sBook.addEventListener('change', () => {
        const b = selected();
        const group = byId('session-nowon-group');
        const hint = byId('session-nowon-hint');
        if (group) group.style.display = b ? '' : 'none';
        if (hint) hint.textContent = b ? `currently p.${getCurrentPage(sBook.value)} of ${b.totalPages}` : '';
        pagesToNow(); // keep a typed page count; Now on page follows the new book
      });
    }

    // Modal form handlers
    const saveSession = byId('save-session');
    if (saveSession) {
      saveSession.addEventListener('click', () => {
        try {
          const bookEl = byId('session-book');
          const pagesEl = byId('session-pages');
          const nowEl = byId('session-nowon');
          const durationEl = byId('session-duration');
          const notesEl = byId('session-notes');
          const dateEl = byId('session-date');
          if (!pagesEl || !durationEl || !notesEl) { toast('Form error', true); return; }
          const book = bookEl ? bookEl.value : '';
          let pages = pagesEl.value;
          // v29: a Now on page value wins. Derive the page count from it and
          // hand that to logSession, so the engine is untouched.
          if (nowEl && nowEl.value !== '' && BOOK_PROGRESS[book]) {
            const cur = getCurrentPage(book);
            const nowOn = Math.min(+nowEl.value, BOOK_PROGRESS[book].totalPages);
            if (isNaN(nowOn)) { toast('Now on page must be a number', true); return; }
            if (nowOn <= cur) { toast(`You're already on p.${cur}`, true); return; }
            pages = String(nowOn - cur);
          }
          const duration = durationEl.value;
          const notes = notesEl.value;
          const sessionDate = dateEl ? dateEl.value : '';
          if (!pages && !duration && !notes.trim()) {
            toast('Enter pages, duration, or notes', true);
            return;
          }
          // Validate pages is reasonable
          const pageNum = +pages;
          if (pages && (isNaN(pageNum) || pageNum < 0 || pageNum > 5000)) {
            toast('Pages must be 0–5000', true);
            return;
          }
          const durNum = +duration;
          if (duration && (isNaN(durNum) || durNum < 0 || durNum > 1440)) {
            toast('Duration must be 0–1440 min', true);
            return;
          }
          if (sessionDate && sessionDate > todayIso()) {
            toast('Cannot log a future date', true);
            return;
          }
          // v31: pages logged here earn XP at the same rate as a reading quest.
          // Credited first: logSession's one save carries both.
          const credit = BOOK_PROGRESS[book] ? creditReading(+pages || 0) : { xp: 0 };
          logSession(book, pages || 0, duration || 0, notes, sessionDate);
          closeModal();
          const dateLabel = (sessionDate && sessionDate !== todayIso()) ? ` (${sessionDate})` : '';
          toast((pages ? `+${pages} pages logged${dateLabel}` : `Session logged${dateLabel}`) + (credit.xp ? ` · +${credit.xp} XP` : ''));
        } catch (e) { console.error('save session error:', e); toast('Save failed', true); }
      });
    }

    const saveEdit = byId('save-edit');
    if (saveEdit) {
      saveEdit.addEventListener('click', () => {
        try {
          const k = saveEdit.dataset.book;
          const book = BOOK_PROGRESS[k];
          if (!book) { toast('Book not found', true); return; }
          const pageEl = byId('edit-page');
          const startEl = byId('edit-start');
          const endEl = byId('edit-end');
          const noteEl = byId('edit-note');
          if (!pageEl || !startEl || !endEl) { toast('Form error', true); return; }
          const newPage = +pageEl.value;
          const newStart = startEl.value;
          const newEnd = endEl.value;
          const newNote = noteEl ? noteEl.value.trim() : '';
          if (isNaN(newPage) || newPage < 0 || newPage > book.totalPages) {
            toast(`Page must be 0–${book.totalPages}`, true);
            return;
          }
          // Validate start ≤ end (compare global week indices: month*4 + week)
          try {
            const [sm, sw] = newStart.split('-W').map(Number);
            const [em, ew] = newEnd.split('-W').map(Number);
            if ([sm, sw, em, ew].some(isNaN)) { toast('Bad week value', true); return; }
            if (sm * 4 + sw > em * 4 + ew) {
              toast('End week must be on or after start week', true);
              return;
            }
          } catch { toast('Bad week value', true); return; }
          // P4 #14: capture live values BEFORE we mutate so the audit log
          // sees the real from→to transition (override-aware via accessors).
          const prevStart = getStartWeek(k);
          const prevEnd   = getEndWeek(k);
          // ROADMAP 4.6: write the page only when it changed. An unconditional
          // write stored an override that masked later data.js edits.
          const prevPage = getCurrentPage(k);
          if (newPage !== prevPage) { P.bookProgress[k] = newPage; delete P.pageBeforeDone[k]; }
          // v29: a page increase is reading. Push one session directly; not
          // logSession, which would add the pages to the book a second time.
          // Dated like a Log Session default: the viewing date clamped to
          // today, at local noon. A decrease is a correction and logs nothing.
          const countEl = byId('edit-count');
          const delta = newPage - prevPage;
          const counted = delta > 0 && (!countEl || countEl.checked);
          if (counted) {
            const iso = getViewingIso() > todayIso() ? todayIso() : getViewingIso();
            P.sessions.push({ ts: new Date(iso + 'T12:00:00').getTime(), bookKey: k, pagesRead: delta, durationMin: 0, notes: 'Page set in Edit' });
          }
          if (newStart !== book.startWeek) P.bookStartOverrides[k] = newStart;
          else delete P.bookStartOverrides[k];
          if (newEnd !== book.endWeek) P.bookEndOverrides[k] = newEnd;
          else delete P.bookEndOverrides[k];
          // P3 #12: note override symmetric with start/end — if equal to
          // default, drop the override so default rendering resumes.
          if (newNote !== (book.note || '')) P.customNotes[k] = newNote;
          else delete P.customNotes[k];
          if (newPage >= book.totalPages) P.bookCompleted[k] = true;
          else delete P.bookCompleted[k];
          logScheduleChange(k, 'startWeek', prevStart, getStartWeek(k));
          logScheduleChange(k, 'endWeek',   prevEnd,   getEndWeek(k));
          const credit = counted ? creditReading(delta) : { xp: 0 };
          savePersistent();
          closeModal();
          toast((counted ? `Updated · +${delta} pp logged` : 'Updated') + (credit.xp ? ` · +${credit.xp} XP` : ''));
        } catch (e) { console.error('save edit error:', e); toast('Save failed', true); }
      });
    }

    // Reset schedule overrides for the current book in the edit-book modal.
    // Clears both start and end overrides and re-renders so the selects snap
    // back to the data.js defaults.
    const editReset = byId('edit-reset');
    if (editReset) {
      editReset.addEventListener('click', () => {
        try {
          const k = editReset.dataset.book;
          if (!k || !BOOK_PROGRESS[k]) { toast('Book not found', true); return; }
          if (!hasScheduleOverride(k)) { toast('No overrides to reset'); return; }
          // P4 #14: capture live values BEFORE the reset so the audit log
          // records the back-to-default transition explicitly.
          const prevStart = getStartWeek(k);
          const prevEnd   = getEndWeek(k);
          resetScheduleOverride(k);
          logScheduleChange(k, 'startWeek', prevStart, getStartWeek(k));
          logScheduleChange(k, 'endWeek',   prevEnd,   getEndWeek(k));
          savePersistent();
          toast('Schedule reset to default');
          render(); // re-render modal so selects + override labels update
        } catch (e) { console.error('edit reset error:', e); toast('Reset failed', true); }
      });
    }

    // P1 #1.6: behind-banner snooze — suppresses until the NEXT curriculum
    // week (a week index, not a wall-clock delay), then re-arms.
    const abSnooze = byId('ab-snooze');
    if (abSnooze) abSnooze.addEventListener('click', () => {
      const ab = ensureAutobalanceState();
      ab.dismissedUntilIdx = CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH + 1;
      savePersistent();
      render();
    });

    // Autobalance modal: capacity input mirrors to ctx on every keystroke
    // (full-innerHTML re-render kills focus, so no render on 'input');
    // structural changes (blur/enter, lock toggles, mode switch) re-render,
    // which recomputes the plan from ctx (deterministic solver).
    if (modalState && modalState.type === 'autobalance') {
      const ctx = modalState.context;
      const capEl = byId('ab-capacity');
      if (capEl) {
        capEl.addEventListener('input', () => {
          ctx.capacityInput = capEl.value;
          ctx.capacityMode = 'manual';
        });
        // Refresh the preview when capacity is committed — but NOT by
        // re-rendering mid-click. A full innerHTML re-render replaces the DOM;
        // if it fires because the field blurred from a click on Apply / a lock
        // / Cancel, it destroys that control before its own handler runs and
        // the click is silently swallowed (user has to click twice). So skip
        // the render when focus is moving to another in-modal control — that
        // control recomputes the plan from ctx itself, and Apply reads ctx
        // authoritatively, so nothing is lost. Enter commits explicitly.
        capEl.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); render(); } });
        capEl.addEventListener('blur', e => {
          const rt = /** @type {any} */ (e.relatedTarget);
          if (rt && rt.closest && rt.closest('.modal')) return;
          render();
        });
      }
      const useMeasured = byId('ab-use-measured');
      if (useMeasured) useMeasured.addEventListener('click', e => {
        e.preventDefault();
        ctx.capacityMode = 'auto';
        ctx.capacityInput = (ctx.measured && ctx.measured.value != null) ? ctx.measured.value : DEFAULT_CAPACITY;
        render();
      });
      const abUndo = byId('ab-undo');
      if (abUndo) abUndo.addEventListener('click', () => {
        try { undoLastRebalance(); }
        catch (e) { console.error('autobalance undo error:', e); toast('Undo failed', true); }
      });
      $$('[data-ab-lock]').forEach(el => {
        el.addEventListener('change', () => {
          const k = el.dataset.abLock;
          if (!k) return;
          if (el.checked) ctx.locks.add(k);
          else ctx.locks.delete(k);
          render();
        });
      });
      const abApply = byId('ab-apply');
      if (abApply) abApply.addEventListener('click', () => {
        try {
          // Recompute from current ctx — authoritative even if the last
          // keystroke hasn't been through a re-render yet.
          const capacity = abEffectiveCapacity(ctx);
          const capacitySource = ctx.capacityMode === 'manual' ? 'manual' : (ctx.measured.value != null ? 'measured' : 'default');
          const plan = computeRebalancePlan({ capacity, capacitySource, locks: ctx.locks });
          const pinned = {};
          // Preserve pins for books not present on THIS device (e.g. a book
          // added to data.js by a newer deploy) — the modal only seeds
          // locks for books in BOOK_PROGRESS, so rebuilding pins purely from
          // ctx.locks would drop and then sync-away those absent-book pins.
          const existingPins = getAutobalanceConfig().pinned;
          Object.keys(existingPins).forEach(k => { if (!BOOK_PROGRESS[k]) pinned[k] = true; });
          ctx.locks.forEach(k => { pinned[k] = true; });
          applyRebalancePlan(plan, {
            capacityMode: ctx.capacityMode,
            manualCapacity: ctx.capacityMode === 'manual' ? capacity : null,
            pinned,
          });
        } catch (e) { console.error('autobalance apply error:', e); toast('Apply failed', true); }
      });
    }

    // Data management
    const exp = byId('data-export');
    if (exp) exp.addEventListener('click', exportState);
    const imp = byId('data-import');
    if (imp) imp.addEventListener('change', e => { const t = /** @type {any} */ (e.target); if (t.files && t.files[0]) importState(t.files[0]); });
    const rst = byId('data-reset');
    if (rst) rst.addEventListener('click', () => { resetState(); closeModal(); });

    // Sync
    const sConnect = byId('sync-connect');
    if (sConnect) sConnect.addEventListener('click', async () => {
      const input = byId('sync-token-input');
      if (!input) return;
      const token = input.value;
      sConnect.disabled = true;
      sConnect.textContent = 'Connecting…';
      await connectSync(token);
      if (syncEnabled()) closeModal();
    });
    const sPush = byId('sync-push');
    if (sPush) sPush.addEventListener('click', async () => {
      sPush.disabled = true;
      try { await pushToGist(); toast('Pushed'); render(); }
      catch (e) { toast('Push failed: ' + e.message, true); }
      finally { sPush.disabled = false; }
    });
    const sPull = byId('sync-pull');
    if (sPull) sPull.addEventListener('click', async () => {
      sPull.disabled = true;
      try { await pullFromGist(); }
      catch (e) { toast('Pull failed: ' + e.message, true); }
      finally { sPull.disabled = false; }
    });
    const sDisc = byId('sync-disconnect');
    if (sDisc) sDisc.addEventListener('click', () => {
      if (confirm('Disconnect from GitHub on this device? Your gist will remain in your account.')) {
        disconnectSync();
        closeModal();
      }
    });

    // Refresh sync badge every 30s so "synced Xs ago" stays current
    if (!_win._syncBadgeRefresh) {
      _win._syncBadgeRefresh = setInterval(updateSyncBadge, 30000);
    }
    // v29: one document-level key listener for every modal, attached once.
    if (!_win._modalKeys) {
      _win._modalKeys = true;
      document.addEventListener('keydown', onModalKeydown);
    }
  } catch (e) {
    console.error('bind error:', e);
  }
}
