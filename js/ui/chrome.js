// @ts-check
import { render } from './shell.js';


// ── MODAL ──
export let modalState = null;

export function openModal(type, context) {
  // justOpened: render() focuses the modal's first useful field once, then
  // clears the flag so later renders don't steal focus.
  modalState = { type, context, justOpened: true };
  render();
}

export function closeModal() {
  modalState = null;
  render();
}

// v29: keyboard for every modal. Attached once to document (see bind()).
// Esc closes. Enter in a number or text input clicks the modal's primary
// button; never from a textarea, and never when the field already handled
// Enter itself (the Rebalance capacity box commits its preview).
export function onModalKeydown(e) {
  if (!modalState || !e) return;
  if (e.key === 'Escape') { if (e.preventDefault) e.preventDefault(); closeModal(); return; }
  if (e.key !== 'Enter' || e.defaultPrevented || e.isComposing) return;
  const t = e.target;
  if (!t || t.tagName !== 'INPUT' || (t.type !== 'number' && t.type !== 'text')) return;
  if (!t.closest || !t.closest('.modal')) return;
  const btn = /** @type {HTMLButtonElement|null} */ (document.querySelector('.modal .modal-foot .btn-primary'));
  if (btn && !btn.disabled) { e.preventDefault(); btn.click(); }
}

// ── TOAST ──
export function toast(msg, isError) {
  const el = document.createElement('div');
  el.className = 'toast';
  if (isError) el.style.background = 'var(--accent-bad)';
  el.textContent = msg;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2000);
}

// v30: a toast with one action (Undo), shown for 6 seconds. One at a time:
// a newer action replaces the older toast, since undo is one deep.
export let _actionToastEl = null;
export function actionToast(msg, label, fn) {
  if (_actionToastEl) _actionToastEl.remove();
  const el = document.createElement('div');
  el.className = 'toast toast-action';
  const text = document.createElement('span');
  text.textContent = msg;
  const btn = document.createElement('button');
  btn.className = 'toast-btn';
  btn.textContent = label;
  btn.addEventListener('click', () => { el.remove(); fn(); });
  el.appendChild(text);
  el.appendChild(btn);
  document.body.appendChild(el);
  _actionToastEl = el;
  setTimeout(() => el.remove(), 6000);
}
