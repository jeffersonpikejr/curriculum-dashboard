// Synthetic state builders. This repo is public: NEVER commit real user state
// (sessions, notes, progress) as a fixture. These builders reproduce the
// structural shape the engine has to handle, with invented numbers.
'use strict';

// Backdated modal logs are anchored at local noon (see logSession).
const noon = iso => new Date(iso + 'T12:00:00').getTime();

function defaults() { return {}; }

// A reader who logged steadily May–early July, then lapsed, with one stale
// rebalance on Aug 29. At the default clock (2026-09-23 = week 4-W4, idx 20):
// memory-craft and fda-adaptive are overdue, make-it-stick and bogdan-villiger
// are active, six books are upcoming, outlive-cardio is complete.
function lapsedReader() {
  return {
    bookProgress: {
      'memory-craft': 100, 'make-it-stick': 50, 'friedman': 10, 'fda-adaptive': 20,
      'outlive-cardio': 80, 'story-mckee': 40, 'mearsheimer': 30,
    },
    bookCompleted: { 'outlive-cardio': true },
    bookStartOverrides: {
      'memory-craft': '3-W3', 'make-it-stick': '4-W3', 'friedman': '5-W2', 'raps-guidance': '5-W3',
      'story-mckee': '6-W1', 'mearsheimer': '6-W2', 'salt-fat-acid-heat': '8-W1', 'food-lab': '8-W2',
    },
    bookEndOverrides: {
      'memory-craft': '4-W2', 'fda-adaptive': '3-W3', 'make-it-stick': '5-W3', 'friedman': '6-W1',
      'raps-guidance': '6-W2', 'story-mckee': '7-W2', 'mearsheimer': '7-W4',
      'salt-fat-acid-heat': '8-W4', 'food-lab': '8-W4', 'bogdan-villiger': '5-W2',
    },
    deliverablesDone: {},
    sessions: [
      { ts: noon('2026-05-12'), bookKey: 'memory-craft', pagesRead: 30, durationMin: 0, notes: '' },
      { ts: noon('2026-05-14'), bookKey: 'fda-adaptive', pagesRead: 12, durationMin: 0, notes: '' },
      { ts: noon('2026-05-19'), bookKey: 'memory-craft', pagesRead: 40, durationMin: 0, notes: '' },
      { ts: noon('2026-05-27'), bookKey: 'make-it-stick', pagesRead: 25, durationMin: 0, notes: '' },
      { ts: noon('2026-06-03'), bookKey: 'outlive-cardio', pagesRead: 45, durationMin: 0, notes: '' },
      { ts: noon('2026-06-09'), bookKey: 'outlive-cardio', pagesRead: 35, durationMin: 0, notes: '' },
      { ts: noon('2026-06-22'), bookKey: 'make-it-stick', pagesRead: 25, durationMin: 0, notes: '' },
      { ts: noon('2026-06-30'), bookKey: 'story-mckee', pagesRead: 40, durationMin: 0, notes: '' },
      { ts: noon('2026-07-06'), bookKey: 'memory-craft', pagesRead: 30, durationMin: 0, notes: '' },
    ],
    scheduleLog: [
      { ts: noon('2026-08-29'), bookKey: 'memory-craft', field: 'endWeek', from: '1-W4', to: '4-W2', source: 'autobalance' },
      { ts: noon('2026-08-29'), bookKey: 'memory-craft', field: 'startWeek', from: '0-W1', to: '3-W3', source: 'autobalance' },
      { ts: noon('2026-06-01'), bookKey: 'story-mckee', field: 'endWeek', from: '3-W4', to: '5-W2' },
    ],
    leverageLog: [],
    customNotes: {},
    autobalance: {
      capacityMode: 'auto', manualCapacity: null, pinned: {}, dismissedUntilIdx: null,
      lastRunTs: noon('2026-08-29'),
      lastRun: {
        ts: noon('2026-08-29'), capacity: 120, capacitySource: 'default',
        changes: [{ bookKey: 'memory-craft', fromStart: '0-W1', toStart: '3-W3', fromEnd: '1-W4', toEnd: '4-W2' }],
      },
    },
  };
}

module.exports = { defaults, lapsedReader, noon };
