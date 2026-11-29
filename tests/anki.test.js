// Importing an Anki deck. Everything here runs against synthetic packages
// (tests/fixtures/sample.colpkg in Anki's current layout, sample-legacy.apkg
// in the old one), built from tests/fixtures/anki-sample.js by
// make-anki-fixture.cjs. A real deck is never committed: this repo is public.
//
// Layers, bottom up: the zip reader, the SQLite reader, templates, the HTML
// sanitizer, the SM-2 to FSRS conversion, the package reader, and then the
// imported cards inside the game (queue, review cap, paused decks).
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { load } = require('./harness');
const { defaults } = require('./fixtures/builders');
const S = require('./fixtures/anki-sample');

const bytes = name => new Uint8Array(fs.readFileSync(path.join(__dirname, 'fixtures', name)));
const NOW = Date.parse('2026-11-29T12:00:00');
const DAY = 86400000;
const mods = async () => ({
  zip: await import('../js/anki/zip.js'), sqlite: await import('../js/anki/sqlite.js'), tpl: await import('../js/anki/template.js'),
  san: await import('../js/anki/sanitize.js'), pkg: await import('../js/anki/package.js'), srs: await import('../js/game/srs.js'),
  zstd: await import('../vendor/fzstd/fzstd.js'),
});

// ── zip ──

test('zip: lists entries and reads stored and deflated data', async () => {
  const { zip } = await mods();
  const stored = bytes('sample.colpkg');
  const names = zip.zipEntries(stored).map(e => e.name);
  assert.deepEqual(names, ['meta', 'collection.anki21b', 'collection.anki2', 'media', '0', '1']);
  assert.deepEqual([...await zip.zipRead(stored, zip.zipEntries(stored)[0])], [8, 3]);
  const deflated = bytes('sample-legacy.apkg');
  const entries = zip.zipEntries(deflated);
  assert.ok(entries.every(e => e.method === 8));
  const media = JSON.parse(Buffer.from(await zip.zipRead(deflated, entries.find(e => e.name === 'media'))).toString());
  assert.deepEqual(media, { 0: 'mol.png', 1: 'unused.jpg' });
  assert.deepEqual([...await zip.zipRead(deflated, entries.find(e => e.name === '0'))], [...S.MEDIA[0][1]]);
  assert.throws(() => zip.zipEntries(new Uint8Array(100)), /Not a zip file/);
});

// ── SQLite ──

async function modernDb() {
  const { zip, sqlite, zstd } = await mods();
  const file = bytes('sample.colpkg');
  const raw = await zip.zipRead(file, zip.zipEntries(file).find(e => e.name === 'collection.anki21b'));
  return sqlite.openSqlite(zstd.decompress(raw));
}

test('sqlite: every row of a rowid table, across interior pages, with the rowid alias filled in', async () => {
  const db = await modernDb();
  const notes = db.rows('notes');
  assert.equal(notes.length, S.NOTES.length + S.FILLER);
  const byId = new Map(notes.map(n => [n.id, n]));
  for (const [id, mid, tags, flds] of [...S.NOTES, ...Array.from({ length: S.FILLER }, (_, i) => S.fillerNote(i))]) {
    const n = byId.get(id);
    assert.ok(n, `note ${id}`);
    assert.deepEqual([n.guid, n.mid, n.tags, n.flds, n.data], ['g' + id, mid, tags, flds.join('\x1f'), '']);
  }
  const cards = db.rows('cards');
  assert.equal(cards.length, S.CARDS.length + S.FILLER);
  const c = cards.find(x => x.id === 5009);
  assert.deepEqual([c.nid, c.did, c.ord, c.type, c.queue, c.due, c.ivl, c.factor, c.reps, c.lapses, c.odue, c.odid], S.CARDS[8].slice(1));
});

test('sqlite: a payload larger than a page is followed through its overflow chain', async () => {
  const db = await modernDb();
  const long = db.rows('notes').find(n => n.id === 1007);
  assert.equal(long.flds, ['Define pharmacokinetics', S.LONG, ''].join('\x1f'));
  assert.ok(S.LONG.length > 4096 * 1.5);
});

test('sqlite: WITHOUT ROWID tables (index b-trees), interior pages included, columns mapped by primary key', async () => {
  const db = await modernDb();
  const tags = db.rows('tags');
  assert.equal(tags.length, S.TAGS);
  const want = Array.from({ length: S.TAGS }, (_, i) => S.tagRow(i));
  const got = new Map(tags.map(t => [t.tag, t]));
  for (const [tag, usn, collapsed, config] of want) {
    const row = got.get(tag);
    assert.ok(row, tag);
    assert.equal(row.usn, usn);
    assert.equal(row.collapsed, collapsed);
    assert.deepEqual(row.config === null ? null : [...row.config], config === null ? null : [...config]);
  }
  const fields = db.rows('fields');
  assert.deepEqual(fields.filter(f => f.ntid === 100).sort((a, b) => a.ord - b.ord).map(f => f.name), ['Front', 'Back', 'Extra']);
});

test('sqlite: every storage class and integer width decodes exactly', async () => {
  const db = await modernDb();
  const r = new Map(db.rows('reals').map(x => [x.id, x]));
  assert.deepEqual([r.get(1).x, r.get(1).y, r.get(1).z], [3.25, -1, null]);
  assert.deepEqual([r.get(2).x, r.get(2).y, r.get(2).z], [-0.5, 0, 'text']);
  assert.equal(r.get(3).x, 1e300);
  assert.deepEqual([...r.get(3).z], [0, 255]);
  assert.deepEqual([r.get(4).x, r.get(4).y, r.get(4).z], [2, 127, 128]);
  assert.deepEqual([r.get(5).x, r.get(5).y, r.get(5).z], [null, -32768, 8388607]);
  assert.deepEqual([r.get(6).y, r.get(6).z], [2147483648, -140737488355328]);
  assert.deepEqual([r.get(7).y, r.get(7).z], [1795969671403, 9007199254740991]);
  assert.deepEqual(db.rows('no_such_table'), []);
  assert.ok(db.has('notes') && !db.has('nope'));
});

test('sqlite: CREATE TABLE parsing survives comments, quoted names and table constraints', async () => {
  const { sqlite } = await mods();
  const a = sqlite.parseCreateTable('CREATE TABLE notes ( id integer PRIMARY KEY, flds text NOT NULL, -- a comment, with a comma\n sfld integer NOT NULL )');
  assert.deepEqual(a, { columns: ['id', 'flds', 'sfld'], pk: ['id'], rowidAlias: 0, withoutRowid: false });
  const b = sqlite.parseCreateTable('CREATE TABLE "fields" (ntid integer NOT NULL, ord integer NOT NULL, name text NOT NULL COLLATE unicase, config blob NOT NULL, PRIMARY KEY (ntid, ord)) without rowid');
  assert.deepEqual(b, { columns: ['ntid', 'ord', 'name', 'config'], pk: ['ntid', 'ord'], rowidAlias: -1, withoutRowid: true });
  const c = sqlite.parseCreateTable('CREATE TABLE t (id integer NOT NULL PRIMARY KEY, n numeric(10, 2), UNIQUE (n))');
  assert.deepEqual([c.columns, c.rowidAlias], [['id', 'n'], 0]);
  assert.equal(sqlite.parseCreateTable('CREATE TABLE t (k text PRIMARY KEY, v)').rowidAlias, -1, 'a text primary key is not the rowid');
  assert.throws(() => sqlite.openSqlite(new Uint8Array(200)), /Not a SQLite database/);
});

// ── templates ──

test('templates: fields, conditionals, FrontSide, special fields and the text filter', async () => {
  const { tpl } = await mods();
  const f = { Front: 'Q <b>bold</b>', Back: 'A', Extra: '', Blank: '<br><div> &nbsp;</div>' };
  const r = (t, ctx) => tpl.renderTemplate(t, f, { side: 'q', ...ctx });
  assert.equal(r('{{Front}} / {{Back}} / {{Nope}}'), 'Q <b>bold</b> / A / ');
  assert.equal(r('{{#Extra}}has{{/Extra}}{{^Extra}}none{{/Extra}}'), 'none');
  assert.equal(r('{{#Blank}}has{{/Blank}}{{^Blank}}blank{{/Blank}}'), 'blank', 'markup-only content is empty');
  assert.equal(r('{{#Front}}a{{#Back}}b{{/Back}}{{^Extra}}c{{/Extra}}{{/Front}}'), 'abc', 'nested sections');
  assert.equal(r('{{text:Front}}'), 'Q bold');
  assert.equal(r('{{FrontSide}}|{{Deck}}|{{Tags}}', { frontSide: 'FS', special: { Deck: 'A::B', Tags: 't' } }), 'FS|A::B|t');
  assert.equal(r('{{ front }}'), 'Q <b>bold</b>', 'names match whatever their case or padding');
  assert.equal(tpl.renderTemplate('{{Front}}', { Front: '{{Back}} {{#x}}' }, { side: 'q' }), '{{Back}} {{#x}}', 'field content is never re-scanned as template');
  assert.equal(r('{{hint:Back}}|{{type:Back}}'), '|');
  assert.equal(tpl.renderTemplate('{{hint:Back}}', f, { side: 'a' }), 'A');
});

test('templates: cloze deletions, with hints, on both sides', async () => {
  const { tpl } = await mods();
  const text = 'The {{c1::liver}} clears it; the {{c2::kidney::organ}} excretes {{c1::it}}.';
  assert.deepEqual(tpl.clozeNumbers(text), [1, 2]);
  assert.equal(tpl.renderCloze(text, 1, 'q'), 'The <span class="cloze-blank">[...]</span> clears it; the kidney excretes <span class="cloze-blank">[...]</span>.');
  assert.equal(tpl.renderCloze(text, 2, 'q'), 'The liver clears it; the <span class="cloze-blank">[organ]</span> excretes it.');
  assert.equal(tpl.renderCloze(text, 2, 'a'), 'The liver clears it; the <span class="cloze-answer">kidney</span> excretes it.');
  assert.equal(tpl.renderTemplate('{{cloze:Text}}', { Text: text }, { side: 'q', clozeOrd: 2 }), tpl.renderCloze(text, 2, 'q'));
});

// ── sanitizer ──

test('sanitizer: nothing executable survives, in any of the usual disguises', async () => {
  const { san } = await mods();
  const attacks = [
    '<script>alert(1)</script>', '<img src=x onerror=alert(1)>', '<img src="x" onerror="alert(1)">', '<svg onload=alert(1)><script>1</script></svg>',
    '<a href="javascript:alert(1)">x</a>', '<a href=" JaVaScRiPt:alert(1)">x</a>', '<a href="data:text/html,<script>1</script>">x</a>',
    '<iframe src="https://evil.example"></iframe>', '<div style="background:url(javascript:1)">x</div>', '<div onclick="x()">x</div>',
    '<object data="x"></object><embed src="x">', '<math><mi xlink:href="javascript:1">x</mi></math>', '<img src="https://tracker.example/p.gif">',
    '<img src="//tracker.example/p.gif">', '<img src="data:image/svg+xml,<svg onload=alert(1)>">', '<IMG SRC=x ONERROR=alert(1)>',
    '<b onmouseover=alert(1)>x</b>', '<style>*{background:url(x)}</style>', '<form action="https://evil.example"><input name=q></form>',
    '<img src=x onerror=alert(1)//', '<a title="x>y" href="javascript:1">z</a>', '<div class="x" id="answer" onfocus=1 tabindex=0>',
  ];
  for (const a of attacks) {
    const out = san.sanitizeHtml(a);
    assert.ok(!/<script|<style|<iframe|<object|<embed|<svg|<math|<form|<input/i.test(out), `${a} -> ${out}`);
    // No attribute other than the ones the sanitizer writes itself can appear inside a tag.
    for (const tag of out.match(/<[a-z][^>]*>/gi) || []) {
      assert.match(tag, /^<[a-z0-9]+( class="[a-zA-Z0-9_ -]*")?( data-ak-src="[^"]*" alt="")?( href="https?:\/\/[^"]*" target="_blank" rel="noopener noreferrer")?( (colspan|rowspan)="\d+")*>$/, `${a} -> ${tag}`);
    }
    assert.ok(!/src=|style=|javascript:/i.test(out.replace(/data-ak-src=/g, '')) || !/<[^>]*(src=|style=|javascript:)/i.test(out.replace(/data-ak-src=/g, '')), `${a} -> ${out}`);
  }
});

test('sanitizer: keeps formatting, rewrites classes and local images, and is idempotent', async () => {
  const { san } = await mods();
  const html = '<div class="wrap sec" style="color:red">A <b>bold</b> &amp; <i>it</i><br>1 < 2<ul><li>x</li></ul><img src="a%20b.png" width=9><hr id=answer><a href="https://e.example/?a=1&b=2">link</a><table><tr><td colspan="2" bgcolor=red>c</td></tr></table></div>';
  const out = san.sanitizeHtml(html);
  assert.equal(out, '<div class="ak-wrap ak-sec">A <b>bold</b> &amp; <i>it</i><br>1 &lt; 2<ul><li>x</li></ul><img data-ak-src="a b.png" alt=""><hr class="ak-answer"><a href="https://e.example/?a=1&amp;b=2" target="_blank" rel="noopener noreferrer">link</a><table><tr><td colspan="2">c</td></tr></table></div>');
  assert.equal(san.sanitizeHtml(out), out, 'a second pass (render time) changes nothing');
  assert.equal(san.sanitizeHtml(san.sanitizeHtml(out)), out);
  assert.equal(san.htmlToText('<div>Line&nbsp;one</div><div>two &amp; <b>three</b></div>x<br>y &#233; &#x41; &rarr;'), 'Line one\ntwo & three\nx\ny é A →');
  assert.equal(san.htmlToText('<script>evil()</script>ok'), 'ok');
});

// ── SM-2 -> FSRS ──

test('schedule: a review card keeps its due date and interval, and ease becomes difficulty', async () => {
  const { srs } = await mods();
  const c = { type: 2, queue: 2, due: 230, ivl: 60, factor: 2500, reps: 7, lapses: 1 }; // reviewed on day 170, due on day 230
  const e = srs.fromSm2(c, S.CRT, NOW);
  assert.equal(e.d, (S.CRT + 230 * 86400) * 1000);
  assert.deepEqual([e.s, e.st, e.r, e.l, e.sd, e.lr], [60, 2, 7, 1, 60, e.d - 60 * DAY]);
  assert.ok(e.f >= 1 && e.f <= 10);
  const hard = srs.fromSm2({ ...c, factor: 1300 }, S.CRT, NOW), easy = srs.fromSm2({ ...c, factor: 3000 }, S.CRT, NOW);
  assert.ok(hard.f > e.f && e.f > easy.f, `lower ease is higher difficulty: ${hard.f} > ${e.f} > ${easy.f}`);
  assert.ok(Math.abs(srs.retrievability(e, e.d) - 0.9) < 0.005, 'due exactly when recall has fallen to 90%');
  const next = srs.rate(e, 3, e.d);
  assert.ok(next.sd > 60, `a remembered card moves further out (${next.sd}d)`);
});

test('schedule: new, learning, relearning, suspended, filtered-deck and overdue cards', async () => {
  const { srs } = await mods();
  assert.equal(srs.fromSm2({ type: 0, queue: 0, due: 5, ivl: 0, factor: 0, reps: 0, lapses: 0 }, S.CRT, NOW), null);
  const learn = srs.fromSm2({ type: 1, queue: 1, due: 1790000000, ivl: 0, factor: 2500, reps: 2, lapses: 0 }, S.CRT, NOW);
  assert.deepEqual([learn.st, learn.d], [1, 1790000000 * 1000]);
  const future = srs.fromSm2({ type: 3, queue: 1, due: Math.floor(NOW / 1000) + 9999, ivl: 4, factor: 2100, reps: 6, lapses: 2 }, S.CRT, NOW);
  assert.deepEqual([future.st, future.d, future.l], [3, NOW, 2], 'a step pending in the future is simply due now');
  assert.equal(srs.fromSm2({ type: 2, queue: -1, due: 40, ivl: 90, factor: 1300, reps: 9, lapses: 4 }, S.CRT, NOW).x, true);
  const filtered = srs.fromSm2({ type: 2, queue: 2, due: -100500, ivl: 12, factor: 2300, reps: 3, lapses: 0, odue: 12, odid: 10 }, S.CRT, NOW);
  assert.equal(filtered.d, (S.CRT + 12 * 86400) * 1000, 'the real due date of a card in a filtered deck is odue');
  const overdue = srs.fromSm2({ type: 2, queue: 2, due: 10, ivl: 20, factor: 2500, reps: 3, lapses: 0 }, S.CRT, NOW);
  assert.ok(overdue.d < NOW && srs.retrievability(overdue, NOW) < 0.7);
  assert.doesNotThrow(() => srs.rate(overdue, 3, NOW));
  const skewed = srs.fromSm2({ type: 2, queue: 2, due: 100000, ivl: 1, factor: 2500, reps: 1, lapses: 0 }, S.CRT, NOW);
  assert.ok(skewed.lr <= NOW, 'never a last review in the future');
});

// ── the package ──

for (const [file, format] of [['sample.colpkg', 'anki21b'], ['sample-legacy.apkg', 'anki2']]) {
  test(`package (${format}): cards rendered, sanitized, filed by deck, with their schedule`, async () => {
    const { pkg } = await mods();
    const p = await pkg.readAnkiPackage(bytes(file), NOW);
    assert.equal(p.format, format);
    assert.equal(p.notes, S.NOTES.length + S.FILLER);
    assert.equal(p.cards.length, S.CARDS.length + S.FILLER - 1, 'the card whose template renders nothing is left out');
    assert.equal(p.skipped, 1);
    const card = id => p.cards.find(c => c.id === 'a:' + id);
    assert.equal(card(5006), undefined);

    const c1 = card(5001);
    assert.deepEqual([c1.deck, c1.top, c1.sub], ['Pharma · Kinetics', 'Pharma', 'Kinetics']);
    assert.equal(c1.frontHtml, '<div class="ak-q">Half-life of <b>drug X</b>?</div>');
    assert.equal(c1.backHtml, '<div class="ak-a">6 hours</div><i>no extra</i>', 'the answer after <hr id=answer>, script and all its content gone');
    assert.deepEqual([c1.front, c1.back, c1.whole, c1.tags, c1.pos], ['Half-life of drug X?', '6 hours\nno extra', false, 'pk kinetics', null]);
    assert.deepEqual([c1.srs.st, c1.srs.s, c1.srs.r, c1.srs.l, c1.srs.d], [2, 30, 5, 1, (S.CRT + 10 * 86400) * 1000]);

    const c2 = card(5002);
    assert.equal(c2.frontHtml, '<div class="ak-q">Name this structure <img data-ak-src="mol.png" alt=""></div>');
    assert.equal(c2.backHtml, '<div class="ak-a">Caffeine</div><div class="ak-extra">A <span>xanthine</span></div>');
    assert.deepEqual([c2.srs, c2.pos], [null, 3]);

    assert.equal(card(5003).backHtml, 'Paris');
    const rev = card(5004);
    assert.deepEqual([rev.frontHtml, rev.backHtml, rev.whole, rev.srs.x], ['Paris (Capitals)', 'France', false, true], '{{FrontSide}}<hr> with no id is still split');

    const cz1 = card(5007), cz2 = card(5008);
    assert.equal(cz1.frontHtml, 'The <span class="ak-cloze-blank">[...]</span> clears it; the kidney excretes it.');
    assert.equal(cz1.backHtml, 'The <span class="ak-cloze-answer">liver</span> clears it; the kidney excretes it.<br>First-pass &amp; renal');
    assert.deepEqual([cz1.whole, cz1.srs.st], [true, 1]);
    assert.equal(cz2.frontHtml, 'The liver clears it; the <span class="ak-cloze-blank">[organ]</span> excretes it.');

    assert.equal(card(5009).deck, 'Pharma', 'a card sitting in a filtered deck is filed under its home deck');
    assert.equal(card(5009).srs.d, (S.CRT + 12 * 86400) * 1000);
    assert.equal(card(5010).srs.st, 3);
    assert.equal(card(5010).back.length, S.LONG.trim().length + '\nno extra'.length);

    assert.deepEqual(p.media.map(m => m.name), ['mol.png'], 'only images a card shows are kept');
    assert.deepEqual([...await pkg.readAnkiMedia(bytes(file), p.media[0])], [...S.MEDIA[0][1]]);
    assert.deepEqual(p.decks.map(d => [d.top, d.cards]), [['Capitals', S.FILLER + 3], ['Pharma', 6]]);
    const pharma = p.decks[1];
    assert.deepEqual([pharma.studied, pharma.fresh], [4, 2]);
    for (const c of p.cards) assert.ok(!/<script|onerror|onclick|style=|javascript:/i.test(c.frontHtml + c.backHtml), c.id);
  });
}

test('package: both layouts of the same collection produce the same cards', async () => {
  const { pkg } = await mods();
  const a = await pkg.readAnkiPackage(bytes('sample.colpkg'), NOW), b = await pkg.readAnkiPackage(bytes('sample-legacy.apkg'), NOW);
  assert.deepEqual(a.cards, b.cards);
  assert.equal(pkg.mediaType('x.PNG'), 'image/png');
  assert.equal(pkg.mediaType('x.svg'), '', 'SVG can carry script, so it is not shown');
  await assert.rejects(() => pkg.readAnkiPackage(new Uint8Array([1, 2, 3])), /Not a zip file/);
});

// ── imported cards in the game ──

async function gameWithDeck(opts) {
  const { pkg } = await mods();
  const p = await pkg.readAnkiPackage(bytes('sample.colpkg'), NOW);
  const h = load({ now: '2026-11-29T12:00:00', state: defaults(), ...opts });
  h.ctx.__rows = JSON.parse(JSON.stringify(p.cards));
  h.run("shelveBooks(getShelfLists().inPlan); getHomework().offers.forEach(c => deferCard(c.id))");
  assert.equal(h.run('adoptImported(__rows)'), p.cards.length);
  return { h, p };
}

test('game: imported cards join the library; merging the schedule keeps whichever review is newer', async () => {
  const { h, p } = await gameWithDeck();
  assert.equal(h.run("allCards().filter(c => c.kind === 'anki').length"), p.cards.length);
  assert.deepEqual(h.json('importedDecks().map(d => [d.top, d.cards])'), [['Capitals', S.FILLER + 3], ['Pharma', 6]]);
  const studied = p.cards.filter(c => c.srs).length;
  assert.equal(h.run('mergeImportedSchedule(__rows)'), studied);
  assert.ok(h.storage['curriculum_backup:before-anki-import'], 'the save is snapshotted before an import touches it');
  assert.equal(h.run('Object.keys(P.srs).length'), studied);
  // Review one here, then import the same file again: the local review is newer and must win.
  h.run("gradeCard('a:5001', 3)");
  const mine = h.json("P.srs['a:5001']");
  assert.equal(h.run('mergeImportedSchedule(__rows)'), 0);
  assert.deepEqual(h.json("P.srs['a:5001']"), mine);
  // An export with a newer review than ours wins.
  h.run(`__rows.find(c => c.id === 'a:5001').srs.lr = ${NOW + 5 * DAY}; __rows.find(c => c.id === 'a:5001').srs.d = ${NOW + 40 * DAY}`);
  assert.equal(h.run('mergeImportedSchedule(__rows)'), 1);
  assert.equal(h.run("P.srs['a:5001'].d"), NOW + 40 * DAY);
});

test('game: a backlog is dealt longest-overdue first up to the daily cap, and the cap can be raised for today', async () => {
  const { h } = await gameWithDeck();
  h.run('mergeImportedSchedule(__rows)');
  const due = h.run("allCards().filter(c => P.srs[c.id] && !P.srs[c.id].x && P.srs[c.id].st === 2 && P.srs[c.id].d <= Date.now()).length");
  assert.ok(due > 60, `${due} reviews are overdue in the fixture`);
  const reviews = () => h.json("buildQueue().filter(q => q.phase === 'review').map(q => P.srs[q.id].d)");
  assert.equal(reviews().length, 50);
  assert.deepEqual(reviews(), [...reviews()].sort((a, b) => a - b), 'oldest due date first');
  assert.equal(h.run('QUEUE_INFO.backlog'), due - 50);
  assert.equal(h.run('comingUp().backlog'), due - 50);
  assert.equal(h.run("buildQueue().filter(q => q.phase === 'learning').length"), 2, 'cards that were mid-step in Anki come first');
  assert.equal(h.json('buildQueue()[0].phase'), 'learning');
  // Answering a due review spends the cap.
  h.run("gradeCard(buildQueue().find(q => q.phase === 'review').id, 3)");
  assert.equal(h.run("P.game.days['2026-11-29'].rv"), 1);
  assert.equal(reviews().length, 49);
  assert.equal(h.run('addBonusReviews(25)'), 25);
  assert.equal(reviews().length, 74);
  h.run("setGameSetting('reviewsPerDay', 9999)");
  assert.equal(reviews().length, due - 1);
  assert.equal(h.run('QUEUE_INFO.backlog'), 0);
});

test('game: new cards from a deck come in the deck\'s own order, interleaved with the built-in ones', async () => {
  const { h } = await gameWithDeck();
  h.run('mergeImportedSchedule(__rows); P.game.newPerDay = 5000');
  const fresh = h.json("buildQueue().filter(q => q.phase === 'new').map(q => q.card)");
  const pharma = fresh.filter(c => c.deck === 'Pharma').map(c => c.id);
  assert.deepEqual(pharma, ['a:5002', 'a:5008'], 'sub-deck order, then Anki position');
  const capitals = fresh.filter(c => c.deck === 'Capitals').map(c => c.id);
  assert.deepEqual(capitals.slice(0, 2), ['a:5003', 'a:5005'], 'positions 1 and 2 before the filler at 100+');
  const kinds = new Set(fresh.slice(0, 40).map(c => c.kind));
  assert.ok(kinds.has('anki') && kinds.has('concept'), 'imported and built-in cards are mixed, not queued one after the other');
});

test('game: a paused deck deals nothing and keeps its schedule; a deck can be filed under a topic', async () => {
  const { h } = await gameWithDeck();
  h.run('mergeImportedSchedule(__rows)');
  const before = h.json('P.srs');
  h.run("setDeckOption('Capitals', 'paused', true)");
  assert.equal(h.run("buildQueue().filter(q => q.card && q.card.deck === 'Capitals').length"), 0);
  assert.ok(h.run("buildQueue().filter(q => q.card && q.card.deck === 'Pharma').length") > 0);
  assert.deepEqual(h.json('P.srs'), before);
  assert.equal(h.json("deckStats().find(d => d.top === 'Capitals').paused"), true);
  h.run("setDeckOption('Capitals', 'paused', false)");
  assert.ok(h.run("buildQueue().filter(q => q.card && q.card.deck === 'Capitals').length") > 0);
  h.run("setDeckOption('Pharma', 'topic', 2); refileImported()");
  assert.equal(h.run("cardById('a:5001').topic"), 2);
  assert.ok(h.json('topicMastery().find(m => m.id === 2).total') > h.json('topicMastery().find(m => m.id === 1).total') - 1000);
  const stats = h.json("deckStats().find(d => d.top === 'Pharma')");
  assert.deepEqual([stats.cards, stats.fresh, stats.topic, stats.paused], [6, 2, 2, false]);
  assert.equal(JSON.parse(h.storage.curriculum_v4_state).game.deckTopic.Pharma, 2, 'deck options are saved, so they sync');
});

test('game: the card library lists imported decks, folded, searchable, and safe to draw', async () => {
  const { h } = await gameWithDeck();
  h.run("S.tab = 'cards'");
  const html = h.run('cardsHtml()');
  assert.equal((html.match(/class="set-row deck-row"/g) || []).length, 2);
  assert.equal((html.match(/<details class="lib-group lib-fold">/g) || []).length, 2);
  assert.ok(html.includes('Showing 60 of ' + (S.FILLER + 3)));
  assert.ok(html.includes('data-import'));
  h.run("S.cardQuery = 'xanthine'");
  const found = h.run('cardsHtml()');
  assert.equal((found.match(/class="lib-row"/g) || []).length, 1);
  assert.ok(!found.includes('lib-fold'), 'a search opens the matching deck');
  assert.ok(!/onerror|<script/.test(h.run('cardsHtml()')));
  assert.deepEqual(h.errors, []);
});
