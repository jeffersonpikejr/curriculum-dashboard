// @ts-check
// ── SAVE SCHEMA + MIGRATIONS ──
// Pure: no DOM, no storage. js/core/state.js calls migrateState() on anything
// it reads (localStorage, a pulled gist, an imported file); the backup is
// taken there, before this runs. tests/migration.test.js runs it in Node
// against a fixture shaped like a real v30 save.
//
// Rules, from the house save-hygiene conventions:
//   - schema-versioned; a save with no `schema` field is schema 1 (v1–v30);
//   - every step is ADDITIVE and shape-guarded: it only creates what is
//     missing and never deletes or rewrites an existing field;
//   - every step is idempotent: running it twice changes nothing more;
//   - a save from a NEWER schema is returned untouched, never downgraded.
import { defaultGame, retroactiveXp } from '../game/xp.js';

/** The schema this build reads and writes. */
export const SCHEMA = 2;

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);

/** @param {any} state @returns {number} */
export function schemaOf(state) {
  const v = state && state.schema;
  return (typeof v === 'number' && isFinite(v) && v >= 1) ? Math.floor(v) : 1;
}

/**
 * 1 → 2 (v31, the deck). Adds the game: FSRS card memory, the user's own
 * cards, and XP / streak state. Work logged before the game existed is not
 * thrown away: it is credited as retroactive XP at the live reward rates.
 * @param {any} s
 */
function v1ToV2(s) {
  if (!isObj(s.srs)) s.srs = {};
  if (!Array.isArray(s.customCards)) s.customCards = [];
  if (!isObj(s.game)) {
    const g = defaultGame();
    const retro = retroactiveXp(s);
    g.xp = retro.total;
    g.retroXp = retro.total;
    // Deliverables already ticked were just paid for above: mark them, so
    // un-ticking and re-ticking one cannot pay a second time.
    if (isObj(s.deliverablesDone)) for (const [k, v] of Object.entries(s.deliverablesDone)) if (v === true) g.paid[k] = 1;
    s.game = g;
  }
  s.schema = 2;
}

/** @type {Record<number, (s: any) => void>} step N upgrades schema N to N+1 */
const STEPS = { 1: v1ToV2 };

/**
 * Bring a parsed save up to SCHEMA, in place.
 * @param {any} state a parsed save object (not a string)
 * @returns {{ state: any, from: number, to: number, applied: number[], newer: boolean }}
 */
export function migrateState(state) {
  if (!isObj(state)) throw new TypeError('migrateState: save is not an object');
  const from = schemaOf(state);
  const applied = [];
  if (from > SCHEMA) return { state, from, to: from, applied, newer: true };
  for (let v = from; v < SCHEMA; v++) {
    const step = STEPS[v];
    if (!step) throw new Error(`migrateState: no migration from schema ${v}`);
    step(state);
    applied.push(v);
  }
  if (state.schema !== SCHEMA) state.schema = SCHEMA;
  return { state, from, to: SCHEMA, applied, newer: false };
}
