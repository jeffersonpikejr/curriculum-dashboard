// v28 (council P1 Session 1): removals, compatibility with v27 devices, and
// the pulled-forward fixes.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { load, REPO, moduleOrder } = require('./harness');
const { lapsedReader } = require('./fixtures/builders');

// v31: app.js became the modules under js/ and styles.css became css/*.css.
// "The source" is every app module, as the harness flattens them.
const APP = moduleOrder().order.filter(f => f.startsWith('js/')).map(f => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\n');
const CSS = ['css/legacy.css', 'css/app.css'].map(f => fs.readFileSync(path.join(REPO, f), 'utf8')).join('\n');

// The harness never runs bind() handlers, so a leftover reference inside an
// event handler would pass every behavioral test. Removed features are
// therefore also checked at the source level.
function assertRemoved(feature, { identifiers = [], strings = [], css = [] }) {
  for (const id of identifiers) {
    assert.ok(!new RegExp(`\\b${id}\\b`).test(APP), `${feature}: app.js still references ${id}`);
  }
  for (const s of strings) assert.ok(!APP.includes(s), `${feature}: app.js still contains ${JSON.stringify(s)}`);
  for (const c of css) assert.ok(!CSS.includes(c), `${feature}: styles.css still contains ${c}`);
}

test('removed: Add Resource → drafts → patch pipeline', () => {
  assertRemoved('drafts', {
    identifiers: ['draftEntries', 'DRAFTS_KEY', 'saveDrafts', 'loadDrafts', 'clearAllDrafts', 'removeDraft',
      'addDraftBook', 'addDraftTopic', 'nextFreeTopicId', 'generatePatch', 'draftsPayload', 'applyDraftsPayload',
      'MEDIA_TYPES', 'getMediaType', 'dateToWeekKey', 'weekKeyToLabel', 'weekKeyToDate'],
    strings: ['add-resource', "type === 'patch'", 'drafts.json', 'curriculum_v4_drafts'],
    css: ['.draft-banner', '.media-pill', '.always-show'],
  });
});

test('removed: dice / Activity Roll', () => {
  assertRemoved('dice', {
    identifiers: ['suggestRandomActivity', 'rollAgain', 'rollSave'],
    strings: ["type === 'roll'", 'data-modal="roll"', 'roll-save', 'roll-again'],
    css: ['.dice-', '.roll-pick', '.roll-reasons'],
  });
});

test('removed: reading timer (and the Log Session form no longer reads it)', () => {
  assertRemoved('timer', {
    identifiers: ['timerState', 'timerInterval', 'startTimer', 'pauseTimer', 'resetTimer', 'updateTimerDisplay'],
    strings: ["type === 'timer'", 'data-modal="timer"', 'timer-display', 'Pre-filled from timer'],
    css: ['.timer-display'],
  });
  const { run, errors } = load({ state: lapsedReader() });
  const html = run(`openModal('log-session', {}); renderModal()`);
  assert.ok(html.includes('id="session-duration"'), 'the Duration field stays');
  assert.deepEqual(errors, []);
});

test('removed: in-app Leverage Log UI (the state key stays for compatibility)', () => {
  assertRemoved('leverage', {
    identifiers: ['addLeverageEntry', 'saveLeverage'],
    strings: ["type === 'leverage'", 'data-modal="leverage"', 'save-leverage', 'Leverage notes:'],
    css: ['.leverage-entry', '.leverage-date', '.leverage-text'],
  });
  // Entries written by v27 must survive a load/save round trip untouched.
  const entries = [{ date: '2026-06-01', text: 'a principle' }];
  const { run } = load({ state: { ...lapsedReader(), leverageLog: entries } });
  run('savePersistent()');
  assert.deepEqual(JSON.parse(run('localStorage.getItem(STORAGE_KEY)')).leverageLog, entries);
  assert.deepEqual(JSON.parse(run('JSON.stringify(statePayload())')).leverageLog, entries, 'still synced to the gist');
});

test('removed: slip badge and the Obsidian + Anki tagline', () => {
  assertRemoved('slip badge + tagline', {
    identifiers: ['getBookSlipStats', 'slipBadge'],
    strings: ['↗ slipped', 'End pushed', 'Obsidian + Anki', 'Obsidian vault integration'],
    css: ['.ab-slip', '.header .sub'],
  });
  // The rebalance and edit-book modals still render without them.
  const { run, errors } = load({ state: lapsedReader() });
  run(`openModal('autobalance', {}); renderModal(); closeModal(); openModal('edit-book', {book:'memory-craft'}); renderModal()`);
  assert.deepEqual(errors, []);
});

test('export never contains the token, and round-trips through import (keeping the local sync block)', () => {
  const token = 'ghp_EXPORT_TEST_TOKEN';
  const a = load({ state: { ...lapsedReader(), sync: { token, gistId: 'g', lastKnownUpdatedAt: null } } });
  a.run('exportState()');
  assert.equal(a.exported.length, 1, 'one export written');
  const text = a.exported[0];
  assert.ok(!text.includes(token), 'the export must not carry the token');
  const parsed = JSON.parse(text);
  assert.ok(!('sync' in parsed), 'no sync block at all');
  assert.equal(parsed.sessions.length, lapsedReader().sessions.length);

  // Import on another device that has its own sync connection.
  const b = load({ state: { sync: { token: 'ghp_LOCAL', gistId: 'g2', lastKnownUpdatedAt: null } } });
  b.run(`importState({ text: ${JSON.stringify(text)} })`);
  assert.equal(b.run('P.sessions.length'), lapsedReader().sessions.length, 'state imported');
  assert.equal(b.run('P.sync.token'), 'ghp_LOCAL', 'the local sync block survives the import');
  assert.deepEqual(b.errors, []);
});

test('after a lapse, Rebalance prefills DEFAULT_CAPACITY (40), not 120, and says why', () => {
  const h = load({ now: '2026-09-23T12:00:00', state: lapsedReader() });
  assert.equal(h.json('getMeasuredCapacity()').value, null, 'the fixture has no recent reading weeks');
  const html = h.run(`openModal('autobalance', {}); renderModal()`);
  assert.equal(h.run('modalState.context.capacityInput'), 40);
  assert.equal(h.run("abEffectiveCapacity({ capacityInput: '', measured: { value: null } })"), 40);
  assert.ok(!html.includes('fewer than 2 logged weeks'), 'the old copy was false for a lapsed reader');
  assert.ok(html.includes('Default 40 pp/wk'));
});

// The pace pill of one book, as rendered on its card.
const pill = (h, k) => (/rp-pace [^"]*">([^<]*)</.exec(h.run(`renderBookProgress(${JSON.stringify(k)}, BOOK_PROGRESS[${JSON.stringify(k)}])`)) || [])[1];

test('pace pill: a just-started book is not BEHIND after its first pages, and on plan next week reads ON TRACK', () => {
  const a = load({ now: '2026-09-23T12:00:00', state: { bookShelved: { 'make-it-stick': true } } });
  a.run("startReading('make-it-stick')");
  assert.equal(pill(a, 'make-it-stick'), 'STARTING');
  a.run("logSession('make-it-stick', 10, 0, '', '2026-09-23')");
  assert.equal(pill(a, 'make-it-stick'), 'ON TRACK', 'was "10 PG BEHIND" before the fix');
  const b = load({ now: '2026-10-02T12:00:00', state: a.storage.curriculum_v4_state });
  b.run("logSession('make-it-stick', 10, 0, '', '2026-10-01')");
  assert.equal(pill(b, 'make-it-stick'), 'ON TRACK', 'exactly on plan one week in');
});

test('the full right-size: Shelve all, then Start reading two books, leaves a calm, stable plan', () => {
  const h = load({ now: '2026-09-23T12:00:00', state: lapsedReader() });
  h.run('shelveBooks(getShelfLists().inPlan, { clearLastRun: true })');
  h.run("startReading('make-it-stick'); startReading('friedman')");
  assert.deepEqual(h.json('getActiveBookEntries().map(e => e[0]).sort()'), ['friedman', 'make-it-stick']);
  assert.ok(h.run('getWeeklyDemand().total') <= 40, 'fits the default capacity');
  const html = h.run('renderThisWeek()');
  assert.ok(!html.includes('rebalance-banner'), 'no behind banner');
  assert.ok(!html.includes('OVERDUE') && !html.includes('PG BEHIND'), 'no alarm pills');
  const plan = h.json("computeRebalancePlan({ capacity: DEFAULT_CAPACITY, capacitySource: 'default', locks: new Set() })");
  assert.equal(plan.changes.length, 0, 'a later Rebalance at the default leaves the right-size alone');
});

// A gist response carrying a drafts.json that tries to inject a book and a topic.
function gistWith(stateObj) {
  return {
    id: 'g', updated_at: '2026-09-24T12:00:00Z',
    files: {
      'state.json': { content: JSON.stringify(stateObj) },
      'drafts.json': { content: JSON.stringify({
        entries: [{ kind: 'book', key: 'evil' }, { kind: 'topic', key: 99 }],
        books: { evil: { title: '<img src=x onerror=alert(1)>', totalPages: 10, currentPage: 0, startWeek: '0-W1', endWeek: '1-W1', topic: 99 } },
        topics: [{ id: 99, title: '<svg onload=alert(1)>', color: 'red', subs: [] }],
      }) },
    },
  };
}

test('compat: a pulled gist that still carries drafts.json (v27 devices push it) injects nothing', async () => {
  const h = load({ state: { ...lapsedReader(), sync: { token: 'ghp_TEST', gistId: 'g', lastKnownUpdatedAt: null } } });
  const booksBefore = h.run('Object.keys(BOOK_PROGRESS).length');
  const topicsBefore = h.run('T.length');
  h.setFetch(async () => ({ ok: true, status: 200, json: async () => gistWith(lapsedReader()) }));
  await h.run('pullFromGist()');
  assert.equal(h.run('Object.keys(BOOK_PROGRESS).length'), booksBefore);
  assert.equal(h.run('T.length'), topicsBefore);
  assert.equal(h.run("'evil' in BOOK_PROGRESS"), false);
  assert.equal(h.run('P.sessions.length'), lapsedReader().sessions.length, 'state.json still applies');
  assert.deepEqual(h.errors, []);
});

test('push sends only state.json, and never the token', async () => {
  const token = 'ghp_SECRET_TOKEN_VALUE';
  const h = load({ state: { ...lapsedReader(), sync: { token, gistId: 'g', lastKnownUpdatedAt: '2026-09-24T12:00:00Z' } } });
  const patches = [];
  h.setFetch(async (url, opts = {}) => {
    if (opts.method === 'PATCH') patches.push(JSON.parse(opts.body));
    return { ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-09-24T12:00:00Z', files: {} }) };
  });
  await h.run('pushToGist()');
  assert.equal(patches.length, 1, 'expected exactly one PATCH');
  assert.deepEqual(Object.keys(patches[0].files), ['state.json']);
  assert.ok(!JSON.stringify(patches[0]).includes(token), 'the PATCH body must never carry the token');
});
