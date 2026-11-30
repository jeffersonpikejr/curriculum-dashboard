// @ts-check
// ── ENTRY ──
// index.html loads this one module; the browser pulls the rest through the
// import map (each file at its content-hash URL, see tools/stamp.mjs).
import { APP_VERSION } from './version.js';
import { todayIso } from './core/dates.js';
import { isWeekStale } from './core/engine.js';
import { flushAutoSync } from './core/io.js';
import { loadImportedDecks } from './core/decks.js';
import { P, rollDailyBackup } from './core/state.js';
import { allCards, buildQueue } from './game/session.js';
import { refreshDeck, showCard } from './ui/deck.js';
import { S } from './core/ui-state.js';
import { modalState, toast } from './ui/chrome.js';
import { maybeWelcome } from './ui/menu.js';
import { maybeSourcesNotice } from './ui/sources.js';
import { sheetOpen } from './ui/sheets.js';
import { _renderedDay, applyMobileBodyClasses, go, render } from './ui/shell.js';
import { LOAD_INFO } from './core/state.js';

// Re-evaluate layout classes on viewport changes (rotation, window resize).
try {
  let resizeRaf = 0;
  window.addEventListener('resize', () => {
    if (resizeRaf) cancelAnimationFrame(resizeRaf);
    resizeRaf = requestAnimationFrame(applyMobileBodyClasses);
  }, { passive: true });
} catch (_) {}

// When a long-lived tab regains focus, re-render so the stale-week banner
// surfaces the moment the calendar has drifted past the frozen anchor.
try {
  let _wasStale = isWeekStale();
  const checkStale = () => {
    const nowStale = isWeekStale();
    if (nowStale !== _wasStale) { _wasStale = nowStale; render(); }
  };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkStale(); });
  window.addEventListener('focus', checkStale);
} catch (_) {}

// The deck is built for one local day. When the tab comes back on a new day,
// re-render so yesterday's cards don't linger. Not while a modal or a sheet
// is open: a render would wipe what is typed in it.
export function refreshOnNewDay() {
  if (document.hidden || modalState || sheetOpen() || _renderedDay === todayIso()) return;
  render();
}
try {
  document.addEventListener('visibilitychange', refreshOnNewDay);
  window.addEventListener('focus', refreshOnNewDay);
} catch (_) {}

// Leaving the app: send any sync push still waiting on its debounce.
try {
  document.addEventListener('visibilitychange', () => { if (document.hidden) flushAutoSync(); });
  window.addEventListener('pagehide', flushAutoSync);
} catch (_) {}

// Offline and instant repeat loads. The worker is network-first for the
// page and cache-first for hash-stamped assets, so it can never pin an old
// version (see sw.js). After each load the page tells it which assets are
// current, and it drops the rest.
function registerWorker() {
  try {
    if (!('serviceWorker' in navigator) || !/^https?:$/.test(location.protocol)) return;
    navigator.serviceWorker.register('./sw.js').then(() => navigator.serviceWorker.ready).then(reg => {
      const urls = [...document.querySelectorAll('link[rel="modulepreload"], link[rel="stylesheet"], script[src]')]
        .map(el => /** @type {any} */ (el).href || /** @type {any} */ (el).src).filter(Boolean);
      const map = document.querySelector('script[type="importmap"]');
      if (map) try { Object.values(JSON.parse(map.textContent || '{}').imports || {}).forEach(u => urls.push(new URL(String(u), location.href).href)); } catch (_) {}
      if (reg.active) reg.active.postMessage({ type: 'keep', urls });
    }).catch(() => {});
  } catch (_) {}
}

export function boot() {
  rollDailyBackup(todayIso());
  S.view = 'deck';
  render();
  if (LOAD_INFO.corrupt) toast('Saved data could not be read. A copy was kept: see Backup and data.', true);
  if (!maybeWelcome()) maybeSourcesNotice(go);
  // Decks imported from Anki are read from the device after first paint, then dealt in.
  loadImportedDecks().then(n => { if (n) { if (S.view === 'deck') refreshDeck(); else render(); } }).catch(() => {});
  registerWorker();
  // Debug handle (house convention): CD.state() is the live save, CD.cards()
  // every card, CD.queue() what the deck holds, CD.show(id) puts a card on top.
  try { /** @type {any} */ (window).CD = { version: APP_VERSION, render, state: () => P, queue: () => buildQueue(), cards: () => allCards(), show: showCard }; } catch (_) {}
}

boot();
