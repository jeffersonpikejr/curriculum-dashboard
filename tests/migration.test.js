// v31 save migration: schema 1 (every save up to v30, no `schema` field) to
// schema 2 (the deck). Two layers:
//   - js/core/migrate.js imported natively and run on the fixture: the pure
//     transformation, with nothing else in the way;
//   - the whole app booted on the fixture through the harness: the backup,
//     the never-wipe paths, import / pull / reset / restore.
// The fixture (tests/fixtures/state-v30.json) is synthetic, but shaped like a
// real save six months in: overrides, shelved and finished books, a false
// deliverable, card-tagged sessions, a legacy leverage log, pins, a sync block.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { load } = require('./harness');

const RAW = fs.readFileSync(path.join(__dirname, 'fixtures', 'state-v30.json'), 'utf8');
const fixture = () => JSON.parse(RAW);
const NOW = '2026-11-29T12:00:00';
const mod = () => import('../js/core/migrate.js');

const PAGES = fixture().sessions.reduce((n, s) => n + s.pagesRead, 0);
const DONE = Object.values(fixture().deliverablesDone).filter(v => v === true).length;
const BOOKS = Object.keys(fixture().bookCompleted).length;
const RETRO = PAGES * 2 + DONE * 50 + BOOKS * 200;

test('fixture: is a schema-1 save with real history in it', () => {
  const f = fixture();
  assert.equal(f.schema, undefined);
  assert.ok(f.sessions.length >= 25 && PAGES > 800 && DONE >= 5 && BOOKS >= 2);
  assert.ok(Object.values(f.deliverablesDone).includes(false), 'an explicit un-tick is in the fixture');
});

test('migrate: every field of the v30 save survives byte-for-byte', async () => {
  const { migrateState, SCHEMA } = await mod();
  const before = fixture();
  const { state, from, to, applied, newer } = migrateState(fixture());
  assert.deepEqual({ from, to, applied, newer }, { from: 1, to: SCHEMA, applied: [1], newer: false });
  for (const key of Object.keys(before)) assert.deepEqual(state[key], before[key], `${key} changed`);
  assert.deepEqual(Object.keys(state).filter(k => !(k in before)).sort(), ['customCards', 'game', 'schema', 'srs']);
});

test('migrate: adds the game, and credits the work already logged at the live reward rates', async () => {
  const { migrateState } = await mod();
  const { XP } = await import('../js/game/xp.js');
  assert.equal(RETRO, PAGES * XP.perPage + DONE * XP.deliverable + BOOKS * XP.book, 'the test reads the same reward table');
  const { state } = migrateState(fixture());
  assert.equal(state.schema, 2);
  assert.deepEqual(state.srs, {});
  assert.deepEqual(state.customCards, []);
  assert.equal(state.game.xp, RETRO);
  assert.equal(state.game.retroXp, RETRO);
  assert.deepEqual(state.game.streak, { count: 0, best: 0, lastDay: null, freezes: 0, frozen: [] });
  assert.deepEqual(Object.keys(state.game.paid).sort(), Object.entries(fixture().deliverablesDone).filter(e => e[1] === true).map(e => e[0]).sort(),
    'ticked deliverables are marked paid, so re-ticking one never pays twice');
});

test('migrate: idempotent, and a second pass never re-credits', async () => {
  const { migrateState } = await mod();
  const once = migrateState(fixture()).state;
  const snapshot = JSON.stringify(once);
  const again = migrateState(once);
  assert.deepEqual(again.applied, []);
  assert.equal(JSON.stringify(again.state), snapshot);
  // Shape-guarded: a save that already has a game keeps it even if `schema` was lost.
  const half = JSON.parse(snapshot);
  delete half.schema;
  half.game.xp = 12345;
  assert.equal(migrateState(half).state.game.xp, 12345);
});

test('migrate: an empty save, a newer save and a non-object', async () => {
  const { migrateState, schemaOf, SCHEMA } = await mod();
  const empty = migrateState({}).state;
  assert.equal(empty.game.xp, 0);
  assert.equal(empty.schema, SCHEMA);
  const future = { schema: SCHEMA + 3, sessions: [], somethingNew: { a: 1 } };
  const res = migrateState(JSON.parse(JSON.stringify(future)));
  assert.equal(res.newer, true);
  assert.deepEqual(res.state, future, 'a save from a newer build is never downgraded or touched');
  assert.equal(schemaOf({ schema: 'two' }), 1);
  assert.equal(schemaOf({ schema: 2.9 }), 2);
  for (const bad of [null, 'x', 7, []]) assert.throws(() => migrateState(bad), TypeError);
});

test('boot: a v30 save is backed up byte-for-byte, migrated, and saved', () => {
  const h = load({ now: NOW, state: RAW });
  assert.deepEqual(h.errors, []);
  const backup = JSON.parse(h.storage['curriculum_backup:schema-1']);
  assert.equal(backup.raw, RAW, 'the pre-migration bytes, exactly');
  assert.equal(backup.fromSchema, 1);
  const saved = JSON.parse(h.storage.curriculum_v4_state);
  assert.equal(saved.schema, 2);
  assert.equal(saved.game.xp, RETRO);
  const before = fixture();
  for (const key of Object.keys(before)) assert.deepEqual(saved[key], before[key], `${key} changed on disk`);
  assert.deepEqual(h.json('P.sessions'), before.sessions);
  assert.equal(h.run('P.sync.token'), before.sync.token, 'the sync connection survives');
  assert.equal(h.run("getCurrentPage('bogdan-villiger')"), 64);
  assert.equal(h.run("isBookShelved('food-lab')"), true);
  assert.equal(h.run("isDeliverableDone(7, 'B', '0-W3')"), false, 'the explicit un-tick still wins');
  assert.equal(h.run('levelInfo(P.game.xp).level') >= 5, true);
});

test('boot: an already-migrated save is loaded as is, and the true backup is never replaced', () => {
  const first = load({ now: NOW, state: RAW });
  first.run("gradeCard(buildQueue().find(q => q.type === 'recall').id, 3)");
  const migrated = first.storage.curriculum_v4_state;
  const again = load({ now: NOW, state: migrated, extraStorage: { 'curriculum_backup:schema-1': first.storage['curriculum_backup:schema-1'] } });
  assert.equal(again.run('LOAD_INFO.migratedFrom'), null);
  assert.equal(again.run('P.game.xp'), RETRO + 10);
  assert.equal(again.run('Object.keys(P.srs).length'), 1);
  assert.equal(JSON.parse(again.storage['curriculum_backup:schema-1']).raw, RAW);
  // A stale tab on the old code re-saves schema-less state: the next boot
  // migrates again but must keep the ORIGINAL backup.
  const stale = load({ now: NOW, state: JSON.stringify({ ...fixture(), sessions: [] }), extraStorage: { 'curriculum_backup:schema-1': first.storage['curriculum_backup:schema-1'] } });
  assert.equal(JSON.parse(stale.storage['curriculum_backup:schema-1']).raw, RAW);
});

test('never wipe: an unreadable save is copied aside and left in place', () => {
  for (const junk of ['{"sessions": [', 'null', '[1,2,3]', '"a string"']) {
    const h = load({ now: NOW, state: junk });
    assert.equal(h.run('LOAD_INFO.corrupt'), true, junk);
    assert.equal(h.run('P.sessions.length'), 0);
    const kept = Object.keys(h.storage).filter(k => k.startsWith('curriculum_backup:unreadable:'));
    assert.equal(kept.length, 1, junk);
    assert.equal(JSON.parse(h.storage[kept[0]]).raw, junk);
    assert.equal(h.storage.curriculum_v4_state, junk, 'booting does not overwrite what it could not read');
    assert.doesNotThrow(() => h.run('render()'));
  }
});

test('never wipe: import, reset and restore each snapshot the state they replace', () => {
  const h = load({ now: NOW, state: RAW });
  h.run("gradeCard(buildQueue().find(q => q.type === 'recall').id, 3)");
  const live = h.storage.curriculum_v4_state;
  // Import an old export (schema 1): progress comes from the file, the game stays.
  h.run(`importState({ text: ${JSON.stringify(JSON.stringify({ ...fixture(), sessions: fixture().sessions.slice(0, 3) }))} })`);
  assert.equal(JSON.parse(h.storage['curriculum_backup:before-import']).raw, live);
  assert.equal(h.run('P.sessions.length'), 3);
  assert.equal(h.run('P.game.xp'), RETRO + 10, 'a pre-deck file cannot reset XP');
  assert.equal(h.run('Object.keys(P.srs).length'), 1, 'or card memory');
  // Reset really resets, but is recoverable.
  const beforeReset = h.storage.curriculum_v4_state;
  h.run('resetState()');
  assert.equal(h.run('P.sessions.length'), 0);
  assert.equal(h.run('P.game.xp'), 0);
  assert.equal(JSON.parse(h.storage['curriculum_backup:before-reset']).raw, beforeReset);
  const list = h.json('listBackups().map(b => b.tag)');
  assert.ok(list.includes('schema-1') && list.includes('before-import') && list.includes('before-reset') && list.some(t => t.startsWith('daily:')));
  // Restore the pre-reset snapshot.
  assert.equal(h.run("restoreBackup('curriculum_backup:before-reset')"), true);
  assert.equal(h.run('P.sessions.length'), 3);
  assert.equal(h.run('P.game.xp'), RETRO + 10);
  assert.ok(h.storage['curriculum_backup:before-restore']);
  assert.equal(h.run("restoreBackup('curriculum_backup:nope')"), false);
});

test('pull: a gist last written by v30 is migrated, and the local game is kept', async () => {
  const h = load({ now: NOW, state: { ...fixture(), sync: { token: 't', gistId: 'g', lastKnownUpdatedAt: null } } });
  h.run("gradeCard(buildQueue().find(q => q.type === 'recall').id, 3)");
  const remote = { ...fixture(), sessions: fixture().sessions.slice(0, 5) };
  delete remote.sync;
  h.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-11-29T00:00:00Z', files: { 'state.json': { content: JSON.stringify(remote) } } }) }));
  await h.run('pullFromGist()');
  assert.equal(h.run('P.schema'), 2);
  assert.equal(h.run('P.sessions.length'), 5);
  assert.equal(h.run('P.game.xp'), RETRO + 10);
  assert.equal(h.run('P.sync.token'), 't');
  assert.ok(h.storage['curriculum_backup:before-pull']);
  // A remote already on schema 2 replaces the game as well: it is the newer truth.
  const v2 = JSON.parse(h.storage.curriculum_v4_state);
  delete v2.sync;
  v2.game.xp = 99;
  h.setFetch(async () => ({ ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-11-29T01:00:00Z', files: { 'state.json': { content: JSON.stringify(v2) } } }) }));
  await h.run('pullFromGist()');
  assert.equal(h.run('P.game.xp'), 99);
});

test('export and sync payload: schema 2, the game and card memory travel, the token never does', () => {
  const h = load({ now: NOW, state: RAW });
  h.run("gradeCard(buildQueue().find(q => q.type === 'recall').id, 3); addCustomCard('Q', 'A', 2)");
  h.run('exportState()');
  const out = JSON.parse(h.exported[0]);
  assert.equal(out.schema, 2);
  assert.equal(out.sync, undefined);
  assert.ok(!h.exported[0].includes('not-a-real-token'));
  assert.equal(Object.keys(out.srs).length, 1);
  assert.equal(out.customCards.length, 1);
  assert.equal(out.game.xp, RETRO + 15);
  assert.deepEqual(h.json('statePayload()'), out);
});

test('daily snapshots: one per local day, the newest three kept', () => {
  let storage = {};
  let state = RAW;
  for (const day of ['2026-11-25', '2026-11-26', '2026-11-27', '2026-11-28', '2026-11-29']) {
    const h = load({ now: day + 'T09:00:00', state, extraStorage: storage });
    const again = load({ now: day + 'T21:00:00', state: h.storage.curriculum_v4_state, extraStorage: Object.fromEntries(Object.entries(h.storage).filter(e => e[0].startsWith('curriculum_backup:'))) });
    state = again.storage.curriculum_v4_state;
    storage = Object.fromEntries(Object.entries(again.storage).filter(e => e[0].startsWith('curriculum_backup:')));
  }
  const daily = Object.keys(storage).filter(k => k.startsWith('curriculum_backup:daily:')).sort();
  assert.deepEqual(daily, ['curriculum_backup:daily:2026-11-27', 'curriculum_backup:daily:2026-11-28', 'curriculum_backup:daily:2026-11-29']);
  assert.ok(storage['curriculum_backup:schema-1'], 'the pre-migration backup is not a daily: it is never pruned');
});

test('normalize: malformed game, srs and customCards in a stored save cannot crash a render', () => {
  const bad = { ...fixture(), schema: 2, game: { xp: 'lots', days: [], streak: null, goal: -5, accepted: 'x', paid: 3 }, srs: { a: null, b: { d: 'soon' }, c: { d: 1, st: 9 } }, customCards: [null, { id: 'u:1', f: 'Q', b: 'A' }, { id: 5 }] };
  const h = load({ now: NOW, state: bad, view: 'deck' });
  assert.deepEqual(h.errors, []);
  assert.equal(h.run('P.game.xp'), 0);
  assert.equal(h.run('P.game.goal'), 100);
  assert.deepEqual(h.json('Object.keys(P.srs)'), ['c']);
  assert.equal(h.run('P.customCards.length'), 1);
  assert.doesNotThrow(() => h.run("render(); S.view = 'page'; S.tab = 'progress'; render(); S.tab = 'cards'; render()"));
  assert.deepEqual(h.errors, []);
});
