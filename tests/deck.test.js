// The deck screen and the shell around it, through the harness's DOM stub:
// what gets drawn (markup, escaping, the right controls) and where navigation
// lands. Gestures are exercised in a real browser during the ship check; the
// state they change is covered in tests/game.test.js.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('./harness');
const { defaults, lapsedReader } = require('./fixtures/builders');

const NOV = '2026-11-29T12:00:00';

test('boot lands on the deck, whatever page was open last', () => {
  const h = load({ now: NOV, state: defaults(), ui: { tab: 'timeline', zoom: 'weekly' }, view: 'deck' });
  assert.equal(h.run('S.view'), 'deck');
  assert.equal(h.run('S.tab'), 'timeline', 'the last page is remembered for the menu');
  assert.deepEqual(h.errors, []);
});

test('home: the HUD, an empty stack for the cards, the action bar and a dock with menu and add', () => {
  const h = load({ now: NOV, state: lapsedReader(), view: 'deck' });
  const html = h.run('homeHtml()');
  for (const id of ['hud-level', 'xpbar-fill', 'hud-streak', 'goal-ring', 'stack', 'actions', 'dock-menu', 'dock-undo', 'dock-quests', 'dock-add']) assert.ok(html.includes(`id="${id}"`), id);
  assert.ok(!/<table|class="tabs"|stats-strip|gantt/.test(html), 'no tables, tabs or stat tiles on the landing screen');
  const level = h.run('levelInfo(P.game.xp).level');
  assert.ok(html.includes(`<span id="hud-level-n">${level}</span>`));
  assert.ok(html.length < 4000, `the landing markup stays small (${html.length})`);
});

test('pages: every page behind the menu renders, with the way back in the dock', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  const pages = ['this-week', 'reading', 'timeline', 'log', 'cards', 'progress', 'settings', ...h.json("T.map(t => 't' + t.id)")];
  for (const p of pages) {
    h.run(`go(${JSON.stringify(p)})`);
    assert.equal(h.run('S.view'), 'page', p);
    const html = h.run('pageHtml()');
    assert.ok(html.includes('id="dock-menu"') && html.includes('data-go="deck"'), `${p}: dock`);
    assert.ok(html.includes(`<h1>${h.run(`escapeHtml(pageTitle(${JSON.stringify(p)}))`)}</h1>`), `${p}: title`);
    assert.ok(h.run('pageContentHtml()').length > 200, `${p}: content`);
  }
  assert.deepEqual(h.errors, []);
  h.run("go('deck')");
  assert.equal(h.run('S.view'), 'deck');
  h.run("go('not-a-page')");
  assert.equal(h.run('S.view'), 'deck', 'an unknown page falls back to the deck');
  assert.equal(JSON.parse(h.storage.curriculum_ui).tab, 't10', 'the last page is saved per device');
});

test('menu: everything that left the landing screen is one tap away', () => {
  const h = load({ now: NOV, state: lapsedReader(), view: 'deck' });
  const html = h.run('menuHtml()');
  for (const go of ['this-week', 'reading', 'timeline', 'log', 'cards', 'progress', 'settings']) assert.ok(html.includes(`data-go="${go}"`), go);
  for (const modal of ['log-session', 'autobalance', 'sync', 'data']) assert.ok(html.includes(`data-modal="${modal}"`), modal);
  assert.equal((html.match(/class="tab topic-chip/g) || []).length, 10);
  assert.ok(html.includes(h.run('escapeHtml(APP_VERSION)')));
  assert.ok(!html.includes('data-go="deck"'), 'no "back to the deck" row while on the deck');
  h.run("S.view = 'page'");
  assert.ok(h.run('menuHtml()').includes('data-go="deck"'));
});

test('reading list: every tracked book appears once, grouped by where it stands', () => {
  const h = load({ now: NOV, state: lapsedReader() });
  const html = h.run('readingHtml()');
  const keys = h.json('Object.keys(BOOK_PROGRESS)');
  for (const k of keys) assert.equal(html.split(`data-book="${k}"`).length - 1 >= 1, true, k);
  assert.ok(html.includes('Reading now') && html.includes('Finished') && html.includes('The full syllabus'));
  h.run("shelveBooks(['mearsheimer'])");
  assert.ok(h.run('readingHtml()').includes('On the shelf'));
});

test('card library: filters and search narrow the list; text is escaped', () => {
  const h = load({ now: NOV, state: defaults() });
  h.run(`addCustomCard('<img src=x onerror=alert(1)>', '"quoted" & <b>bold</b>', 2)`);
  h.run("S.tab = 'cards'");
  const all = h.run('cardsHtml()');
  assert.ok(all.includes('&lt;img src=x onerror=alert(1)&gt;') && !all.includes('<img src=x'));
  const rows = html => (html.match(/class="lib-row"/g) || []).length;
  const total = rows(all);
  assert.equal(total, h.run('libraryCounts().total - libraryCounts().locked'), 'All lists every card in play; the rest wait under Not in play');
  assert.ok(total > 60);
  h.run("S.cardFilter = 'mine'");
  assert.equal(rows(h.run('cardsHtml()')), 1);
  h.run("S.cardFilter = 'locked'");
  assert.equal(rows(h.run('cardsHtml()')), h.run('libraryCounts().locked'));
  h.run("S.cardFilter = 'all'; S.cardQuery = 'rnpv'");
  const found = rows(h.run('cardsHtml()'));
  assert.ok(found >= 2 && found < 20, `${found} rNPV cards`);
  h.run("S.cardQuery = 'zzzz no such card'");
  assert.ok(h.run('cardsHtml()').includes('No card matches that search.'));
});

test('progress and settings: render from an empty game and from a played one', () => {
  for (const state of [defaults(), lapsedReader()]) {
    const h = load({ now: NOV, state });
    for (let i = 0; i < 6; i++) h.run("gradeCard(buildQueue().find(q => q.type === 'recall').id, i % 5 ? 3 : 1)".replace('i % 5', String(i % 5)));
    const prog = h.run('progressHtml()');
    assert.equal((prog.match(/class="hm /g) || []).length, 84, 'twelve weeks of days');
    assert.equal((prog.match(/class="mastery-row"/g) || []).length, 10);
    assert.equal((prog.match(/class="award /g) || []).length, h.run('BADGES.length'));
    assert.ok(prog.includes('class="award earned"'), 'First recall is earned');
    const set = h.run('settingsHtml()');
    for (const k of ['goal', 'newPerDay', 'retention']) assert.ok(set.includes(`data-setting="${k}"`), k);
    assert.ok(set.includes('data-toggle="sound"') && set.includes('data-toggle="haptics"'));
    assert.deepEqual(h.errors, []);
  }
});

test('rich text: escapes first, then emphasis, lists and typographic quotes', () => {
  const h = load({ now: NOV, state: defaults() });
  assert.equal(h.run(`richText('Who wrote *Story*?')`), '<p>Who wrote <em>Story</em>?</p>');
  assert.equal(h.run(`richText('<script>x</script>')`), '<p>&lt;script&gt;x&lt;/script&gt;</p>');
  assert.equal(h.run(`richText('• one\\n• two\\nafter')`), '<ul><li>one</li><li>two</li></ul><p>after</p>');
  assert.equal(h.run(`richText('1. a\\n2. b')`), '<ol><li>a</li><li>b</li></ol>');
  assert.equal(h.run(`richText('It\\'s "so"')`), '<p>It’s “so”</p>');
  assert.deepEqual(['x', 'y'.repeat(60), 'z'.repeat(150), 'w'.repeat(250), 'v'.repeat(500)].map(t => h.run(`fitClass(${JSON.stringify(t)})`)), ['fit-xl', 'fit-lg', 'fit-md', 'fit-sm', 'fit-xs']);
});

test('modals opened from the menu still work: no handler depends on a global', () => {
  const h = load({ now: NOV, state: lapsedReader(), view: 'deck' });
  for (const type of ['log-session', 'autobalance', 'sync', 'data']) {
    h.run(`openModal(${JSON.stringify(type)}, {})`);
    const html = h.run('renderModal()');
    assert.ok(html.includes('data-close-modal'), type);
    assert.ok(!/onclick=/.test(html), type);
    h.run('closeModal()');
  }
  h.run("openModal('data', {})");
  const data = h.run('renderModal()');
  assert.ok(data.includes('data-restore="curriculum_backup:schema-1"'), 'the pre-upgrade snapshot can be restored from the UI');
  assert.deepEqual(h.errors, []);
});
