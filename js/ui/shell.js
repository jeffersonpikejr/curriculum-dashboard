// @ts-check
// ── SHELL ──
// One render() for the whole app. The landing screen is the deck; every
// other screen is a "page" reached from the menu, with the same two-button
// dock at the bottom so the way back is always under the thumb.
//
// render() rebuilds #app from state (the house pattern since v1): cheap,
// and every surface re-derives from P through the accessors. The deck keeps
// its top card across a rebuild; during play it never calls render() at all,
// it moves its own cards (js/ui/deck.js).
import { APP_VERSION } from '../version.js';
import { BOOK_PROGRESS, CURRENT_WEEK_KEY, T } from '../data.js';
import { formatViewingHeader, getViewingIso, isViewingToday, todayIso } from '../core/dates.js';
import { idxToWeekKey, isBookComplete, isWeekStale, liveWeekIdx } from '../core/engine.js';
import { S, isPage, saveUiState } from '../core/ui-state.js';
import { escapeHtml } from '../core/util.js';
import { buildQueue } from '../game/session.js';
import { bind } from '../views/bind.js';
import { weekLabel } from '../views/books.js';
import { renderLog } from '../views/log.js';
import { renderModal } from '../views/modals.js';
import { renderThisWeek } from '../views/plan-view.js';
import { renderTimeline } from '../views/timeline.js';
import { renderTopicPanel } from '../views/topic.js';
import { modalState } from './chrome.js';
import { homeHtml, mountDeck } from './deck.js';
import { ICON } from './icons.js';
import { openMenu } from './menu.js';
import { bindPages, cardsHtml, progressHtml, readingHtml, settingsHtml } from './pages.js';
import { closeSheet } from './sheets.js';
import { sourcesPageHtml } from './sources.js';
import { SFX, unlockAudio } from './feedback.js';

export function isViewportNarrow() {
  try { return window.innerWidth <= 600; } catch (_) { return false; }
}
export function applyMobileBodyClasses() {
  document.body.classList.toggle('mobile-active', isViewportNarrow());
  document.body.classList.toggle('on-deck', S.view === 'deck');
}

/** Local day of the last render: a tab reopened on a new day re-renders (see main.js). */
export let _renderedDay = null;

const PAGE_TITLES = { 'this-week': 'This week', reading: 'Reading list', sources: 'What you\u2019ve read', timeline: 'Timeline', log: 'Session log', cards: 'Card library', progress: 'Progress', settings: 'Settings' };

/** @param {string} tab */
export function pageTitle(tab) {
  if (PAGE_TITLES[tab]) return PAGE_TITLES[tab];
  const topic = T.find(t => 't' + t.id === tab);
  return topic ? topic.title : 'Curriculum';
}

/**
 * Navigate: 'deck' for the landing screen, or a page id.
 * @param {string} tab
 */
export function go(tab) {
  closeSheet();
  if (tab === 'deck' || !isPage(tab)) S.view = 'deck';
  else { S.view = 'page'; S.tab = tab; }
  saveUiState();
  render();
  try { window.scrollTo(0, 0); } catch (_) {}
}

function staleBannerHtml() {
  return isWeekStale() ? `
    <div class="stale-week-banner">
      <span>This tab has been open since <strong>${escapeHtml(weekLabel(CURRENT_WEEK_KEY))}</strong>. The calendar has moved to <strong>${escapeHtml(weekLabel(idxToWeekKey(liveWeekIdx())))}</strong>, so pacing and due dates are stale.</span>
      <button class="btn btn-small" id="stale-reload">Reload</button>
    </div>` : '';
}

// The viewing date shifts "today" for This Week and backdates Log Session.
function dateNavHtml() {
  return `
    <div class="date-nav" role="group" aria-label="Viewing date">
      <button class="dn-btn" id="dn-prev" title="Previous day" aria-label="Previous day">‹</button>
      <button class="dn-label ${isViewingToday() ? 'is-today' : (getViewingIso() > todayIso() ? 'is-future' : 'is-past')}" id="dn-label" title="${isViewingToday() ? 'Viewing today' : 'Return to today'}">
        <span class="dn-date">${formatViewingHeader()}</span>
        ${!isViewingToday() ? `<span class="dn-back">Today</span>` : ''}
      </button>
      <button class="dn-btn" id="dn-next" title="Next day" aria-label="Next day">›</button>
      <button class="dn-btn dn-picker" id="dn-picker" title="Pick a date" aria-label="Open calendar">⋯</button>
      <input type="date" id="dn-date-input" value="${getViewingIso()}" aria-hidden="true" tabindex="-1">
    </div>`;
}

function topicStripHtml() {
  return `<div class="topic-strip chips-scroll" role="group" aria-label="Topics">${T.map(t => `<button class="tab topic-chip ${S.tab === 't' + t.id ? 'active' : ''}" data-tab="t${t.id}" title="${escapeHtml(t.title)}" style="--tc:var(--t${t.id})"><span class="dot" style="background:${t.color}"></span>${escapeHtml(t.short || '#' + t.id)}</button>`).join('')}</div>`;
}

export function pageContentHtml() {
  const tab = S.tab;
  if (tab === 'this-week') return renderThisWeek();
  if (tab === 'timeline') return renderTimeline();
  if (tab === 'log') return renderLog();
  if (tab === 'reading') return readingHtml();
  if (tab === 'cards') return cardsHtml();
  if (tab === 'progress') return progressHtml();
  if (tab === 'settings') return settingsHtml();
  if (tab === 'sources') return sourcesPageHtml();
  const topic = T.find(t => 't' + t.id === tab);
  return topic ? topicStripHtml() + renderTopicPanel(topic) : '';
}

export function pageHtml() {
  const left = buildQueue().length;
  const dated = S.tab === 'this-week' || S.tab === 'log';
  return `
    <div class="page page-${escapeHtml(S.tab)}" id="page">
      <header class="page-head">
        <h1>${escapeHtml(pageTitle(S.tab))}</h1>
        ${dated ? dateNavHtml() : ''}
      </header>
      <div id="content" class="page-body">${pageContentHtml()}</div>
      <div class="app-version-footer" title="Bumped in each ship commit.">${escapeHtml(APP_VERSION)}</div>
    </div>
    <nav class="dock dock-page" aria-label="Navigation">
      <button class="dock-btn" id="dock-menu" aria-label="Menu">${ICON.menu}</button>
      <button class="dock-pill" id="dock-deck" data-go="deck">${ICON.deck}<span>Back to the deck</span>${left ? `<b>${left}</b>` : ''}</button>
      <button class="dock-btn" data-modal="log-session" aria-label="Log a session">${ICON.pen}</button>
    </nav>`;
}

export function render() {
  try {
    _renderedDay = todayIso();
    applyMobileBodyClasses();
    const a = document.getElementById('app');
    if (S.view === 'deck') {
      a.innerHTML = staleBannerHtml() + homeHtml() + (modalState ? renderModal() : '');
      mountDeck();
    } else {
      a.innerHTML = staleBannerHtml() + pageHtml() + (modalState ? renderModal() : '');
      bindPages();
      const menu = document.getElementById('dock-menu');
      if (menu) menu.addEventListener('click', () => { unlockAudio(); SFX.open(); openMenu(); });
      document.querySelectorAll('.dock-page [data-go], .page [data-go]').forEach(el => {
        el.addEventListener('click', () => go(/** @type {HTMLElement} */ (el).dataset.go || 'deck'));
      });
    }
    bind();

    // On the render that opens a modal, focus its first useful field.
    if (modalState && modalState.justOpened) {
      modalState.justOpened = false;
      const pre = modalState.context && modalState.context.book;
      const id = modalState.type === 'log-session'
        ? (BOOK_PROGRESS[pre] && !isBookComplete(pre) ? 'session-nowon' : 'session-book')
        : modalState.type === 'edit-book' ? 'edit-page' : null;
      const f = /** @type {any} */ (id && document.getElementById(id));
      if (f && f.focus) { f.focus(); if (id === 'edit-page' && f.select) f.select(); }
    }
  } catch (e) {
    console.error('Render error:', e);
    const a = document.getElementById('app');
    if (a) a.innerHTML = `<div style="padding:20px;color:#ef4444;font-family:monospace;">Render error: ${escapeHtml(e && e.message)}</div>`;
  }
}
