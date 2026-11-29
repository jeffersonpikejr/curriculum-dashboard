// v28 Now & Shelf (council P1-3): the shelve flag, its exclusions, and the
// shelveBooks / planStartReading / startReading functions.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader, noon } = require('./fixtures/builders');

const NOW = '2026-09-23T12:00:00'; // curriculum week 4-W4, idx 20
const log = h => h.json('P.scheduleLog');

// ── State and guard ──

test('bookShelved defaults to {} and rides the gist payload and the export', () => {
  const h = load({ state: defaults() });
  assert.deepEqual(h.json('P.bookShelved'), {});
  h.run("shelveBooks(['friedman'])");
  assert.deepEqual(h.json('statePayload().bookShelved'), { friedman: true });
  h.run('exportState()');
  assert.deepEqual(JSON.parse(h.exported[0]).bookShelved, { friedman: true });
});

test('the guard repairs null, strings, numbers and arrays, and the repaired shelf persists', () => {
  for (const bad of [null, 'x', 7, []]) {
    const h = load({ state: { bookShelved: bad } });
    assert.deepEqual(h.json('P.bookShelved'), {}, `bookShelved=${JSON.stringify(bad)}`);
  }
  const a = load({ state: { bookShelved: [] } });
  a.run("shelveBooks(['friedman'])");
  const b = load({ state: a.storage.curriculum_v4_state });
  assert.equal(b.run("isBookShelved('friedman')"), true, 'a key set after an array was repaired survives a reload');
});

test('only the value true counts as shelved', () => {
  const h = load({ state: { bookShelved: { friedman: 'yes', 'raps-guidance': 1, 'make-it-stick': true } } });
  assert.equal(h.run("isBookShelved('friedman')"), false);
  assert.equal(h.run("isBookShelved('raps-guidance')"), false);
  assert.equal(h.run("isBookShelved('make-it-stick')"), true);
});

test('pull and import keep the shelf; Reset clears it', async () => {
  const remote = { ...lapsedReader(), bookShelved: { mearsheimer: true } };
  const h = load({ state: { sync: { token: 't', gistId: 'g', lastKnownUpdatedAt: null } } });
  h.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-09-24T00:00:00Z', files: { 'state.json': { content: JSON.stringify(remote) } } }) }));
  await h.run('pullFromGist()');
  assert.equal(h.run("isBookShelved('mearsheimer')"), true, 'pull');
  const i = load({ state: defaults() });
  i.run(`importState({ text: ${JSON.stringify(JSON.stringify(remote))} })`);
  assert.equal(i.run("isBookShelved('mearsheimer')"), true, 'import');
  i.run('resetState()');
  assert.deepEqual(i.json('P.bookShelved'), {}, 'reset');
});

// ── Truth table ──

test('in-plan / shelved truth table: complete wins, unknown keys are ignored', () => {
  const h = load({ state: { bookCompleted: { 'outlive-cardio': true }, bookShelved: { 'outlive-cardio': true, friedman: true, ghost: true } } });
  assert.equal(h.run("isBookInPlan('outlive-cardio')"), false);
  assert.equal(h.run("isBookInPlan('friedman')"), false);
  assert.equal(h.run("isBookInPlan('raps-guidance')"), true);
  const lists = h.json('getShelfLists()');
  assert.ok(!lists.inPlan.includes('outlive-cardio') && !lists.shelved.includes('outlive-cardio'), 'a completed book is in neither list');
  assert.deepEqual(lists.shelved, ['friedman'], 'unknown keys never appear');
  assert.equal(lists.inPlan.length + lists.shelved.length, h.run('Object.keys(BOOK_PROGRESS).filter(k => !isBookComplete(k)).length'));
});

// ── Exclusions ──

test('shelving an overdue book removes it from active and from demand, by exactly its share', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  const before = h.json('getWeeklyDemand()');
  assert.ok(h.json('getActiveBookEntries().map(e => e[0])').includes('memory-craft'), 'memory-craft starts active (overdue)');
  const share = before.perBook['memory-craft'];
  h.run("shelveBooks(['memory-craft'])");
  assert.ok(!h.json('getActiveBookEntries().map(e => e[0])').includes('memory-craft'));
  assert.equal(h.run('getWeeklyDemand().total'), before.total - share);
});

test('the solver lists a shelved book in no output, even with a malformed override or 0 pages left', () => {
  const state = { ...lapsedReader(), bookShelved: { friedman: true, 'raps-guidance': true, 'fda-adaptive': true } };
  state.bookEndOverrides = { ...state.bookEndOverrides, 'raps-guidance': 'garbage' };
  state.bookProgress = { ...state.bookProgress, 'fda-adaptive': 30 };
  const h = load({ now: NOW, state });
  for (const cap of [10, 40, 120]) {
    const plan = h.json(`computeRebalancePlan({capacity:${cap}, capacitySource:'manual', locks:new Set()})`);
    const mentioned = JSON.stringify([plan.changes, plan.unresolved, plan.markDone, plan.invalid, plan.unchanged, plan.locked]);
    for (const k of ['friedman', 'raps-guidance', 'fda-adaptive']) assert.ok(!mentioned.includes(`"${k}"`), `cap ${cap}: ${k} appears in the plan`);
  }
});

test('a pinned shelved book passed as a lock is ignored', () => {
  const h = load({ now: NOW, state: { ...lapsedReader(), bookShelved: { 'bogdan-villiger': true } } });
  const free = h.json("computeRebalancePlan({capacity:40, capacitySource:'manual', locks:new Set()})");
  const locked = h.json("computeRebalancePlan({capacity:40, capacitySource:'manual', locks:new Set(['bogdan-villiger'])})");
  assert.equal(locked.locked.length, 0);
  assert.equal(locked.after, free.after);
  assert.equal(locked.peakWeekLoad, free.peakWeekLoad);
});

test('timeline overlays and the topic timeframe skip shelved books; formatBookSchedule says Shelved', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  const topic = h.run("BOOK_PROGRESS['bogdan-villiger'].topic");
  assert.ok(h.json(`[...getTopicBookActiveWeekKeys(${topic})]`).length > 0);
  h.run(`shelveBooks(Object.keys(BOOK_PROGRESS).filter(k => BOOK_PROGRESS[k].topic === ${topic}))`);
  assert.deepEqual(h.json(`[...getTopicBookActiveMonths(${topic})]`), []);
  assert.deepEqual(h.json(`[...getTopicBookActiveWeekKeys(${topic})]`), []);
  assert.deepEqual(h.json("formatBookSchedule('bogdan-villiger')"), { text: 'Shelved', drifted: false });
  assert.doesNotThrow(() => h.run(`getDerivedTopicTimeframe(T.find(t => t.id === ${topic}))`));
});

test('This Week: a shelved overdue book triggers no banner and no Read Now suggestion', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  const overdue = h.json(`getActiveBookEntries().map(e => e[0]).filter(k => weekIdx(getEndWeek(k)) < ${20})`);
  assert.ok(overdue.length > 0, 'fixture has overdue books');
  h.run(`shelveBooks(${JSON.stringify(overdue)})`);
  const html = h.run('renderThisWeek()');
  assert.ok(!html.includes('OVERDUE'), 'no overdue pill left');
  for (const k of overdue) {
    const title = h.run(`BOOK_PROGRESS[${JSON.stringify(k)}].title`);
    assert.ok(!/suggestion-title">([^<]*)/.exec(html) || !/suggestion-title">([^<]*)/.exec(html)[1].includes(title), `Read Now suggests shelved ${k}`);
  }
});

// ── shelveBooks ──

test('shelveBooks: flag set, pin cleared, dates untouched, one audit entry, one storage write', () => {
  const state = lapsedReader();
  state.autobalance = { ...state.autobalance, pinned: { friedman: true } };
  const h = load({ now: NOW, state });
  const dates = h.json("[getStartWeek('friedman'), getEndWeek('friedman')]");
  const w = h.writes();
  assert.equal(h.run("shelveBooks(['friedman'])"), 1);
  assert.equal(h.writes() - w, 1, 'exactly one storage write');
  assert.equal(h.run("isBookShelved('friedman')"), true);
  assert.equal(h.run("'friedman' in P.autobalance.pinned"), false, 'pin cleared');
  assert.deepEqual(h.json("[getStartWeek('friedman'), getEndWeek('friedman')]"), dates, 'dates untouched');
  const e = log(h)[0];
  assert.deepEqual([e.bookKey, e.field, e.from, e.to, e.source], ['friedman', 'shelf', 'now', 'shelf', 'shelf']);
  const w2 = h.writes();
  assert.equal(h.run("shelveBooks(['friedman', 'outlive-cardio', 'no-such-book'])"), 0, 'already shelved, complete, unknown: no-ops');
  assert.equal(h.writes(), w2, 'a no-op batch does not write');
});

test('Shelve all is one write and clears the last rebalance', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  assert.ok(h.run('P.autobalance.lastRun') !== null);
  const w = h.writes();
  const n = h.run('shelveBooks(getShelfLists().inPlan, { clearLastRun: true })');
  assert.equal(n, h.run('getShelfLists().shelved.length'));
  assert.equal(h.writes() - w, 1);
  assert.equal(h.run('P.autobalance.lastRun'), null);
  assert.equal(h.run('getActiveBookEntries().length'), 0);
});

// ── planStartReading / startReading ──

test('Start reading a fresh 200-pp book: start this week, 10 weeks at 20 pp/wk (default capacity 40)', () => {
  const h = load({ now: NOW, state: { bookShelved: { 'make-it-stick': true } } });
  const plan = h.json("startReading('make-it-stick')");
  assert.deepEqual([plan.start, plan.end, plan.lanePace, plan.weeks], ['4-W4', h.run('idxToWeekKey(29)'), 20, 10]);
  assert.equal(h.run("isBookShelved('make-it-stick')"), false);
  assert.deepEqual(h.json("[getStartWeek('make-it-stick'), getEndWeek('make-it-stick')]"), [plan.start, plan.end]);
  assert.ok(h.json('getActiveBookEntries().map(e => e[0])').includes('make-it-stick'));
  assert.ok(h.json('getWeeklyDemand()').perBook['make-it-stick'] <= 20, 'its own weekly share fits one lane');
  const sources = log(h).slice(0, 3).map(e => `${e.field}:${e.source}`);
  assert.deepEqual(sources.sort(), ['endWeek:shelf', 'shelf:shelf', 'startWeek:shelf']);
});

test('lane pace follows the capacity source: manual, measured, then the default', () => {
  const lane = state => load({ now: NOW, state }).run('readingLanePace()');
  assert.equal(lane({ autobalance: { capacityMode: 'manual', manualCapacity: 45 } }), 22);
  for (const bad of [0, -5, '40']) assert.equal(lane({ autobalance: { capacityMode: 'manual', manualCapacity: bad } }), 20, `manual ${JSON.stringify(bad)}`);
  const sessions = ['2026-09-02', '2026-09-09', '2026-09-16'].map(d => ({ ts: noon(d), bookKey: 'friedman', pagesRead: 50, durationMin: 0, notes: '' }));
  assert.equal(lane({ sessions }), Math.floor(Math.round(0.9 * 50) / 2), 'measured 45 -> lane 22');
});

test('an override equal to the data.js default is deleted, not stored', () => {
  // At 2026-07-15 (2-W3, idx 11) bogdan's default window is 2-W3..4-W4 (10 weeks).
  // With 200 pp left at 20 pp/wk the plan reproduces exactly that window.
  const h = load({ now: '2026-07-15T12:00:00', state: { bookProgress: { 'bogdan-villiger': 160 }, bookShelved: { 'bogdan-villiger': true } } });
  const plan = h.json("startReading('bogdan-villiger')");
  assert.deepEqual([plan.start, plan.end], ['2-W3', '4-W4']);
  assert.equal(h.run("'bogdan-villiger' in P.bookStartOverrides || 'bogdan-villiger' in P.bookEndOverrides"), false);
  assert.equal(h.run("hasScheduleOverride('bogdan-villiger')"), false);
});

test('0 pages left refuses with done; the horizon clamps the end; a future default start is pulled to now', () => {
  const done = load({ now: NOW, state: { bookProgress: { friedman: 80 }, bookShelved: { friedman: true } } });
  assert.equal(done.json("planStartReading('friedman')").refuse, 'done');

  const late = load({ now: '2027-06-10T12:00:00', state: { bookShelved: { mearsheimer: true } } });
  const p = late.json("planStartReading('mearsheimer')");
  assert.equal(p.end, '13-W4');
  assert.ok(late.run(`weekIdx(${JSON.stringify(p.start)}) <= weekIdx(${JSON.stringify(p.end)})`));

  const early = load({ now: '2026-05-01T12:00:00', state: { bookShelved: { 'bogdan-villiger': true } } });
  early.run("startReading('bogdan-villiger')");
  assert.equal(early.run("getStartWeek('bogdan-villiger')"), '0-W1');
  assert.ok(early.json('getActiveBookEntries().map(e => e[0])').includes('bogdan-villiger'));
});

test('a start already in this week writes no start audit entry', () => {
  const h = load({ now: NOW, state: { bookStartOverrides: { friedman: '4-W4' }, bookShelved: { friedman: true } } });
  const n = h.run('P.scheduleLog.length');
  h.run("startReading('friedman')");
  const added = log(h).slice(0, h.run('P.scheduleLog.length') - n).map(e => e.field);
  assert.ok(!added.includes('startWeek'), `entries: ${added}`);
  assert.ok(added.includes('shelf'));
});

test('refusals write nothing: stale week, unknown book, completed book, already-active book', () => {
  const cases = [
    // Sep 30 is still week 4-W4 (quartile week 4 runs day 22-31); Oct 2 is 5-W1.
    ['stale', h => h.setNow('2026-10-02T12:00:00'), "startReading('friedman')", 'stale'],
    ['unknown', () => {}, "startReading('no-such-book')", 'unknown'],
    ['complete', () => {}, "startReading('outlive-cardio')", 'complete'],
    ['active', () => {}, "startReading('make-it-stick')", 'active'],
  ];
  for (const [name, arrange, call, reason] of cases) {
    const h = load({ now: NOW, state: { ...lapsedReader(), bookShelved: { friedman: true } } });
    arrange(h);
    const snapshot = h.run('JSON.stringify(P)');
    const w = h.writes();
    assert.equal(h.json(call).refuse, reason, name);
    assert.equal(h.run('JSON.stringify(P)'), snapshot, `${name}: state changed`);
    assert.equal(h.writes(), w, `${name}: storage written`);
  }
});

// ── Interactions ──

test('logging on a shelved book counts, keeps it shelved, and COMPLETE wins; reopening returns it to the shelf', () => {
  const h = load({ now: NOW, state: { bookShelved: { friedman: true } } });
  h.run("logSession('friedman', 30, 0, '', '2026-09-22')");
  assert.equal(h.run("getCurrentPage('friedman')"), 30);
  assert.equal(h.run("isBookShelved('friedman')"), true);
  assert.ok(!h.json('getActiveBookEntries().map(e => e[0])').includes('friedman'));
  h.run("logSession('friedman', 50, 0, '', '2026-09-23')"); // finishes 80/80
  assert.equal(h.run("isBookComplete('friedman')"), true);
  assert.ok(!h.json('getShelfLists()').shelved.includes('friedman'), 'a finished book leaves the shelf list');
  h.run('deleteSession(P.sessions.length - 1)');
  assert.equal(h.run("isBookComplete('friedman')"), false);
  assert.ok(h.json('getShelfLists()').shelved.includes('friedman'), 'deleting the finishing session puts it back on the shelf');
});

test('the rebalance modal ignores a pinned shelved book, and undo tolerates shelved books', () => {
  const state = { ...lapsedReader(), bookShelved: { 'memory-craft': true } };
  state.autobalance = { ...state.autobalance, pinned: { 'memory-craft': true } };
  const h = load({ now: NOW, state });
  h.run("openModal('autobalance', {}); renderModal()");
  assert.equal(h.run("modalState.context.locks.has('memory-craft')"), false);
  h.run('closeModal()');
  assert.doesNotThrow(() => h.run('undoLastRebalance()'));
  assert.deepEqual(h.errors, []);
});

test('the audit log labels shelf moves and escapes gist-controlled fields', () => {
  const state = lapsedReader();
  state.scheduleLog = [
    { ts: noon('2026-09-20'), bookKey: 'friedman', field: 'shelf', from: 'now', to: 'shelf', source: 'shelf' },
    { ts: noon('2026-09-19'), bookKey: 'friedman', field: '<img src=x onerror=alert(1)>', from: null, to: null },
  ];
  state.sessions = [...state.sessions, { ts: noon('2026-09-18'), bookKey: '<img src=y onerror=alert(2)>', pagesRead: 1, durationMin: 0, notes: '' }];
  const h = load({ now: NOW, state });
  const html = h.run('renderLog()');
  assert.ok(html.includes('Moved to Shelf') && html.includes('📚 shelf'));
  assert.ok(!html.includes('<img src=x') && !html.includes('<img src=y'), 'raw markup must be escaped');
  assert.deepEqual(h.errors, []);
});

// ── UI (rendered HTML) ──

test('This Week shows the Now & Shelf panel with counts, one move per row, and previews', () => {
  const h = load({ now: NOW, state: { ...lapsedReader(), bookShelved: { mearsheimer: true, 'food-lab': true } } });
  const { inPlan, shelved } = h.json('getShelfLists()');
  const html = h.run('renderThisWeek()');
  assert.ok(html.includes(`Now ${inPlan.length} · Shelf ${shelved.length}`));
  assert.equal((html.match(/data-shelve="/g) || []).length >= inPlan.length, true, 'a Shelve button per in-plan row');
  assert.ok(html.includes('data-start-reading="mearsheimer"') && html.includes('would end'), 'shelved rows preview their landing');
  assert.ok(html.includes('data-shelve-all'), 'Shelve all offered');
  assert.ok(html.includes('caps deep reads at 2'), 'soft warning above 2 books in the plan');
});

test('the panel auto-opens while the plan is over-full or empty, and stays shut once right-sized', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  assert.ok(/id="shelf-details"[^>]*\sopen>/.test(h.run('renderThisWeek()')), 'open: 10 books in the plan');
  h.run('shelveBooks(getShelfLists().inPlan, { clearLastRun: true })');
  assert.ok(/id="shelf-details"[^>]*\sopen>/.test(h.run('renderThisWeek()')), 'open: nothing in play');
  h.run("startReading('make-it-stick'); startReading('friedman')");
  assert.ok(!/id="shelf-details"[^>]*\sopen>/.test(h.run('renderThisWeek()')), 'shut: 2 books in play');
  h.run('S.shelfOpen = true');
  assert.ok(/id="shelf-details"[^>]*\sopen>/.test(h.run('renderThisWeek()')), 'the user choice wins over auto');
});

test('the behind banner offers Right-size while the plan is over-full, and disappears after it', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  const before = h.run('renderThisWeek()');
  assert.ok(before.includes('rebalance-banner') && before.includes('data-shelf-open>📚 Right-size'));
  h.run("shelveBooks(getShelfLists().inPlan, { clearLastRun: true }); startReading('make-it-stick'); startReading('friedman')");
  assert.ok(!h.run('renderThisWeek()').includes('rebalance-banner'));
});

test('with nothing in play, This Week prompts for the next book and names what is coming up', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  h.run('shelveBooks(getShelfLists().inPlan)');
  const empty = h.run('renderThisWeek()');
  assert.ok(empty.includes('Nothing in play this week') && empty.includes('Pick your next book'));
  // Back in the plan but starting later (5-W3): still nothing active, so the
  // prompt names it as next up.
  h.run("delete P.bookShelved['raps-guidance']");
  assert.equal(h.run('getActiveBookEntries().length'), 0);
  const title = h.run("BOOK_PROGRESS['raps-guidance'].title");
  assert.ok(h.run('renderThisWeek()').includes(`Next up: <strong>${title}</strong> starts Oct 2026 W3`));
});

test('clusters for a topic whose unfinished books are all shelved leave This Week', () => {
  const h = load({ now: NOW, state: lapsedReader() });
  const before = h.run('getActiveClusters().length');
  assert.ok(before > 0, 'the fixture date has active clusters');
  h.run('shelveBooks(Object.keys(BOOK_PROGRESS).filter(k => BOOK_PROGRESS[k].topic === 2))');
  assert.ok(h.run('getActiveClusters().length') < before);
  const none = load({ now: NOW, state: lapsedReader() });
  assert.equal(none.run('getActiveClusters().length'), before, 'an empty shelf changes nothing');
});

test('a shelved card reads ON SHELF, has no weekly target, and offers Start reading instead of Shelve', () => {
  const h = load({ now: NOW, state: { ...lapsedReader(), bookShelved: { 'bogdan-villiger': true } } });
  const card = h.run("renderBookProgress('bogdan-villiger', BOOK_PROGRESS['bogdan-villiger'])");
  assert.ok(card.includes('ON SHELF') && card.includes('no deadline'));
  assert.ok(!card.includes('rp-bar-target') && !card.includes('OVERDUE'));
  assert.ok(card.includes('data-start-reading="bogdan-villiger"') && !card.includes('data-shelve="bogdan-villiger"'));
  const active = h.run("renderBookProgress('make-it-stick', BOOK_PROGRESS['make-it-stick'])");
  assert.ok(active.includes('data-shelve="make-it-stick"'), 'in-plan cards can be shelved');
});

test('the Rebalance modal notes the shelf; Log Session keeps shelved books, labelled', () => {
  const h = load({ now: NOW, state: { ...lapsedReader(), bookShelved: { mearsheimer: true } } });
  assert.ok(h.run("openModal('autobalance', {}); renderModal()").includes('Shelved (1): not scheduled'));
  h.run('closeModal()');
  assert.ok(h.run("openModal('log-session', {}); renderModal()").includes('· shelved</option>'));
});

for (const [name, shelf] of [['none', []], ['some', ['mearsheimer', 'food-lab', 'bogdan-villiger']], ['all', null]]) {
  test(`render smoke with ${name} shelved: every tab, zoom and modal, zero console.error`, () => {
    const h = load({ now: NOW, state: lapsedReader() });
    if (shelf === null) h.run('shelveBooks(getShelfLists().inPlan)'); else h.run(`shelveBooks(${JSON.stringify(shelf)})`);
    const tabs = ['this-week', 'timeline', 'log', ...h.run('T.map(t => "t" + t.id)')];
    for (const t of tabs) h.run(`S.tab=${JSON.stringify(t)}; render();`);
    for (const z of ['monthly', 'weekly']) for (let d = 1; d <= 5; d++) h.run(`S.tab='timeline'; S.zoom='${z}'; S.detail=${d}; render();`);
    for (const m of ['log-session', 'edit-book', 'data', 'sync', 'autobalance']) h.run(`openModal(${JSON.stringify(m)}, {book:'mearsheimer'}); renderModal(); closeModal();`);
    assert.deepEqual(h.errors, []);
  });
}
