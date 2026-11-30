// @ts-check
// ── THE DECK (home screen) ──
// A stack of cards under your thumb. Recall cards: tap to turn, then swipe
// right (Good), left (Again), up (Easy) or down (Hard). Homework cards are
// challenges: right accepts, left defers to tomorrow, up finishes one you
// have already done. Every commit pays out at once (sound, haptic, the XP
// that flies to the bar) while the card is still leaving.
//
// State lives in js/game/session.js; this file only draws it. The stack is
// reconciled in place after each action (cards keep their DOM nodes and
// slide up), and a full render() rebuilds it without losing the top card.
import { todayIso } from '../core/dates.js';
import { BOOK_PROGRESS, T } from '../data.js';
import { P } from '../core/state.js';
import { shelveBooks } from '../core/engine.js';
import { S } from '../core/ui-state.js';
import { escapeHtml, fitClass, plural, reducedMotion, richText } from '../core/util.js';
import { getHomework } from '../core/homework.js';
import { sanitizeHtml } from '../anki/sanitize.js';
import { mediaUrl } from '../core/decks.js';
import { RUN, acceptQuest, addBonusNew, addBonusReviews, archiveCard, buildQueue, canMarkUnread, canUndo, cardById, comingUp, markUnread, sourceLabel, completeQuest, deferQuest, finishRun, gradeCard, hudState, reviewAhead, undoLast } from '../game/session.js';
import { AGAIN, EASY, GOOD, HARD, preview } from '../game/srs.js';
import { XP, readingXp } from '../game/xp.js';
import { SFX, haptic, unlockAudio } from './feedback.js';
import { confetti, flyLabel, springCurve } from './fx.js';
import { ICON } from './icons.js';
import { actionToast, modalState, toast } from './chrome.js';
import { openAddCard, openMenu, openQuests, openReadingFinish } from './menu.js';
import { openSourcesSheet } from './sources.js';
import { sheetOpen } from './sheets.js';
import { go } from './shell.js';

/** @typedef {import('../game/session.js').QueueItem} QueueItem */

/** @type {QueueItem|null} */
let _top = null;
let _flipped = false;  // which side is showing
let _revealed = false; // the answer has been seen: grading is open, even with the question turned back up
let _queueLen = 0;
let _keysBound = false;
/** @type {string|null} */
let _inspect = null;

/** Debug: bring any card to the top of the deck by id (see window.CD in main.js). */
export function showCard(id) { _inspect = id; _flipped = false; _revealed = false; _top = null; syncStack({ entering: 'dealing' }); }

const $ = id => document.getElementById(id);
const topicOf = id => T.find(t => t.id === id);
const tc = id => (topicOf(id) ? `var(--t${id})` : 'var(--brass)');

// ── MARKUP ──
export function homeHtml() {
  const h = hudState();
  const R = 15, C = 2 * Math.PI * R;
  return `
    <div class="home" id="home">
      <header class="hud" id="hud">
        <button class="hud-level" id="hud-level" data-go="progress" aria-label="Level ${h.level.level}, ${escapeHtml(h.level.title)}. Open progress">
          <span id="hud-level-n">${h.level.level}</span>
        </button>
        <button class="hud-mid" data-go="progress" aria-label="${h.level.into} of ${h.level.span} XP to the next level">
          <span class="hud-line"><span class="hud-title" id="hud-title">${escapeHtml(h.level.title)}</span><span class="hud-xp" id="hud-xp">${h.level.into} / ${h.level.span} XP</span></span>
          <span class="xpbar" id="xpbar"><i id="xpbar-fill" style="transform:scaleX(${h.level.pct.toFixed(4)})"></i></span>
        </button>
        <button class="hud-streak ${h.streak.count ? (h.streak.doneToday ? 'lit' : 'pending') : ''}" id="hud-streak" data-go="progress" aria-label="${plural(h.streak.count, 'day')} streak">
          ${ICON.flame}<b id="hud-streak-n">${h.streak.count}</b>
        </button>
        <button class="hud-goal ${h.goal.met ? 'met' : ''}" id="hud-goal" data-go="progress" aria-label="Today ${h.goal.xp} of ${h.goal.target} XP">
          <svg viewBox="0 0 36 36" width="36" height="36" aria-hidden="true">
            <circle class="ring-bg" cx="18" cy="18" r="${R}"/>
            <circle class="ring-fg" id="goal-ring" cx="18" cy="18" r="${R}" stroke-dasharray="${C.toFixed(2)}" stroke-dashoffset="${(C * (1 - h.goal.pct)).toFixed(2)}" transform="rotate(-90 18 18)"/>
          </svg>
          <b id="hud-goal-n">${h.goal.met ? ICON.check : h.goal.xp}</b>
        </button>
      </header>
      <div class="combo" id="combo" aria-live="polite"></div>
      <main class="stage" id="stage">
        <div class="stack" id="stack"></div>
        <div class="done" id="done" hidden></div>
      </main>
      <div class="actions" id="actions"></div>
      <nav class="dock" id="dock" aria-label="Deck controls">
        <button class="dock-btn" id="dock-menu" aria-label="Menu">${ICON.menu}</button>
        <button class="dock-btn" id="dock-undo" aria-label="Undo the last card" hidden>${ICON.undo}</button>
        <div class="dock-count" id="dock-count"></div>
        <button class="dock-btn dock-quests" id="dock-quests" aria-label="Today's quests" hidden>${ICON.flag}<b id="dock-quests-n"></b></button>
        <button class="dock-btn dock-add" id="dock-add" aria-label="Add your own card">${ICON.plus}</button>
      </nav>
    </div>`;
}

/** @param {import('../game/recall.js').RecallCard} c @param {string} phase */
function recallHtml(c, phase) {
  // Names the source(s) the card tests, for the "Not read yet" button on its front.
  const unread = canMarkUnread(c) ? (c.sources || []).map(id => sourceLabel(id)).join(' and ') : '';
  const kicker = `<div class="card-kicker"><i class="dot"></i><span>${escapeHtml(c.kicker)}</span>${phase === 'new' ? '<em class="tag">New</em>' : phase === 'learning' ? '<em class="tag tag-learn">Again</em>' : ''}</div>`;
  return `
    <div class="card-inner">
      <div class="face face-front">
        ${kicker}
        <div class="card-main${c.frontHtml ? ' card-scroll' : ''}">
          <div class="card-q ${fitClass(c.front)}${c.frontHtml ? ' rich' : ''}">${c.frontHtml ? sanitizeHtml(c.frontHtml) : richText(c.front)}</div>
          ${c.hint ? `<div class="card-hint">${escapeHtml(c.hint)}</div>` : ''}
        </div>
        <div class="card-foot${unread ? ' has-unread' : ''}"><span>Tap to turn</span>${unread ? `<button type="button" class="card-unread" data-unread="${escapeHtml(c.id)}" aria-label="I have not read ${escapeHtml(unread)} yet">Not read yet</button>` : ''}</div>
      </div>
      <div class="face face-back">
        ${kicker}
        <div class="card-main card-scroll">
          ${c.whole ? '' : `<div class="card-q-small${c.frontHtml ? ' rich' : ''}">${c.frontHtml ? sanitizeHtml(c.frontHtml) : richText(c.front)}</div>`}
          ${c.backLabel ? `<div class="card-back-label">${escapeHtml(c.backLabel)}</div>` : ''}
          <div class="card-a ${fitClass(c.back)}${c.backHtml ? ' rich' : ''}">${c.backHtml ? sanitizeHtml(c.backHtml) : richText(c.back)}</div>
          ${c.note ? `<div class="card-note">${richText(c.note)}</div>` : ''}
        </div>
        <div class="card-foot back-foot"><button type="button" class="card-archive" data-archive="${escapeHtml(c.id)}" aria-label="Archive this card: stop it coming back">Archive</button><span>Tap to turn back</span></div>
      </div>
    </div>
    <div class="stamp stamp-right">${c.self ? 'Three ideas' : 'Good'}</div>
    <div class="stamp stamp-left">Again</div>
    <div class="stamp stamp-up">${c.self ? 'Could teach it' : 'Easy'}</div>
    <div class="stamp stamp-down">Hard</div>
    <div class="stamp stamp-archive">Archived</div>
    <div class="stamp stamp-unread">Not read</div>`;
}

function questReward(q) {
  return q.kind === 'read' ? readingXp(q.slice) : (P.game.paid && P.game.paid[q.key] ? 0 : XP.deliverable);
}

function questHtml(q) {
  const t = topicOf(q.topic);
  const kind = q.kind === 'read' ? 'Reading' : 'Practice';
  const body = q.kind === 'read' ? `
      <div class="quest-ask">Read ${plural(q.slice, 'page')} today</div>
      <div class="quest-pages">p.${q.current} to p.${q.stopAt} <span>of ${q.total}</span></div>
      <div class="quest-bar"><i style="width:${Math.round(100 * q.current / Math.max(1, q.total))}%"></i><u style="left:${Math.round(100 * q.current / Math.max(1, q.total))}%;width:${Math.max(1.5, 100 * q.slice / Math.max(1, q.total)).toFixed(1)}%"></u></div>
      <div class="quest-lines">${q.lines.map(escapeHtml).join(' · ')}</div>` : `
      <div class="quest-ask">${escapeHtml(q.focus || '')}</div>
      <div class="quest-lines">${[q.res, q.pages].filter(x => x && x !== '—' && !/^none\b/i.test(x)).map(escapeHtml).concat(q.deferCount ? [`deferred ${q.deferCount}× this week`] : []).join(' · ')}</div>`;
  const reward = questReward(q);
  return `
    <div class="face quest-face">
      <div class="card-kicker"><i class="dot"></i><span>Challenge · ${kind} · ${escapeHtml(t ? (t.short || t.title) : '')}</span></div>
      <div class="card-main">
        <div class="quest-title ${fitClass(q.title)}">${escapeHtml(q.title)}</div>
        ${body}
      </div>
      <div class="quest-reward">+${XP.accept} XP to accept${reward ? ` · +${reward} XP when it's done` : ''}</div>
    </div>
    <div class="stamp stamp-right">Accepted</div>
    <div class="stamp stamp-left">Tomorrow</div>
    <div class="stamp stamp-up">Done</div>`;
}

/** @param {QueueItem} item */
function cardEl(item) {
  const el = document.createElement('article');
  const topic = item.type === 'quest' ? item.quest.topic : (item.card ? item.card.topic : 0);
  el.className = 'card ' + (item.type === 'quest' ? 'card-quest' : 'card-recall');
  el.dataset.id = item.id;
  el.style.setProperty('--tc', item.card && item.card.color && !topic ? item.card.color : tc(topic));
  el.innerHTML = item.type === 'quest' ? questHtml(item.quest) : recallHtml(/** @type {any} */ (item.card), item.phase);
  hydrateImages(el);
  return el;
}

/** Imported cards name their images; the files are on the device. Fill them in as they load. */
export function hydrateImages(root) {
  if (!root || !root.querySelectorAll) return;
  root.querySelectorAll('img[data-ak-src]').forEach(img => {
    const el = /** @type {HTMLImageElement} */ (img);
    mediaUrl(el.dataset.akSrc || '').then(url => {
      if (url) { el.src = url; el.addEventListener('load', () => { const card = el.closest('.card'); if (card) markScroll(card); }, { once: true }); }
      else el.remove();
    });
  });
}

// ── STACK ──
function topEl() {
  const stack = $('stack');
  return stack ? /** @type {HTMLElement|null} */ (stack.querySelector('.card[data-pos="0"]:not(.leaving)')) : null;
}

/**
 * Make the DOM stack match the queue: keep nodes for cards still in the top
 * three (they slide up), create the newcomers, drop the rest.
 * @param {{ pin?: string|null, entering?: string }} [o]
 */
export function syncStack(o) {
  const stack = $('stack');
  if (!stack) return;
  const queue = buildQueue(Date.now(), (o && o.pin) || null);
  if (_inspect) {
    // Debug (window.CD.show): put one named card on top, whatever is due.
    const card = cardById(_inspect);
    const at = queue.findIndex(q => q.id === _inspect);
    if (at >= 0) queue.unshift(queue.splice(at, 1)[0]);
    else if (card) queue.unshift({ id: card.id, type: 'recall', card, phase: P.srs[card.id] ? 'review' : 'new' });
    _inspect = null;
  }
  _queueLen = queue.length;
  const want = queue.slice(0, 3);
  const live = /** @type {HTMLElement[]} */ ([...stack.querySelectorAll('.card:not(.leaving)')]);
  const byId = new Map(live.map(el => [el.dataset.id, el]));
  const keep = new Set();
  want.forEach((item, i) => {
    let el = byId.get(item.id);
    if (!el) {
      el = cardEl(item);
      el.classList.add(o && o.entering ? o.entering : 'entering');
      stack.insertBefore(el, stack.firstChild);
      const node = el;
      requestAnimationFrame(() => requestAnimationFrame(() => node.classList.remove('entering', 'returning', 'dealing')));
    }
    el.dataset.pos = String(i);
    keep.add(el);
  });
  live.forEach(el => { if (!keep.has(el)) el.remove(); });
  stack.classList.remove('dragging');
  stack.style.setProperty('--lift', '0');
  const prevId = _top && _top.id;
  _top = want[0] || null;
  if (!_top || _top.id !== prevId) { _flipped = false; _revealed = false; }
  const top = topEl();
  if (top) { top.classList.toggle('flipped', _flipped); markScroll(top); }
  const done = $('done');
  if (done) {
    if (_top) { done.hidden = true; done.innerHTML = ''; }
    else { done.innerHTML = doneHtml(); done.hidden = false; }
  }
  renderActions();
  updateDock();
}

/** Let a long answer scroll inside the card instead of being cut off. */
function markScroll(el) {
  el.querySelectorAll('.card-scroll').forEach(sc => sc.classList.toggle('is-scroll', sc.scrollHeight > sc.clientHeight + 4));
}

// ── SESSION END ──
function doneHtml() {
  const up = comingUp();
  const h = hudState();
  const { quests } = getHomework();
  const d = h.today;
  const pct = d.n ? Math.round(100 * d.ok / d.n) : null;
  const next = [
    up.nextLearn ? `${up.nextLearnIn === '<1m' ? 'A card comes back in under a minute' : `A card comes back in ${up.nextLearnIn}`}` : '',
    up.dueTomorrow ? `${plural(up.dueTomorrow, 'review')} tomorrow` : '',
  ].filter(Boolean).join(' · ');
  const title = d.n || d.q ? (h.goal.met ? 'Deck clear. Goal met.' : 'Deck clear.') : 'Nothing is due right now.';
  return `
    <div class="done-card">
      <div class="done-title">${title}</div>
      ${d.n ? `<div class="done-stats">
        <div><b>${d.n}</b><span>${d.n === 1 ? 'review' : 'reviews'}</span></div>
        <div><b>${pct}%</b><span>recalled</span></div>
        <div><b>${d.xp}</b><span>XP today</span></div>
        <div><b>${RUN.best}</b><span>best combo</span></div>
      </div>` : ''}
      ${!h.goal.met ? `<div class="done-line">${h.goal.target - h.goal.xp} XP to today's goal${h.streak.count ? ` and day ${h.streak.count + 1} of your streak` : ''}.</div>` : `<div class="done-line">${h.streak.count > 1 ? `${h.streak.count} days in a row.` : 'Day one of a new streak.'}</div>`}
      ${up.backlog ? `<div class="done-next">${plural(up.backlog, 'more review')} ${up.backlog === 1 ? 'is' : 'are'} due, held for tomorrow by your daily limit.</div>` : ''}
      ${next ? `<div class="done-next">${next}</div>` : ''}
      ${quests.length ? `<button class="done-quests" data-open="quests">${ICON.flag}<span>${plural(quests.length, 'quest')} accepted today, waiting to be finished</span>${ICON.chevron}</button>` : ''}
    </div>`;
}

// ── ACTION BAR ──
function renderActions() {
  const bar = $('actions');
  if (!bar) return;
  if (!_top) {
    const up = comingUp();
    bar.className = 'actions actions-done';
    // At most two offers: a held-back backlog first, then new cards, then reviewing ahead.
    const offers = [
      up.backlog ? `<button class="btn-wide" data-act="more-rev">Review ${Math.min(25, up.backlog)} more (${up.backlog} waiting)</button>` : '',
      up.unlockedNew ? `<button class="btn-wide" data-act="more-new">Learn 5 more new cards</button>` : '',
      !up.backlog && up.dueTomorrow + up.later ? `<button class="btn-wide" data-act="ahead">Review ahead</button>` : '',
    ].filter(Boolean).slice(0, 2);
    if (!offers.length) offers.push(`<button class="btn-wide" data-act="add">Write a card of your own</button>`);
    bar.innerHTML = offers.map((b, i) => b.replace('class="btn-wide"', `class="btn-wide ${i ? 'btn-quiet' : 'btn-brass'}"`)).join('');
    return;
  }
  if (_top.type === 'quest') {
    bar.className = 'actions actions-quest';
    bar.innerHTML = `
      <button class="act act-left" data-act="left"><b>Defer</b><span>tomorrow</span></button>
      <button class="act act-up" data-act="up"><b>Done</b><span>already</span></button>
      <button class="act act-right" data-act="right"><b>Accept</b><span>+${XP.accept} XP</span></button>`;
    return;
  }
  if (!_revealed) {
    bar.className = 'actions actions-reveal';
    bar.innerHTML = `<button class="btn-wide btn-reveal" data-act="flip">Show answer</button>`;
    return;
  }
  const p = preview(P.srs[_top.id], Date.now(), P.game.retention);
  const self = !!(_top.card && _top.card.self);
  bar.className = 'actions actions-grade';
  bar.innerHTML = `
    <button class="act act-left" data-act="left"><b>${self ? 'Blank' : 'Again'}</b><span>${p[AGAIN].label}</span></button>
    <button class="act act-down" data-act="down"><b>${self ? 'Fragments' : 'Hard'}</b><span>${p[HARD].label}</span></button>
    <button class="act act-right" data-act="right"><b>${self ? 'Three ideas' : 'Good'}</b><span>${p[GOOD].label}</span></button>
    <button class="act act-up" data-act="up"><b>${self ? 'Could teach' : 'Easy'}</b><span>${p[EASY].label}</span></button>`;
}

function updateDock() {
  const count = $('dock-count');
  if (count) count.textContent = _queueLen ? `${_queueLen} left` : '';
  const undo = $('dock-undo');
  if (undo) undo.hidden = !canUndo();
  const quests = getHomework().quests.length;
  const qb = $('dock-quests'), qn = $('dock-quests-n');
  if (qb) qb.hidden = quests === 0;
  if (qn) qn.textContent = String(quests);
}

// ── HUD ──
let _hudLevel = 0;
export function updateHud() {
  const h = hudState();
  const fill = $('xpbar-fill');
  if (fill) fill.style.transform = `scaleX(${h.level.pct.toFixed(4)})`;
  const set = (id, v) => { const el = $(id); if (el && el.textContent !== String(v)) el.textContent = String(v); };
  set('hud-level-n', h.level.level);
  set('hud-title', h.level.title);
  set('hud-xp', `${h.level.into} / ${h.level.span} XP`);
  set('hud-streak-n', h.streak.count);
  const st = $('hud-streak');
  if (st) st.className = 'hud-streak ' + (h.streak.count ? (h.streak.doneToday ? 'lit' : 'pending') : '');
  const ring = /** @type {any} */ ($('goal-ring'));
  if (ring && ring.setAttribute) ring.setAttribute('stroke-dashoffset', (2 * Math.PI * 15 * (1 - h.goal.pct)).toFixed(2));
  const goal = $('hud-goal'), gn = $('hud-goal-n');
  if (goal) goal.classList.toggle('met', h.goal.met);
  if (gn) { if (h.goal.met) gn.innerHTML = ICON.check; else gn.textContent = String(h.goal.xp); }
  _hudLevel = h.level.level;
}

function bump(id) {
  const el = $(id);
  if (!el || !el.animate || reducedMotion()) return;
  el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.22)' }, { transform: 'scale(1)' }], { duration: 320, easing: 'cubic-bezier(.3,1.6,.5,1)' });
}

function showCombo(combo, mult, broke) {
  const el = $('combo');
  if (!el) return;
  if (broke) {
    if (el.textContent) { el.classList.add('broke'); setTimeout(() => { el.textContent = ''; el.className = 'combo'; }, 380); }
    return;
  }
  if (combo < 2) { el.textContent = ''; el.className = 'combo'; return; }
  el.className = 'combo on' + (combo >= 10 ? ' hot' : combo >= 5 ? ' warm' : '');
  el.innerHTML = `<b>${combo}</b> in a row<i>×${mult.toFixed(1)}</i>`;
  if (el.animate && !reducedMotion()) el.animate([{ transform: 'scale(.86)' }, { transform: 'scale(1.1)' }, { transform: 'scale(1)' }], { duration: 300, easing: 'cubic-bezier(.3,1.5,.5,1)' });
}

function levelUp(level, title) {
  SFX.level(); haptic('success');
  confetti({ y: 0.36, count: 90 });
  const el = document.createElement('div');
  el.className = 'levelup';
  el.innerHTML = `<div class="levelup-in"><span>Level</span><b>${level}</b><em>${escapeHtml(title)}</em></div>`;
  document.body.appendChild(el);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  el.addEventListener('click', close);
  setTimeout(close, 2100);
}

/**
 * The payout for any action that earned XP: label flight, HUD, combo,
 * and the big moments (level, goal, badges).
 * @param {any} res a result from session.js @param {Element|null} from
 */
export function celebrate(res, from) {
  if (!res) return;
  const before = _hudLevel;
  const arrive = () => { updateHud(); if (res.xp) bump('xpbar'); };
  if (res.xp) flyLabel(`+${res.xp} XP`, from || $('stage'), $('xpbar'), res.mult > 1 ? 'hot' : '').then(arrive);
  else arrive();
  if (reducedMotion() || !res.xp) updateHud();
  const a = res.award;
  if (a && a.leveledUp) {
    const h = hudState();
    setTimeout(() => levelUp(h.level.level, h.level.title), 420);
  } else if (a && a.goalHit) {
    setTimeout(() => {
      SFX.goal(); haptic('success'); confetti({ x: 0.86, y: 0.08, count: 46, spread: 2.9 });
      bump('hud-goal'); bump('hud-streak');
      toast(a.streak > 1 ? `Goal met. ${a.streak} days in a row.` : 'Goal met. Day one of a streak.' + (a.freezeEarned ? ' Streak freeze earned.' : ''));
    }, 380);
  }
  if (a && a.freezeUsed) setTimeout(() => toast(`${plural(a.freezeUsed, 'streak freeze')} covered the gap. Streak kept.`), 1600);
  if (res.badges && res.badges.length) setTimeout(() => toast(`Badge: ${res.badges.map(b => b.name).join(', ')}`), a && (a.leveledUp || a.goalHit) ? 2400 : 700);
  void before;
}

// ── CARD MOTION ──
function springBack(el, from) {
  el.classList.remove('dragging');
  const stack = $('stack');
  if (stack) { stack.classList.remove('dragging'); stack.style.setProperty('--lift', '0'); }
  el.querySelectorAll('.stamp').forEach(s => { /** @type {HTMLElement} */ (s).style.opacity = ''; });
  const f = from || { x: 0, y: 0, r: 0 };
  el.style.transform = '';
  if (!el.animate || reducedMotion() || (!f.x && !f.y)) return;
  const { values, duration } = springCurve({ stiffness: 340, damping: 24 });
  el.animate(values.map(v => ({ transform: `translate3d(${(f.x * v).toFixed(2)}px, ${(f.y * v).toFixed(2)}px, 0) rotate(${(f.r * v).toFixed(3)}deg)` })), { duration, easing: 'linear' });
}

/** @param {HTMLElement} el @param {'left'|'right'|'up'|'down'} dir @param {{ x: number, y: number, r: number, vx?: number, vy?: number }} from @param {string} [stampKey] which stamp to show, when not the direction's */
function flyOut(el, dir, from, stampKey) {
  el.classList.remove('dragging');
  el.classList.add('leaving');
  el.dataset.pos = 'x';
  const W = window.innerWidth || 400, H = window.innerHeight || 800;
  const stamp = /** @type {HTMLElement|null} */ (el.querySelector('.stamp-' + (stampKey || dir)));
  if (stamp) stamp.style.opacity = '1';
  const to = dir === 'right' ? { x: W * 1.25, y: from.y + (from.vy || 0) * 160 + 30, r: 22 }
    : dir === 'left' ? { x: -W * 1.25, y: from.y + (from.vy || 0) * 160 + 30, r: -22 }
    : dir === 'up' ? { x: from.x + (from.vx || 0) * 160, y: -H * 1.05, r: from.r }
    : { x: from.x + (from.vx || 0) * 160, y: H * 1.05, r: from.r };
  const speed = Math.hypot(from.vx || 0, from.vy || 0);
  const duration = reducedMotion() ? 1 : Math.max(200, Math.min(360, 340 - speed * 90));
  const tf = p => `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0) rotate(${p.r.toFixed(2)}deg)`;
  const finish = () => el.remove();
  if (!el.animate) { finish(); return; }
  // Start from rest when triggered by a button: give the stamp a beat to read.
  const lead = (!from.x && !from.y && !reducedMotion()) ? 90 : 0;
  const a = el.animate([{ transform: tf(from), opacity: 1 }, { transform: tf(to), opacity: 0.85 }], { duration, delay: lead, easing: 'cubic-bezier(.3,.5,.35,1)', fill: 'forwards' });
  a.onfinish = finish; a.oncancel = finish;
  setTimeout(finish, duration + lead + 120); // belt and braces: a throttled tab never fires onfinish
}

/** Turn the top card over: to the answer, or back to the question. Once the answer has been seen, grading stays open either way up. */
function flip() {
  const el = topEl();
  if (!el || !_top || _top.type !== 'recall') return;
  _flipped = !_flipped;
  const first = _flipped && !_revealed;
  if (_flipped) _revealed = true;
  el.classList.toggle('flipped', _flipped);
  markScroll(el);
  SFX.flip(); haptic('light');
  if (first) renderActions();
}

// ── ACTIONS ──
const GRADE_BY_DIR = { left: AGAIN, down: HARD, right: GOOD, up: EASY };

/**
 * What a swipe (or its button, or its key) does to the top card.
 * @param {'left'|'right'|'up'|'down'} dir @param {{ x: number, y: number, r: number, vx?: number, vy?: number }} [from]
 */
function act(dir, from) {
  const el = topEl();
  if (!el || !_top) return;
  const f = from || { x: 0, y: 0, r: 0 };
  if (_top.type === 'recall') {
    if (!_revealed) { springBack(el, f); flip(); return; }
    const grade = /** @type {1|2|3|4} */ (GRADE_BY_DIR[dir]);
    const res = gradeCard(_top.id, grade);
    if (!res.ok) { springBack(el, f); return; }
    if (grade === AGAIN) { SFX.again(); haptic('medium'); }
    else if (grade === HARD) { SFX.hard(res.combo); haptic('light'); }
    else if (grade === EASY) { SFX.easy(res.combo); haptic('light'); }
    else { SFX.good(res.combo); haptic('light'); }
    flyOut(el, dir, f);
    // The same card can be dealt straight back (a learning step with nothing
    // else left): it must arrive face down, not remembered as turned over.
    _flipped = false;
    _revealed = false;
    _top = null;
    showCombo(res.combo, res.mult, grade === AGAIN);
    celebrate(res, el);
    afterAction();
    return;
  }
  const q = _top.quest;
  if (dir === 'down') { springBack(el, f); return; }
  if (dir === 'up' && q.kind === 'read') {
    // Finishing a reading quest needs the page you stopped at.
    springBack(el, f);
    openReadingFinish(q.id);
    return;
  }
  const res = dir === 'right' ? acceptQuest(q.id) : dir === 'left' ? deferQuest(q.id) : completeQuest(q.id);
  if (!res.ok) { springBack(el, f); if (res.msg) toast(res.msg, true); return; }
  if (dir === 'right') { SFX.accept(); haptic('medium'); }
  else if (dir === 'left') { SFX.defer(); haptic('light'); }
  else { SFX.quest(); haptic('success'); confetti({ y: 0.4, count: 40 }); }
  flyOut(el, dir, f);
  celebrate(res, el);
  if (dir === 'right') bumpSoon('dock-quests');
  afterAction();
}

function bumpSoon(id) { setTimeout(() => bump(id), 260); }

function afterAction() {
  syncStack();
  if (!_top) {
    const end = finishRun();
    if (end.badges.length) setTimeout(() => toast(`Badge: ${end.badges.map(b => b.name).join(', ')}`), 900);
    if (RUN.n >= 5) setTimeout(() => confetti({ y: 0.3, count: 50 }), 200);
  }
}

/** Undo the last deck action and bring its card back to the top. */
export function undoDeck() {
  const u = undoLast();
  if (!u.ok) return;
  SFX.undo(); haptic('light');
  if (S.view === 'deck') {
    syncStack({ pin: u.id || null, entering: 'returning' });
    updateHud();
    showCombo(RUN.combo, 1 + 0.1 * Math.max(0, Math.min(10, RUN.combo - 1)), false);
  }
  toast('Undone');
}

/** Refresh the deck after something outside it changed state (a sheet, a quest finished). */
export function refreshDeck() {
  if (S.view !== 'deck' || !$('stack')) return;
  syncStack({ pin: _top ? _top.id : null });
  updateHud();
}

// ── GESTURES ──
function bindStack(stack) {
  /** @type {null | { el: HTMLElement, id: number, x0: number, y0: number, dx: number, dy: number, moved: boolean, w: number, h: number, grab: number, samples: number[][], x: number, y: number, r: number }} */
  let g = null;

  const place = () => {
    if (!g || !_top) return;
    const mode = _top.type === 'quest' ? 'quest' : (_revealed ? 'back' : 'front');
    let x = g.dx, y = g.dy;
    if (mode === 'front') { x *= 0.32; y *= 0.16; }            // resisted until it is turned over
    else if (mode === 'quest' && y > 0) y *= 0.2;               // a challenge has no "down"
    g.x = x; g.y = y; g.r = x * 0.045 * g.grab;
    g.el.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) rotate(${g.r.toFixed(2)}deg)`;
    const px = Math.min(1, Math.abs(x) / Math.max(90, g.w * 0.32));
    const py = Math.min(1, Math.abs(y) / Math.max(90, g.h * 0.2));
    const horiz = Math.abs(x) >= Math.abs(y);
    const show = { right: horiz && x > 0 ? px : 0, left: horiz && x < 0 ? px : 0, up: !horiz && y < 0 ? py : 0, down: !horiz && y > 0 ? py : 0 };
    if (mode !== 'front') for (const d of Object.keys(show)) {
      const s = /** @type {HTMLElement|null} */ (g.el.querySelector('.stamp-' + d));
      if (s) s.style.opacity = String(show[d]);
    }
    stack.style.setProperty('--lift', (mode === 'front' ? 0 : Math.max(px, py)).toFixed(3));
  };

  stack.addEventListener('pointerdown', e => {
    if (g || modalState || sheetOpen()) return;
    const el = /** @type {HTMLElement|null} */ (e.target && /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('.card'));
    if (!el || el.dataset.pos !== '0' || el.classList.contains('leaving')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (/** @type {Element} */ (e.target).closest('button, a, input')) return;
    unlockAudio();
    const r = el.getBoundingClientRect();
    g = { el, id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, dy: 0, moved: false, w: r.width, h: r.height,
      grab: (e.clientY - r.top) / Math.max(1, r.height) > 0.62 ? -1 : 1, samples: [[e.timeStamp, e.clientX, e.clientY]], x: 0, y: 0, r: 0 };
    el.getAnimations && el.getAnimations().forEach(a => a.cancel());
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  });

  stack.addEventListener('pointermove', e => {
    if (!g || e.pointerId !== g.id) return;
    g.dx = e.clientX - g.x0; g.dy = e.clientY - g.y0;
    if (!g.moved) {
      if (Math.hypot(g.dx, g.dy) < 7) return;
      // A long answer scrolls: a mostly vertical drag that starts inside it is left to the browser.
      const sc = /** @type {Element} */ (e.target).closest && /** @type {Element} */ (e.target).closest('.is-scroll');
      if (sc && Math.abs(g.dy) > Math.abs(g.dx)) { try { g.el.releasePointerCapture(g.id); } catch (_) {} g = null; return; }
      g.moved = true;
      g.el.classList.add('dragging');
      stack.classList.add('dragging');
    }
    g.samples.push([e.timeStamp, e.clientX, e.clientY]);
    if (g.samples.length > 6) g.samples.shift();
    place();
  });

  const end = cancelled => e => {
    if (!g || e.pointerId !== g.id) return;
    const s = g; g = null;
    try { s.el.releasePointerCapture(s.id); } catch (_) {}
    if (!s.moved) { if (!cancelled) onTap(s.el); return; }
    // Velocity over the last few samples (px/ms), projected 140 ms ahead: a
    // quick flick commits even when it has not travelled far.
    const a = s.samples[0], b = s.samples[s.samples.length - 1];
    const dt = Math.max(1, b[0] - a[0]);
    const vx = (b[1] - a[1]) / dt, vy = (b[2] - a[2]) / dt;
    const from = { x: s.x, y: s.y, r: s.r, vx, vy };
    const px = s.dx + vx * 140, py = s.dy + vy * 140;
    const horiz = Math.abs(px) >= Math.abs(py);
    /** @type {'left'|'right'|'up'|'down'|null} */
    let dir = null;
    if (horiz && Math.abs(px) > Math.max(90, s.w * 0.32)) dir = px > 0 ? 'right' : 'left';
    else if (!horiz && Math.abs(py) > Math.max(90, s.h * 0.2)) dir = py < 0 ? 'up' : 'down';
    if (cancelled || !dir) springBack(s.el, from);
    else act(dir, from);
  };
  stack.addEventListener('pointerup', end(false));
  stack.addEventListener('pointercancel', end(true));
}

function onTap(el) {
  if (!_top || el.dataset.pos !== '0') return;
  if (_top.type === 'recall') flip();
}

// ── KEYS (desktop) ──
function onDeckKey(e) {
  if (S.view !== 'deck' || modalState || sheetOpen() || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target || {};
  if (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return;
  const k = e.key;
  const dir = k === 'ArrowRight' || k === '3' ? 'right' : k === 'ArrowLeft' || k === '1' ? 'left' : k === 'ArrowUp' || k === '4' ? 'up' : k === 'ArrowDown' || k === '2' ? 'down' : null;
  if (k === ' ' || k === 'Enter') { e.preventDefault(); unlockAudio(); if (_top && _top.type === 'recall' && !_revealed) flip(); else if (_top && _top.type === 'recall') act('right'); return; }
  if ((k === 'f' || k === 'F') && _top && _top.type === 'recall') { e.preventDefault(); unlockAudio(); flip(); return; }
  if (dir) { e.preventDefault(); unlockAudio(); act(dir); return; }
  if ((k === 'z' || k === 'Z') && canUndo()) { e.preventDefault(); undoDeck(); }
}

// ── MOUNT ──
/** Wire the freshly rendered home screen. Called by render() after innerHTML. */
export function mountDeck() {
  const stack = $('stack');
  if (!stack) return;
  const pin = _top ? _top.id : null;
  const keepFlip = _flipped, keepRevealed = _revealed;
  _hudLevel = hudState().level.level;
  bindStack(stack);
  syncStack({ pin, entering: 'dealing' });
  if (keepRevealed && _top && _top.id === pin) {
    _flipped = keepFlip;
    _revealed = true;
    const el = topEl();
    if (el && keepFlip) { el.classList.add('flipped', 'no-anim'); requestAnimationFrame(() => el.classList.remove('no-anim')); markScroll(el); }
    renderActions();
  }
  showCombo(RUN.combo, 1 + 0.1 * Math.max(0, Math.min(10, RUN.combo - 1)), false);

  const actions = $('actions');
  if (actions) actions.addEventListener('click', e => {
    const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-act]'));
    if (!b) return;
    unlockAudio();
    const a = b.dataset.act;
    if (a === 'flip') flip();
    else if (a === 'left' || a === 'right' || a === 'up' || a === 'down') act(a);
    else if (a === 'more-new') { const n = addBonusNew(5); SFX.open(); syncStack({ entering: 'dealing' }); if (!n) toast('No more new cards are unlocked yet'); }
    else if (a === 'more-rev') { addBonusReviews(25); SFX.open(); syncStack({ entering: 'dealing' }); }
    else if (a === 'ahead') { const n = reviewAhead(10); SFX.open(); syncStack({ entering: 'dealing' }); if (!n) toast('Nothing to review ahead'); }
    else if (a === 'add') openAddCard();
  });
  const on = (id, fn) => { const el = $(id); if (el) el.addEventListener('click', () => { unlockAudio(); fn(); }); };
  on('dock-menu', () => { SFX.open(); openMenu(); });
  on('dock-add', () => { SFX.open(); openAddCard(_top && _top.card ? _top.card.topic : (_top && _top.quest ? _top.quest.topic : 0)); });
  on('dock-undo', undoDeck);
  on('dock-quests', () => { SFX.open(); openQuests(); });
  const home = $('home');
  // "Archive" on the back of a card: it stops coming up; undo brings it back.
  stack.addEventListener('click', e => {
    const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-archive]'));
    if (!b || !_top || b.dataset.archive !== _top.id) return;
    e.stopPropagation();
    unlockAudio();
    const r = archiveCard(_top.id);
    if (!r.ok) return;
    const el = topEl();
    SFX.defer(); haptic('light');
    if (el) flyOut(el, 'down', { x: 0, y: 0, r: 0 }, 'archive');
    _flipped = false; _revealed = false; _top = null;
    afterAction();
    toast('Archived. It won\u2019t come back; find it in the card library under Archived.');
  });
  // "Not read yet": switch off what the card tests; it and every card from that source leave the deck.
  stack.addEventListener('click', e => {
    const b = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-unread]'));
    if (!b || !_top || b.dataset.unread !== _top.id) return;
    e.stopPropagation();
    unlockAudio();
    const id = _top.id;
    const r = markUnread(id);
    if (r.ok) {
      const el = topEl();
      SFX.defer(); haptic('light');
      if (el) flyOut(el, 'down', { x: 0, y: 0, r: 0 }, 'unread');
      _flipped = false; _revealed = false; _top = null;
      afterAction();
      const n = r.hidden > 1 ? ` ${r.hidden - 1} more ${r.hidden - 1 === 1 ? 'card' : 'cards'} from it set aside.` : '';
      if (r.shelvable) actionToast(`${r.label} is off.${n} It is still on your reading plan.`, 'Shelve it', () => { if (shelveBooks([/** @type {string} */ (r.shelvable)])) toast('Moved to the Shelf'); refreshDeck(); });
      else toast(`${r.label} is off.${n} Undo brings it back.`);
    } else if (r.choose && r.choose.length) {
      openSourcesSheet(r.choose, () => refreshDeck());
    }
  });
  if (home) home.addEventListener('click', e => {
    const t = /** @type {HTMLElement|null} */ (/** @type {Element} */ (e.target).closest('[data-go], [data-open]'));
    if (!t) return;
    if (t.dataset.go) go(t.dataset.go);
    else if (t.dataset.open === 'quests') openQuests();
  });
  if (!_keysBound) { _keysBound = true; document.addEventListener('keydown', onDeckKey); }
  void todayIso; void BOOK_PROGRESS;
}
