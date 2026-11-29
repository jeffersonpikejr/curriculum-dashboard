// v30 This Week as swipe cards. The engine (getReadingQueue, getTodayCards,
// completeCard, deferCard, undoCardAction) is driven directly; gestures only
// call those functions, so no test needs pointer events. All state here is
// synthetic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader, noon } = require('./fixtures');

const SEP = '2026-09-23T12:00:00'; // week 4-W4: no deliverables this week
const MAY = '2026-05-20T12:00:00'; // week 0-W3: four deliverables, six active books
const ids = h => h.json('getTodayCards().map(c => c.id)');
const card = (h, id) => h.json(`getTodayCards().find(c => c.id === ${JSON.stringify(id)}) || null`);
const banner = h => (/<div class="rebalance-banner">[\s\S]*?<\/div>\s*<\/div>/.exec(h.run('renderThisWeek()')) || [''])[0];

// ── Step 1: engine ──

test('reading queue: recently logged first, then on-time by end week, then overdue by pages left', () => {
  const state = lapsedReader();
  state.sessions.push({ ts: noon('2026-09-15'), bookKey: 'memory-craft', pagesRead: 5, durationMin: 0, notes: '' });
  const h = load({ now: SEP, state });
  const q = h.json('getReadingQueue()');
  assert.deepEqual(q.map(e => e.key), ['memory-craft', 'bogdan-villiger', 'make-it-stick', 'fda-adaptive']);
  assert.deepEqual(q.map(e => e.overdue), [true, false, false, true]);
  assert.equal(h.json('getReadNowSuggestion()').key, q[0].key, 'Read Now is the head of the queue');
  for (const e of q) assert.ok(e.aim <= e.lane && e.aim <= e.planRate, `${e.key}: aim is capped`);
  h.run('shelveBooks(getShelfLists().inPlan)');
  assert.deepEqual(h.json('getReadingQueue()'), []);
  assert.equal(h.json('getReadNowSuggestion()'), null);
});

test('deck: at most 2 reading cards first, in queue order, then this week\'s undone deliverables', () => {
  const h = load({ now: MAY, state: defaults() });
  assert.ok(h.run('getActiveBookEntries().length') > 2, 'fixture: more than 2 books active');
  const queue = h.json('getReadingQueue().map(q => q.key)');
  const deck = h.json('getTodayCards()');
  assert.deepEqual(deck.map(c => c.id), ['read:' + queue[0], 'read:' + queue[1], 'del:7-A-0-W3', 'del:7-B-0-W3', 'del:7-C-0-W3', 'del:3-A-0-W3']);
  assert.deepEqual(deck.map(c => c.kind), ['read', 'read', 'del', 'del', 'del', 'del']);
  assert.equal(deck[2].title, 'Third palace, timed retrieval benchmarks');
  assert.ok(deck.every(c => Array.isArray(c.lines) && c.lines.length > 0));
});

test('deck: a deliverable from another week never appears, and one already done is skipped', () => {
  const h = load({ now: MAY, state: { deliverablesDone: { '7-A-0-W3': true } } });
  const dels = ids(h).filter(id => id.startsWith('del:'));
  assert.deepEqual(dels, ['del:7-B-0-W3', 'del:7-C-0-W3', 'del:3-A-0-W3']);
  const next = load({ now: '2026-05-27T12:00:00', state: defaults() }); // 0-W4
  const later = ids(next).filter(id => id.startsWith('del:'));
  assert.ok(later.length > 0 && later.every(id => id.endsWith('-0-W4')), `week 4 deck holds only week 4: ${later}`);
  assert.deepEqual(ids(load({ now: SEP, state: defaults() })).filter(id => id.startsWith('del:')), [], 'a week with no deliverables has no practice cards');
});

test('reading card: the slice is a daily share of the capped aim, never more than the pages left', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  for (const c of h.json('getTodayCards()').filter(c => c.kind === 'read')) {
    assert.ok(c.aim <= h.run('readingLanePace()'));
    assert.equal(c.slice, Math.max(1, Math.ceil(c.aim / 7)));
    assert.equal(c.stopAt, c.current + c.slice);
    assert.deepEqual(c.lines, [`This week 0 of ~${c.aim} pp`, 'pace not measured yet']);
  }
  const total = h.run("BOOK_PROGRESS['make-it-stick'].totalPages");
  const tight = lapsedReader();
  tight.bookProgress['make-it-stick'] = total - 1;
  tight.autobalance.capacityMode = 'manual';
  tight.autobalance.manualCapacity = 300;
  const t = load({ now: SEP, state: tight });
  const c = card(t, 'read:make-it-stick');
  assert.equal(c.slice, 1, 'one page left');
  assert.equal(c.stopAt, total);
  assert.ok(!c.lines.includes('pace not measured yet'), 'a manual capacity is not the default');
});

test('reading card: an overdue book says past target and keeps the capped aim', () => {
  const state = lapsedReader();
  state.sessions.push({ ts: noon('2026-09-20'), bookKey: 'memory-craft', pagesRead: 6, durationMin: 0, notes: '' });
  const h = load({ now: SEP, state });
  const c = card(h, 'read:memory-craft');
  const q = h.json('getReadingQueue()')[0];
  assert.ok(q.planRate > q.lane, 'fixture: the overdue plan rate is every page left');
  assert.equal(c.aim, q.lane);
  assert.deepEqual(c.lines, [`This week 6 of ~${q.lane} pp`, 'past target', 'pace not measured yet']);
  assert.equal(c.slice, Math.ceil(q.lane / 7), 'the slice does not grow to catch up');
});

test('done on a reading card logs stoppedAt - current pages, tagged src card, in one save', () => {
  const h = load({ now: SEP, state: lapsedReader() }); // make-it-stick on p.50
  const n = h.run('P.sessions.length'), w = h.writes();
  const r = h.json("completeCard('read:make-it-stick', 61)");
  assert.deepEqual(r, { ok: true, msg: `Logged 11 pp of ${h.run("BOOK_PROGRESS['make-it-stick'].title")}` });
  assert.equal(h.writes() - w, 1);
  assert.equal(h.run('P.sessions.length'), n + 1);
  assert.deepEqual(h.json('P.sessions[P.sessions.length - 1]'),
    { ts: noon('2026-09-23'), bookKey: 'make-it-stick', pagesRead: 11, durationMin: 0, notes: '', src: 'card' });
  assert.equal(h.run("getCurrentPage('make-it-stick')"), 61);
  assert.ok(!ids(h).includes('read:make-it-stick'), 'the card leaves the deck for today');
  assert.equal(h.json("completeCard('read:make-it-stick', 70)").ok, false, 'a cleared card cannot be completed twice');
});

test('done: no field value takes the prefilled slice; above the total clamps and completes the book', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const c = card(h, 'read:make-it-stick');
  assert.equal(h.run('CARD_PREFILL'), true);
  h.run("completeCard('read:make-it-stick')");
  assert.equal(h.run("getCurrentPage('make-it-stick')"), c.stopAt);
  const b = load({ now: SEP, state: lapsedReader() });
  b.run("completeCard('read:make-it-stick', '99999')");
  assert.equal(b.run("getCurrentPage('make-it-stick')"), c.total);
  assert.equal(b.run("isBookComplete('make-it-stick')"), true);
  assert.deepEqual(b.json('P.pageBeforeDone'), {}, 'finished by reading: nothing stashed');
});

test('done: a stopped-at page at or below the current page, or a blank field, logs nothing', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const before = h.storage.curriculum_v4_state, w = h.writes();
  for (const bad of [50, '50', 12, 0, '', '  ', 'abc']) {
    assert.deepEqual(h.json(`completeCard('read:make-it-stick', ${JSON.stringify(bad)})`), { ok: false, msg: 'Set the page you stopped at' }, JSON.stringify(bad));
  }
  assert.equal(h.writes(), w);
  assert.equal(h.storage.curriculum_v4_state, before);
  assert.ok(ids(h).includes('read:make-it-stick'), 'the card stays');
  assert.equal(h.json('undoCardAction()').ok, false, 'a refused Done leaves nothing to undo');
});

test('a session logged today from the Log Session modal also clears the reading card; yesterday\'s does not', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  h.run("logSession('bogdan-villiger', 0, 20, 'notes only', '2026-09-22')");
  assert.ok(ids(h).includes('read:bogdan-villiger'));
  h.run("logSession('bogdan-villiger', 4, 0, '', '2026-09-23')");
  assert.ok(!ids(h).includes('read:bogdan-villiger'));
  assert.equal(h.json("buildTodayCards().find(c => c.id === 'read:bogdan-villiger')").cleared, 'logged');
  assert.equal(h.json('getTodayCards().filter(c => c.kind === "read")').length, 1, 'a third book does not take the freed slot');
});

test('done on a practice card sets the deliverable done and touches no session, streak or pace', () => {
  const h = load({ now: MAY, state: defaults() });
  const before = h.json('[P.sessions, getStreakDays(), getMeasuredCapacity(), getWeeklyDemand()]');
  const w = h.writes();
  assert.deepEqual(h.json("completeCard('del:7-A-0-W3')"), { ok: true, msg: 'Marked done' });
  assert.equal(h.writes() - w, 1);
  assert.equal(h.run("P.deliverablesDone['7-A-0-W3']"), true);
  assert.equal(h.run("isDeliverableDone(7, 'A', '0-W3')"), true);
  assert.ok(!ids(h).includes('del:7-A-0-W3'));
  assert.deepEqual(h.json('[P.sessions, getStreakDays(), getMeasuredCapacity(), getWeeklyDemand()]'), before);
});

test('later hides a card until tomorrow and writes nothing but cardDefers', () => {
  const state = lapsedReader();
  state.sessions.push({ ts: noon('2026-09-22'), bookKey: 'make-it-stick', pagesRead: 8, durationMin: 0, notes: '' });
  const h = load({ now: SEP, state });
  const snap = () => h.json('[getWeeklyDemand(), getMeasuredCapacity(), getStreakDays(), P.sessions, P.bookProgress, P.scheduleLog, P.bookEndOverrides]');
  const before = snap(), bannerBefore = banner(h), w = h.writes();
  assert.ok(bannerBefore.includes('Plan asks'), 'fixture: the behind banner is showing');
  assert.equal(h.run('getStreakDays()'), 1);
  const { cardDefers: _, ...restBefore } = h.json('statePayload()');
  assert.deepEqual(h.json("deferCard('read:make-it-stick')"), { ok: true, msg: 'Moved to tomorrow' });
  assert.equal(h.writes() - w, 1);
  assert.deepEqual(h.json('P.cardDefers'), { 'read:make-it-stick': { until: '2026-09-24', at: [new Date(SEP).getTime()] } });
  assert.ok(!ids(h).includes('read:make-it-stick'));
  assert.equal(h.json("buildTodayCards().find(c => c.id === 'read:make-it-stick')").cleared, 'deferred');
  assert.deepEqual(snap(), before, 'demand, capacity, streak, sessions, pages and schedule are untouched');
  assert.equal(banner(h), bannerBefore, 'the behind banner is unchanged');
  const { cardDefers, ...restAfter } = h.json('statePayload()');
  assert.deepEqual(restAfter, restBefore, 'nothing else in the synced payload changed');
  assert.ok(cardDefers['read:make-it-stick'], 'the defer syncs, so it hides the card on another device');
  assert.equal(h.json("deferCard('read:make-it-stick')").ok, false, 'a hidden card cannot be deferred again');

  const tomorrow = load({ now: '2026-09-24T09:00:00', state: h.storage.curriculum_v4_state });
  const back = card(tomorrow, 'read:make-it-stick');
  assert.ok(back, 'the card is back the next local day');
  assert.ok(back.lines.includes('Deferred 1× this week'));
  tomorrow.run("deferCard('read:make-it-stick')");
  const dayAfter = load({ now: '2026-09-25T09:00:00', state: tomorrow.storage.curriculum_v4_state });
  assert.ok(card(dayAfter, 'read:make-it-stick').lines.includes('Deferred 2× this week'), 'repeated defers stay visible');
});

test('later works on a practice card and leaves the deliverable undone', () => {
  const h = load({ now: MAY, state: defaults() });
  h.run("deferCard('del:7-B-0-W3')");
  assert.ok(!ids(h).includes('del:7-B-0-W3'));
  assert.equal(h.run("isDeliverableDone(7, 'B', '0-W3')"), false);
  assert.deepEqual(h.json('P.deliverablesDone'), {});
  const nextWeek = load({ now: '2026-05-27T12:00:00', state: h.storage.curriculum_v4_state });
  assert.ok(!ids(nextWeek).some(id => id.endsWith('-0-W3')), 'still undone when the week ends: it drops off with the week');
});

test('undo reverses a logged session, by reference or by ts + bookKey after P.sessions is rebuilt', () => {
  for (const rebuild of [false, true]) {
    const h = load({ now: SEP, state: lapsedReader() });
    const n = h.run('P.sessions.length');
    h.run("completeCard('read:make-it-stick', 75)");
    if (rebuild) h.run('P.sessions = JSON.parse(JSON.stringify(P.sessions))');
    const w = h.writes();
    assert.deepEqual(h.json('undoCardAction()'), { ok: true, msg: 'Undone' });
    assert.equal(h.writes() - w, 1);
    assert.equal(h.run('P.sessions.length'), n);
    assert.equal(h.run("getCurrentPage('make-it-stick')"), 50);
    assert.ok(ids(h).includes('read:make-it-stick'), 'the card is back');
    assert.deepEqual(h.json('undoCardAction()'), { ok: false, msg: 'Nothing to undo' }, 'one action deep');
  }
  const h = load({ now: SEP, state: lapsedReader() });
  h.run("completeCard('read:make-it-stick', 99999); undoCardAction()");
  assert.equal(h.run("isBookComplete('make-it-stick')"), false, 'undoing a finishing session reopens the book');
});

test('undo restores a deliverable to its previous own-property state', () => {
  const a = load({ now: MAY, state: defaults() });
  a.run("completeCard('del:7-A-0-W3'); undoCardAction()");
  assert.equal(a.run("Object.prototype.hasOwnProperty.call(P.deliverablesDone, '7-A-0-W3')"), false, 'no key before: no key after');
  const b = load({ now: MAY, state: { deliverablesDone: { '7-A-0-W3': false } } });
  b.run("completeCard('del:7-A-0-W3'); undoCardAction()");
  assert.equal(b.run("P.deliverablesDone['7-A-0-W3']"), false, 'an explicit unchecked comes back as false');
  assert.ok(ids(b).includes('del:7-A-0-W3'));
});

test('undo restores the previous cardDefers entry', () => {
  const prev = { until: '2026-09-20', at: [noon('2026-09-19')] };
  const h = load({ now: SEP, state: { ...lapsedReader(), cardDefers: { 'read:make-it-stick': prev } } });
  h.run("deferCard('read:make-it-stick')");
  assert.equal(h.json('P.cardDefers')['read:make-it-stick'].at.length, 2);
  h.run('undoCardAction()');
  assert.deepEqual(h.json('P.cardDefers'), { 'read:make-it-stick': prev });
  assert.ok(ids(h).includes('read:make-it-stick'));
  const fresh = load({ now: SEP, state: lapsedReader() });
  fresh.run("deferCard('read:bogdan-villiger'); undoCardAction()");
  assert.deepEqual(fresh.json('P.cardDefers'), {});
});

test('cardDefers: malformed state normalizes to {}, malformed entries read as never deferred', async () => {
  for (const bad of [null, 'x', 7, [], [1]]) {
    assert.deepEqual(load({ state: { cardDefers: bad } }).json('P.cardDefers'), {}, `stored ${JSON.stringify(bad)}`);
    const i = load({ now: SEP, state: defaults() });
    i.run(`importState({ text: ${JSON.stringify(JSON.stringify({ ...lapsedReader(), cardDefers: bad }))} })`);
    assert.deepEqual(i.json('P.cardDefers'), {}, `imported ${JSON.stringify(bad)}`);
    assert.doesNotThrow(() => i.run("deferCard('read:make-it-stick'); undoCardAction(); render()"));
  }
  const p = load({ state: { sync: { token: 't', gistId: 'g', lastKnownUpdatedAt: null } } });
  p.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-09-24T00:00:00Z', files: { 'state.json': { content: JSON.stringify({ ...lapsedReader(), cardDefers: 'oops' }) } } }) }));
  await p.run('pullFromGist()');
  assert.deepEqual(p.json('P.cardDefers'), {}, 'pulled');
  assert.deepEqual(load({ state: lapsedReader() }).json('P.cardDefers'), {}, 'pre-v30 state gains the map');

  const junk = {
    'read:make-it-stick': { until: 'tomorrow', at: [1] }, 'read:bogdan-villiger': 'x', 'del:a': null, 'del:b': [],
    'del:c': { until: '2099-01-01', at: 'never' }, 'del:d': { until: '2099-01-01', at: [5, 'x', null, noon('2026-09-22')] },
  };
  const h = load({ now: SEP, state: { ...lapsedReader(), cardDefers: junk } });
  assert.equal(h.json("getCardDefer('read:make-it-stick')"), null);
  assert.equal(h.json("getCardDefer('nope')"), null);
  assert.deepEqual(h.json("getCardDefer('del:c')"), { until: '2099-01-01', at: [] });
  assert.deepEqual(h.json("getCardDefer('del:d')").at, [5, noon('2026-09-22')]);
  assert.deepEqual(ids(h), ['read:bogdan-villiger', 'read:make-it-stick'], 'junk hides nothing');
  h.run("deferCard('read:make-it-stick')");
  assert.deepEqual(h.json('Object.keys(P.cardDefers).sort()'), ['del:c', 'del:d', 'read:make-it-stick'], 'a write drops the malformed entries');
  assert.deepEqual(h.json('P.cardDefers')['del:d'].at, [noon('2026-09-22')], 'defer times older than 14 days are trimmed');
});

test('cardDefers: an expired entry with no recent defers is pruned on the next write; Reset clears the map', () => {
  const old = { 'read:friedman': { until: '2026-08-01', at: [noon('2026-07-31')] }, 'del:x': { until: '2026-09-20', at: [noon('2026-09-19')] } };
  const h = load({ now: SEP, state: { ...lapsedReader(), cardDefers: old } });
  h.run("deferCard('read:make-it-stick')");
  assert.deepEqual(h.json('Object.keys(P.cardDefers).sort()'), ['del:x', 'read:make-it-stick']);
  h.run('resetState()');
  assert.deepEqual(h.json('P.cardDefers'), {});
});

// ── Step 2: deck UI ──

// Capture both toast kinds; fire the action toast's button with undo().
function toasts(h) {
  h.run(`var __toasts = [], __undo = null;
    toast = function (m) { __toasts.push(m); };
    actionToast = function (m, label, fn) { __toasts.push(m + ' · ' + label); __undo = fn; };`);
  return { list: () => h.json('__toasts'), undo: () => h.run('__undo()') };
}
// Make the Stopped at field hold a value, as the rendered input would.
const stopField = (h, value) => { h.ctx.document.getElementById = id => ({ value: id === 'card-stopped' ? value : '', dataset: {}, style: {}, innerHTML: '', addEventListener() {}, focus() {}, classList: { add() {}, remove() {}, toggle() {} } }); };

test('deck: the top reading card shows title, today\'s slice, the Stopped at field, the weekly line and real buttons', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const html = h.run('renderDeck()');
  const c = h.json('getTodayCards()')[0];
  assert.match(html, /<div class="deck-head">Today · 1 of 2<\/div>/);
  assert.ok(html.includes(`id="card-top" data-card-id="${c.id}"`));
  assert.ok(html.includes(`<div class="card-title suggestion-title">${c.title}</div>`));
  assert.ok(html.includes(`Today ~${c.slice} pp → stop at p.${c.stopAt}`));
  assert.match(html, new RegExp(`<input type="number" inputmode="numeric"[^>]*id="card-stopped" value="${c.stopAt}"`));
  assert.ok(html.includes(`<div class="card-lines">This week 0 of ~${c.aim} pp · pace not measured yet</div>`));
  assert.match(html, /<button class="btn card-btn" data-card-action="later">← Later<\/button>/);
  assert.match(html, /<button class="btn btn-primary card-btn" data-card-action="done">✓ Done<\/button>/);
  assert.ok(html.includes(`data-modal="edit-book" data-book="${c.key}"`), 'the ⋯ button opens the existing edit modal');
  assert.equal((html.match(/card-peek-\d/g) || []).length, 1, 'one card peeks behind a deck of two');
  assert.equal((html.match(/id="card-stopped"/g) || []).length, 1, 'only the top card has the field');
  assert.ok(!h.run('renderThisWeek()').includes('Read Now'), 'the old Read Now card is gone');
});

test('deck: at most two cards peek, and a practice card has no page field and no edit button', () => {
  const h = load({ now: MAY, state: defaults() });
  let html = h.run('renderDeck()');
  assert.match(html, /Today · 1 of 6/);
  assert.equal((html.match(/card-peek-\d/g) || []).length, 2);
  assert.match(html, /deck-depth-3/);
  h.run("getTodayCards().filter(c => c.kind === 'read').forEach(c => deferCard(c.id))");
  html = h.run('renderDeck()');
  assert.match(html, /Today · 1 of 4/);
  assert.ok(html.includes('data-card-id="del:7-A-0-W3"'));
  assert.ok(html.includes('Practice · Memory · Method of Loci'));
  assert.ok(html.includes('<div class="card-title suggestion-title">Third palace, timed retrieval benchmarks</div>'));
  assert.ok(html.includes('<div>Speed + accuracy drills</div>'));
  assert.ok(!html.includes('card-stopped') && !html.includes('data-modal="edit-book"'));
});

test('deck: the behind banner stays above the deck, and the deck above the shelf and the stats', () => {
  const html = load({ now: SEP, state: lapsedReader() }).run('renderThisWeek()');
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, `missing ${s}`); return i; };
  assert.ok(at('rebalance-banner') < at('id="deck"'));
  assert.ok(at('id="deck"') < at('id="shelf-details"'));
  assert.ok(at('id="deck"') < at('stats-strip'));
});

test('deck: more than 2 active books adds the Right-size line; 2 or fewer does not', () => {
  const h = load({ now: SEP, state: lapsedReader() }); // 4 active
  assert.match(h.run('renderDeck()'), /2 more books in play · <button class="deck-link" data-shelf-open>Right-size<\/button>/);
  h.run("shelveBooks(['fda-adaptive'])");
  assert.match(h.run('renderDeck()'), /1 more book in play ·/);
  h.run("shelveBooks(['memory-craft'])");
  assert.ok(!h.run('renderDeck()').includes('in play ·'));
});

test('deck: viewing another date shows the note in place of the cards', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  for (const d of ['2026-09-20', '2026-09-25']) {
    h.run(`S.viewDate = ${JSON.stringify(d)}`);
    const html = h.run('renderDeck()');
    assert.ok(html.includes('Cards follow today. Use + Log Session to backdate.'), d);
    assert.ok(!html.includes('card-top') && !html.includes('data-card-action'), d);
    h.run("commitCard('done'); commitCard('later')");
  }
  assert.equal(h.run('P.sessions.length'), lapsedReader().sessions.length, 'no card action runs off today');
  assert.deepEqual(h.json('P.cardDefers'), {});
  h.run('S.viewDate = null');
  assert.ok(h.run('renderDeck()').includes('card-top'));
});

test('deck: empty states - nothing in play keeps its copy; a cleared deck says done for today', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  h.run("getTodayCards().forEach(c => deferCard(c.id))");
  let html = h.run('renderDeck()');
  assert.ok(html.includes('Done for today. 2 moved to tomorrow.'));
  assert.ok(!html.includes('card-top') && !html.includes('Nothing in play'));
  const logged = load({ now: SEP, state: lapsedReader() });
  logged.run("getTodayCards().forEach(c => completeCard(c.id))");
  html = logged.run('renderDeck()');
  assert.ok(html.includes('Done for today.') && !html.includes('moved to tomorrow'));
  const none = load({ now: SEP, state: lapsedReader() });
  none.run('shelveBooks(getShelfLists().inPlan)');
  html = none.run('renderDeck()');
  assert.ok(html.includes('Nothing in play this week') && html.includes('Pick your next book'));
  assert.ok(!html.includes('card-top') && !html.includes('Done for today'));
  const practiceOnly = load({ now: MAY, state: defaults() });
  practiceOnly.run('shelveBooks(getShelfLists().inPlan)');
  html = practiceOnly.run('renderDeck()');
  assert.ok(html.includes('data-card-id="del:7-A-0-W3"') && html.includes('Nothing in play this week'), 'practice cards still show with no book in play');
});

test('deck: titles and deliverable text are escaped', () => {
  const h = load({ now: MAY, state: defaults() });
  h.run("T[0].subs[0].weeks.find(w => w.wk === CURRENT_WEEK_KEY).del = '<img src=x> & co'");
  h.run("getTodayCards().filter(c => c.kind === 'read').forEach(c => deferCard(c.id))");
  const html = h.run('renderDeck()');
  assert.ok(html.includes('&lt;img src=x&gt; &amp; co') && !html.includes('<img src=x>'));
});

test('Done button: logs to the Stopped at field, renders once and offers Undo; Undo puts the card back', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const t = toasts(h);
  h.run('var __renders = 0, __render = render; render = function () { __renders++; return __render(); };');
  const top = h.json('getTodayCards()')[0];
  stopField(h, String(top.current + 9));
  h.run("commitCard('done')");
  assert.equal(h.run('P.sessions[P.sessions.length - 1].pagesRead'), 9);
  assert.equal(h.run('__renders'), 1);
  assert.deepEqual(t.list(), [`Logged 9 pp of ${top.title} · Undo`]);
  assert.notEqual(h.json('getTodayCards()')[0].id, top.id);
  t.undo();
  assert.equal(h.run(`getCurrentPage(${JSON.stringify(top.key)})`), top.current);
  assert.equal(h.json('getTodayCards()')[0].id, top.id);
  assert.deepEqual(t.list().slice(1), ['Undone']);
  assert.equal(h.run('__renders'), 2);
});

test('Done button: a page at or below the current one toasts, logs nothing and does not render', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const t = toasts(h);
  h.run('var __renders = 0, __render = render; render = function () { __renders++; return __render(); };');
  const top = h.json('getTodayCards()')[0];
  for (const v of [String(top.current), '']) {
    stopField(h, v);
    h.run("commitCard('done')");
  }
  assert.deepEqual(t.list(), ['Set the page you stopped at', 'Set the page you stopped at']);
  assert.equal(h.run('P.sessions.length'), lapsedReader().sessions.length);
  assert.equal(h.run('__renders'), 0);
});

test('Later and practice Done: their toasts offer Undo', () => {
  const h = load({ now: MAY, state: defaults() });
  const t = toasts(h);
  h.run("commitCard('later'); commitCard('later'); commitCard('done')");
  assert.deepEqual(t.list(), ['Moved to tomorrow · Undo', 'Moved to tomorrow · Undo', 'Marked done · Undo']);
  assert.equal(h.run("P.deliverablesDone['7-A-0-W3']"), true);
  t.undo();
  assert.deepEqual(h.json('P.deliverablesDone'), {});
  assert.equal(Object.keys(h.json('P.cardDefers')).length, 2, 'undo is one deep: the defers stay');
});

test('render smoke: This Week with a deck, on another date, and emptied, logs no console.error', () => {
  for (const [now, state] of [[SEP, lapsedReader()], [MAY, defaults()]]) {
    const h = load({ now, state });
    h.run("render(); S.viewDate = '2026-05-01'; render(); S.viewDate = null; getTodayCards().forEach(c => deferCard(c.id)); render();");
    h.run("actionToast('x', 'Undo', function () {}); toast('y')");
    assert.deepEqual(h.errors, []);
  }
});
