// v30 homework cards. The engine (getReadingQueue, getTodayCards,
// completeCard, deferCard, undoCardAction) is driven directly; since v31 the
// deck that shows these cards is the landing screen (tests/deck.test.js).
// All state here is synthetic.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader, noon } = require('./fixtures/builders');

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

// ── Step 2: what v31 kept of the deck on This Week ──
// The deck itself moved to the landing screen in v31 (js/ui/deck.js; its
// behavior is covered in tests/deck.test.js). This Week keeps the two notes
// that sat under it: the Right-size line and the nothing-in-play prompt.

test('This Week: the behind banner stays above the play note, the shelf and the stats', () => {
  const html = load({ now: SEP, state: lapsedReader() }).run('renderThisWeek()');
  const at = s => { const i = html.indexOf(s); assert.ok(i >= 0, `missing ${s}`); return i; };
  assert.ok(at('rebalance-banner') < at('class="deck-more"'));
  assert.ok(at('class="deck-more"') < at('id="shelf-details"'));
  assert.ok(at('class="deck-more"') < at('stats-strip'));
  assert.ok(!html.includes('id="deck"') && !html.includes('card-top'), 'the v30 deck is no longer drawn on This Week');
});

test('This Week: more than 2 active books adds the Right-size line; 2 or fewer does not', () => {
  const h = load({ now: SEP, state: lapsedReader() }); // 4 active
  assert.match(h.run('renderPlayNote()'), /2 more books in play · <button class="deck-link" data-shelf-open>Right-size<\/button>/);
  h.run("shelveBooks(['fda-adaptive'])");
  assert.match(h.run('renderPlayNote()'), /1 more book in play ·/);
  h.run("shelveBooks(['memory-craft'])");
  assert.ok(!h.run('renderPlayNote()').includes('in play ·'));
});

test('This Week: viewing another date says so; nothing in play keeps its copy', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  assert.ok(!h.run('renderPlayNote()').includes('Viewing another day'));
  h.run("S.viewDate = '2026-09-20'");
  assert.ok(h.run('renderPlayNote()').includes('Viewing another day'));
  const none = load({ now: SEP, state: lapsedReader() });
  none.run('shelveBooks(getShelfLists().inPlan)');
  const html = none.run('renderPlayNote()');
  assert.ok(html.includes('Nothing in play this week') && html.includes('Pick your next book'));
});

test('render smoke: This Week on today, on another date, and emptied, logs no console.error', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  h.run("S.tab = 'this-week'; render(); S.viewDate = '2026-09-20'; render(); S.viewDate = null");
  h.run("getTodayCards().forEach(c => deferCard(c.id)); render()");
  assert.deepEqual(h.errors, []);
});

test('a tab reopened on a new local day re-renders once; the same day, a hidden tab or an open modal does not', () => {
  const h = load({ now: '2026-09-23T22:00:00', state: lapsedReader() });
  h.run("deferCard(getTodayCards()[0].id); render()");
  h.run('var __renders = 0, __render = render; render = function () { __renders++; return __render(); };');
  h.run('refreshOnNewDay()');
  assert.equal(h.run('__renders'), 0, 'same day');
  h.setNow('2026-09-24T07:00:00');
  h.run("document.hidden = true; refreshOnNewDay(); document.hidden = false");
  assert.equal(h.run('__renders'), 0, 'hidden');
  h.run("modalState = { type: 'data' }; refreshOnNewDay(); modalState = null");
  assert.equal(h.run('__renders'), 0, 'a modal is open');
  h.run('refreshOnNewDay(); refreshOnNewDay()');
  assert.equal(h.run('__renders'), 1);
  assert.equal(h.json('getTodayCards()').length, 2, 'yesterday\'s defer has expired');
});

// ── Step 4: This Week reorganized ──

const sectionTag = (html, key) => (new RegExp(`<details class="tw-section" data-section="${key}"[^>]*>`).exec(html) || [''])[0];

test('This Week order: banner, more-books line, stats, Now & Shelf, then the three sections', () => {
  const html = load({ now: SEP, state: lapsedReader() }).run('renderThisWeek()');
  const marks = ['rebalance-banner', 'class="deck-more"', 'stats-strip', 'id="shelf-details"', 'data-section="books"', 'data-section="streak"', 'data-section="clusters"'];
  const pos = marks.map(m => html.indexOf(m));
  assert.ok(pos.every(p => p >= 0), `missing: ${marks.filter((m, i) => pos[i] < 0)}`);
  assert.deepEqual([...pos].sort((a, b) => a - b), pos);
});

test('This Week sections are closed by default and nothing was deleted from them', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const html = h.run('renderThisWeek()');
  for (const k of ['books', 'streak', 'clusters']) {
    assert.ok(sectionTag(html, k), k);
    assert.ok(!/\sopen>/.test(sectionTag(html, k)), `${k} starts closed`);
    assert.ok(sectionTag(html, k).includes('data-rendered-open="0"'));
  }
  const books = html.slice(html.indexOf('data-section="books"'), html.indexOf('data-section="streak"'));
  for (const [k] of h.json('getActiveBookEntries()')) {
    assert.ok(books.includes(`data-mark-complete="${k}"`) && books.includes(`data-shelve="${k}"`) && books.includes(`data-modal="edit-book" data-book="${k}"`), `${k} keeps its buttons`);
  }
  assert.ok(books.includes('OVERDUE'), 'the pace pills are still there');
  assert.match(books, /Books in play<\/span><span class="tw-count">4 active · \d+ upcoming/);
  const streak = html.slice(html.indexOf('data-section="streak"'), html.indexOf('data-section="clusters"'));
  assert.ok(streak.includes('streak-grid') || streak.includes('streak-cell') || streak.includes('streak-wrap'));
  assert.match(streak, /Last 35 days<\/span><span class="tw-count">\d+ pages logged/);
  const may = load({ now: MAY, state: defaults() }).run('renderThisWeek()');
  assert.ok(may.slice(may.indexOf('data-section="books"')).includes('Priority cut'), 'priority-cut chapter lists survive');
});

test('This Week sections: open state is kept in S, saved under curriculum_ui, restored, and never synced', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  const w = h.writes();
  h.run("setSectionOpen('books', true); setSectionOpen('clusters', true); setSectionOpen('nope', true)");
  assert.equal(h.writes() - w, 2, 'the unknown key writes nothing');
  assert.deepEqual(JSON.parse(h.storage.curriculum_ui).sections, { books: true, streak: false, clusters: true });
  let html = h.run('renderThisWeek()');
  assert.match(sectionTag(html, 'books'), /data-rendered-open="1" open>/);
  assert.ok(!/\sopen>/.test(sectionTag(html, 'streak')));
  const r = load({ now: SEP, state: lapsedReader(), ui: h.storage.curriculum_ui });
  assert.deepEqual(r.json('S.sections'), { books: true, streak: false, clusters: true });
  html = r.run('renderThisWeek()');
  assert.match(sectionTag(html, 'clusters'), /\sopen>/);
  r.run("setSectionOpen('books', false); savePersistent(); exportState()");
  assert.equal(JSON.parse(r.storage.curriculum_ui).sections.books, false);
  for (const blob of [r.run('JSON.stringify(statePayload())'), r.exported[0], r.storage.curriculum_v4_state]) {
    assert.ok(!blob.includes('"sections"'));
  }
});

test('This Week sections: junk in the saved view state falls back to closed', () => {
  for (const sections of ['open', 7, null, [], { books: 'yes', streak: 1, clusters: null, extra: true }]) {
    const h = load({ ui: { tab: 'this-week', sections } });
    assert.deepEqual(h.json('S.sections'), { books: false, streak: false, clusters: false }, JSON.stringify(sections));
    h.run('render()');
    assert.deepEqual(h.errors, []);
  }
  assert.deepEqual(load({ ui: { tab: 'log' } }).json('S.sections'), { books: false, streak: false, clusters: false }, 'a v29 view state has no sections');
});

test('Books in play with nothing active or upcoming says so; the Now & Shelf auto-open rule is unchanged', () => {
  const h = load({ now: SEP, state: lapsedReader() });
  h.run('shelveBooks(getShelfLists().inPlan)');
  const html = h.run('renderThisWeek()');
  assert.ok(html.includes('No books active or starting in the next 4 weeks.'));
  assert.match(html, /id="shelf-details"[^>]*\sopen>/, 'nothing in play: the shelf opens by itself');
  assert.ok(html.includes('Nothing in play this week'));
});
