// Recall cards. Generated cards must be accurate by construction: every
// answer is text that exists in js/data.js. Concept cards are hand-written
// (and were fact-checked before shipping); here they are checked for shape,
// stable unique ids, and that each one points at a real topic and week.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const data = () => import('../js/data.js');
const recall = () => import('../js/game/recall.js');
const flat = s => String(s).replace(/\s*✓/g, '').replace(/\s+/g, ' ').trim();

test('generated cards: unique ids, non-empty faces, no placeholder answers', async () => {
  const d = await data(), { generateCards } = await recall();
  const cards = generateCards(d);
  assert.ok(cards.length > 200, `only ${cards.length} cards`);
  assert.equal(new Set(cards.map(c => c.id)).size, cards.length);
  for (const c of cards) {
    assert.ok(c.front.trim() && c.back.trim() && c.kicker.trim(), c.id);
    assert.ok(!/^—?$/.test(c.back.trim()) && !/undefined|null|NaN|\[object/.test(c.front + c.back + (c.note || '') + (c.hint || '')), `${c.id}: placeholder text`);
    assert.ok(d.T.some(t => t.id === c.topic), `${c.id}: unknown topic ${c.topic}`);
    assert.ok(Number.isInteger(c.at) && c.at >= 1 && c.at <= 57, `${c.id}: unlock week ${c.at}`);
    assert.ok(c.weight > 0);
  }
});

test('generated cards: every answer is text from data.js', async () => {
  const d = await data(), { generateCards } = await recall();
  const cards = generateCards(d);
  const by = kind => cards.filter(c => c.kind === kind);
  const topic = id => d.T.find(t => t.id === id);

  for (const c of by('author')) {
    const hits = d.T.flatMap(t => t.readings).filter(r => r.a === c.back);
    assert.ok(hits.length, `${c.id}: no reading by "${c.back}"`);
    assert.ok(hits.some(r => c.front.includes(flat(r.t).replace(/\s*\((selected[^)]*|selective|\d+(st|nd|rd|th) ed\.)\)/gi, ''))), `${c.id}: "${c.front}" does not name a reading by ${c.back}`);
  }
  for (const c of by('practice')) assert.equal(c.back, topic(c.topic).practice);
  for (const c of by('rule')) assert.equal(c.back, topic(c.topic).notes);
  for (const c of by('tracks')) assert.deepEqual(c.back.split('\n').map(l => l.replace(/^• /, '')), topic(c.topic).subs.map(s => s.n));
  for (const c of by('canon')) assert.equal(c.back.split('\n').length, topic(c.topic).readings.length);
  for (const c of by('track')) {
    const [tid, letter] = c.id.slice('track:'.length).split('-');
    const sub = topic(+tid).subs.find(s => s.l === letter);
    assert.equal(c.back, sub.f);
    assert.ok(c.front.startsWith(sub.n));
  }
  for (const c of by('prompt')) {
    const m = /^prompt:(\d+)-([A-Z])-(.+)$/.exec(c.id);
    const week = topic(+m[1]).subs.find(s => s.l === m[2]).weeks.find(w => w.wk === m[3]);
    assert.equal(c.front, week.focus);
    assert.equal(c.back, week.del);
    assert.equal(c.self, true, 'free recall is self-graded');
    if (/^From /.test(c.hint)) assert.ok(c.hint.includes(flat(week.res)), `${c.id}: hint names another source`);
  }
  for (const c of by('chapter')) {
    const m = /^chapter:(.+)-(\d+)$/.exec(c.id);
    const ch = d.BOOK_PROGRESS[m[1]].priorityChapters.find(x => x.ch === +m[2]);
    assert.equal(c.back, ch.name);
    assert.equal(c.note, 'pp. ' + ch.pages);
    assert.ok(c.front.includes(`chapter ${ch.ch}?`));
  }
  for (const c of by('chapters')) {
    const key = c.id.slice('chapters:'.length);
    assert.deepEqual(c.back.split('\n'), d.BOOK_PROGRESS[key].priorityChapters.map(x => `• Ch. ${x.ch}: ${x.name}`));
  }
  for (const c of by('cluster')) {
    const tid = +/^cluster:(\d+)-/.exec(c.id)[1];
    const cl = d.SYNTOPIC_CLUSTERS[tid].find(x => c.front.startsWith(x.title));
    assert.ok(cl, c.id);
    assert.equal(c.back.split('\n').length, cl.items.length);
  }
  const kinds = new Set(cards.map(c => c.kind));
  assert.deepEqual([...kinds].sort(), ['author', 'canon', 'chapter', 'chapters', 'cluster', 'practice', 'prompt', 'rule', 'track', 'tracks']);
});

test('generated cards: no "who wrote" card for an organisation, a generic title, or a title that names its author', async () => {
  const d = await data(), { generateCards } = await recall();
  const authors = generateCards(d).filter(c => c.kind === 'author');
  assert.ok(authors.length >= 25);
  for (const c of authors) {
    assert.ok(!/^(Community|Various|FEMA|RAPS|FDA|CoTCCC|Deal case)/.test(c.back), c.id);
    assert.ok(!/Who wrote \*(Selected )?Essays\*/.test(c.front), c.id);
  }
  assert.ok(!authors.some(c => /Plutarch/.test(c.front)));
  assert.equal(authors.filter(c => /Letters from a Stoic/.test(c.front)).length, 1, 'a reading listed under two topics makes one card');
  assert.equal(authors.find(c => c.id === 'author:story').back, 'Robert McKee');
});

test('generated cards: a week cannot be asked about before the week after it starts', async () => {
  const d = await data(), { generateCards } = await recall();
  for (const c of generateCards(d).filter(x => x.kind === 'prompt')) {
    const wk = /^prompt:\d+-[A-Z]-(\d+)-W(\d)$/.exec(c.id);
    assert.equal(c.at, +wk[1] * 4 + +wk[2] + 1, c.id);
  }
});

test('generated cards: ids are stable under reordering of data.js', async () => {
  const d = await data(), { generateCards } = await recall();
  const ids = new Set(generateCards(d).map(c => c.id));
  const shuffled = { ...d, T: [...d.T].reverse().map(t => ({ ...t, subs: [...t.subs].reverse(), readings: [...t.readings].reverse() })) };
  const again = new Set(generateCards(shuffled).map(c => c.id));
  assert.deepEqual([...again].sort(), [...ids].sort());
});

test('concept cards: well-formed, unique, tied to a real topic and a real week', async () => {
  const d = await data();
  const { SEED_CARDS } = await import('../js/game/seed-cards.js');
  assert.ok(SEED_CARDS.length >= 80);
  assert.equal(new Set(SEED_CARDS.map(r => r[0])).size, SEED_CARDS.length, 'duplicate concept id');
  const perTopic = {};
  for (const [id, topic, at, src, q, a] of SEED_CARDS) {
    assert.match(id, /^[a-z0-9-]+$/, id);
    assert.ok(d.T.some(t => t.id === topic), `${id}: topic ${topic}`);
    assert.match(at, /^\d{1,2}-W[1-4]$/, `${id}: week ${at}`);
    assert.ok(+at.split('-W')[0] <= 13, `${id}: beyond the curriculum`);
    assert.ok(src.trim().length > 2, `${id}: no source`);
    assert.match(q.trim(), /[?.]["”]?$/, `${id}: question "${q}"`);
    assert.ok(a.trim().length >= 6 && a.length <= 420, `${id}: answer length ${a.length}`);
    assert.ok(!/\s—\s/.test(a + q), `${id}: spaced em dash`);
    perTopic[topic] = (perTopic[topic] || 0) + 1;
  }
  for (const t of d.T) assert.ok(perTopic[t.id] >= 2, `topic ${t.id} has ${perTopic[t.id] || 0} concept cards`);
});

test('new-card order is a stable, weighted shuffle', async () => {
  const d = await data(), { generateCards, newCardRank, hash01 } = await recall();
  const cards = generateCards(d);
  const order = () => [...cards].sort((a, b) => newCardRank(a) - newCardRank(b) || (a.id < b.id ? -1 : 1)).map(c => c.id);
  assert.deepEqual(order(), order());
  assert.ok(hash01('a') !== hash01('b') && hash01('a') >= 0 && hash01('a') < 1);
  const first40 = new Set(order().slice(0, 40));
  const topics = new Set(cards.filter(c => first40.has(c.id)).map(c => c.topic));
  assert.ok(topics.size >= 6, 'the first cards interleave topics');
  const share = kind => cards.filter(c => c.kind === kind && first40.has(c.id)).length / cards.filter(c => c.kind === kind).length;
  assert.ok(share('chapter') > share('prompt'), 'heavier kinds come sooner');
});
