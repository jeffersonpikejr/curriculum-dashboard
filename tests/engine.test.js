// Engine invariants, render smoke and source hygiene. Zero dependencies:
// node:test + node:vm. Run with `npm test`.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'), path = require('path');
const { load, REPO, moduleOrder } = require('./harness');
const { defaults, lapsedReader } = require('./fixtures/builders');

const DATES = ['2026-05-01T09:00', '2026-07-04T12:00', '2026-09-23T12:00', '2026-12-31T23:30', '2027-03-15T12:00', '2027-06-28T12:00'];
const CAPS = [10, 25, 48, 80, 120, 200, 400];

// Every modal type the app can open. Shrinks as features are removed.
const MODALS = ['log-session', 'edit-book', 'data', 'sync', 'autobalance'];

test('week math: weekIdx/idxToWeekKey round-trip over the horizon', () => {
  const { run } = load();
  for (let i = 1; i <= 56; i++) assert.equal(run(`weekIdx(idxToWeekKey(${i}))`), i);
});

for (const now of DATES) for (const cap of CAPS) {
  test(`solver invariants @ ${now} cap=${cap}: deterministic, horizon-clamped, idempotent after apply`, () => {
    const { run } = load({ now, state: lapsedReader() });
    const plan1 = `computeRebalancePlan({capacity:${cap}, capacitySource:'manual', locks:new Set()})`;
    const p1 = run(`JSON.stringify(${plan1})`);
    assert.equal(p1, run(`JSON.stringify(${plan1})`), 'same state -> same plan');
    const plan = JSON.parse(p1);
    for (const c of plan.changes) {
      assert.ok(run(`weekIdx(${JSON.stringify(c.toEnd)})`) <= 56, 'end past horizon');
      assert.ok(run(`weekIdx(${JSON.stringify(c.toStart)})`) <= run(`weekIdx(${JSON.stringify(c.toEnd)})`), 'start after end');
    }
    if (!plan.unresolved.length) assert.equal(plan.hotWeeks, 0, 'no unresolved books but weeks over capacity');
    run(`applyRebalancePlan(${plan1}, null)`);
    const again = JSON.parse(run(`JSON.stringify(${plan1})`));
    assert.equal(again.changes.length, 0, `rerun after apply proposed ${again.changes.length} more changes`);
    assert.equal(again.after, run('getWeeklyDemand().total'), 'footer "after" must equal the This Week pill post-apply');
  });
}

for (const [name, state] of [['defaults', defaults()], ['lapsed reader', lapsedReader()]]) {
  test(`render smoke (${name}): every tab, zoom, detail level and modal renders with zero console.error`, () => {
    const { run, errors } = load({ state });
    const tabs = ['this-week', 'timeline', 'log', ...run('T.map(t => "t" + t.id)')];
    for (const t of tabs) run(`S.tab=${JSON.stringify(t)}; render();`);
    for (const z of ['monthly', 'weekly']) for (let d = 1; d <= 5; d++) run(`S.tab='timeline'; S.zoom='${z}'; S.detail=${d}; render();`);
    for (const m of MODALS) run(`openModal(${JSON.stringify(m)}, {book:'friedman'}); closeModal();`);
    assert.deepEqual(errors, []);
  });
}

test('rebalance modal renders its diff rows (so the diff-row path is exercised)', () => {
  const { run, errors } = load({ state: defaults() });
  const html = run(`openModal('autobalance', {}); renderModal()`);
  assert.ok(html.includes('ab-diff-row'), 'expected at least one change row on the default state');
  assert.deepEqual(errors, []);
});

test('malformed synced state never bricks render()', () => {
  const bad = { bookStartOverrides: null, sessions: 'oops', scheduleLog: {}, autobalance: 7, bookProgress: [] };
  const { run, errors } = load({ state: bad });
  run('render()');
  assert.deepEqual(errors, []);
});

test('encoding: sources are clean UTF-8 with no CP1252 mojibake', () => {
  const re = /[ÂÃâÅ][\u0080-¿€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;
  const files = ['index.html', 'sw.js', 'css/app.css', 'css/legacy.css', ...moduleOrder().order.filter(f => f.startsWith('js/'))];
  for (const f of files) {
    const t = fs.readFileSync(path.join(REPO, f), 'utf8');
    assert.ok(!re.test(t) && !t.includes('�'), `${f} contains mojibake`);
  }
});
