// @ts-check
// ── THE GAME ──
// Everything the deck does to state, with no DOM: which card comes next,
// what a grade or a quest is worth, undo, the user's own cards, and the
// numbers the HUD and the Progress page show. The UI (js/ui/deck.js) calls
// these and animates the result; tests call them directly.
import { BOOK_PROGRESS, CURRENT_MONTH_IDX, CURRENT_WEEK_OF_MONTH, MF, MY, SYNTOPIC_CLUSTERS, T } from '../data.js';
import { localDayKey, todayIso } from '../core/dates.js';
import { deckPaused, importedCards, importedDecks } from '../core/decks.js';
import { P, savePersistent, snapshotBefore } from '../core/state.js';
import { acceptCard, cardStopPage, completeCard, deferCard, getHomework, getTodayCards, undoCardAction } from '../core/homework.js';
import { generateCards, newCardRank } from './recall.js';
import { SEED_CARDS } from './seed-cards.js';
import { AGAIN, LEARN_AHEAD_MS, intervalLabel, isLearning, isMature, isReview, rate } from './srs.js';
import { XP, addDays, awardXp, comboMultiplier, dayStats, grantBadges, levelInfo, pruneDays, readingXp, reviewXp, streakStatus } from './xp.js';

/**
 * @typedef {import('./recall.js').RecallCard} RecallCard
 * @typedef {{ id: string, type: 'recall'|'quest', card?: RecallCard, quest?: any, phase: 'new'|'learning'|'review'|'quest' }} QueueItem
 */

// ── CARD LIBRARY ──
const topicShort = id => { const t = T.find(x => x.id === id); return t ? (t.short || t.title) : 'General'; };
const wkToIdx = wk => { const [m, w] = String(wk).split('-W').map(Number); return (isNaN(m) || isNaN(w)) ? 1 : m * 4 + w; };
export function curriculumWeekIdx() { return CURRENT_MONTH_IDX * 4 + CURRENT_WEEK_OF_MONTH; }

/** @type {RecallCard[]|null} */
let _builtin = null;
/** Generated cards (from data.js) plus the concept deck. Built once. @returns {RecallCard[]} */
export function builtinCards() {
  if (_builtin) return _builtin;
  const generated = generateCards({ T, BOOK_PROGRESS, SYNTOPIC_CLUSTERS, MF, MY });
  /** @type {RecallCard[]} */
  const concepts = SEED_CARDS.map(([id, topic, at, src, q, a]) => ({
    id: 'c:' + id, kind: 'concept', topic, kicker: `${topicShort(topic)} · Concept`,
    front: q, back: a, note: src, at: wkToIdx(at), weight: 3,
  }));
  _builtin = [...concepts, ...generated];
  return _builtin;
}

/** The user's own cards as deck cards. @returns {RecallCard[]} */
export function customCardList() {
  return P.customCards.map(c => ({
    id: c.id, kind: /** @type {const} */ ('custom'), topic: +c.t || 0, kicker: `${c.t ? topicShort(+c.t) : 'General'} · Your card`,
    front: c.f, back: c.b, at: 0, weight: 99,
  }));
}

/** Every card: your own, the built-in ones, and decks imported from Anki (paused decks included). */
export function allCards() { return [...customCardList(), ...builtinCards(), ...importedCards()]; }
/** @param {RecallCard} c true when the card belongs to an imported deck that is paused */
export function isPaused(c) { return c.kind === 'anki' && deckPaused(c.deck || ''); }
/** @param {string} id */
export function cardById(id) { return allCards().find(c => c.id === id) || null; }
/** @param {RecallCard} c */
export function isUnlocked(c) { return c.at <= curriculumWeekIdx(); }
/** Place in the new-card order: an imported deck keeps its own order, the rest is a weighted shuffle. */
const newRank = c => (typeof c.rank === 'number' ? c.rank : newCardRank(c));

// ── THIS RUN (in memory: resets on reload, never synced) ──
// sinceQuest counts recall cards graded since a challenge card was last on top.
export const RUN = { combo: 0, best: 0, n: 0, ok: 0, xp: 0, startedAt: 0, sinceQuest: 0, /** @type {string[]} */ ahead: [] };
/** A challenge card is dealt after this many recall cards. */
export const QUEST_EVERY = 3;

/** One-deep undo: the game state and the card memory as they were before the last action. */
/** @type {null | { kind: 'review'|'quest'|'add', id?: string, ids?: string[], prev?: any, game: string, run: string }} */
let _gameUndo = null;
function takeUndo(kind, extra) {
  _gameUndo = { kind, ...extra, game: JSON.stringify(P.game), run: JSON.stringify(RUN) };
}
export function canUndo() { return !!_gameUndo; }

/** Reverse exactly the last deck action (a grade, a quest move, or an added card). */
export function undoLast() {
  const u = _gameUndo;
  if (!u) return { ok: false };
  _gameUndo = null;
  if (u.kind === 'review' && u.id) {
    if (u.prev) P.srs[u.id] = u.prev; else delete P.srs[u.id];
  } else if (u.kind === 'quest') {
    undoCardAction();
  } else if (u.kind === 'add' && u.ids) {
    const gone = new Set(u.ids);
    P.customCards = P.customCards.filter(c => !gone.has(c.id));
    gone.forEach(id => { delete P.srs[id]; });
  }
  P.game = JSON.parse(u.game);
  Object.assign(RUN, JSON.parse(u.run));
  savePersistent();
  return { ok: true, kind: u.kind, id: u.id };
}

// ── THE QUEUE ──
const bonusNewToday = today => (P.game.bonusNew && +P.game.bonusNew[today]) || 0;
const bonusRevToday = today => (P.game.bonusRev && +P.game.bonusRev[today]) || 0;
/** Due reviews held back by today's cap, as of the last buildQueue(). */
export const QUEUE_INFO = { backlog: 0 };

/**
 * What the deck holds right now, top card first. Rebuilt from state after
 * every action, so it is always true to the clock: a card graded Again comes
 * back when its learning step is due.
 *
 * Order: learning cards that are due; then reviews due today and new cards
 * (one new after every two reviews), with a homework challenge after every
 * third recall card; then, only when nothing else is left, learning cards
 * due within the next 20 minutes.
 * @param {number} [now] @param {string|null} [pinId] keep this card on top if it is still in the queue
 * @returns {QueueItem[]}
 */
export function buildQueue(now, pinId) {
  const t = typeof now === 'number' ? now : Date.now();
  const today = todayIso();
  const srs = P.srs;
  const aheadSet = new Set(RUN.ahead);
  /** @type {QueueItem[]} */ const learnDue = [];
  /** @type {QueueItem[]} */ const learnSoon = [];
  /** @type {QueueItem[]} */ const reviews = [];
  /** @type {RecallCard[]} */ const fresh = [];
  /** @type {RecallCard[]} */ const freshOwn = [];
  /** @type {QueueItem[]} */ const pulled = [];
  for (const card of allCards()) {
    const e = srs[card.id];
    if ((e && e.x) || isPaused(card)) continue;
    if (!e) {
      if (card.kind === 'custom') freshOwn.push(card);
      else if (isUnlocked(card)) fresh.push(card);
      continue;
    }
    if (isLearning(e)) {
      if (e.d <= t) learnDue.push({ id: card.id, type: 'recall', card, phase: 'learning' });
      else if (e.d <= t + LEARN_AHEAD_MS) learnSoon.push({ id: card.id, type: 'recall', card, phase: 'learning' });
    } else if (isReview(e)) {
      if (localDayKey(e.d) <= today) reviews.push({ id: card.id, type: 'recall', card, phase: 'review' });
      else if (aheadSet.has(card.id)) pulled.push({ id: card.id, type: 'recall', card, phase: 'review' });
    }
  }
  const due = id => srs[id].d;
  learnDue.sort((a, b) => due(a.id) - due(b.id));
  learnSoon.sort((a, b) => due(a.id) - due(b.id));
  reviews.sort((a, b) => due(a.id) - due(b.id) || (a.id < b.id ? -1 : 1));
  // A daily cap on due reviews, longest-overdue first: a backlog (a deck just
  // imported, a week away) is worked down at a steady rate instead of landing
  // as a wall. Reviews pulled ahead on request are not counted against it.
  const capLeft = Math.max(0, P.game.reviewsPerDay + bonusRevToday(today) - (+dayStats(P.game, today).rv || 0));
  QUEUE_INFO.backlog = Math.max(0, reviews.length - capLeft);
  reviews.length = Math.min(reviews.length, capLeft);
  pulled.sort((a, b) => due(a.id) - due(b.id));
  reviews.push(...pulled);

  // New cards: your own always come in; the rest up to today's allowance.
  const seenToday = dayStats(P.game, today).nu;
  const allowance = Math.max(0, P.game.newPerDay + bonusNewToday(today) - seenToday);
  fresh.sort((a, b) => newRank(a) - newRank(b) || (a.id < b.id ? -1 : 1));
  /** @type {QueueItem[]} */
  const news = [...freshOwn, ...fresh.slice(0, Math.max(0, allowance - freshOwn.length))]
    .map(card => ({ id: card.id, type: /** @type {const} */ ('recall'), card, phase: /** @type {const} */ ('new') }));

  /** @type {QueueItem[]} */
  const main = [];
  let r = 0, n = 0;
  while (r < reviews.length || n < news.length) {
    for (let k = 0; k < 2 && r < reviews.length; k++) main.push(reviews[r++]);
    if (n < news.length) main.push(news[n++]);
  }
  /** @type {QueueItem[]} */
  const offers = getHomework().offers.map(q => ({ id: q.id, type: /** @type {const} */ ('quest'), quest: q, phase: /** @type {const} */ ('quest') }));
  // The queue is rebuilt after every card, so a fixed slot would keep sliding
  // away. The slot counts down instead: QUEST_EVERY recall cards, then a challenge.
  const first = Math.max(0, QUEST_EVERY - RUN.sinceQuest);
  offers.forEach((o, i) => { main.splice(Math.min(main.length, first + i * (QUEST_EVERY + 1)), 0, o); });

  let queue = [...learnDue, ...main];
  if (!queue.length) queue = learnSoon;
  if (pinId) {
    const at = queue.findIndex(q => q.id === pinId);
    if (at > 0) queue.unshift(queue.splice(at, 1)[0]);
  }
  return queue;
}

/** What is waiting once the queue is empty: learning cards still cooling, and tomorrow's load. */
export function comingUp(now) {
  const t = typeof now === 'number' ? now : Date.now();
  const tomorrow = addDays(todayIso(), 1);
  let nextLearn = 0, dueTomorrow = 0, later = 0;
  const known = new Set(allCards().filter(c => !isPaused(c)).map(c => c.id));
  for (const [id, e] of Object.entries(P.srs)) {
    if (e.x || !known.has(id)) continue;
    if (isLearning(e) && e.d > t) nextLearn = nextLearn ? Math.min(nextLearn, e.d) : e.d;
    else if (isReview(e)) { if (localDayKey(e.d) === tomorrow) dueTomorrow++; else if (localDayKey(e.d) > tomorrow) later++; }
  }
  const unlockedNew = allCards().filter(c => !P.srs[c.id] && !isPaused(c) && (c.kind === 'custom' || isUnlocked(c))).length;
  buildQueue(t);
  return { nextLearn, nextLearnIn: nextLearn ? intervalLabel(nextLearn - t) : '', dueTomorrow, later, unlockedNew, backlog: QUEUE_INFO.backlog };
}

// ── BADGES ──
function badgeCounters(perfect) {
  const g = P.game;
  const quests = Object.values(g.days).reduce((s, d) => s + (+(d && d.q) || 0), 0);
  const mature = Object.values(P.srs).filter(isMature).length;
  return { reviews: g.reviews, streak: Math.max(g.streak.best || 0, g.streak.count || 0), bestCombo: g.bestCombo, custom: P.customCards.length, quests, level: levelInfo(g.xp).level, mature, perfect: !!perfect };
}

/** Called when the deck runs dry: grants the clean-sheet badge if this run earned it. */
export function finishRun() {
  const perfect = RUN.n >= 10 && RUN.ok === RUN.n;
  const badges = grantBadges(P.game, badgeCounters(perfect), Date.now());
  if (badges.length) savePersistent();
  return { badges, perfect };
}

// ── GRADING ──
/**
 * Grade a recall card: FSRS reschedules it, the combo moves, XP is paid.
 * @param {string} id @param {1|2|3|4} grade @param {number} [now]
 */
export function gradeCard(id, grade, now) {
  const t = typeof now === 'number' ? now : Date.now();
  const card = cardById(id);
  if (!card || ![1, 2, 3, 4].includes(grade)) return { ok: false };
  const g = P.game, today = todayIso();
  const prev = P.srs[id];
  const isNew = !prev;
  takeUndo('review', { id, prev: prev ? { ...prev } : null });
  const next = rate(prev, grade, t, g.retention);
  P.srs[id] = next;
  const remembered = grade > AGAIN;
  RUN.combo = remembered ? RUN.combo + 1 : 0;
  RUN.best = Math.max(RUN.best, RUN.combo);
  if (!RUN.startedAt) RUN.startedAt = t;
  RUN.n++; if (remembered) RUN.ok++;
  RUN.sinceQuest++;
  RUN.ahead = RUN.ahead.filter(x => x !== id);
  const xp = reviewXp(remembered, RUN.combo);
  RUN.xp += xp;
  const d = dayStats(g, today);
  d.n++; if (remembered) d.ok++; if (isNew) d.nu++;
  if (isReview(prev) && localDayKey(/** @type {any} */ (prev).d) <= today) d.rv = (+d.rv || 0) + 1;
  g.reviews++;
  g.bestCombo = Math.max(g.bestCombo, RUN.combo);
  const award = awardXp(g, today, xp);
  const badges = grantBadges(g, badgeCounters(false), t);
  pruneDays(g, today);
  savePersistent();
  return { ok: true, xp, combo: RUN.combo, mult: comboMultiplier(RUN.combo), remembered, isNew, award, badges, next: intervalLabel(next.d - t), relearn: isLearning(next) };
}

// ── QUESTS (homework) ──
function payDeliverable(key) {
  const g = P.game;
  if (!g.paid || typeof g.paid !== 'object') g.paid = {};
  if (g.paid[key]) return 0;
  g.paid[key] = 1;
  return XP.deliverable;
}

function settle(xp, quest, noSave) {
  const g = P.game, today = todayIso();
  if (quest) dayStats(g, today).q++;
  const award = awardXp(g, today, xp);
  const badges = grantBadges(g, badgeCounters(false), Date.now());
  if (!noSave) savePersistent();
  return { award, badges };
}

/** Swipe right on a homework card. */
export function acceptQuest(id) {
  takeUndo('quest', { id });
  const r = acceptCard(id);
  if (!r.ok) { _gameUndo = null; return { ...r, xp: 0 }; }
  RUN.sinceQuest = 0;
  return { ...r, xp: XP.accept, ...settle(XP.accept, false) };
}

/** Swipe left on a homework card: tomorrow. No XP, no penalty. */
export function deferQuest(id) {
  takeUndo('quest', { id });
  const r = deferCard(id);
  if (!r.ok) _gameUndo = null;
  else RUN.sinceQuest = 0;
  return { ...r, xp: 0 };
}

/**
 * Finish a quest: a reading quest logs up to `stoppedAt`, a practice quest
 * ticks its deliverable. Pays per page read, or once per deliverable.
 * @param {string} id @param {number|string} [stoppedAt]
 */
export function completeQuest(id, stoppedAt) {
  const card = getTodayCards().find(c => c.id === id);
  if (!card) return { ok: false, xp: 0 };
  takeUndo('quest', { id });
  const page = card.kind === 'read' ? cardStopPage(card, stoppedAt) : null;
  const r = completeCard(id, stoppedAt);
  if (!r.ok) { _gameUndo = null; return { ...r, xp: 0 }; }
  if (!card.accepted) RUN.sinceQuest = 0;
  const xp = card.kind === 'read' ? readingXp((page || card.current) - card.current) : payDeliverable(card.key);
  return { ...r, xp, ...settle(xp, true) };
}

/**
 * Pages logged outside the deck (Log Session, a page raised in Edit) earn the
 * same rate. Does NOT save: the caller's own save, which follows, carries it,
 * so one user action stays one write.
 */
export function creditReading(pages) {
  const xp = readingXp(pages);
  if (!xp) return { xp: 0 };
  return { xp, ...settle(xp, false, true) };
}

/** A deliverable ticked outside the deck (a topic page) pays once, like a quest. Does not save (see above). */
export function creditDeliverable(key) {
  const xp = payDeliverable(key);
  if (!xp) return { xp: 0 };
  return { xp, ...settle(xp, true, true) };
}

// ── BONUS ROUNDS ──
/** Raise today's new-card allowance. Returns how many more will actually come. */
export function addBonusNew(n) {
  const today = todayIso(), g = P.game;
  g.bonusNew = { [today]: bonusNewToday(today) + Math.max(0, Math.floor(n)) };
  savePersistent();
  return buildQueue().filter(q => q.phase === 'new').length;
}

/** Raise today's cap on due reviews: work down more of a backlog now. Returns how many more are dealt. */
export function addBonusReviews(n) {
  const today = todayIso(), g = P.game;
  const before = buildQueue().filter(q => q.phase === 'review').length;
  g.bonusRev = { [today]: bonusRevToday(today) + Math.max(0, Math.floor(n)) };
  savePersistent();
  return buildQueue().filter(q => q.phase === 'review').length - before;
}

/** Pull the next `n` reviews forward into today (FSRS accounts for the early review). */
export function reviewAhead(n) {
  const today = todayIso();
  const known = new Map(allCards().filter(c => !isPaused(c)).map(c => [c.id, c]));
  const upcoming = Object.entries(P.srs)
    .filter(([id, e]) => known.has(id) && !e.x && isReview(e) && localDayKey(e.d) > today)
    .sort((a, b) => a[1].d - b[1].d).slice(0, Math.max(0, n)).map(([id]) => id);
  RUN.ahead = [...new Set([...RUN.ahead, ...upcoming])];
  return upcoming.length;
}

// ── YOUR OWN CARDS ──
/**
 * @param {string} front @param {string} back @param {number} topic 0 = general
 * @param {boolean} [reverse] also add the back-to-front card
 */
export function addCustomCard(front, back, topic, reverse) {
  const f = String(front || '').trim(), b = String(back || '').trim();
  if (!f || !b) return { ok: false, msg: !f ? 'Add a question' : 'Add an answer', xp: 0 };
  const ts = Date.now();
  const mk = (q, a, i) => ({ id: `u:${ts.toString(36)}${i}${Math.floor(Math.random() * 1296).toString(36)}`, f: q, b: a, t: +topic || 0, ts });
  const made = reverse ? [mk(f, b, 'a'), mk(b, f, 'b')] : [mk(f, b, 'a')];
  takeUndo('add', { ids: made.map(c => c.id) });
  P.customCards.push(...made);
  const g = P.game, today = todayIso();
  const d = dayStats(g, today);
  const before = +(/** @type {any} */ (d).a) || 0;
  /** @type {any} */ (d).a = before + made.length;
  const paid = Math.max(0, Math.min(made.length, XP.addCardDailyCap - before));
  const xp = paid * XP.addCard;
  const award = awardXp(g, today, xp);
  const badges = grantBadges(g, badgeCounters(false), ts);
  savePersistent();
  return { ok: true, ids: made.map(c => c.id), xp, award, badges };
}

export function updateCustomCard(id, front, back, topic) {
  const c = P.customCards.find(x => x.id === id);
  const f = String(front || '').trim(), b = String(back || '').trim();
  if (!c || !f || !b) return false;
  c.f = f; c.b = b; c.t = +topic || 0;
  savePersistent();
  return true;
}

export function deleteCustomCard(id) {
  const before = P.customCards.length;
  P.customCards = P.customCards.filter(c => c.id !== id);
  delete P.srs[id];
  if (P.customCards.length !== before) savePersistent();
  return P.customCards.length !== before;
}

/** Suspend or bring back any card. A card never seen gets a parked entry so the flag has a home. */
export function setSuspended(id, on) {
  const e = P.srs[id];
  if (on) {
    if (e) e.x = true;
    else P.srs[id] = { d: Date.now(), s: 0, f: 0, st: 0, r: 0, l: 0, lr: 0, ls: 0, sd: 0, x: true };
  } else if (e) {
    if (e.st === 0 && !e.r) delete P.srs[id]; else delete e.x;
  }
  savePersistent();
}

// ── SETTINGS ──
export function setGameSetting(key, value) {
  const g = P.game;
  if (key === 'goal' && value > 0) g.goal = value;
  else if (key === 'newPerDay' && value >= 0) g.newPerDay = value;
  else if (key === 'retention' && value >= 0.7 && value <= 0.97) g.retention = value;
  else if (key === 'reviewsPerDay' && value > 0) g.reviewsPerDay = value;
  else return false;
  savePersistent();
  return true;
}

// ── NUMBERS FOR THE HUD AND THE PROGRESS PAGE ──
export function hudState() {
  const g = P.game, today = todayIso();
  const d = dayStats(g, today);
  return {
    level: levelInfo(g.xp), streak: streakStatus(g, today),
    goal: { xp: d.xp, target: g.goal, pct: Math.max(0, Math.min(1, d.xp / g.goal)), met: d.xp >= g.goal },
    combo: RUN.combo, mult: comboMultiplier(Math.max(1, RUN.combo + 1)),
    today: d,
  };
}

/** Per topic: cards unlocked so far, how many you have met, how many have a 3-week memory. */
export function topicMastery() {
  const rows = T.map(t => ({ id: t.id, short: t.short || t.title, title: t.title, total: 0, seen: 0, mature: 0, pct: 0 }));
  const byId = new Map(rows.map(r => [r.id, r]));
  for (const c of allCards()) {
    const row = byId.get(c.topic);
    if (!row || !(c.kind === 'custom' || isUnlocked(c))) continue;
    const e = P.srs[c.id];
    if (e && e.x) continue;
    row.total++;
    if (e && e.r > 0) row.seen++;
    if (isMature(e)) row.mature++;
  }
  rows.forEach(r => { r.pct = r.total ? r.mature / r.total : 0; });
  return rows;
}

/** Reviews falling due on each of the next `days` days (today first, overdue included in today). */
export function reviewForecast(days) {
  const today = todayIso();
  const out = Array.from({ length: days }, (_, i) => ({ day: addDays(today, i), n: 0 }));
  const known = new Set(allCards().filter(c => !isPaused(c)).map(c => c.id));
  for (const [id, e] of Object.entries(P.srs)) {
    if (e.x || !known.has(id) || e.st === 0) continue;
    const k = localDayKey(e.d);
    const i = k <= today ? 0 : out.findIndex(o => o.day === k);
    if (i >= 0) out[i].n++;
  }
  return out;
}

/** Share of reviews remembered over the last `days` days, or null with no reviews. */
export function retentionRate(days) {
  const today = todayIso();
  let n = 0, ok = 0;
  for (let i = 0; i < days; i++) {
    const d = P.game.days[addDays(today, -i)];
    if (d) { n += +d.n || 0; ok += +d.ok || 0; }
  }
  return n ? ok / n : null;
}

export function libraryCounts() {
  const cards = allCards();
  let seen = 0, mature = 0, learning = 0, suspended = 0, locked = 0;
  for (const c of cards) {
    const e = P.srs[c.id];
    if (e && e.x) { suspended++; continue; }
    if (!e) { if (c.kind !== 'custom' && c.kind !== 'anki' && !isUnlocked(c)) locked++; continue; }
    seen++;
    if (isMature(e)) mature++;
    else if (isLearning(e)) learning++;
  }
  return { total: cards.length, seen, mature, learning, suspended, locked, own: P.customCards.length };
}

// ── IMPORTED DECKS ──
/**
 * Bring the schedule of imported cards into the save. Where a card already
 * has a memory here, the one reviewed more recently wins, so re-importing an
 * updated export never rolls back reviews done in this app. The save is
 * snapshotted first. Returns how many cards took Anki's schedule.
 * @param {{ id: string, srs: import('../core/state.js').SrsEntry|null }[]} cards
 */
export function mergeImportedSchedule(cards) {
  snapshotBefore('anki-import');
  let taken = 0;
  for (const c of cards) {
    if (!c.srs) continue;
    const mine = P.srs[c.id];
    if (mine && mine.lr >= c.srs.lr) continue;
    P.srs[c.id] = { ...c.srs };
    taken++;
  }
  savePersistent();
  return taken;
}

/** Per imported deck: size, what is due, what is new, what has stuck, whether it is in play. */
export function deckStats(now) {
  const t = typeof now === 'number' ? now : Date.now();
  const today = todayIso();
  return importedDecks().map(d => {
    const row = { top: d.top, color: d.color, cards: d.cards, due: 0, fresh: 0, seen: 0, mature: 0, paused: deckPaused(d.top), topic: (P.game.deckTopic && +P.game.deckTopic[d.top]) || 0 };
    for (const c of importedCards()) {
      if (c.deck !== d.top) continue;
      const e = P.srs[c.id];
      if (!e) { row.fresh++; continue; }
      if (e.x) continue;
      row.seen++;
      if (isMature(e)) row.mature++;
      if (isLearning(e) ? e.d <= t : (isReview(e) && localDayKey(e.d) <= today)) row.due++;
    }
    return row;
  });
}

/** Pause or resume an imported deck, or file it under a topic (0 = none). */
export function setDeckOption(top, key, value) {
  const g = P.game;
  if (key === 'paused') { if (value) g.decksOff[top] = 1; else delete g.decksOff[top]; }
  else if (key === 'topic') { if (+value) g.deckTopic[top] = +value; else delete g.deckTopic[top]; }
  else return false;
  savePersistent();
  return true;
}
