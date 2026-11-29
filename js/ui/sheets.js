// @ts-check
// ── BOTTOM SHEETS ──
// The iOS pattern for anything that is not the deck: a panel that rises from
// the bottom edge, where the thumb already is. It can be flung down by its
// grabber or header, dismissed by tapping the dimmed backdrop or pressing
// Escape, and it lifts itself above the on-screen keyboard. One sheet at a
// time: opening a second closes the first.
import { reducedMotion } from '../core/util.js';

/** @type {{ el: HTMLElement, close: (silent?: boolean) => void } | null} */
let _sheet = null;
let _vvBound = false;

export function sheetOpen() { return !!_sheet; }
export function closeSheet() { if (_sheet) _sheet.close(); }

function trackKeyboard() {
  if (_vvBound || typeof window === 'undefined' || !window.visualViewport) return;
  _vvBound = true;
  const vv = window.visualViewport;
  const update = () => {
    const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty('--kb', kb + 'px');
  };
  vv.addEventListener('resize', update);
  vv.addEventListener('scroll', update);
}

/**
 * @param {{ title?: string, html: string, cls?: string, onMount?: (el: HTMLElement, close: () => void) => void, onClose?: () => void }} o
 * @returns {{ el: HTMLElement, close: () => void }}
 */
export function openSheet(o) {
  if (_sheet) _sheet.close(true);
  trackKeyboard();
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `
    <div class="sheet-backdrop" data-sheet-close></div>
    <section class="sheet ${o.cls || ''}" role="dialog" aria-modal="true"${o.title ? ` aria-label="${o.title.replace(/"/g, '&quot;')}"` : ''}>
      <div class="sheet-grab" data-sheet-drag><span></span></div>
      ${o.title ? `<header class="sheet-head" data-sheet-drag><h2>${o.title}</h2><button class="icon-btn sheet-x" data-sheet-close aria-label="Close">✕</button></header>` : ''}
      <div class="sheet-body">${o.html}</div>
    </section>`;
  document.body.appendChild(wrap);
  document.body.classList.add('sheet-open');
  const sheet = /** @type {HTMLElement} */ (wrap.querySelector('.sheet'));
  let closed = false;
  const still = reducedMotion();

  const close = silent => {
    if (closed) return;
    closed = true;
    if (_sheet && _sheet.el === wrap) { _sheet = null; document.body.classList.remove('sheet-open'); }
    document.removeEventListener('keydown', onKey);
    const finish = () => { wrap.remove(); };
    if (still || silent || !sheet || !sheet.animate) finish();
    else {
      wrap.classList.add('closing');
      const a = sheet.animate([{ transform: getComputedStyle(sheet).transform === 'none' ? 'translateY(0)' : getComputedStyle(sheet).transform }, { transform: 'translateY(105%)' }], { duration: 220, easing: 'cubic-bezier(.4,0,.8,.4)', fill: 'forwards' });
      a.onfinish = finish; a.oncancel = finish;
    }
    if (o.onClose) try { o.onClose(); } catch (e) { console.error('sheet close error:', e); }
  };
  const onKey = e => { if (e.key === 'Escape') { e.preventDefault(); close(); } };
  document.addEventListener('keydown', onKey);
  wrap.querySelectorAll('[data-sheet-close]').forEach(b => b.addEventListener('click', () => close()));

  // Drag down to dismiss, from the grabber or the header.
  if (sheet) {
    let pid = null, y0 = 0, dy = 0, t0 = 0;
    const start = e => {
      if (pid !== null || (e.target && e.target.closest && e.target.closest('button'))) return;
      pid = e.pointerId; y0 = e.clientY; dy = 0; t0 = e.timeStamp;
      try { e.currentTarget.setPointerCapture(pid); } catch (_) {}
      sheet.style.transition = 'none';
    };
    const move = e => {
      if (e.pointerId !== pid) return;
      dy = Math.max(0, e.clientY - y0);
      sheet.style.transform = `translateY(${dy}px)`;
    };
    const end = e => {
      if (e.pointerId !== pid) return;
      pid = null;
      const fast = dy > 24 && dy / Math.max(1, e.timeStamp - t0) > 0.5;
      sheet.style.transition = '';
      if (dy > sheet.offsetHeight * 0.3 || fast) close();
      else sheet.style.transform = '';
    };
    wrap.querySelectorAll('[data-sheet-drag]').forEach(h => {
      h.addEventListener('pointerdown', start);
      h.addEventListener('pointermove', move);
      h.addEventListener('pointerup', end);
      h.addEventListener('pointercancel', end);
    });
  }

  _sheet = { el: wrap, close };
  if (o.onMount && sheet) try { o.onMount(sheet, () => close()); } catch (e) { console.error('sheet mount error:', e); }
  return { el: sheet || wrap, close: () => close() };
}
