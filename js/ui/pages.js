// @ts-check
// ── PAGES BEHIND THE MENU (new in v31) ──
// Reading list, card library, progress and settings. Each is a function that
// returns HTML for #content, plus one bindPages() that wires whichever is
// showing. The older pages (this week, timeline, topics, log) live in
// js/views/ and are bound by js/views/bind.js.
import { BOOK_PROGRESS, T } from '../data.js';
import { todayIso } from '../core/dates.js';
import { getCurrentPage, getShelfLists, getStartWeek, isBookComplete, weekIdx } from '../core/engine.js';
import { getActiveBookEntries } from '../core/plan.js';
import { P } from '../core/state.js';
import { S, saveUiState } from '../core/ui-state.js';
import { escapeHtml, plural, richText } from '../core/util.js';
import { allCards, cardById, deleteCustomCard, hudState, isUnlocked, libraryCounts, retentionRate, reviewForecast, setGameSetting, setSuspended, topicMastery, updateCustomCard } from '../game/session.js';
import { intervalLabel, isLearning, isMature, statusLabel } from '../game/srs.js';
import { BADGES, GOAL_CHOICES, NEW_PER_DAY_CHOICES, RETENTION_CHOICES, addDays, xpForLevel } from '../game/xp.js';
import { renderBookProgress } from '../views/books.js';
import { SFX, haptic, unlockAudio } from './feedback.js';
import { ICON } from './icons.js';
import { openModal, toast } from './chrome.js';
import { openSheet } from './sheets.js';
import { render } from './shell.js';

// ── READING LIST ──
export function readingHtml() {
  const { inPlan, shelved } = getShelfLists();
  const activeKeys = new Set(getActiveBookEntries().map(([k]) => k));
  const active = inPlan.filter(k => activeKeys.has(k));
  const upcoming = inPlan.filter(k => !activeKeys.has(k)).sort((a, b) => (weekIdx(getStartWeek(a)) || 0) - (weekIdx(getStartWeek(b)) || 0));
  const finished = Object.keys(BOOK_PROGRESS).filter(k => isBookComplete(k));
  const pagesLeft = [...active, ...upcoming].reduce((s, k) => s + Math.max(0, (BOOK_PROGRESS[k].totalPages || 0) - getCurrentPage(k)), 0);
  const group = (title, keys) => keys.length ? `<div class="sec-title">${title} <span class="sec-count">${keys.length}</span></div>${keys.map(k => renderBookProgress(k, BOOK_PROGRESS[k])).join('')}` : '';
  const syllabus = T.map(t => `
      <div class="syl-topic"><span class="dot" style="background:${t.color}"></span>${escapeHtml(t.title)}</div>
      ${(t.readings || []).map(r => `<div class="syl-row"><div><b>${escapeHtml(r.t)}</b><span>${escapeHtml(r.a)}</span></div><em>${escapeHtml(String(r.when || '').replace(/\s*✓/g, ''))}</em></div>`).join('')}`).join('');
  return `
    <div class="page-lede">${plural(active.length, 'book')} in play, ${plural(pagesLeft, 'page')} left on the plan${finished.length ? `, ${finished.length} finished` : ''}.</div>
    ${group('Reading now', active)}
    ${group('Coming up', upcoming)}
    ${group('On the shelf', shelved)}
    ${group('Finished', finished)}
    ${active.length + upcoming.length + shelved.length + finished.length === 0 ? '<div class="tw-empty">No books are tracked yet.</div>' : ''}
    <details class="tw-section syl">
      <summary class="tw-summary"><span>The full syllabus</span><span class="tw-count">${T.reduce((n, t) => n + (t.readings || []).length, 0)} sources</span></summary>
      <div class="tw-body">${syllabus}</div>
    </details>`;
}

// ── CARD LIBRARY ──
const LIB_FILTERS = [['all', 'All'], ['due', 'Due'], ['learning', 'Learning'], ['new', 'New'], ['mine', 'Yours'], ['suspended', 'Suspended'], ['locked', 'Locked']];

function libRows() {
  const now = Date.now(), today = todayIso();
  const q = S.cardQuery.trim().toLowerCase();
  const f = S.cardFilter;
  const day = ms => { const d = new Date(ms); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const rows = [];
  for (const c of allCards()) {
    const e = P.srs[c.id];
    const locked = !e && c.kind !== 'custom' && !isUnlocked(c);
    const suspended = !!(e && e.x);
    const due = !!e && !suspended && e.st !== 0 && (isLearning(e) ? e.d <= now : day(e.d) <= today);
    if (f === 'due' && !due) continue;
    if (f === 'learning' && !(e && !suspended && isLearning(e))) continue;
    if (f === 'new' && !(!e && !locked)) continue;
    if (f === 'mine' && c.kind !== 'custom') continue;
    if (f === 'suspended' && !suspended) continue;
    if (f === 'locked' && !locked) continue;
    if (f === 'all' && locked) continue;
    if (q && !(c.front + ' ' + c.back + ' ' + c.kicker).toLowerCase().includes(q)) continue;
    const status = locked ? 'Locked' : suspended ? 'Suspended' : due && !isLearning(e) ? 'Due' : statusLabel(e, now);
    const cls = locked ? 'st-locked' : suspended ? 'st-off' : !e ? 'st-new' : due ? 'st-due' : isMature(e) ? 'st-mature' : 'st-young';
    rows.push({ c, status, cls });
  }
  return rows;
}

function libListHtml() {
  const rows = libRows();
  if (!rows.length) return `<div class="tw-empty">${S.cardQuery ? 'No card matches that search.' : S.cardFilter === 'mine' ? 'You have not written a card yet. The + button on the deck adds one.' : 'No cards here.'}</div>`;
  const groups = new Map();
  rows.forEach(r => { const k = r.c.topic || 0; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r); });
  const order = [...T.map(t => t.id), 0].filter(id => groups.has(id));
  return order.map(id => {
    const t = T.find(x => x.id === id);
    return `<div class="lib-group"><div class="lib-head"><span class="dot" style="background:${t ? t.color : 'var(--brass)'}"></span>${escapeHtml(t ? t.title : 'General')}<span>${groups.get(id).length}</span></div>
      ${groups.get(id).map(r => `<button class="lib-row" data-card="${escapeHtml(r.c.id)}"><span class="lib-front">${escapeHtml(r.c.front.replace(/\*/g, ''))}</span><span class="lib-status ${r.cls}">${r.status}</span></button>`).join('')}</div>`;
  }).join('');
}

export function cardsHtml() {
  const n = libraryCounts();
  return `
    <div class="page-lede">${n.total} cards: ${n.seen} met, ${n.mature} with a three-week memory${n.locked ? `, ${n.locked} waiting for their week` : ''}${n.own ? `, ${n.own} your own` : ''}.</div>
    <div class="lib-top">
      <input type="search" class="form-input" id="lib-q" placeholder="Search the cards" value="${escapeHtml(S.cardQuery)}" autocomplete="off" enterkeyhint="search">
      <div class="chips chips-scroll" id="lib-filters">${LIB_FILTERS.map(([k, label]) => `<button class="chip ${S.cardFilter === k ? 'on' : ''}" data-filter="${k}">${label}</button>`).join('')}</div>
    </div>
    <div class="lib-list" id="lib-list">${libListHtml()}</div>`;
}

function openCardSheet(id) {
  const c = cardById(id);
  if (!c) return;
  const e = P.srs[id];
  const own = c.kind === 'custom';
  const raw = own ? P.customCards.find(x => x.id === id) : null;
  const now = Date.now();
  const facts = !e || e.st === 0 ? (own || isUnlocked(c) ? 'Not met yet' : 'Unlocks with its week on the plan')
    : [`Seen ${e.r}×`, e.l ? plural(e.l, 'lapse') : 'no lapses', e.s ? `memory ${intervalLabel(e.s * 86400000)}` : '', e.x ? 'suspended' : (e.d <= now ? 'due now' : `due in ${intervalLabel(e.d - now)}`)].filter(Boolean).join(' · ');
  let topic = raw ? +raw.t || 0 : 0;
  const chips = () => [{ id: 0, short: 'General' }, ...T].map(t => `<button type="button" class="chip ${topic === t.id ? 'on' : ''}" data-topic="${t.id}" style="--tc:${t.id ? `var(--t${t.id})` : 'var(--brass)'}">${escapeHtml(t.short || t.title)}</button>`).join('');
  openSheet({
    title: c.kicker, cls: 'sheet-card',
    html: own && raw ? `
        <label class="field"><span>Question</span><textarea id="ce-front" rows="2">${escapeHtml(raw.f)}</textarea></label>
        <label class="field"><span>Answer</span><textarea id="ce-back" rows="4">${escapeHtml(raw.b)}</textarea></label>
        <div class="chips" id="ce-topics">${chips()}</div>
        <div class="card-facts">${facts}</div>
        <div class="sheet-actions sheet-actions-row">
          <button class="btn-wide btn-quiet btn-danger" data-do="delete">Delete</button>
          <button class="btn-wide btn-quiet" data-do="suspend">${e && e.x ? 'Bring back' : 'Suspend'}</button>
          <button class="btn-wide btn-brass" data-do="save">Save</button>
        </div>` : `
        <div class="cs-q">${richText(c.front)}</div>
        ${c.hint ? `<div class="cs-hint">${escapeHtml(c.hint)}</div>` : ''}
        ${c.backLabel ? `<div class="cs-hint">${escapeHtml(c.backLabel)}</div>` : ''}
        <div class="cs-a">${richText(c.back)}</div>
        ${c.note ? `<div class="cs-note">${richText(c.note)}</div>` : ''}
        <div class="card-facts">${facts}</div>
        <div class="sheet-actions"><button class="btn-wide btn-quiet" data-do="suspend">${e && e.x ? 'Bring this card back' : 'Suspend this card'}</button></div>`,
    onMount: (el, close) => {
      el.addEventListener('click', ev => {
        const tb = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-topic]'));
        if (tb) { topic = +(tb.dataset.topic || 0); const box = el.querySelector('#ce-topics'); if (box) box.innerHTML = chips(); return; }
        const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (ev.target).closest('[data-do]'));
        if (!b) return;
        const act = b.dataset.do;
        if (act === 'suspend') { setSuspended(id, !(e && e.x)); toast(e && e.x ? 'Card is back in the deck' : 'Card suspended'); }
        else if (act === 'delete') { if (!confirm('Delete this card and its review history?')) return; deleteCustomCard(id); toast('Card deleted'); }
        else if (act === 'save') {
          const f = /** @type {HTMLTextAreaElement} */ (el.querySelector('#ce-front')).value, bk = /** @type {HTMLTextAreaElement} */ (el.querySelector('#ce-back')).value;
          if (!updateCustomCard(id, f, bk, topic)) { toast('A card needs a question and an answer', true); return; }
          toast('Card saved');
        }
        close();
        render();
      });
    },
  });
}

// ── PROGRESS ──
export function progressHtml() {
  const h = hudState();
  const g = P.game;
  const today = todayIso();
  const R = 52, C = 2 * Math.PI * R;
  const ret = retentionRate(30);
  const lib = libraryCounts();
  // Twelve weeks of days, oldest first, in columns of seven ending today.
  const cells = [];
  for (let i = 83; i >= 0; i--) {
    const day = addDays(today, -i);
    const d = g.days[day];
    const xp = d ? +d.xp || 0 : 0;
    const frozen = g.streak.frozen.includes(day);
    const lv = xp <= 0 ? 0 : xp < g.goal * 0.5 ? 1 : xp < g.goal ? 2 : xp < g.goal * 2 ? 3 : 4;
    cells.push(`<i class="hm l${lv}${frozen ? ' frozen' : ''}${i === 0 ? ' today' : ''}" title="${day}: ${xp} XP${frozen ? ' (streak freeze)' : ''}"></i>`);
  }
  const fc = reviewForecast(7);
  const fcMax = Math.max(1, ...fc.map(f => f.n));
  const wd = iso => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'narrow' });
  const mastery = topicMastery();
  return `
    <section class="prog-hero">
      <div class="prog-ring">
        <svg viewBox="0 0 120 120" width="132" height="132" aria-hidden="true">
          <circle class="ring-bg" cx="60" cy="60" r="${R}"/>
          <circle class="ring-fg" cx="60" cy="60" r="${R}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${(C * (1 - h.level.pct)).toFixed(1)}" transform="rotate(-90 60 60)"/>
        </svg>
        <div class="prog-ring-in"><span>Level</span><b>${h.level.level}</b></div>
      </div>
      <div class="prog-hero-text">
        <h2>${escapeHtml(h.level.title)}</h2>
        <p>${h.level.toNext} XP to level ${h.level.level + 1}</p>
        <p class="dim">${g.xp.toLocaleString('en-US')} XP all told${g.retroXp ? `, ${g.retroXp.toLocaleString('en-US')} of it for work logged before the deck` : ''}.</p>
      </div>
    </section>
    <section class="prog-stats">
      <div><b>${h.streak.count}</b><span>day streak</span><em>best ${Math.max(g.streak.best, h.streak.count)}</em></div>
      <div><b>${g.reviews.toLocaleString('en-US')}</b><span>reviews</span><em>best combo ${g.bestCombo}</em></div>
      <div><b>${ret === null ? '–' : Math.round(ret * 100) + '%'}</b><span>recalled</span><em>last 30 days</em></div>
      <div><b>${lib.mature}</b><span>cards kept</span><em>3-week memory</em></div>
    </section>
    <div class="sec-title">Today</div>
    <div class="prog-today">
      <div class="prog-bar"><i style="width:${Math.round(h.goal.pct * 100)}%"></i></div>
      <p>${h.goal.xp} of ${h.goal.target} XP${h.goal.met ? '. Goal met.' : `. ${h.goal.target - h.goal.xp} to go.`} ${g.streak.freezes ? `${plural(g.streak.freezes, 'streak freeze')} banked: a missed day will not break the streak.` : 'Every seventh day of a streak banks a freeze, which covers one missed day.'}</p>
    </div>
    <div class="sec-title">Last twelve weeks</div>
    <div class="hm-grid">${cells.join('')}</div>
    <div class="sec-title">Reviews coming due</div>
    <div class="fc">${fc.map((f, i) => `<div class="fc-col"><span>${f.n || ''}</span><i style="height:${Math.max(3, Math.round(64 * f.n / fcMax))}px" class="${i === 0 ? 'now' : ''}"></i><em>${i === 0 ? 'Today' : wd(f.day)}</em></div>`).join('')}</div>
    <div class="sec-title">Memory by topic</div>
    <div class="mastery">${mastery.map(m => `
      <button class="mastery-row" data-go="t${m.id}">
        <span class="dot" style="background:var(--t${m.id})"></span>
        <span class="mastery-name">${escapeHtml(m.short)}</span>
        <span class="mastery-bar"><i style="width:${m.total ? Math.round(100 * m.seen / m.total) : 0}%;background:color-mix(in srgb, var(--t${m.id}) 38%, transparent)"></i><u style="width:${Math.round(m.pct * 100)}%;background:var(--t${m.id})"></u></span>
        <span class="mastery-n">${m.mature}/${m.total}</span>
      </button>`).join('')}</div>
    <p class="dim prog-note">Solid bar: cards with a three-week memory. Faint bar: cards you have met.</p>
    <div class="sec-title">Badges <span class="sec-count">${Object.keys(g.badges).length} of ${BADGES.length}</span></div>
    <div class="awards">${BADGES.map(b => `<div class="award ${g.badges[b.id] ? 'earned' : ''}"><b>${escapeHtml(b.name)}</b><span>${escapeHtml(b.how)}</span></div>`).join('')}</div>`;
}

// ── SETTINGS ──
export function settingsHtml() {
  const g = P.game;
  const seg = (key, choices, cur, label) => `<div class="seg" data-setting="${key}">${choices.map(v => `<button class="${v === cur ? 'on' : ''}" data-value="${v}">${label(v)}</button>`).join('')}</div>`;
  const sw = (key, on, title, sub) => `<label class="set-row"><span><b>${title}</b><em>${sub}</em></span><input type="checkbox" class="switch" data-toggle="${key}" ${on ? 'checked' : ''}></label>`;
  return `
    <div class="sec-title">Daily goal</div>
    ${seg('goal', GOAL_CHOICES, g.goal, v => `${v}`)}
    <p class="set-help">XP a day that counts toward the streak. 100 is about twelve cards, or one reading quest and a few reviews.</p>
    <div class="sec-title">New cards a day</div>
    ${seg('newPerDay', NEW_PER_DAY_CHOICES, g.newPerDay, v => (v === 0 ? 'None' : `${v}`))}
    <p class="set-help">Each new card comes back several times in its first weeks. Your own cards are always dealt the day you write them.</p>
    <div class="sec-title">Target recall</div>
    ${seg('retention', RETENTION_CHOICES, g.retention, v => `${Math.round(v * 100)}%`)}
    <p class="set-help">How sure you want to be of each card when it comes due. Higher means shorter gaps and more reviews. Scheduling is FSRS-6.</p>
    <div class="sec-title">Feedback</div>
    <div class="set-list">
      ${sw('sound', S.sound, 'Sound', 'A short tone on each swipe, rising with a combo')}
      ${sw('haptics', S.haptics, 'Haptics', 'A tap on each swipe, where the device supports it')}
    </div>
    <p class="set-help">Motion follows the system Reduce Motion setting.</p>
    <div class="sec-title">Your data</div>
    <div class="set-list">
      <button class="set-row set-link" data-modal="data"><span><b>Backup and data</b><em>Export, import, restore a snapshot</em></span>${ICON.chevron}</button>
      <button class="set-row set-link" data-modal="sync"><span><b>Sync</b><em>Mirror to a private GitHub gist</em></span>${ICON.chevron}</button>
    </div>
    <p class="set-help">Level ${hudState().level.level} needs ${xpForLevel(hudState().level.level).toLocaleString('en-US')} XP; the next needs ${xpForLevel(hudState().level.level + 1).toLocaleString('en-US')}.</p>`;
}

// ── BIND ──
/** Wire the v31 page that is showing. Called by render(). */
export function bindPages() {
  const content = document.getElementById('content');
  if (!content || !content.addEventListener) return;
  if (S.tab === 'cards') {
    const q = /** @type {HTMLInputElement|null} */ (document.getElementById('lib-q'));
    const list = document.getElementById('lib-list');
    if (q && list) q.addEventListener('input', () => { S.cardQuery = q.value; list.innerHTML = libListHtml(); });
    content.addEventListener('click', e => {
      const f = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-filter]'));
      if (f) { S.cardFilter = f.dataset.filter || 'all'; render(); return; }
      const c = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-card]'));
      if (c && c.dataset.card) openCardSheet(c.dataset.card);
    });
  } else if (S.tab === 'settings') {
    content.addEventListener('click', e => {
      const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('.seg [data-value]'));
      if (!b) return;
      const seg = /** @type {HTMLElement} */ (b.closest('.seg'));
      if (setGameSetting(seg.dataset.setting, +(b.dataset.value || 0))) { unlockAudio(); SFX.tap(); haptic('light'); render(); }
    });
    content.addEventListener('change', e => {
      const t = /** @type {HTMLInputElement} */ (e.target);
      if (!t || !t.dataset || !t.dataset.toggle) return;
      if (t.dataset.toggle === 'sound') S.sound = t.checked;
      if (t.dataset.toggle === 'haptics') S.haptics = t.checked;
      saveUiState();
      unlockAudio(); SFX.good(2); haptic('medium');
    });
  }
  void openModal;
}
