// "What you've read": every built-in card is tied to the sources it tests,
// and is dealt only once they are switched on. The mapping is checked
// against data.js itself, so a reading or resource line added later that
// maps to nothing fails here instead of quietly slipping into the deck.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader } = require('./fixtures/builders');

const NOV = '2026-11-29T12:00:00';
const data = () => import('../js/data.js');
const src = () => import('../js/game/sources.js');

// ── the registry ──

test('registry: one source per reading (a book on two topic lists is one source), each named only by its own patterns', async () => {
  const d = await data(), S = await src();
  const reg = S.buildSources(d);
  for (const t of d.T) for (const r of t.readings) {
    const id = S.readingId(r);
    assert.ok(reg.byId.has(id), `${r.t}: no source`);
    assert.deepEqual(S.matchSources(`${S.bareTitle(r.t)} (${r.a})`, reg), [id], `${r.t} (${r.a}) should name exactly ${id}`);
  }
  for (const s of reg.list) assert.deepEqual(S.matchSources(`${s.title} (${s.author})`, reg), [s.id], `${s.id}: its own title`);
  assert.equal(reg.byId.get('r:prince').topic, 1, 'The Prince is on two lists: one source');
  assert.equal(new Set(reg.list.map(s => s.id)).size, reg.list.length);
  // Look-alikes stay apart.
  assert.deepEqual(S.matchSources('On Writing Well (Zinsser) ch.1-10', reg), ['r:on-writing-well']);
  assert.deepEqual(S.matchSources('On Writing Part 3-4', reg), ['r:on-writing']);
  assert.deepEqual(S.matchSources('Stewart, Allison & Johnson (2001)', reg), ['r:putting-a-price-on-biotechnology'], 'Allison the co-author is not Graham Allison');
  assert.deepEqual(S.matchSources('Orwell: selected essays', reg), ['r:orwell-essays']);
  assert.deepEqual(S.matchSources('Politics and the English Language (Orwell)', reg), ['r:politics-and-the-english-language']);
});

test('registry: every resource line in data.js names a source, unless it plainly is not one', async () => {
  const d = await data(), S = await src();
  const reg = S.buildSources(d);
  for (const t of d.T) for (const sub of t.subs) for (const w of sub.weeks) {
    const res = String(w.res || '').replace(/\s*✓/g, '').trim();
    const ids = S.matchSources(res, reg);
    assert.ok(ids.length || S.NOT_A_SOURCE.test(res), `${t.id}-${sub.l}-${w.wk}: "${res}" names no source. Add an alias in js/game/sources.js, or to NOT_A_SOURCE if it is not one`);
    assert.ok(!(ids.length && S.NOT_A_SOURCE.test(res)), `"${res}" is both a source and not one`);
    const ch = S.chaptersIn(res, ids, reg);
    if (ch) for (const [id, nums] of Object.entries(ch)) {
      const known = reg.byId.get(id).chapters.map(c => c.ch);
      for (const n of nums) assert.ok(known.includes(n), `${res}: ch.${n} is not a chapter of ${id}`);
    }
  }
});

test('registry: every concept card cites exactly one source, and every built-in card knows what it tests', async () => {
  const d = await data(), S = await src();
  const reg = S.buildSources(d);
  const { SEED_CARDS } = await import('../js/game/seed-cards.js');
  for (const [id, , , cite] of SEED_CARDS) assert.equal(S.matchSources(cite, reg).length, 1, `c:${id} cites "${cite}"`);
  const h = load({ now: NOV, state: defaults() });
  const cards = h.json('builtinCards().map(c => ({ id: c.id, kind: c.kind, gate: c.gate, sources: c.sources, del: c.del }))');
  for (const c of cards) {
    assert.ok(['plan', 'source', 'prompt'].includes(c.gate), `${c.id}: gate ${c.gate}`);
    if (c.gate === 'plan') assert.deepEqual(c.sources, [], c.id);
    if (c.gate === 'source') assert.ok(c.sources.length >= 1, `${c.id} tests nothing`);
    if (c.gate === 'prompt') assert.ok(c.sources.length || c.del, c.id);
  }
  assert.deepEqual(h.json("cardById('c:kind-wicked').sources"), ['r:range-why-generalists-triumph']);
  assert.deepEqual(h.json("cardById('c:mise').sources"), ['r:food-lab']);
  assert.equal(h.run("cardById('c:kind-wicked').kicker"), 'Greatness · Range (Epstein)', 'the front names the source');
  assert.deepEqual(h.json("cardById('chapter:friedman-8').chapters"), { 'r:fundamentals-of-clinical-trials': [8] });
});

test('chapters: a page count reaches the priority chapters in order; secondary chapters wait', async () => {
  const d = await data(), S = await src();
  const friedman = S.buildSources(d).byBook.get('friedman'); // 1 (18) 3 (18) 4 (13) 5 (26) 8 (5), then secondary
  const on = (page, done) => [...S.chaptersReached(friedman, page, done)].filter(e => e[1]).map(e => e[0]);
  assert.deepEqual(on(0, false), []);
  assert.deepEqual(on(1, false), [1]);
  assert.deepEqual(on(18, false), [1]);
  assert.deepEqual(on(19, false), [1, 3]);
  assert.deepEqual(on(46, false), [1, 3, 4]);
  assert.deepEqual(on(80, true), [1, 3, 4, 5, 8]);
});

// ── what is on, from the save ──

const onIds = h => h.json("[...sourceState()].filter(e => e[1].on).map(e => e[0]).sort()");

test('defaults: on only where the save shows you started: pages logged, a deliverable done, a ✓ on the list', () => {
  const h = load({ now: NOV, state: defaults() });
  assert.deepEqual(onIds(h), ['plan', 'r:anki-manual-supermemo-20-rules', 'r:fda-guidance-adaptive-designs', 'r:memory-craft', 'r:putting-a-price-on-biotechnology']);
  assert.deepEqual(h.json("['r:memory-craft', 'r:anki-manual-supermemo-20-rules', 'r:putting-a-price-on-biotechnology'].map(id => sourceState().get(id).why)"), ['pages', 'deliverable', 'listed']);
  const r = load({ now: NOV, state: lapsedReader() });
  const on = onIds(r);
  for (const id of ['r:make-it-stick', 'r:fundamentals-of-clinical-trials', 'r:outlive', 'r:story', 'r:tragedy-of-great-power-politics']) assert.ok(on.includes(id), id);
  for (const id of ['r:range-why-generalists-triumph', 'r:food-lab', 'r:salt-fat-acid-heat', 'r:why-we-sleep', 'r:raps-regulatory-affairs-fundamentals']) assert.ok(!on.includes(id), id);
  assert.equal(r.json("sourceState().get('r:outlive').why"), 'finished');
});

test('the deck never deals a built-in card whose source is off, however many new cards are allowed', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  h.run('P.game.newPerDay = 1000; P.game.reviewsPerDay = 9999');
  const ids = h.json("buildQueue().filter(q => q.type === 'recall').map(q => q.id)");
  assert.ok(ids.length > 60);
  const bad = h.json(`(() => { const st = sourceState(); return buildQueue().filter(q => q.card && q.card.sources && q.card.sources.some(id => !st.get(id).on)).map(q => q.id); })()`);
  assert.deepEqual(bad, []);
  assert.ok(!ids.some(id => /kind-wicked|sampling-period|range-why|food-lab|c:mise|c:maillard|c:sfah|two-process/.test(id)), 'no Range, Food Lab, Salt Fat Acid Heat or Why We Sleep');
  assert.ok(ids.includes('chapter:friedman-1') && !ids.includes('chapter:friedman-3'), 'Friedman at p.10: chapter 1 only');
});

test('switching a source on deals its cards (whatever the plan date); off sets them aside with their memory kept', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  h.run('P.game.newPerDay = 1000');
  const inQueue = id => h.run(`buildQueue().some(q => q.id === ${JSON.stringify(id)})`);
  assert.equal(inQueue('c:kind-wicked'), false);
  const on = h.json("setSource('r:range-why-generalists-triumph', true)");
  assert.equal(on.change, h.run("builtinCards().filter(c => (c.sources || []).includes('r:range-why-generalists-triumph') && isUnlocked(c)).length"));
  assert.equal(inQueue('c:kind-wicked'), true);
  h.run("gradeCard('c:kind-wicked', 3)");
  const memory = h.json("P.srs['c:kind-wicked']");
  h.setNow('2026-11-29T12:30:00');
  assert.equal(inQueue('c:kind-wicked'), true, 'learning step due again');
  h.run("setSource('r:range-why-generalists-triumph', false)");
  assert.equal(inQueue('c:kind-wicked'), false);
  assert.deepEqual(h.json("P.srs['c:kind-wicked']"), memory, 'set aside, not forgotten');
  assert.equal(h.json("comingUp().nextLearn"), 0, 'a set-aside card is not counted as coming back');
  h.run("setSource('r:range-why-generalists-triumph', true)");
  assert.equal(inQueue('c:kind-wicked'), true);
  assert.equal(JSON.parse(h.storage.curriculum_v4_state).game.sources['r:range-why-generalists-triumph'], true, 'saved, so it syncs');
});

test('a finished deliverable deals its free-recall card and switches its source on', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  assert.equal(h.run("isUnlocked(cardById('prompt:1-A-3-W1'))"), false, 'Range ch.1-6 block, Range unread');
  h.run("toggleDeliverable(1, 'A', '3-W1')");
  assert.equal(h.run("isUnlocked(cardById('prompt:1-A-3-W1'))"), true);
  assert.equal(h.json("sourceState().get('r:range-why-generalists-triumph').why"), 'deliverable');
  assert.equal(h.run("isUnlocked(cardById('c:kind-wicked'))"), true);
  // A block with no source at all (synthesis, execution) waits for its deliverable.
  assert.equal(h.run("isUnlocked(cardById('prompt:2-A-2-W3'))"), false, 'Integration: design a trial from scratch');
  h.run("toggleDeliverable(2, 'A', '2-W3')");
  assert.equal(h.run("isUnlocked(cardById('prompt:2-A-2-W3'))"), true);
});

test('chapters: Friedman and RAPS chapter cards follow the page count, a chapter can be switched on by hand, and that turns its book on', () => {
  const h = load({ now: NOV, state: defaults() });
  const ok = id => h.run(`isUnlocked(cardById(${JSON.stringify(id)}))`);
  assert.equal(ok('chapter:friedman-1'), false, 'not started');
  h.run("P.bookProgress.friedman = 40");
  assert.deepEqual(['chapter:friedman-1', 'chapter:friedman-3', 'chapter:friedman-4', 'chapter:friedman-5', 'c:type-errors'].map(ok), [true, true, true, false, false]);
  h.run("setSource('r:fundamentals-of-clinical-trials#8', true)");
  assert.equal(ok('c:type-errors'), true, 'chapter 8 switched on by hand');
  h.run("setSource('r:fundamentals-of-clinical-trials', false)");
  assert.equal(ok('chapter:friedman-1'), false, 'the book off hides its chapters too');
  assert.equal(ok('c:nda-pathways'), false, 'RAPS ch.3, RAPS not started');
  h.run("setSource('r:raps-regulatory-affairs-fundamentals#3', true)");
  assert.equal(h.run("sourceState().get('r:raps-regulatory-affairs-fundamentals').on"), true, 'a chapter switched on turns its book on');
  assert.equal(ok('c:nda-pathways'), true);
  assert.equal(ok('c:exclusivity'), false, 'RAPS ch.17 still off');
});

test('the plan switch hides cards about the curriculum itself', () => {
  const h = load({ now: NOV, state: defaults() });
  assert.ok(h.run("buildQueue().some(q => q.card && q.card.gate === 'plan')") || h.run("builtinCards().filter(c => c.gate === 'plan' && isUnlocked(c)).length") > 0);
  h.run("setSource('plan', false)");
  assert.equal(h.run("builtinCards().filter(c => c.gate === 'plan' && isUnlocked(c)).length"), 0);
});

// ── "Not read yet" on a card ──

test('"Not read yet" switches off the one source behind a card, reports what left, and undoes exactly', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  h.run("setSource('r:range-why-generalists-triumph', true)");
  const before = h.json('P.game');
  const inPlay = h.run("builtinCards().filter(c => (c.sources || []).includes('r:range-why-generalists-triumph') && isUnlocked(c)).length");
  assert.equal(inPlay, 5, 'two concept cards, the author card, two free-recall blocks');
  const r = h.json("markUnread('c:kind-wicked')");
  assert.deepEqual([r.ok, r.key, r.label], [true, 'r:range-why-generalists-triumph', 'Range: Why Generalists Triumph']);
  assert.equal(r.hidden, inPlay);
  assert.equal(h.run("isUnlocked(cardById('c:kind-wicked'))"), false);
  assert.equal(h.json('undoLast()').id, 'c:kind-wicked');
  assert.deepEqual(h.json('P.game'), before);
  // A chapter card switches off its chapter, not the whole book.
  const ch = h.json("markUnread('chapter:friedman-1')");
  assert.deepEqual([ch.ok, ch.key], [true, 'r:fundamentals-of-clinical-trials#1']);
  assert.equal(h.run("sourceState().get('r:fundamentals-of-clinical-trials').on"), true);
  // A card that draws on two sources asks which.
  h.run("setSource('r:memory-craft', true); setSource('r:make-it-stick', true)");
  const two = h.json("markUnread('prompt:7-A-0-W3')");
  assert.deepEqual([two.ok, two.choose], [false, ['r:memory-craft', 'r:make-it-stick']]);
  // Plan cards and cards unlocked by a finished deliverable offer nothing to switch off.
  assert.equal(h.run("canMarkUnread(cardById('tracks:7'))"), false);
  h.run("toggleDeliverable(7, 'A', '0-W1')");
  assert.equal(h.run("canMarkUnread(cardById('prompt:7-A-0-W1'))"), false);
});

test('"Not read yet" on a book still on the reading plan offers to shelve it', () => {
  const h = load({ now: NOV, state: defaults() }); // Food Lab: in the plan, page 0
  h.run("setSource('r:food-lab', true)");
  const r = h.json("markUnread('c:mise')");
  assert.deepEqual([r.ok, r.shelvable], [true, 'food-lab']);
  h.run("setSource('r:memory-craft', true)");
  assert.equal(h.json("markUnread('c:loci')").shelvable, null, 'Memory Craft has pages logged: no offer');
});

test('the card front names its source and carries "Not read yet"; plan cards do not', () => {
  const h = load({ now: NOV, state: lapsedReader(), view: 'deck' });
  h.run("setSource('r:range-why-generalists-triumph', true)");
  const html = id => h.run(`recallHtml(cardById(${JSON.stringify(id)}), 'new')`);
  assert.match(html('c:kind-wicked'), /data-unread="c:kind-wicked" aria-label="I have not read Range: Why Generalists Triumph yet">Not read yet</);
  assert.match(html('c:kind-wicked'), /Greatness · Range \(Epstein\)/);
  assert.ok(!html('tracks:7').includes('data-unread'));
});

test('the page and the save: every source row renders, choices are normalized, older saves start automatic', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  h.run("go('sources')");
  const page = h.run('pageContentHtml()');
  assert.equal((page.match(/class="src-row" data-src-row=/g) || []).length, h.run("sourceRegistry().list.filter(s => (sourceCardCounts().get(s.id) || 0) > 0).length"));
  assert.ok(page.includes('data-src="plan"'));
  assert.match(page, /data-src-ch="r:fundamentals-of-clinical-trials#1" aria-pressed="true"/);
  assert.match(page, /data-src-ch="r:fundamentals-of-clinical-trials#3" aria-pressed="false"/);
  assert.ok(h.run('menuHtml()').includes('data-go="sources"'));
  assert.deepEqual(h.errors, []);
  const bad = load({ now: NOV, state: { ...lapsedReader(), schema: 2, game: { sources: { 'r:food-lab': 'yes', 'r:iliad': true, x: 1 } } } });
  assert.deepEqual(bad.json('P.game.sources'), { 'r:iliad': true });
  assert.deepEqual(load({ now: NOV, state: lapsedReader() }).json('P.game.sources'), {}, 'a pre-v35 save has no choices: everything is automatic');
});
