// @ts-check
// ── WHAT YOU'VE READ ──
// The checklist behind every built-in card. One row per book, guidance,
// paper or course that a card tests; switch it on when you have read it (or
// are reading it) and its cards are dealt, switch it off and they are set
// aside with their memory kept. Friedman and RAPS also list their chapters,
// which follow your page count until you tap one. The same rows appear in a
// sheet when "Not read yet" on a card needs you to say which source you mean.
import { BOOK_PROGRESS, T } from '../data.js';
import { getCurrentPage, isBookComplete, isBookInPlan, isBookShelved, shelveBooks } from '../core/engine.js';
import { S, saveUiState } from '../core/ui-state.js';
import { escapeHtml, plural } from '../core/util.js';
import { PLAN_SOURCE } from '../game/sources.js';
import { setSource, sourceCardCounts, sourceRegistry, sourceState } from '../game/session.js';
import { SFX, haptic, unlockAudio } from './feedback.js';
import { toast } from './chrome.js';
import { openSheet } from './sheets.js';

const WHY = { finished: 'finished', pages: 'from your page count', listed: 'marked done on the plan', deliverable: 'a deliverable for it is done' };

/** One row: title, what we know about it, how many cards it holds, its switch, and chapters where it has them. */
export function sourceRowHtml(id, st, counts) {
  const reg = sourceRegistry();
  const s = reg.byId.get(id);
  const x = st.get(id);
  if (!s || !x) return '';
  const n = counts.get(id) || 0;
  const meta = [];
  if (s.author && s.author !== 'Community') meta.push(escapeHtml(s.author));
  if (s.book) {
    const b = BOOK_PROGRESS[s.book];
    meta.push(isBookComplete(s.book) ? 'Finished' : getCurrentPage(s.book) > 0 ? `p.${getCurrentPage(s.book)} of ${b.totalPages}` : 'Not started');
  } else if (s.extra) meta.push('Not on your reading list');
  else if (s.when && !x.on) meta.push(`On the plan for ${escapeHtml(s.when.replace(/\s*\(.*$/, ''))}`);
  meta.push(plural(n, 'card'));
  const auto = x.explicit === null && x.auto ? `<span class="src-auto">On: ${WHY[x.why] || 'automatic'}</span>` : '';
  const chips = s.chapters && x.chapters ? `
      <div class="src-chapters" role="group" aria-label="Chapters of ${escapeHtml(s.title)}">
        ${s.chapters.map(c => `<button type="button" class="chip src-ch ${x.chapters && x.chapters.get(c.ch) ? 'on' : ''}${c.secondary ? ' secondary' : ''}" data-src-ch="${escapeHtml(id)}#${c.ch}" aria-pressed="${x.chapters && x.chapters.get(c.ch) ? 'true' : 'false'}" title="${escapeHtml(c.name)}${c.secondary ? ' (secondary)' : ''}">Ch. ${c.ch}</button>`).join('')}
      </div>
      <div class="src-note">Chapter cards follow your page count until you tap a chapter.</div>` : '';
  const shelve = s.book && !x.on && isBookInPlan(s.book) && !isBookShelved(s.book) && getCurrentPage(s.book) === 0
    ? `<button type="button" class="src-shelve" data-src-shelve="${escapeHtml(s.book)}">Still on your reading plan, so it comes up as a reading challenge. Shelve it</button>` : '';
  return `
    <div class="src-row" data-src-row="${escapeHtml(id)}">
      <div class="src-main">
        <b>${escapeHtml(s.title)}</b>
        <em>${meta.join(' · ')}</em>
        ${auto}${chips}${shelve}
      </div>
      <input type="checkbox" class="switch" data-src="${escapeHtml(id)}" ${x.on ? 'checked' : ''} aria-label="${escapeHtml(s.title)}: ${x.on ? 'read' : 'not read yet'}">
    </div>`;
}

/** Sources that gate at least one card, grouped by topic in curriculum order. */
function groups(counts, only) {
  const reg = sourceRegistry();
  const list = reg.list.filter(s => (counts.get(s.id) || 0) > 0 && (!only || only.includes(s.id)));
  return T.map(t => ({ t, items: list.filter(s => s.topic === t.id) })).filter(g => g.items.length);
}

export function sourcesPageHtml() {
  const st = sourceState();
  const counts = sourceCardCounts();
  const reg = sourceRegistry();
  const shown = reg.list.filter(s => (counts.get(s.id) || 0) > 0);
  const on = shown.filter(s => (st.get(s.id) || { on: false }).on).length;
  const plan = st.get(PLAN_SOURCE) || { on: true };
  return `
    <div class="page-lede">Cards only test you on what is switched on here: ${on} of ${shown.length} sources. A book you have logged pages in switches on by itself.</div>
    <div class="sec-title">The plan itself</div>
    <div class="set-list">
      <div class="src-row">
        <div class="src-main"><b>Cards about your curriculum</b><em>Tracks, practice rules, reading lists, clusters · ${plural(counts.get(PLAN_SOURCE) || 0, 'card')}</em></div>
        <input type="checkbox" class="switch" data-src="${PLAN_SOURCE}" ${plan.on ? 'checked' : ''} aria-label="Cards about your curriculum">
      </div>
    </div>
    ${groups(counts).map(g => `
      <div class="sec-title"><i class="dot" style="background:var(--t${g.t.id})"></i>${escapeHtml(g.t.title)}</div>
      <div class="set-list">${g.items.map(s => sourceRowHtml(s.id, st, counts)).join('')}</div>`).join('')}`;
}

/**
 * Wire switches, chapter chips and shelve links inside `root`. Each change
 * redraws only its own row.
 * @param {HTMLElement} root @param {() => void} [onChange]
 */
export function bindSources(root, onChange) {
  const redraw = id => {
    const row = root.querySelector(`[data-src-row="${CSS.escape(id)}"]`);
    if (row) row.outerHTML = sourceRowHtml(id, sourceState(), sourceCardCounts());
  };
  const report = (r, on) => {
    unlockAudio(); SFX.tap(); haptic('light');
    if (r.change) toast(`${r.label}: ${plural(Math.abs(r.change), 'card')} ${r.change > 0 ? 'now in play' : 'set aside'}`);
    else if (!on) toast(`${r.label} is off`);
  };
  root.addEventListener('change', e => {
    const t = /** @type {HTMLInputElement} */ (e.target);
    if (!t || !t.dataset || !t.dataset.src) return;
    const r = setSource(t.dataset.src, t.checked);
    report(r, t.checked);
    if (t.dataset.src !== PLAN_SOURCE) redraw(t.dataset.src);
    if (onChange) onChange();
  });
  root.addEventListener('click', e => {
    const chip = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-src-ch]'));
    if (chip) {
      const key = chip.dataset.srcCh || '';
      const on = chip.getAttribute('aria-pressed') !== 'true';
      const r = setSource(key, on);
      report(r, on);
      redraw(key.split('#')[0]);
      if (onChange) onChange();
      return;
    }
    const sh = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-src-shelve]'));
    if (sh && sh.dataset.srcShelve) {
      const book = sh.dataset.srcShelve;
      if (shelveBooks([book])) toast(`${BOOK_PROGRESS[book].title}: moved to the Shelf`);
      const s = sourceRegistry().byBook.get(book);
      if (s) redraw(s.id);
      if (onChange) onChange();
    }
  });
}

/**
 * A sheet with just the given sources, for when a card draws on more than one.
 * @param {string[]} ids @param {() => void} [onDone]
 */
export function openSourcesSheet(ids, onDone) {
  const st = sourceState();
  const counts = sourceCardCounts();
  openSheet({
    title: 'Which have you not read?', cls: 'sheet-sources',
    html: `
      <p class="imp-lede">This card draws on ${ids.length === 1 ? 'this source' : 'these sources'}. Switch off what you have not read, and every card that needs it is set aside.</p>
      <div class="set-list">${ids.map(id => sourceRowHtml(id, st, counts)).join('')}</div>`,
    onMount: el => bindSources(el),
    onClose: () => { if (onDone) onDone(); },
  });
}

/** Menu meta: "14 of 51 on". */
export function sourcesSummary() {
  const st = sourceState();
  const counts = sourceCardCounts();
  const shown = sourceRegistry().list.filter(s => (counts.get(s.id) || 0) > 0);
  return `${shown.filter(s => (st.get(s.id) || { on: false }).on).length} of ${shown.length} on`;
}

/**
 * Once per device, for a save from before cards followed your reading: say
 * what changed and what is on, with a way to check the list.
 * @param {(page: string) => void} go
 */
export function maybeSourcesNotice(go) {
  if (S.sourcesSeen) return false;
  S.sourcesSeen = true;
  saveUiState();
  if (!S.intro) return false; // a first visit gets the welcome, which says the same
  const st = sourceState();
  const counts = sourceCardCounts();
  const shown = sourceRegistry().list.filter(s => (counts.get(s.id) || 0) > 0);
  const on = shown.filter(s => (st.get(s.id) || { on: false }).on);
  const off = shown.filter(s => !(st.get(s.id) || { on: false }).on);
  const offNamed = off.filter(s => !s.extra);
  openSheet({
    title: 'Cards follow your reading', cls: 'sheet-welcome',
    html: `
      <div class="welcome">
        <p class="imp-lede">Each card is tied to the book, guidance or paper it tests, and is only dealt once that source is switched on. Cards from anything you have not opened are set aside, with their progress kept.</p>
        <ul class="welcome-how">
          <li><b>On: ${on.length}</b>, from your page counts and finished deliverables${on.length ? `: ${on.slice(0, 4).map(s => `<i>${escapeHtml(s.title)}</i>`).join(', ')}${on.length > 4 ? ' and more' : ''}` : ''}.</li>
          <li><b>Off: ${off.length}</b>${offNamed.length ? `, including ${offNamed.slice(0, 3).map(s => `<i>${escapeHtml(s.title)}</i>`).join(', ')}` : ''}.</li>
          <li>On any card, <b>Not read yet</b> switches its source off in one tap.</li>
        </ul>
        <div class="sheet-actions">
          <button class="btn-wide btn-brass" data-go-sources>Check the list</button>
          <button class="btn-wide btn-quiet" data-sheet-close>Looks right</button>
        </div>
      </div>`,
    onMount: (el, close) => {
      const b = el.querySelector('[data-go-sources]');
      if (b) b.addEventListener('click', () => { close(); go('sources'); });
    },
  });
  return true;
}
