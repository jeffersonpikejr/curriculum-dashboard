// The game layer: XP, levels, streaks and freezes (pure, imported natively),
// FSRS scheduling through the adapter, and the session engine (queue, grading,
// quests, undo, your own cards) booted through the harness.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader } = require('./fixtures/builders');

const NOV = '2026-11-29T12:00:00'; // week 6-W4
const MAY = '2026-05-20T12:00:00'; // week 0-W3
const xp = () => import('../js/game/xp.js');
const srs = () => import('../js/game/srs.js');

// ── XP, levels ──

test('levels: thresholds are 50·n·(n-1), and levelInfo inverts them exactly', async () => {
  const { xpForLevel, levelInfo, levelTitle, LEVEL_TITLES } = await xp();
  assert.deepEqual([1, 2, 3, 4, 5, 10, 20].map(xpForLevel), [0, 100, 300, 600, 1000, 4500, 19000]);
  for (let n = 1; n <= 40; n++) {
    assert.equal(levelInfo(xpForLevel(n)).level, n);
    if (n > 1) assert.equal(levelInfo(xpForLevel(n) - 1).level, n - 1);
  }
  const i = levelInfo(450);
  assert.deepEqual([i.level, i.into, i.span, i.toNext], [3, 150, 300, 150]);
  assert.equal(levelInfo(-5).level, 1);
  assert.equal(levelInfo(NaN).xp, 0);
  assert.equal(LEVEL_TITLES.length, 20);
  assert.equal(levelTitle(1), 'Novice');
  assert.equal(levelTitle(20), 'Polymath');
  assert.equal(levelTitle(23), 'Polymath +3');
});

test('review XP: a hit pays 10 times the combo multiplier (capped at x2), a miss pays 4', async () => {
  const { reviewXp, comboMultiplier, readingXp } = await xp();
  assert.deepEqual([1, 2, 3, 6, 11, 50].map(comboMultiplier).map(m => +m.toFixed(1)), [1, 1.1, 1.2, 1.5, 2, 2]);
  assert.deepEqual([1, 2, 11, 99].map(c => reviewXp(true, c)), [10, 11, 20, 20]);
  assert.equal(reviewXp(false, 12), 4);
  assert.deepEqual([0, 1, 5, 20, 60, 500].map(readingXp), [0, 10, 10, 40, 120, 120]);
});

test('streak: consecutive goal days extend it, a gap resets it, and it reads 0 once it has lapsed', async () => {
  const { defaultGame, awardXp, streakStatus } = await xp();
  const g = defaultGame();
  assert.equal(awardXp(g, '2026-11-01', 60).goalHit, false);
  assert.equal(streakStatus(g, '2026-11-01').count, 0);
  const hit = awardXp(g, '2026-11-01', 40);
  assert.deepEqual([hit.goalHit, hit.streak], [true, 1]);
  assert.equal(awardXp(g, '2026-11-01', 500).goalHit, false, 'the goal is hit once a day');
  awardXp(g, '2026-11-02', 100);
  assert.equal(g.streak.count, 2);
  assert.deepEqual(streakStatus(g, '2026-11-02'), { count: 2, doneToday: true, atRisk: false, freezes: 0, covered: 0 });
  assert.deepEqual(streakStatus(g, '2026-11-03'), { count: 2, doneToday: false, atRisk: true, freezes: 0, covered: 0 });
  assert.equal(streakStatus(g, '2026-11-04').count, 0, 'a missed day with no freeze ends it');
  assert.equal(awardXp(g, '2026-11-04', 100).streak, 1);
  assert.equal(g.streak.best, 2);
});

test('streak freeze: earned every 7 days (max 2), spent on missed days, and recorded', async () => {
  const { defaultGame, awardXp, streakStatus, addDays, MAX_FREEZES } = await xp();
  const g = defaultGame();
  let day = '2026-10-01';
  let earned = 0;
  for (let i = 0; i < 21; i++) { if (awardXp(g, day, 100).freezeEarned) earned++; day = addDays(day, 1); }
  assert.equal(g.streak.count, 21);
  assert.equal(earned, MAX_FREEZES);
  assert.equal(g.streak.freezes, 2);
  // Miss two days (Oct 22, 23), come back on the 24th.
  assert.deepEqual(streakStatus(g, '2026-10-24'), { count: 21, doneToday: false, atRisk: true, freezes: 2, covered: 2 });
  const back = awardXp(g, '2026-10-24', 100);
  assert.deepEqual([back.streak, back.freezeUsed, g.streak.freezes], [22, 2, 0]);
  assert.deepEqual(g.streak.frozen, ['2026-10-22', '2026-10-23']);
  // Miss one more with nothing banked: it resets.
  assert.equal(streakStatus(g, '2026-10-26').count, 0);
  assert.equal(awardXp(g, '2026-10-26', 100).streak, 1);
  assert.equal(g.streak.best, 22);
});

test('addDays and dayDiff use the local calendar across month, year and DST edges', async () => {
  const { addDays, dayDiff } = await xp();
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-08', 1), '2026-03-09');
  assert.equal(addDays('2026-11-01', -1), '2026-10-31');
  assert.equal(dayDiff('2026-10-30', '2026-11-02'), 3);
  assert.equal(dayDiff('2026-11-02', '2026-10-30'), -3);
});

test('retroactive XP and badges', async () => {
  const { retroactiveXp, grantBadges, defaultGame, BADGES } = await xp();
  assert.deepEqual(retroactiveXp({}), { pages: 0, deliverables: 0, books: 0, total: 0 });
  assert.equal(retroactiveXp({ sessions: [{ pagesRead: 10 }, { pagesRead: '5' }, { pagesRead: -3 }, null], deliverablesDone: { a: true, b: false }, bookCompleted: { x: true } }).total, 15 * 2 + 50 + 200);
  assert.equal(new Set(BADGES.map(b => b.id)).size, BADGES.length);
  const g = defaultGame();
  const c = { reviews: 100, streak: 7, bestCombo: 10, custom: 1, quests: 1, level: 5, mature: 0, perfect: false };
  const got = grantBadges(g, c, 1).map(b => b.id).sort();
  assert.deepEqual(got, ['combo10', 'first', 'lvl5', 'own1', 'quest1', 'r100', 's3', 's7']);
  assert.deepEqual(grantBadges(g, c, 2), [], 'a badge is granted once');
});

// ── FSRS ──

test('FSRS adapter: a new card learns in minutes, graduates to days, and intervals grow', async () => {
  const { rate, preview, isLearning, isReview, isMature, intervalLabel, retrievability } = await srs();
  const t0 = Date.parse(NOV);
  const p = preview(null, t0);
  assert.deepEqual(Object.values(p).map(x => x.label), ['1m', '6m', '10m', '6d']);
  let e = rate(null, 3, t0);
  assert.ok(isLearning(e) && e.d - t0 === 10 * 60000);
  e = rate(e, 3, e.d);
  assert.ok(isReview(e) && e.sd >= 1, 'graduated to a day-scale interval');
  let last = e.sd;
  for (let i = 0; i < 4; i++) { e = rate(e, 3, e.d); assert.ok(e.sd > last, `interval grew ${last} -> ${e.sd}`); last = e.sd; }
  assert.ok(isMature(e) && e.r === 6 && e.l === 0);
  assert.ok(Math.abs(retrievability(e, e.d) - 0.9) < 0.03, 'due when recall is about the 90% target');
  const lapsed = rate(e, 1, e.d);
  assert.ok(isLearning(lapsed) && lapsed.l === 1 && lapsed.s < e.s, 'a lapse relearns and cuts stability');
  assert.deepEqual([30e3, 9 * 6e4, 5 * 36e5, 3 * 864e5, 45 * 864e5, 400 * 864e5].map(intervalLabel), ['<1m', '9m', '5h', '3d', '1.5mo', '1.1y']);
});

test('FSRS adapter: deterministic, keeps the suspended flag, and a higher target shortens intervals', async () => {
  const { rate } = await srs();
  const t0 = Date.parse(NOV);
  const run = retention => { let e = rate(null, 3, t0, retention); for (let i = 0; i < 4; i++) e = rate(e, 3, e.d, retention); return e; };
  assert.deepEqual(run(0.9), run(0.9));
  assert.ok(run(0.95).sd < run(0.9).sd && run(0.9).sd < run(0.85).sd);
  const done = run(0.9);
  assert.equal(rate({ ...done, x: true }, 3, done.d).x, true);
  assert.doesNotThrow(() => rate(done, 3, done.lr - 86400000), 'a clock that went backwards still grades');
});

// ── The session engine ──

const firstRecall = h => h.json("buildQueue().find(q => q.type === 'recall').id");

test('library: plan cards unlock by curriculum week; source cards only once you have read the source', () => {
  const may = load({ now: MAY, state: defaults() });
  const nov = load({ now: NOV, state: defaults() });
  const plan = h => h.run("allCards().filter(c => c.gate === 'plan' && isUnlocked(c)).length");
  assert.ok(plan(may) > 10 && plan(may) < plan(nov), `${plan(may)} then ${plan(nov)}`);
  assert.equal(may.run('allCards().length'), nov.run('allCards().length'));
  assert.equal(nov.run('new Set(allCards().map(c => c.id)).size'), nov.run('allCards().length'));
  // Why We Sleep is on the plan for November, but nothing says it has been read: the calendar alone no longer deals it.
  assert.equal(nov.run("isUnlocked(cardById('c:two-process'))"), false);
  nov.run("setSource('r:why-we-sleep', true)");
  assert.equal(nov.run("isUnlocked(cardById('c:two-process'))"), true);
  assert.equal(may.run("setSource('r:why-we-sleep', true); isUnlocked(cardById('c:two-process'))"), true, 'switched on early, it is dealt early');
});

test('queue: a first day deals the new-card allowance plus today\'s challenges, mixed in', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  const q = h.json('buildQueue().map(x => ({ id: x.id, type: x.type, phase: x.phase }))');
  const offers = h.json('getHomework().offers.map(c => c.id)');
  assert.equal(q.filter(x => x.phase === 'new').length, 8);
  assert.deepEqual(q.filter(x => x.type === 'quest').map(x => x.id), offers);
  assert.ok(offers.length >= 1);
  assert.equal(q.findIndex(x => x.type === 'quest'), 3, 'the first challenge comes after three recall cards');
  assert.equal(new Set(q.map(x => x.id)).size, q.length);
  assert.deepEqual(h.json('buildQueue().map(x => x.id)'), q.map(x => x.id), 'rebuilding changes nothing');
});

test('queue: a challenge reaches the top after three recall cards, and the next one three cards later', () => {
  const h = load({ now: MAY, state: defaults() }); // several challenges this week
  const offers = h.json('getHomework().offers.map(c => c.id)');
  assert.ok(offers.length >= 3);
  const top = () => h.json('buildQueue()[0]');
  for (let i = 0; i < 3; i++) { assert.equal(top().type, 'recall', `card ${i + 1}`); h.run('gradeCard(buildQueue()[0].id, 3)'); }
  assert.deepEqual([top().type, top().id], ['quest', offers[0]], 'rebuilding the queue must not push the challenge back');
  h.run(`acceptQuest(${JSON.stringify(offers[0])})`);
  for (let i = 0; i < 3; i++) { assert.equal(top().type, 'recall'); h.run('gradeCard(buildQueue()[0].id, 3)'); }
  assert.deepEqual([top().type, top().id], ['quest', offers[1]]);
  h.run(`deferQuest(${JSON.stringify(offers[1])})`);
  assert.equal(top().type, 'recall');
  // Undo puts the challenge straight back on top.
  h.run('undoLast()');
  assert.deepEqual([top().type, top().id], ['quest', offers[1]]);
});

test('grading: FSRS reschedules, XP and the combo move, one save, and the card leaves the queue', () => {
  const h = load({ now: NOV, state: defaults() });
  const id = firstRecall(h);
  const w = h.writes();
  const r = h.json(`gradeCard(${JSON.stringify(id)}, 3)`);
  assert.equal(h.writes() - w, 1);
  assert.deepEqual([r.ok, r.xp, r.combo, r.isNew, r.remembered, r.next], [true, 10, 1, true, true, '10m']);
  assert.equal(h.run('P.game.xp'), 10);
  assert.deepEqual(h.json("P.game.days['2026-11-29']"), { xp: 10, n: 1, ok: 1, nu: 1, q: 0 });
  assert.ok(!h.json('buildQueue().map(x => x.id)').includes(id), 'it is learning, due in 10 minutes');
  const id2 = firstRecall(h);
  assert.equal(h.json(`gradeCard(${JSON.stringify(id2)}, 4)`).xp, 11, 'second hit in a row: x1.1');
  const id3 = firstRecall(h);
  const miss = h.json(`gradeCard(${JSON.stringify(id3)}, 1)`);
  assert.deepEqual([miss.xp, miss.combo, miss.remembered], [4, 0, false]);
  assert.equal(h.run('P.game.bestCombo'), 2);
  assert.deepEqual(h.json('gradeCard("nope", 3)'), { ok: false });
  assert.deepEqual(h.json(`gradeCard(${JSON.stringify(id)}, 7)`), { ok: false });
});

test('queue: a card graded Again returns when its step is due, ahead of everything else', () => {
  const h = load({ now: NOV, state: defaults() });
  const id = firstRecall(h);
  h.run(`gradeCard(${JSON.stringify(id)}, 1)`);
  assert.ok(!h.json('buildQueue().map(x => x.id)').includes(id));
  h.setNow('2026-11-29T12:01:30');
  const q = h.json('buildQueue().map(x => ({ id: x.id, phase: x.phase }))');
  assert.deepEqual(q[0], { id, phase: 'learning' });
});

test('queue: with nothing else left, a learning card due within 20 minutes is shown rather than waited for', () => {
  const h = load({ now: NOV, state: defaults() });
  h.run('P.game.newPerDay = 1; shelveBooks(getShelfLists().inPlan)');
  h.run("getHomework().offers.forEach(c => deferCard(c.id))");
  const q = h.json('buildQueue().map(x => x.id)');
  assert.equal(q.length, 1);
  h.run(`gradeCard(${JSON.stringify(q[0])}, 3)`);
  assert.deepEqual(h.json('buildQueue().map(x => x.id)'), q, 'learn-ahead');
  h.run(`gradeCard(${JSON.stringify(q[0])}, 3)`);
  assert.deepEqual(h.json('buildQueue()'), [], 'graduated: gone until its day');
  const up = h.json('comingUp()');
  assert.equal(up.nextLearn, 0);
  assert.ok(up.later + up.dueTomorrow === 1 && up.unlockedNew > 50);
});

test('queue: reviews come due by local day, and the daily new allowance is spent, not refilled', () => {
  const h = load({ now: NOV, state: defaults() });
  h.run("shelveBooks(getShelfLists().inPlan); getHomework().offers.forEach(c => deferCard(c.id))");
  let guard = 0;
  while (h.run('buildQueue().length') && guard++ < 60) h.run('gradeCard(buildQueue()[0].id, 3)');
  assert.equal(h.run("P.game.days['2026-11-29'].nu"), 8);
  assert.equal(h.run("buildQueue().filter(q => q.phase === 'new').length"), 0, 'no ninth new card today');
  const state = h.storage.curriculum_v4_state;
  const next = load({ now: '2026-12-01T07:00:00', state });
  const q = next.json("buildQueue().filter(x => x.type === 'recall').map(x => x.phase)");
  assert.equal(q.filter(p => p === 'review').length, 8, 'all eight are due two mornings later, whatever the hour');
  assert.equal(q.filter(p => p === 'new').length, 8);
  assert.deepEqual(q.slice(0, 3), ['review', 'review', 'new'], 'one new card after every two reviews');
});

test('bonus rounds: more new cards on request, and reviews pulled ahead', () => {
  const h = load({ now: NOV, state: defaults() });
  h.run("shelveBooks(getShelfLists().inPlan); getHomework().offers.forEach(c => deferCard(c.id))");
  let guard = 0;
  while (h.run('buildQueue().length') && guard++ < 60) h.run('gradeCard(buildQueue()[0].id, 3)');
  assert.equal(h.run('addBonusNew(5)'), 5);
  assert.equal(h.run("buildQueue().filter(q => q.phase === 'new').length"), 5);
  while (h.run('buildQueue().length') && guard++ < 120) h.run('gradeCard(buildQueue()[0].id, 3)');
  assert.equal(h.run('reviewAhead(4)'), 4);
  assert.equal(h.run("buildQueue().filter(q => q.phase === 'review').length"), 4);
  h.run('gradeCard(buildQueue()[0].id, 3)');
  assert.equal(h.run('buildQueue().length'), 3, 'an early review is done once');
});

test('quests: accept pays 5 and parks the card, finishing a reading quest logs the pages and pays per page', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  const q = h.json('getHomework().offers[0]');
  assert.equal(q.kind, 'read');
  const base = h.run('P.game.xp'); // the lapsed reader's retroactive XP
  const acc = h.json(`acceptQuest(${JSON.stringify(q.id)})`);
  assert.deepEqual([acc.ok, acc.xp], [true, 5]);
  assert.ok(!h.json('buildQueue().map(x => x.id)').includes(q.id), 'accepted: out of the deck');
  assert.deepEqual(h.json('getHomework().quests.map(c => c.id)'), [q.id]);
  const sessions = h.run('P.sessions.length');
  const done = h.json(`completeQuest(${JSON.stringify(q.id)}, ${q.current + 12})`);
  assert.deepEqual([done.ok, done.xp], [true, 24]);
  assert.equal(h.run('P.sessions.length'), sessions + 1);
  assert.equal(h.run(`getCurrentPage(${JSON.stringify(q.key)})`), q.current + 12);
  assert.deepEqual(h.json('getHomework().quests'), []);
  assert.equal(h.run("P.game.days['2026-11-29'].q"), 1);
  assert.equal(h.run('P.game.xp'), base + 5 + 24);
  assert.equal(h.json(`completeQuest(${JSON.stringify(q.id)}, 999)`).ok, false, 'already logged today');
});

test('quests: a practice quest pays once ever; defer pays nothing and costs nothing; yesterday\'s accept expires', () => {
  const h = load({ now: MAY, state: defaults() });
  const del = h.json("getHomework().offers.find(c => c.kind === 'del')");
  assert.equal(h.json(`deferQuest(${JSON.stringify(del.id)})`).xp, 0);
  assert.equal(h.run('P.game.xp'), 0);
  h.run('undoLast()');
  const done = h.json(`completeQuest(${JSON.stringify(del.id)})`);
  assert.equal(done.xp, 50);
  assert.equal(h.run(`P.deliverablesDone[${JSON.stringify(del.key)}]`), true);
  h.run(`P.deliverablesDone[${JSON.stringify(del.key)}] = false`);
  assert.equal(h.json(`completeQuest(${JSON.stringify(del.id)})`).xp, 0, 'un-tick and re-tick does not pay again');
  const other = h.json("getHomework().offers.find(c => c.kind === 'del')");
  h.run(`acceptQuest(${JSON.stringify(other.id)})`);
  const tomorrow = load({ now: '2026-05-21T09:00:00', state: h.storage.curriculum_v4_state });
  assert.ok(tomorrow.json('getHomework().offers.map(c => c.id)').includes(other.id), 'an unfinished quest is offered again');
  assert.deepEqual(tomorrow.json('getHomework().quests'), []);
});

test('credit outside the deck: Log Session pages and a ticked deliverable earn the same, without a second save', () => {
  const h = load({ now: NOV, state: defaults() });
  const w = h.writes();
  assert.equal(h.json('creditReading(30)').xp, 60);
  assert.equal(h.json('creditDeliverable("7-A-0-W1")').xp, 50);
  assert.equal(h.json('creditDeliverable("7-A-0-W1")').xp, 0);
  assert.equal(h.writes(), w, 'the caller saves');
  assert.equal(h.run('P.game.xp'), 110);
});

test('undo: reverses the last grade, quest move or added card, exactly, one deep', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  const snap = () => JSON.stringify([h.json('P.game'), h.json('P.srs'), h.json('P.customCards'), h.json('P.sessions'), h.json('P.cardDefers'), h.json('P.deliverablesDone'), h.json('RUN')]);
  const check = (label, action) => {
    const before = snap();
    assert.equal(h.run('canUndo()'), false, label);
    h.run(action);
    assert.notEqual(snap(), before, `${label}: the action did something`);
    assert.equal(h.json('undoLast()').ok, true, label);
    assert.equal(snap(), before, label);
    assert.equal(h.json('undoLast()').ok, false, `${label}: one deep`);
  };
  check('grade', `gradeCard(${JSON.stringify(firstRecall(h))}, 3)`);
  const q = h.json('getHomework().offers[0]');
  check('accept', `acceptQuest(${JSON.stringify(q.id)})`);
  check('defer', `deferQuest(${JSON.stringify(q.id)})`);
  check('finish reading', `completeQuest(${JSON.stringify(q.id)}, ${q.current + 9})`);
  check('add card', "addCustomCard('Q?', 'A', 2, true)");
  h.run(`gradeCard(${JSON.stringify(firstRecall(h))}, 3)`);
  const second = firstRecall(h);
  h.run(`gradeCard(${JSON.stringify(second)}, 1)`);
  assert.equal(h.json('undoLast()').id, second, 'only the most recent action is undone');
  assert.equal(h.run('RUN.combo'), 1);
});

test('your own cards: dealt at once past the daily limit, editable, suspendable, deletable', () => {
  const h = load({ now: NOV, state: defaults() });
  h.run('P.game.newPerDay = 0');
  assert.equal(h.run("buildQueue().filter(q => q.type === 'recall').length"), 0);
  assert.deepEqual(h.json("addCustomCard('  ', 'A', 2)"), { ok: false, msg: 'Add a question', xp: 0 });
  assert.equal(h.json("addCustomCard('Q', '', 2)").msg, 'Add an answer');
  const one = h.json("addCustomCard(' What is PoS? ', 'Probability of success', 2)");
  assert.deepEqual([one.ok, one.xp, one.ids.length], [true, 5, 1]);
  const two = h.json("addCustomCard('rNPV', 'risk-adjusted NPV', 2, true)");
  assert.equal(two.ids.length, 2);
  const q = h.json("buildQueue().filter(x => x.type === 'recall').map(x => x.card)");
  assert.deepEqual(q.map(c => c.front), ['What is PoS?', 'rNPV', 'risk-adjusted NPV']);
  assert.equal(q[0].kicker, 'Drug Dev · Your card');
  assert.equal(h.run(`updateCustomCard(${JSON.stringify(one.ids[0])}, 'PoS?', 'Probability of success', 0)`), true);
  assert.equal(h.run(`cardById(${JSON.stringify(one.ids[0])}).kicker`), 'General · Your card');
  h.run(`setSuspended(${JSON.stringify(one.ids[0])}, true)`);
  assert.equal(h.run("buildQueue().filter(x => x.type === 'recall').length"), 2);
  h.run(`setSuspended(${JSON.stringify(one.ids[0])}, false)`);
  assert.equal(h.run("buildQueue().filter(x => x.type === 'recall').length"), 3);
  assert.equal(h.run(`P.srs[${JSON.stringify(one.ids[0])}]`), undefined, 'un-suspending a never-seen card leaves no trace');
  h.run(`gradeCard(${JSON.stringify(two.ids[0])}, 3)`);
  assert.equal(h.run(`deleteCustomCard(${JSON.stringify(two.ids[0])})`), true);
  assert.equal(h.run(`P.srs[${JSON.stringify(two.ids[0])}]`), undefined);
  assert.equal(h.run('P.customCards.length'), 2);
  for (let i = 0; i < 12; i++) h.run(`addCustomCard('q${i}', 'a', 0)`);
  assert.equal(h.run("P.game.days['2026-11-29'].xp"), 10 + 50, 'writing cards pays for the first ten a day');
});

test('settings, HUD numbers and the progress figures', () => {
  const h = load({ now: NOV, state: defaults() });
  assert.equal(h.run("setGameSetting('goal', 50)"), true);
  assert.equal(h.run("setGameSetting('retention', 0.5)"), false);
  assert.equal(h.run("setGameSetting('nonsense', 1)"), false);
  for (let i = 0; i < 5; i++) h.run('gradeCard(buildQueue().find(q => q.type === "recall").id, 3)');
  const hud = h.json('hudState()');
  assert.deepEqual([hud.goal.xp, hud.goal.target, hud.goal.met, hud.streak.count, hud.streak.doneToday, hud.combo], [60, 50, true, 1, true, 5]);
  assert.equal(h.json('retentionRate(30)'), 1);
  assert.equal(h.json('reviewForecast(7)').reduce((n, d) => n + d.n, 0), 5);
  const mastery = h.json('topicMastery()');
  assert.equal(mastery.length, 10);
  assert.equal(mastery.reduce((n, m) => n + m.seen, 0), 5);
  assert.ok(mastery.every(m => m.total > 0 && m.mature === 0));
  const lib = h.json('libraryCounts()');
  assert.deepEqual([lib.seen, lib.learning, lib.mature, lib.own], [5, 5, 0, 0]);
  assert.ok(lib.total > 300 && lib.locked > 0);
  assert.deepEqual(h.json('finishRun().perfect'), false, 'a clean sheet needs ten cards');
});

test('archive: a card leaves the deck with its memory kept, undo returns it exactly, and the library lists it as Archived', () => {
  const h = load({ now: NOV, state: defaults() });
  const inQueue = id => h.run(`buildQueue().some(q => q.id === ${JSON.stringify(id)})`);
  // A card already studied.
  const seen = firstRecall(h);
  h.run(`gradeCard(${JSON.stringify(seen)}, 3)`);
  h.setNow('2026-11-29T12:20:00');
  assert.equal(inQueue(seen), true, 'its learning step is due');
  const memory = h.json(`P.srs[${JSON.stringify(seen)}]`);
  const game = h.json('P.game');
  const w = h.writes();
  assert.deepEqual(h.json(`archiveCard(${JSON.stringify(seen)})`), { ok: true, id: seen });
  assert.equal(h.writes() - w, 1, 'one save');
  assert.equal(inQueue(seen), false);
  assert.deepEqual(h.json(`P.srs[${JSON.stringify(seen)}]`), { ...memory, x: true }, 'memory kept, flagged archived');
  assert.deepEqual(h.json('P.game'), game, 'no XP, no grade, the combo untouched');
  assert.equal(h.run(`statusLabel(P.srs[${JSON.stringify(seen)}], Date.now())`), 'Archived');
  assert.equal(h.json('libraryCounts().suspended'), 1);
  h.run("S.tab = 'cards'; S.cardFilter = 'suspended'");
  assert.match(h.run('cardsHtml()'), /lib-status st-off">Archived</);
  assert.ok(h.run('cardsHtml()').includes('>Archived</button>'), 'the filter is called Archived');
  assert.equal(h.json('undoLast()').id, seen);
  assert.deepEqual(h.json(`P.srs[${JSON.stringify(seen)}]`), memory, 'undo restores it exactly');
  assert.equal(inQueue(seen), true);
  // A card never seen: archiving parks it, undo leaves no trace.
  const fresh = h.json("buildQueue().find(q => q.phase === 'new').id");
  h.run(`archiveCard(${JSON.stringify(fresh)})`);
  assert.equal(inQueue(fresh), false);
  assert.equal(h.run(`P.srs[${JSON.stringify(fresh)}].x`), true);
  h.run('undoLast()');
  assert.equal(h.run(`P.srs[${JSON.stringify(fresh)}]`), undefined);
  // Bring back from the library.
  h.run(`archiveCard(${JSON.stringify(seen)}); setSuspended(${JSON.stringify(seen)}, false)`);
  assert.equal(inQueue(seen), true);
});

test('archive: every recall card carries it on its back, beside the way back to the question', () => {
  const h = load({ now: NOV, state: defaults(), view: 'deck' });
  for (const id of [firstRecall(h), 'tracks:7']) {
    const html = h.run(`recallHtml(cardById(${JSON.stringify(id)}), 'new')`);
    const back = html.slice(html.indexOf('face face-back'));
    assert.match(back, new RegExp(`data-archive="${id}"[^>]*>Archive</button><span>Tap to turn back</span>`));
    assert.ok(html.includes('stamp stamp-archive'));
    assert.ok(!html.slice(0, html.indexOf('face face-back')).includes('data-archive'), 'not on the front');
  }
});
