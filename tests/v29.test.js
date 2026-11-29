// v29 daily-use fixes. The modal handlers live inline in bind(), so these
// tests drive them through a small persistent DOM stub: ids resolve to the
// same element across calls, listeners are recorded, and fire() runs them.
// All state here is synthetic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader, noon } = require('./fixtures/builders');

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

// ── Fix 2: page jumps in Edit count as reading ──

// One reading week in the measured window (Sep 2). Viewing Sep 10 puts the
// Edit session in a second completed week, which is what the median needs.
const editState = () => ({
  bookProgress: { 'make-it-stick': 50 },
  sessions: [{ ts: noon('2026-09-02'), bookKey: 'make-it-stick', pagesRead: 30, durationMin: 0, notes: '' }],
});

function saveEdit(h, d, key, page, ticked) {
  h.run(`openModal('edit-book', { book: ${JSON.stringify(key)} })`);
  d.el('save-edit').dataset.book = key;
  d.el('edit-page').value = String(page);
  d.el('edit-start').value = h.run(`getStartWeek(${JSON.stringify(key)})`);
  d.el('edit-end').value = h.run(`getEndWeek(${JSON.stringify(key)})`);
  d.el('edit-note').value = h.run(`getBookNote(${JSON.stringify(key)})`);
  d.el('edit-count').checked = ticked;
  d.fire('save-edit', 'click');
}

test('Edit: 50 -> 80 with the box ticked adds one 30 pp session that capacity and the day grid see', () => {
  const h = load({ state: editState() });
  const d = dom(h);
  h.run("S.viewDate = '2026-09-10'");
  assert.equal(h.json('getMeasuredCapacity()').value, null, 'one reading week is not enough history');
  const w = h.writes();
  saveEdit(h, d, 'make-it-stick', 80, true);
  assert.equal(h.writes() - w, 1, 'one save per user action');
  assert.equal(h.run('P.sessions.length'), 2);
  assert.deepEqual(h.json('P.sessions[1]'), { ts: noon('2026-09-10'), bookKey: 'make-it-stick', pagesRead: 30, durationMin: 0, notes: 'Page set in Edit' });
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 80, 'the pages are not added twice');
  assert.equal(h.json('getMeasuredCapacity()').value, 27, '0.9 x median(30, 30)');
  assert.equal(h.json('getPagesByDay(35)')['2026-09-10'], 30);
  assert.deepEqual(d.toasts(), ['Updated · +30 pp logged · +60 XP'], 'v31: pages counted in Edit earn XP like any reading');
});

test('Edit: the session date follows the header date, clamped to today', () => {
  const h = load({ state: editState() });
  const d = dom(h);
  h.run("S.viewDate = '2026-10-15'"); // future
  saveEdit(h, d, 'make-it-stick', 60, true);
  assert.equal(h.run('P.sessions[1].ts'), noon('2026-09-23'));
});

test('Edit: unticked adds no session, and 80 -> 60 is a correction that adds none', () => {
  const h = load({ state: editState() });
  const d = dom(h);
  saveEdit(h, d, 'make-it-stick', 80, false);
  assert.equal(h.run('P.sessions.length'), 1);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 80);
  saveEdit(h, d, 'make-it-stick', 60, true);
  assert.equal(h.run('P.sessions.length'), 1);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 60);
  assert.deepEqual(d.toasts(), ['Updated', 'Updated']);
});

test('Edit (ROADMAP 4.6): saving an unchanged page writes no bookProgress override', () => {
  const h = load({ state: defaults() });
  const d = dom(h);
  saveEdit(h, d, 'friedman', h.run("getCurrentPage('friedman')"), true);
  assert.equal(h.run("Object.prototype.hasOwnProperty.call(P.bookProgress, 'friedman')"), false);
  assert.equal(h.run('P.sessions.length'), 0);
});

// ── Fix 3: Read Now names the book actually being read ──

const title = (h, k) => h.run(`BOOK_PROGRESS[${JSON.stringify(k)}].title`);
// v31: the Read Now card is a challenge card in the deck. Its title and its
// lines come straight from getTodayCards(), which is what these assert on.
const topCard = h => h.json('getTodayCards()[0] || null');

test('Read Now: names the recently logged book, not the bigger overdue one', () => {
  const state = lapsedReader();
  state.sessions.push({ ts: noon('2026-09-15'), bookKey: 'make-it-stick', pagesRead: 12, durationMin: 0, notes: '' });
  const h = load({ state });
  const overdue = h.json('getActiveBookEntries().map(e => e[0]).filter(k => weekIdx(getEndWeek(k)) < 20)');
  const left = k => h.run(`BOOK_PROGRESS[${JSON.stringify(k)}].totalPages - getCurrentPage(${JSON.stringify(k)})`);
  assert.ok(overdue.some(k => left(k) > left('make-it-stick')), 'fixture: a bigger book is overdue');
  assert.equal(h.json('getReadNowSuggestion()').key, 'make-it-stick');
  const card = topCard(h);
  assert.equal(card.title, title(h, 'make-it-stick'));
  assert.match(card.lines.join(' · '), /This week 0 of ~\d+ pp/, 'the Sep 15 pages are older than 7 days');
});

test('Read Now: with nothing logged lately, the non-overdue book with the nearest end week wins', () => {
  const h = load({ state: lapsedReader() }); // last session: Jul 6
  const want = h.json(`getActiveBookEntries().map(e => e[0]).filter(k => weekIdx(getEndWeek(k)) >= 20)
    .sort((a, b) => weekIdx(getEndWeek(a)) - weekIdx(getEndWeek(b)))`)[0];
  assert.ok(want, 'fixture has a non-overdue active book');
  assert.equal(h.json('getReadNowSuggestion()').key, want);
});

test('Read Now: when every active book is overdue, the one with the fewest pages left wins', () => {
  const h = load({ state: lapsedReader() });
  h.run('shelveBooks(getActiveBookEntries().map(e => e[0]).filter(k => weekIdx(getEndWeek(k)) >= 20))');
  const active = h.json('getActiveBookEntries().map(e => e[0])');
  assert.ok(active.length >= 2, 'fixture leaves at least two overdue books');
  const left = k => h.run(`BOOK_PROGRESS[${JSON.stringify(k)}].totalPages - getCurrentPage(${JSON.stringify(k)})`);
  const want = [...active].sort((a, b) => left(a) - left(b))[0];
  assert.equal(h.json('getReadNowSuggestion()').key, want);
});

// v30: the muted "Plan asks X pp/wk for this book" line left with the Read Now
// card. The deck never shows the backlog-inflated plan rate: an overdue book's
// card says "past target" and keeps the capped aim; the rate stays in the
// behind banner.
test('Read Now: a plan rate above the lane never reaches the card; an overdue book says past target', () => {
  const h = load({ state: lapsedReader() });
  h.run('shelveBooks(getActiveBookEntries().map(e => e[0]).filter(k => weekIdx(getEndWeek(k)) >= 20))');
  const s = h.json('getReadNowSuggestion()');
  assert.ok(s.overdue && s.planRate > 0);
  const card = topCard(h);
  assert.equal(card.title, title(h, s.key));
  assert.match(card.lines.join(' · '), new RegExp(`This week ${s.logged} of ~${s.aim} pp · past target`));
  assert.ok(!/Plan asks \d+ pp\/wk for this book/.test(JSON.stringify(card)));
});

test('Read Now: the aim never exceeds one reading lane, and the card reports the week against it', () => {
  const recent = lapsedReader();
  recent.sessions.push({ ts: noon('2026-09-22'), bookKey: 'make-it-stick', pagesRead: 200, durationMin: 0, notes: '' });
  const manual = lapsedReader();
  manual.autobalance.capacityMode = 'manual';
  manual.autobalance.manualCapacity = 300;
  const cases = [
    ['defaults', defaults(), '2026-09-23T12:00:00'],
    ['defaults, early', defaults(), '2026-05-20T12:00:00'],
    ['lapsed reader', lapsedReader(), '2026-09-23T12:00:00'],
    ['lapsed reader, later', lapsedReader(), '2026-12-10T12:00:00'],
    ['big recent session', recent, '2026-09-23T12:00:00'],
    ['manual capacity 300', manual, '2026-09-23T12:00:00'],
  ];
  for (const [name, state, now] of cases) {
    const h = load({ now, state });
    const s = h.json('getReadNowSuggestion()');
    if (!s) { assert.equal(h.run('getActiveBookEntries().length'), 0, name); continue; }
    assert.ok(s.aim <= h.run('readingLanePace()'), `${name}: aim ${s.aim} above the lane`);
    assert.ok(s.aim <= s.planRate, `${name}: aim above the plan's rate`);
    const card = topCard(h);
    assert.equal(card.title, title(h, s.key), name);
    assert.ok(card.lines.join(' · ').includes(`This week ${s.logged} of ~${s.aim} pp`), name);
    assert.ok(!JSON.stringify(card).includes('pp short'), name);
  }
  const h = load({ state: recent });
  assert.match(topCard(h).lines.join(' · '), /This week 200 of ~\d+ pp/);
});

test('Read Now: no card when nothing is active', () => {
  const h = load({ state: lapsedReader() });
  h.run('shelveBooks(getShelfLists().inPlan)');
  assert.equal(h.json('getReadNowSuggestion()'), null);
  assert.deepEqual(h.json("getTodayCards().filter(c => c.kind === 'read')"), []);
  assert.ok(h.run('renderThisWeek()').includes('Nothing in play this week'));
});

// ── Fix 4: Mark Done asks first, and Reopen gives the page back ──

test('Mark Done asks first; declining changes nothing', () => {
  const h = load({ state: lapsedReader() });
  const asked = [];
  h.ctx.confirm = msg => { asked.push(msg); return false; };
  const before = h.storage.curriculum_v4_state;
  assert.equal(h.run("markBookDone('make-it-stick')"), false);
  const total = h.run("BOOK_PROGRESS['make-it-stick'].totalPages");
  assert.deepEqual(asked, [`Mark "${title(h, 'make-it-stick')}" done? Progress jumps to ${total}/${total} pp.`]);
  assert.equal(h.run("isBookComplete('make-it-stick')"), false);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 50);
  assert.equal(h.storage.curriculum_v4_state, before);
});

test('Mark Done then Reopen restores the page and clears the stash, one save each', () => {
  const h = load({ state: lapsedReader() });
  const total = h.run("BOOK_PROGRESS['make-it-stick'].totalPages");
  let w = h.writes();
  assert.equal(h.run("markBookDone('make-it-stick')"), true);
  assert.equal(h.writes() - w, 1);
  assert.equal(h.run("isBookComplete('make-it-stick')"), true);
  assert.equal(h.run("getCurrentPage('make-it-stick')"), total);
  assert.deepEqual(h.json('P.pageBeforeDone'), { 'make-it-stick': 50 });
  assert.deepEqual(h.json('statePayload().pageBeforeDone'), { 'make-it-stick': 50 }, 'the stash syncs, so another device can reopen');
  const reloaded = load({ state: h.storage.curriculum_v4_state });
  w = reloaded.writes();
  assert.equal(reloaded.run("reopenBook('make-it-stick')"), 50);
  assert.equal(reloaded.writes() - w, 1);
  assert.equal(reloaded.run("isBookComplete('make-it-stick')"), false);
  assert.equal(reloaded.run("getCurrentPage('make-it-stick')"), 50);
  assert.deepEqual(reloaded.json('P.pageBeforeDone'), {});
});

test('Reopen without a stash behaves as before v29: the flag clears and the page stays', () => {
  const h = load({ state: lapsedReader() }); // outlive-cardio: completed, page 80, no stash
  assert.equal(h.run("reopenBook('outlive-cardio')"), null);
  assert.equal(h.run("isBookComplete('outlive-cardio')"), false);
  assert.equal(h.run("getCurrentPage('outlive-cardio')"), 80);
});

test('finishing a book by logging to its last page stashes nothing, and clears a stale stash', () => {
  const h = load({ state: lapsedReader() });
  h.run("logSession('make-it-stick', 5000, 0, '', '2026-09-23')");
  assert.equal(h.run("isBookComplete('make-it-stick')"), true);
  assert.deepEqual(h.json('P.pageBeforeDone'), {});
  const s = load({ state: { ...lapsedReader(), pageBeforeDone: { friedman: 10 } } });
  s.run("logSession('friedman', 5000, 0, '', '2026-09-23')");
  assert.deepEqual(s.json('P.pageBeforeDone'), {});
  assert.equal(s.run("reopenBook('friedman')"), null);
});

test('pageBeforeDone: malformed values in stored, imported and pulled state normalize to {}', async () => {
  for (const bad of [null, 'x', 7, [], [3]]) {
    const h = load({ state: { pageBeforeDone: bad } });
    assert.deepEqual(h.json('P.pageBeforeDone'), {}, `stored ${JSON.stringify(bad)}`);
    const i = load({ state: defaults() });
    i.run(`importState({ text: ${JSON.stringify(JSON.stringify({ ...lapsedReader(), pageBeforeDone: bad }))} })`);
    assert.deepEqual(i.json('P.pageBeforeDone'), {}, `imported ${JSON.stringify(bad)}`);
    assert.doesNotThrow(() => i.run("markBookDone('make-it-stick'); reopenBook('make-it-stick')"));
  }
  const p = load({ state: { sync: { token: 't', gistId: 'g', lastKnownUpdatedAt: null } } });
  p.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-09-24T00:00:00Z', files: { 'state.json': { content: JSON.stringify({ ...lapsedReader(), pageBeforeDone: 'oops' }) } } }) }));
  await p.run('pullFromGist()');
  assert.deepEqual(p.json('P.pageBeforeDone'), {}, 'pulled');
  const old = load({ state: lapsedReader() });
  assert.deepEqual(old.json('P.pageBeforeDone'), {}, 'pre-v29 state gains the map');
});

test('Reopen ignores an out-of-range or non-numeric stashed page', () => {
  for (const bad of ['12', -3, 99999]) {
    const h = load({ state: { ...lapsedReader(), pageBeforeDone: { 'outlive-cardio': bad } } });
    assert.equal(h.run("reopenBook('outlive-cardio')"), null, JSON.stringify(bad));
    assert.equal(h.run("getCurrentPage('outlive-cardio')"), 80);
    assert.deepEqual(h.json('P.pageBeforeDone'), {});
  }
});

// ── Fix 5: named topic tabs, and reopen where I left off ──

// v31: the topic tabs are chips in the menu sheet.
const tabLabels = h => {
  const html = h.run('menuHtml()');
  const out = {};
  for (const m of html.matchAll(/data-tab="(t\d+)" data-go="t\d+" title="([^"]*)"[^>]*><span class="dot"[^>]*><\/span>([^<]*)</g)) out[m[1]] = { title: m[2], label: m[3] };
  return out;
};

test("topic tabs: topic 7's tab reads Memory, with the full title as its tooltip", () => {
  const h = load({ state: defaults() });
  const tabs = tabLabels(h);
  assert.equal(tabs.t7.label, 'Memory');
  assert.equal(tabs.t7.title, 'Memory-Maxxing');
  assert.deepEqual(Object.values(tabs).map(t => t.label),
    ['Memory', 'Drug Dev', 'Greatness', 'Classics', 'Fiction', 'Health', 'Prep', 'Strategy', 'Food', 'Non-fiction']);
});

test('topic tabs: a topic without a short label falls back to #id', () => {
  const h = load({ state: defaults() });
  h.run('delete T.find(t => t.id === 3).short');
  assert.equal(tabLabels(h).t3.label, '#3');
});

test('view state: tab, zoom and detail are saved under curriculum_ui and restored at startup', () => {
  const h = load({ state: defaults() });
  h.run("S.tab = 't7'; S.zoom = 'weekly'; S.detail = 5; saveUiState()");
  const saved = JSON.parse(h.storage.curriculum_ui);
  // v30 added `sections` (This Week open state) to the same key.
  assert.deepEqual({ tab: saved.tab, zoom: saved.zoom, detail: saved.detail }, { tab: 't7', zoom: 'weekly', detail: 5 });
  const r = load({ state: defaults(), ui: h.storage.curriculum_ui });
  assert.deepEqual(r.json('[S.tab, S.zoom, S.detail]'), ['t7', 'weekly', 5]);
  assert.deepEqual(r.errors, []);
});

test('view state: a saved unknown tab falls back to this-week; junk never breaks startup', () => {
  assert.equal(load({ ui: { tab: 't99', zoom: 'weekly', detail: 2 } }).run('S.tab'), 'this-week');
  assert.equal(load({ ui: { tab: 'dice' } }).run('S.tab'), 'this-week');
  for (const junk of ['{not json', 'null', '[]', '"t7"', '7', JSON.stringify({ tab: 't7', zoom: 'yearly', detail: 9 })]) {
    const h = load({ ui: junk });
    h.run('render()');
    assert.deepEqual(h.errors, [], junk);
    assert.equal(h.run('S.zoom'), 'monthly', junk);
    assert.equal(h.run('S.detail'), 3, junk);
  }
  assert.equal(load({ ui: '{not json' }).run('S.tab'), 'this-week');
});

test('view state never rides in P: not in the gist payload, the export, or the main state key', () => {
  const h = load({ state: defaults() });
  h.run("S.tab = 'log'; saveUiState(); savePersistent(); exportState()");
  for (const blob of [h.run('JSON.stringify(statePayload())'), h.exported[0], h.storage.curriculum_v4_state]) {
    assert.ok(!blob.includes('curriculum_ui') && !/"tab"|"zoom"/.test(blob));
  }
});
