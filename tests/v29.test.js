// v29 daily-use fixes. The modal handlers live inline in bind(), so these
// tests drive them through a small persistent DOM stub: ids resolve to the
// same element across calls, listeners are recorded, and fire() runs them.
// All state here is synthetic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader, noon } = require('./fixtures');

function dom(h) {
  const els = {};
  const make = () => ({
    innerHTML: '', value: '', textContent: '', className: '', style: {}, dataset: {}, checked: false,
    disabled: false, focused: 0, listeners: {},
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); },
    focus() { this.focused++; }, select() {}, click() {}, remove() {}, scrollIntoView() {},
    querySelectorAll() { return []; }, querySelector() { return null; },
    classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } },
  });
  h.ctx.document.getElementById = id => (els[id] = els[id] || make());
  h.run('var __toasts = []; toast = function (m) { __toasts.push(m); };');
  return {
    el: id => h.ctx.document.getElementById(id),
    // Run the listeners from the latest bind() only, as a real re-render would.
    fire(id, type) {
      const l = (els[id] && els[id].listeners[type]) || [];
      if (l.length) l[l.length - 1]({ target: els[id], preventDefault() {}, stopPropagation() {} });
    },
    reset() { Object.keys(els).forEach(k => delete els[k]); },
    toasts: () => h.json('__toasts'),
  };
}

// ── Fix 1: log by the page I stopped on ──

test('Log Session: saving through Now on page logs the delta and leaves the book on that page', () => {
  const h = load({ state: lapsedReader() }); // make-it-stick is on p.50
  const d = dom(h);
  h.run("openModal('log-session', { book: 'make-it-stick' })");
  d.el('session-book').value = 'make-it-stick';
  d.el('session-date').value = '2026-09-23';
  d.el('session-nowon').value = '80';
  d.fire('save-session', 'click');
  const last = h.json('P.sessions[P.sessions.length - 1]');
  assert.equal(last.bookKey, 'make-it-stick');
  assert.equal(last.pagesRead, 30);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 80);
  assert.equal(h.run('modalState'), null, 'the modal closes on save');
});

test('Log Session: Now on page at or below the current page toasts and logs nothing; above the total clamps', () => {
  const h = load({ state: lapsedReader() });
  const d = dom(h);
  const n = h.run('P.sessions.length');
  h.run("openModal('log-session', { book: 'make-it-stick' })");
  d.el('session-book').value = 'make-it-stick';
  d.el('session-nowon').value = '50';
  d.fire('save-session', 'click');
  assert.equal(h.run('P.sessions.length'), n);
  assert.deepEqual(d.toasts(), ["You're already on p.50"]);
  const total = h.run("BOOK_PROGRESS['make-it-stick'].totalPages");
  d.el('session-nowon').value = String(total + 500);
  d.fire('save-session', 'click');
  assert.equal(h.run('P.sessions[P.sessions.length - 1].pagesRead'), total - 50);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), total);
});

test('Log Session: the two page fields fill each other and follow the book, without a render', () => {
  const h = load({ state: lapsedReader() });
  const d = dom(h);
  h.run("openModal('log-session', { book: 'make-it-stick' })");
  h.run('var __renders = 0; var __render = render; render = function () { __renders++; return __render(); };');
  d.el('session-book').value = 'make-it-stick';
  d.el('session-nowon').value = '72';
  d.fire('session-nowon', 'input');
  assert.equal(String(d.el('session-pages').value), '22');
  d.el('session-pages').value = '10';
  d.fire('session-pages', 'input');
  assert.equal(String(d.el('session-nowon').value), '60');
  d.el('session-book').value = 'friedman'; // on p.10
  d.fire('session-book', 'change');
  assert.equal(String(d.el('session-nowon').value), '20');
  assert.match(d.el('session-nowon-hint').textContent, /^currently p\.10 of \d+$/);
  d.el('session-book').value = '';
  d.fire('session-book', 'change');
  assert.equal(d.el('session-nowon-group').style.display, 'none', 'General / Notes only hides Now on page');
  assert.equal(d.el('session-nowon').value, '');
  assert.equal(h.run('__renders'), 0);
});

test('Log Session markup: Now on page is hidden without a book, and number fields ask for the number pad', () => {
  const h = load({ state: lapsedReader() });
  const none = h.run("openModal('log-session', {}); renderModal()");
  assert.match(none, /id="session-nowon-group" style="display:none;"/);
  const html = h.run("openModal('log-session', { book: 'make-it-stick' }); renderModal()");
  assert.match(html, /currently p\.50 of \d+/);
  for (const id of ['session-nowon', 'session-pages', 'session-duration']) {
    assert.match(html, new RegExp(`inputmode="numeric"[^>]*id="${id}"`), id);
  }
  assert.match(h.run("openModal('edit-book', { book: 'friedman' }); renderModal()"), /inputmode="numeric"[^>]*id="edit-page"/);
});

test('modals: opening focuses the first useful field once; later renders leave focus alone', () => {
  const h = load({ state: lapsedReader() });
  const d = dom(h);
  h.run("openModal('log-session', { book: 'make-it-stick' })");
  assert.equal(d.el('session-nowon').focused, 1);
  h.run('render()');
  assert.equal(d.el('session-nowon').focused, 1);
  h.run("closeModal(); openModal('log-session', {})");
  assert.equal(d.el('session-book').focused, 1, 'no book preselected: the select gets focus');
  h.run("closeModal(); openModal('edit-book', { book: 'friedman' })");
  assert.equal(d.el('edit-page').focused, 1);
});

test('modals: Esc closes; Enter in a number or text input clicks the primary button, never from a textarea', () => {
  const h = load({ state: lapsedReader() });
  h.run(`var __clicks = 0;
    document.querySelector = function () { return { disabled: false, click: function () { __clicks++; } }; };
    var __key = function (key, tag, type) {
      onModalKeydown({ key: key, preventDefault: function () {}, target: { tagName: tag, type: type, closest: function () { return {}; } } });
    };`);
  h.run("__key('Enter', 'INPUT', 'number')");
  assert.equal(h.run('__clicks'), 0, 'no modal open: ignored');
  h.run("openModal('log-session', {}); __key('Enter', 'INPUT', 'number'); __key('Enter', 'INPUT', 'text')");
  assert.equal(h.run('__clicks'), 2);
  h.run("__key('Enter', 'TEXTAREA', 'textarea'); __key('Enter', 'INPUT', 'date'); __key('Enter', 'SELECT', 'select-one')");
  assert.equal(h.run('__clicks'), 2);
  h.run("__key('Escape', 'INPUT', 'number')");
  assert.equal(h.run('modalState'), null);
});
