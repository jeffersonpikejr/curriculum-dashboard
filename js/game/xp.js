// @ts-check
// ── XP, LEVELS, STREAKS, COMBOS ──
// Pure game arithmetic: no DOM, no storage, no clock of its own. Every
// function takes the game state and a local day key ('YYYY-MM-DD') and
// mutates only the object it is handed, so the same code runs in the app, in
// the save migration (retroactive XP) and in Node tests.

/**
 * @typedef {{ xp: number, n: number, ok: number, nu: number, q: number, a?: number, rv?: number, goal?: boolean }} DayStats
 *   xp earned, reviews, reviews remembered, new cards seen, quests finished, cards written,
 *   due reviews answered (what the daily review cap counts).
 * @typedef {{ count: number, best: number, lastDay: string|null, freezes: number, frozen: string[] }} Streak
 * @typedef {{
 *   xp: number, retroXp: number, goal: number, newPerDay: number, retention: number,
 *   days: Record<string, DayStats>, streak: Streak, bestCombo: number, reviews: number,
 *   badges: Record<string, number>, accepted: Record<string, string>,
 *   paid: Record<string, number>, bonusNew?: Record<string, number>,
 *   reviewsPerDay: number, bonusRev?: Record<string, number>,
 *   decksOff: Record<string, number>, deckTopic: Record<string, number>,
 *   sources: Record<string, boolean>
 * }} GameState
 *   accepted: homework card id -> the local day it was accepted.
 *   paid: deliverable key -> 1 once its XP has been paid (so un-ticking and
 *   re-ticking never pays twice). bonusNew / bonusRev: {day: extra new cards /
 *   reviews asked for}. reviewsPerDay: cap on due reviews dealt in a day.
 *   decksOff: imported decks that are paused. deckTopic: imported deck -> topic id.
 *   sources: your choices in "What you've read" (js/game/sources.js): a source id,
 *   or 'id#chapter', -> true (read, test me) or false (not yet). Absent = automatic.
 */

/** The reward table. One place, so the migration and the live game agree. */
export const XP = Object.freeze({
  recall: 10,          // a review you remembered (Hard, Good or Easy), before the combo
  miss: 4,             // a review you forgot: showing up still counts
  accept: 5,           // accepting a homework quest
  perPage: 2,          // finishing a reading quest, per page logged
  readMin: 10,         // floor for one reading log
  readMax: 120,        // cap for one reading log
  deliverable: 50,     // finishing a practice deliverable
  book: 200,           // retroactive only: a book already completed before v31
  addCard: 5,          // writing your own card
  addCardDailyCap: 10, // cards per day that earn it
  comboStep: 0.1,      // +10% per consecutive hit after the first...
  comboCap: 10,        // ...up to +100%
});

export const GOAL_CHOICES = Object.freeze([50, 100, 150, 250]);
export const NEW_PER_DAY_CHOICES = Object.freeze([0, 5, 8, 12, 20]);
export const RETENTION_CHOICES = Object.freeze([0.85, 0.9, 0.95]);
export const REVIEWS_PER_DAY_CHOICES = Object.freeze([25, 50, 100, 200, 9999]);
export const MAX_FREEZES = 2;
export const DAYS_KEPT = 400;

export const LEVEL_TITLES = Object.freeze([
  'Novice', 'Initiate', 'Apprentice', 'Student', 'Scribe', 'Scholar', 'Adept', 'Analyst',
  'Strategist', 'Specialist', 'Expert', 'Savant', 'Sage', 'Master', 'Loremaster',
  'Virtuoso', 'Luminary', 'Archon', 'Grandmaster', 'Polymath',
]);

/** @returns {GameState} */
export function defaultGame() {
  return {
    xp: 0, retroXp: 0, goal: 100, newPerDay: 8, retention: 0.9,
    days: {}, streak: { count: 0, best: 0, lastDay: null, freezes: 0, frozen: [] },
    bestCombo: 0, reviews: 0, badges: {}, accepted: {}, paid: {},
    reviewsPerDay: 50, decksOff: {}, deckTopic: {}, sources: {},
  };
}

/** Total XP needed to reach `level` (level 1 = 0). 100, 300, 600, 1000, ... */
export function xpForLevel(level) {
  const n = Math.max(1, Math.floor(level));
  return 50 * n * (n - 1);
}

/** @param {number} xp */
export function levelInfo(xp) {
  const total = Math.max(0, Math.floor(+xp || 0));
  // Invert 50·n·(n-1) <= total.
  let level = Math.floor((1 + Math.sqrt(1 + total / 12.5)) / 2);
  while (xpForLevel(level + 1) <= total) level++;
  while (level > 1 && xpForLevel(level) > total) level--;
  const base = xpForLevel(level), next = xpForLevel(level + 1);
  return {
    level, title: levelTitle(level), xp: total,
    into: total - base, span: next - base, toNext: next - total,
    pct: Math.max(0, Math.min(1, (total - base) / (next - base))),
  };
}

/** @param {number} level */
export function levelTitle(level) {
  const last = LEVEL_TITLES.length;
  if (level <= last) return LEVEL_TITLES[Math.max(1, level) - 1];
  return `${LEVEL_TITLES[last - 1]} +${level - last}`;
}

/** Multiplier for the `combo`-th consecutive hit (1-based). 1.0, 1.1 ... 2.0. */
export function comboMultiplier(combo) {
  const extra = Math.max(0, Math.min(XP.comboCap, Math.floor(combo) - 1));
  return 1 + XP.comboStep * extra;
}

/** XP for one review. `remembered` = Hard, Good or Easy. */
export function reviewXp(remembered, combo) {
  return remembered ? Math.round(XP.recall * comboMultiplier(combo)) : XP.miss;
}

/** XP for logging `pages` of reading from a quest. */
export function readingXp(pages) {
  const p = Math.max(0, Math.floor(+pages || 0));
  if (p === 0) return 0;
  return Math.max(XP.readMin, Math.min(XP.readMax, p * XP.perPage));
}

/** 'YYYY-MM-DD' + n days, in local-calendar arithmetic (noon avoids DST edges). */
export function addDays(dayIso, n) {
  const d = new Date(dayIso + 'T12:00:00');
  d.setDate(d.getDate() + n);
  const p = v => String(v).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Whole days from a to b (b later = positive). */
export function dayDiff(a, b) {
  return Math.round((new Date(b + 'T12:00:00').getTime() - new Date(a + 'T12:00:00').getTime()) / 86400000);
}

/** @param {GameState} g @param {string} day @returns {DayStats} */
export function dayStats(g, day) {
  if (!g.days[day] || typeof g.days[day] !== 'object') g.days[day] = { xp: 0, n: 0, ok: 0, nu: 0, q: 0 };
  const d = g.days[day];
  for (const k of ['xp', 'n', 'ok', 'nu', 'q']) if (typeof d[k] !== 'number' || !isFinite(d[k])) d[k] = 0;
  return d;
}

/**
 * The streak as it stands on `today`, without writing: the run of days that
 * met the goal, alive if the last one was today or yesterday, or if banked
 * freezes can still cover the gap (atRisk = today not yet done).
 * @param {GameState} g @param {string} today
 */
export function streakStatus(g, today) {
  const s = g.streak;
  if (!s || !s.lastDay || !s.count) return { count: 0, doneToday: false, atRisk: false, freezes: s ? s.freezes : 0, covered: 0 };
  const gap = dayDiff(s.lastDay, today) - 1; // full days missed between lastDay and today
  if (gap < 0) return { count: s.count, doneToday: true, atRisk: false, freezes: s.freezes, covered: 0 };
  if (gap === 0) return { count: s.count, doneToday: false, atRisk: true, freezes: s.freezes, covered: 0 };
  if (gap <= s.freezes) return { count: s.count, doneToday: false, atRisk: true, freezes: s.freezes, covered: gap };
  return { count: 0, doneToday: false, atRisk: false, freezes: s.freezes, covered: 0 };
}

/**
 * Add XP to a day. Rolls the level, and when the day first reaches the goal,
 * extends the streak (spending freezes for missed days, earning one every 7).
 * @param {GameState} g @param {string} day @param {number} amount
 * @returns {{ gained: number, levelBefore: number, levelAfter: number, leveledUp: boolean,
 *            goalHit: boolean, streak: number, freezeUsed: number, freezeEarned: boolean }}
 */
export function awardXp(g, day, amount) {
  const gained = Math.max(0, Math.round(+amount || 0));
  const levelBefore = levelInfo(g.xp).level;
  const d = dayStats(g, day);
  const wasMet = d.xp >= g.goal;
  g.xp += gained;
  d.xp += gained;
  const levelAfter = levelInfo(g.xp).level;
  let goalHit = false, freezeUsed = 0, freezeEarned = false;
  if (!wasMet && d.xp >= g.goal && !d.goal) {
    d.goal = true;
    goalHit = true;
    const s = g.streak;
    const live = streakStatus(g, day);
    if (s.lastDay === day) { /* already counted */ }
    else if (live.count > 0) {
      freezeUsed = live.covered;
      for (let i = 1; i <= freezeUsed; i++) s.frozen.push(addDays(s.lastDay || day, i));
      s.frozen = s.frozen.slice(-30);
      s.freezes -= freezeUsed;
      s.count += 1;
    } else s.count = 1;
    s.lastDay = day;
    s.best = Math.max(s.best || 0, s.count);
    if (s.count % 7 === 0 && s.freezes < MAX_FREEZES) { s.freezes += 1; freezeEarned = true; }
  }
  return { gained, levelBefore, levelAfter, leveledUp: levelAfter > levelBefore, goalHit, streak: g.streak.count, freezeUsed, freezeEarned };
}

/** Take XP back (undo). Never drops below zero; leaves the streak alone unless the goal is un-met again. */
export function revokeXp(g, day, amount) {
  const n = Math.max(0, Math.round(+amount || 0));
  const d = dayStats(g, day);
  g.xp = Math.max(0, g.xp - n);
  d.xp = Math.max(0, d.xp - n);
}

/** Drop per-day rows older than DAYS_KEPT. */
export function pruneDays(g, today) {
  const cutoff = addDays(today, -DAYS_KEPT);
  for (const k of Object.keys(g.days)) if (k < cutoff) delete g.days[k];
}

/**
 * Retroactive XP for work logged before the game existed, from the reward
 * table above: pages read, deliverables ticked, books finished.
 * @param {{ sessions?: any[], deliverablesDone?: Record<string, any>, bookCompleted?: Record<string, any> }} state
 */
export function retroactiveXp(state) {
  const sessions = Array.isArray(state.sessions) ? state.sessions : [];
  const pages = sessions.reduce((sum, s) => sum + Math.max(0, +(s && s.pagesRead) || 0), 0);
  const dels = Object.values(state.deliverablesDone && typeof state.deliverablesDone === 'object' ? state.deliverablesDone : {}).filter(v => v === true).length;
  const books = Object.values(state.bookCompleted && typeof state.bookCompleted === 'object' ? state.bookCompleted : {}).filter(v => v === true).length;
  const total = Math.round(pages * XP.perPage + dels * XP.deliverable + books * XP.book);
  return { pages, deliverables: dels, books, total };
}

/**
 * Badges: id, name, how to earn it, and a predicate over lifetime counters.
 * @type {ReadonlyArray<{ id: string, name: string, how: string, test: (c: BadgeCounters) => boolean }>}
 * @typedef {{ reviews: number, streak: number, bestCombo: number, custom: number, quests: number,
 *             level: number, mature: number, perfect: boolean }} BadgeCounters
 */
export const BADGES = Object.freeze([
  { id: 'first', name: 'First recall', how: 'Review your first card', test: c => c.reviews >= 1 },
  { id: 'r100', name: 'Centurion', how: '100 reviews', test: c => c.reviews >= 100 },
  { id: 'r500', name: 'Five hundred', how: '500 reviews', test: c => c.reviews >= 500 },
  { id: 'r2000', name: 'Two thousand', how: '2,000 reviews', test: c => c.reviews >= 2000 },
  { id: 'combo10', name: 'On a roll', how: 'A 10-card combo', test: c => c.bestCombo >= 10 },
  { id: 'combo25', name: 'Unbroken', how: 'A 25-card combo', test: c => c.bestCombo >= 25 },
  { id: 'perfect', name: 'Clean sheet', how: 'A session of 10+ cards with no misses', test: c => c.perfect },
  { id: 's3', name: 'Three in a row', how: 'A 3-day streak', test: c => c.streak >= 3 },
  { id: 's7', name: 'One week', how: 'A 7-day streak', test: c => c.streak >= 7 },
  { id: 's30', name: 'One month', how: 'A 30-day streak', test: c => c.streak >= 30 },
  { id: 's100', name: 'Hundred days', how: 'A 100-day streak', test: c => c.streak >= 100 },
  { id: 'quest1', name: 'Challenge met', how: 'Finish a homework quest', test: c => c.quests >= 1 },
  { id: 'quest25', name: 'Workhorse', how: 'Finish 25 quests', test: c => c.quests >= 25 },
  { id: 'own1', name: 'Author', how: 'Write your own card', test: c => c.custom >= 1 },
  { id: 'own25', name: 'Deck builder', how: 'Write 25 cards', test: c => c.custom >= 25 },
  { id: 'mature25', name: 'It stuck', how: '25 cards with a 3-week memory', test: c => c.mature >= 25 },
  { id: 'mature100', name: 'Long memory', how: '100 cards with a 3-week memory', test: c => c.mature >= 100 },
  { id: 'lvl5', name: 'Scribe', how: 'Reach level 5', test: c => c.level >= 5 },
  { id: 'lvl10', name: 'Specialist', how: 'Reach level 10', test: c => c.level >= 10 },
  { id: 'lvl20', name: 'Polymath', how: 'Reach level 20', test: c => c.level >= 20 },
]);

/**
 * Grant any badge whose predicate now holds. Returns the newly earned ones.
 * @param {GameState} g @param {BadgeCounters} counters @param {number} ts
 */
export function grantBadges(g, counters, ts) {
  const earned = [];
  for (const b of BADGES) {
    if (g.badges[b.id]) continue;
    let ok = false;
    try { ok = b.test(counters); } catch (_) { ok = false; }
    if (ok) { g.badges[b.id] = ts; earned.push(b); }
  }
  return earned;
}
