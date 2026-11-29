// Session 2 acceptance contract: council fix list P1-4 to P1-7, plus the
// calendar-horizon decision (P2-4). Every test describes behavior that does
// not exist yet, so each is marked todo and documents a known defect.
//
// Lives outside the tests/*.test.js glob on purpose: node:test prints todo
// failures with stack traces, which would make every commit look red.
// Run on demand: npm run test:todo. When a Session 2 fix lands, move its test
// into a *.test.js file and drop the todo marker.
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { load } = require('../harness');
const { lapsedReader } = require('../fixtures/builders');

const todo = reason => ({ todo: reason });

test('the curriculum clock never runs backward after the Jun-2027 horizon', todo('P2-4 / CUR-031: dateToMonthIdx clamps to [0,13] while week-of-month keeps cycling'), () => {
  const a = load({ now: '2027-06-30T12:00' }).run('CURRENT_MONTH_IDX*4+CURRENT_WEEK_OF_MONTH');
  const b = load({ now: '2027-07-05T12:00' }).run('CURRENT_MONTH_IDX*4+CURRENT_WEEK_OF_MONTH');
  assert.ok(b >= a, `week idx went ${a} -> ${b}`);
});

test('after an 8-week lapse, capacity falls back to the all-time reading-week median, never a constant', todo('P1-4 / CUR-002'), () => {
  const { json } = load({ state: lapsedReader() });
  const m = json('getMeasuredCapacity()');
  assert.ok(m.value != null && m.value > 0, `expected an age-labelled fallback, got ${JSON.stringify(m)}`);
});

test('the rebalance footer states committed load as a percentage of capacity', todo('P1-4 / CUR-004'), () => {
  const { run } = load({ state: lapsedReader() });
  const html = run(`openModal('autobalance', {}); renderModal()`);
  assert.match(html, /% of capacity/);
});

test('the headline splits the weekly rate from overdue backlog', todo('P1-5 / CUR-005'), () => {
  const { json } = load({ state: lapsedReader() });
  const d = json('getWeeklyDemand()');
  assert.ok('rate' in d && 'backlog' in d, 'getWeeklyDemand should return {rate, backlog}');
});

test('no BEHIND pill on the day a rebalance is applied', todo('P1-5 / CUR-019: anchor the pill to the plan, not the historical start'), () => {
  const { run } = load({ state: lapsedReader() });
  run(`applyRebalancePlan(computeRebalancePlan({capacity:40, capacitySource:'manual', locks:new Set()}), null)`);
  assert.ok(!run('renderThisWeek()').includes('PG BEHIND'));
});

test('a book started with prior progress reads ON TRACK, not AHEAD, when exactly on plan', todo('P1-5 / CUR-019: store the page at promotion and measure from it'), () => {
  const a = load({ now: '2026-09-23T12:00:00', state: { bookProgress: { 'make-it-stick': 66 }, bookShelved: { 'make-it-stick': true } } });
  a.run("startReading('make-it-stick')");
  const b = load({ now: '2026-10-02T12:00:00', state: a.storage.curriculum_v4_state });
  b.run("logSession('make-it-stick', 20, 0, '', '2026-10-01')"); // exactly one lane's worth
  const label = (/rp-pace [^"]*">([^<]*)</.exec(b.run("renderBookProgress('make-it-stick', BOOK_PROGRESS['make-it-stick'])")) || [])[1];
  assert.equal(label, 'ON TRACK');
});

test('a device with no conflict baseline never PATCHes the gist blind', todo('P1-6 / CUR-003'), async () => {
  const h = load({ state: { ...lapsedReader(), sync: { token: 't', gistId: 'g', lastKnownUpdatedAt: null } } });
  const calls = [];
  h.setFetch(async (url, opts = {}) => {
    calls.push(opts.method || 'GET');
    return { ok: true, status: 200, json: async () => ({ id: 'g', updated_at: '2026-09-01T00:00:00Z', files: {} }) };
  });
  await h.run('pushToGist()').catch(() => {});
  assert.ok(!calls.includes('PATCH') || calls.indexOf('GET') < calls.indexOf('PATCH'), `calls: ${calls}`);
});

test('an Update-token path swaps the credential without pulling over local data', todo('P1-6 / CUR-001'), () => {
  const { run } = load({ state: lapsedReader() });
  assert.equal(run('typeof updateSyncToken'), 'function');
});

test('a local snapshot is taken before any pull, connect-pull, import or reset', todo('P1-6 / CUR-053'), () => {
  const { run } = load({ state: lapsedReader() });
  assert.equal(run('typeof listSnapshots'), 'function');
});
