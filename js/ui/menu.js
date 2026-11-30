// @ts-check
// ── MENU AND SHEETS ──
// Everything that is not the deck is one thumb away: the menu button in the
// bottom-left corner raises a sheet with the plan, the reading list, the
// timeline, the topics, the log, the card library, sync and data. The same
// file holds the three small sheets the deck uses: add a card, today's
// quests, and "where did you stop?" for finishing a reading quest.
import { APP_VERSION } from '../version.js';
import { T } from '../data.js';
import { LOAD_INFO, P } from '../core/state.js';
import { S, saveUiState } from '../core/ui-state.js';
import { escapeHtml, plural } from '../core/util.js';
import { getActiveBookEntries } from '../core/plan.js';
import { getHomework, getTodayCards } from '../core/homework.js';
import { syncBadgeClass, syncBadgeText } from '../core/io.js';
import { addCustomCard, buildQueue, completeQuest, hudState, libraryCounts } from '../game/session.js';
import { XP, readingXp } from '../game/xp.js';
import { SFX, haptic } from './feedback.js';
import { confetti } from './fx.js';
import { ICON } from './icons.js';
import { openModal, toast } from './chrome.js';
import { openImport } from './import.js';
import { openSheet } from './sheets.js';
import { sourcesSummary } from './sources.js';
import { celebrate, refreshDeck } from './deck.js';
import { go } from './shell.js';

// ── MENU ──
export function menuHtml() {
  const h = hudState();
  const left = buildQueue().length;
  const active = getActiveBookEntries().length;
  const lib = libraryCounts();
  const quests = getHomework().quests.length;
  const row = (attr, icon, label, meta) => `<button class="menu-row" ${attr}>${icon}<span class="menu-label">${label}</span>${meta ? `<span class="menu-meta">${meta}</span>` : ''}${ICON.chevron}</button>`;
  return `
    <div class="menu">
      <div class="menu-me">
        <div class="menu-me-level">${h.level.level}</div>
        <div class="menu-me-text">
          <b>${escapeHtml(h.level.title)}</b>
          <span>${h.level.toNext} XP to level ${h.level.level + 1} · ${h.streak.count ? plural(h.streak.count, 'day') + ' streak' : 'no streak yet'}${h.streak.freezes ? ` · ${plural(h.streak.freezes, 'freeze')}` : ''}</span>
        </div>
      </div>
      <div class="menu-group">
        ${S.view !== 'deck' ? row('data-go="deck"', ICON.deck, "Today's deck", left ? `${left} left` : 'clear') : ''}
        ${row('data-sheet="quests"', ICON.flag, "Today's quests", quests ? `${quests} to finish` : '')}
        ${row('data-go="this-week"', ICON.calendar, 'This week', active ? `${plural(active, 'book')} in play` : '')}
        ${row('data-go="reading"', ICON.book, 'Reading list', '')}
        ${row('data-go="sources"', ICON.check2, 'What you\u2019ve read', sourcesSummary())}
        ${row('data-go="timeline"', ICON.timeline, 'Timeline', '')}
        ${row('data-go="log"', ICON.list, 'Session log', P.sessions.length ? `${P.sessions.length}` : '')}
      </div>
      <div class="menu-topics" role="group" aria-label="Topics">
        ${T.map(t => `<button class="tab topic-chip ${S.view === 'page' && S.tab === 't' + t.id ? 'active' : ''}" data-tab="t${t.id}" data-go="t${t.id}" title="${escapeHtml(t.title)}" style="--tc:var(--t${t.id})"><span class="dot" style="background:${t.color}"></span>${escapeHtml(t.short || '#' + t.id)}</button>`).join('')}
      </div>
      <div class="menu-group">
        ${row('data-go="cards"', ICON.cards, 'Card library', `${lib.seen} of ${lib.total} met`)}
        ${row('data-sheet="import"', ICON.plus, 'Import an Anki deck', '')}
        ${row('data-go="progress"', ICON.chart, 'Progress and badges', '')}
        ${row('data-go="settings"', ICON.gear, 'Settings', '')}
      </div>
      <div class="menu-group">
        ${row('data-modal="log-session"', ICON.pen, 'Log a session', '')}
        ${row('data-modal="autobalance"', ICON.scale, 'Rebalance the plan', '')}
        ${row('data-modal="sync"', ICON.cloud, 'Sync', `<i id="sync-badge" class="sync-badge ${syncBadgeClass()}">${syncBadgeText()}</i>`)}
        ${row('data-modal="data"', ICON.data, 'Backup and data', '')}
      </div>
      <div class="app-version-footer" title="Bumped in each ship commit.">${escapeHtml(APP_VERSION)}</div>
    </div>`;
}

export function openMenu() {
  openSheet({
    title: 'Curriculum', cls: 'sheet-menu', html: menuHtml(),
    onMount: (el, close) => {
      el.addEventListener('click', e => {
        const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-go], [data-modal], [data-sheet]'));
        if (!b) return;
        if (b.dataset.go) { go(b.dataset.go); return; }
        if (b.dataset.sheet === 'quests') { openQuests(); return; }
        if (b.dataset.sheet === 'import') { openImport(); return; }
        const type = b.dataset.modal;
        close();
        if (type) openModal(type, {});
      });
    },
  });
}

// ── ADD A CARD ──
/** @param {number} [topic] preselected topic id (0 = general) */
export function openAddCard(topic) {
  let chosen = +topic || 0;
  const chips = () => [{ id: 0, short: 'General' }, ...T].map(t => `<button type="button" class="chip ${chosen === t.id ? 'on' : ''}" data-topic="${t.id}" style="--tc:${t.id ? `var(--t${t.id})` : 'var(--brass)'}">${escapeHtml(t.short || t.title)}</button>`).join('');
  openSheet({
    title: 'New card', cls: 'sheet-add',
    html: `
      <form class="addcard" id="addcard" autocomplete="off">
        <label class="field"><span>Question</span>
          <textarea id="ac-front" rows="2" placeholder="What should the card ask you?" enterkeyhint="next"></textarea></label>
        <label class="field"><span>Answer</span>
          <textarea id="ac-back" rows="3" placeholder="What you want to be able to say"></textarea></label>
        <div class="chips" id="ac-topics">${chips()}</div>
        <label class="check-row"><input type="checkbox" id="ac-reverse"><span>Also add the reverse card</span></label>
        <div class="sheet-actions">
          <span class="ac-status" id="ac-status" aria-live="polite"></span>
          <button class="btn-wide btn-brass" type="submit">Add card</button>
        </div>
      </form>`,
    onMount: el => {
      const front = /** @type {HTMLTextAreaElement} */ (el.querySelector('#ac-front'));
      const back = /** @type {HTMLTextAreaElement} */ (el.querySelector('#ac-back'));
      const reverse = /** @type {HTMLInputElement} */ (el.querySelector('#ac-reverse'));
      const status = /** @type {HTMLElement} */ (el.querySelector('#ac-status'));
      const topics = /** @type {HTMLElement} */ (el.querySelector('#ac-topics'));
      const form = /** @type {HTMLFormElement} */ (el.querySelector('#addcard'));
      const grow = t => { t.style.height = 'auto'; t.style.height = Math.min(180, t.scrollHeight + 2) + 'px'; };
      [front, back].forEach(t => t.addEventListener('input', () => grow(t)));
      // Enter in the question moves on to the answer: two fields, no reaching.
      front.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); back.focus(); } });
      back.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true })); } });
      topics.addEventListener('click', e => {
        const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-topic]'));
        if (!b) return;
        chosen = +(b.dataset.topic || 0);
        topics.innerHTML = chips();
      });
      form.addEventListener('submit', e => {
        e.preventDefault();
        const res = addCustomCard(front.value, back.value, chosen, reverse.checked);
        if (!res.ok) { status.textContent = res.msg || ''; status.className = 'ac-status bad'; (front.value.trim() ? back : front).focus(); return; }
        SFX.good(1); haptic('light');
        status.className = 'ac-status ok';
        status.textContent = `Added${res.ids && res.ids.length > 1 ? ' both' : ''}. It is in today's deck${res.xp ? ` · +${res.xp} XP` : ''}`;
        front.value = ''; back.value = ''; grow(front); grow(back);
        front.focus();
        refreshDeck();
        celebrate({ ...res, xp: 0 }, null);
      });
      setTimeout(() => { try { front.focus(); } catch (_) {} }, 260);
    },
  });
}

// ── QUESTS ──
function questRowHtml(q) {
  const t = T.find(x => x.id === q.topic);
  const head = `<div class="q-head"><i class="dot" style="background:var(--t${q.topic})"></i><span>${q.kind === 'read' ? 'Reading' : 'Practice'} · ${escapeHtml(t ? (t.short || t.title) : '')}</span></div><div class="q-title">${escapeHtml(q.title)}</div>`;
  if (q.kind !== 'read') {
    const paid = !!(P.game.paid && P.game.paid[q.key]);
    return `<div class="q-row" data-quest="${escapeHtml(q.id)}">${head}
      <div class="q-sub">${escapeHtml(q.focus || '')}</div>
      <button class="btn-wide btn-brass" data-finish>Mark it done${paid ? '' : ` · +${XP.deliverable} XP`}</button></div>`;
  }
  return `<div class="q-row" data-quest="${escapeHtml(q.id)}" data-current="${q.current}" data-total="${q.total}">${head}
      <div class="q-sub">You were on p.${q.current} of ${q.total}. Where did you stop?</div>
      <div class="stepper">
        <button type="button" class="step" data-step="-1" aria-label="One page back">−</button>
        <label class="step-field">p.<input type="number" inputmode="numeric" pattern="[0-9]*" data-page value="${q.stopAt}" min="${q.current + 1}" max="${q.total}" aria-label="Page you stopped on"></label>
        <button type="button" class="step" data-step="1" aria-label="One page on">+</button>
      </div>
      <div class="step-chips">
        ${[5, 10, 25].map(n => `<button type="button" class="chip" data-step="${n}">+${n}</button>`).join('')}
        <button type="button" class="chip" data-step-to="${q.total}">Finished it</button>
      </div>
      <button class="btn-wide btn-brass" data-finish></button></div>`;
}

function bindQuestRows(el, close) {
  /** @type {HTMLElement[]} */ ([...el.querySelectorAll('.q-row')]).forEach(row => {
    const id = row.dataset.quest || '';
    const input = /** @type {HTMLInputElement|null} */ (row.querySelector('[data-page]'));
    const btn = /** @type {HTMLButtonElement} */ (row.querySelector('[data-finish]'));
    const cur = +(row.dataset.current || 0), total = +(row.dataset.total || 0);
    const label = () => {
      if (!input) return;
      const page = Math.min(total, Math.round(+input.value || 0));
      const pages = page - cur;
      btn.disabled = !(pages > 0);
      btn.textContent = pages > 0 ? `Log ${plural(pages, 'page')} · +${readingXp(pages)} XP` : 'Set the page you stopped on';
    };
    if (input) {
      input.addEventListener('input', label);
      row.addEventListener('click', e => {
        const s = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-step], [data-step-to]'));
        if (!s) return;
        const now = Math.round(+input.value || cur);
        const next = s.dataset.stepTo ? +s.dataset.stepTo : now + +(s.dataset.step || 0);
        input.value = String(Math.max(cur + 1, Math.min(total, next)));
        SFX.tap(); haptic('light');
        label();
      });
      label();
    }
    btn.addEventListener('click', () => {
      /** @type {any} */
      const res = completeQuest(id, input ? input.value : undefined);
      if (!res.ok) { toast(res.msg || 'Could not finish that quest', true); return; }
      SFX.quest(); haptic('success'); confetti({ y: 0.5, count: 44 });
      close();
      refreshDeck();
      celebrate(res, document.getElementById('stage') || document.getElementById('content'));
      toast(res.msg || 'Done');
    });
  });
}

export function openQuests() {
  const { quests, offers } = getHomework();
  openSheet({
    title: "Today's quests", cls: 'sheet-quests',
    html: quests.length
      ? `<div class="q-list">${quests.map(questRowHtml).join('')}</div>`
      : `<div class="sheet-empty">${offers.length
        ? `No quest accepted yet. ${plural(offers.length, 'challenge')} ${offers.length === 1 ? 'is' : 'are'} in today's deck: swipe right to take one on.`
        : 'No challenges today. Reading and practice cards appear here when the plan has something for the day.'}</div>`,
    onMount: (el, close) => bindQuestRows(el, close),
  });
}

/** "Done" on a reading challenge: ask for the page, then finish it. @param {string} id */
export function openReadingFinish(id) {
  const q = getTodayCards().find(c => c.id === id);
  if (!q) return;
  openSheet({
    title: 'Log your reading', cls: 'sheet-quests',
    html: `<div class="q-list">${questRowHtml(q)}</div>`,
    onMount: (el, close) => bindQuestRows(el, close),
  });
}

// ── FIRST RUN ──
/** Shown once per device, and once more when a save from an older version has just been migrated. Returns whether it showed. */
export function maybeWelcome() {
  const seen = S.intro;
  const migrated = LOAD_INFO.migratedFrom !== null;
  if (seen && !migrated) return false;
  const h = hudState();
  const sessions = P.sessions.length;
  const kept = migrated ? `
      <div class="welcome-kept">
        <b>Everything came with you.</b>
        ${sessions ? plural(sessions, 'logged session') + ', ' : ''}your page counts, schedule and sync are untouched, and a copy of the old save is kept under Backup and data.
        ${LOAD_INFO.retroXp ? `<br><b>+${LOAD_INFO.retroXp} XP</b> for the work you had already logged. You start at level ${h.level.level}.` : ''}
      </div>` : '';
  openSheet({
    title: migrated ? 'Your curriculum is now a deck' : 'How the deck works', cls: 'sheet-welcome',
    html: `
      <div class="welcome">
        ${kept}
        <ul class="welcome-how">
          <li><b>Tap</b> a card to turn it over, and again to turn it back. <b>Archive</b>, on the back, retires a card you don’t want to keep memorizing.</li>
          <li><b>Swipe right</b> if you knew it, <b>left</b> if you did not. Up is easy, down is hard.</li>
          <li><b>Challenge cards</b> are today's reading and practice: right to accept, left for tomorrow.</li>
          <li>Cards only come from what you have read. Switch sources on under <b>What you’ve read</b> in the menu, or tap <b>Not read yet</b> on a card.</li>
          <li>The menu, bottom left, has the plan, the timeline and the logs.</li>
        </ul>
        <button class="btn-wide btn-brass" data-sheet-ok>Deal me in</button>
      </div>`,
    onMount: (el, close) => {
      const ok = el.querySelector('[data-sheet-ok]');
      if (ok) ok.addEventListener('click', () => { SFX.open(); close(); });
    },
    onClose: () => {
      S.intro = true;
      S.sourcesSeen = true;
      saveUiState();
      LOAD_INFO.migratedFrom = null;
    },
  });
  return true;
}
