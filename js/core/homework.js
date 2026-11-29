// @ts-check
import { localDayKey, todayIso } from './dates.js';
import { deleteSession, deliverableKey, getAutobalanceConfig, getMeasuredCapacity, isDeliverableDone, logSession } from './engine.js';
import { getReadingQueue } from './plan.js';
import { P, savePersistent } from './state.js';
import { CURRENT_WEEK_KEY, T } from '../data.js';

// ── HOMEWORK CARDS (v30, extended in v31) ──
// One card = one thing to do today. Reading cards for at most 2 books (the
// syllabus caps deep reads at 2, and a lane is half of capacity), then one
// practice card per undone deliverable of the current curriculum week.
//
// In the deck a homework card is a challenge: swipe right to ACCEPT it (it
// becomes one of today's quests, to finish later in the day), left to DEFER
// it to tomorrow. Finishing it is completeCard(): a reading quest logs the
// page you stopped at, a practice quest ticks its deliverable.
//
// Nothing here feeds pacing: a defer writes only P.cardDefers, an accept
// writes only P.game.accepted, and the slice is a daily share of the capped
// weekly aim that never grows to catch up, so the deck is safe before
// Session 2 splits rate from backlog.
export const CARD_PREFILL = true; // false: Stopped at starts blank and Done needs a page
export let _lastCardAction = null; // one-deep undo, in memory only

// Normalizing accessor: P.cardDefers arrives from the gist and imports, so a
// malformed entry reads as "never deferred".
export function getCardDefer(id) {
  const d = P.cardDefers && Object.prototype.hasOwnProperty.call(P.cardDefers, id) ? P.cardDefers[id] : null;
  if (!d || typeof d !== 'object' || Array.isArray(d)) return null;
  if (typeof d.until !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.until)) return null;
  return { until: d.until, at: Array.isArray(d.at) ? d.at.filter(t => typeof t === 'number' && isFinite(t)) : [] };
}

// Every candidate card for today, in deck order, each with `cleared`:
// null (still to do), 'logged' (a session for the book exists today, from a
// card or the modal) or 'deferred' (swiped to a later day). Done deliverables
// are never candidates. Pure: derived from P and the clock, no writes.
export function buildTodayCards() {
  const today = todayIso();
  const weekAgo = Date.now() - 7 * 86400000;
  const deferState = id => {
    const d = getCardDefer(id);
    return { deferred: !!d && d.until > today, count: d ? d.at.filter(t => t >= weekAgo).length : 0 };
  };
  const accepted = id => !!(P.game && P.game.accepted && P.game.accepted[id] === today);
  const ab = getAutobalanceConfig();
  const unmeasured = !(ab.capacityMode === 'manual' && ab.manualCapacity) && getMeasuredCapacity().value == null;
  const cards = [];
  getReadingQueue().filter(q => q.left > 0).slice(0, 2).forEach(q => {
    const id = 'read:' + q.key, st = deferState(id);
    const slice = Math.min(q.left, Math.max(1, Math.ceil(q.aim / 7)));
    const loggedToday = P.sessions.some(s => s && s.bookKey === q.key && localDayKey(s.ts) === today);
    const lines = [`This week ${q.logged} of ~${q.aim} pp`];
    if (q.overdue) lines.push('past target');
    if (st.count) lines.push(`Deferred ${st.count}× this week`);
    if (unmeasured) lines.push('pace not measured yet');
    cards.push({
      id, kind: 'read', key: q.key, title: q.book.title, topic: +q.book.topic || 2,
      current: q.currentPage, total: q.book.totalPages, aim: q.aim, slice, stopAt: q.currentPage + slice,
      lines, deferCount: st.count, cleared: loggedToday ? 'logged' : st.deferred ? 'deferred' : null,
      accepted: accepted(id),
    });
  });
  T.forEach(t => (t.subs || []).forEach(sub => (sub.weeks || []).forEach(w => {
    if (!w || w.wk !== CURRENT_WEEK_KEY || !w.del || isDeliverableDone(t.id, sub.l, w.wk)) return;
    const key = deliverableKey(t.id, sub.l, w.wk), id = 'del:' + key;
    if (cards.some(c => c.id === id)) return;
    const st = deferState(id);
    const lines = [w.focus, [w.res, w.pages].filter(x => x && x !== '—').join(' · ')].filter(Boolean);
    if (st.count) lines.push(`Deferred ${st.count}× this week`);
    cards.push({
      id, kind: 'del', key, title: w.del, topic: t.id, label: `${t.short || '#' + t.id} · ${sub.n || sub.l}`,
      lines, deferCount: st.count, cleared: st.deferred ? 'deferred' : null,
      accepted: accepted(id),
      focus: w.focus, res: w.res, pages: w.pages,
    });
  })));
  return cards;
}

// The deck as shown: today's cards still to do, top card first.
export function getTodayCards() {
  return buildTodayCards().filter(c => !c.cleared);
}

// The page a Done would log to, or null when there is none to log. `raw` is
// the Stopped at field; undefined (no field: keys, tests) takes the prefill.
export function cardStopPage(card, raw) {
  if (raw === undefined || raw === null) return CARD_PREFILL ? card.stopAt : null;
  if (String(raw).trim() === '') return null;
  const n = Math.min(Math.round(+raw), card.total);
  return (isNaN(n) || n <= card.current) ? null : n;
}

// Swipe right. Reading: log stoppedAt - current pages through logSession,
// tagged src 'card'. Practice: set the deliverable done (explicit set; no
// session, so the streak and pace are untouched). One save either way.
// Returns {ok, msg}; a reading card with no usable page logs nothing.
export function completeCard(id, stoppedAt) {
  const card = getTodayCards().find(c => c.id === id);
  if (!card) return { ok: false };
  if (card.kind === 'read') {
    const page = cardStopPage(card, stoppedAt);
    if (page === null) return { ok: false, msg: 'Set the page you stopped at' };
    const pages = page - card.current;
    logSession(card.key, pages, 0, '', todayIso(), 'card');
    const session = P.sessions[P.sessions.length - 1];
    _lastCardAction = { type: 'read', session, ts: session.ts, bookKey: card.key };
    return { ok: true, msg: `Logged ${pages} pp of ${card.title}` };
  }
  const had = Object.prototype.hasOwnProperty.call(P.deliverablesDone, card.key);
  _lastCardAction = { type: 'del', key: card.key, had, prev: P.deliverablesDone[card.key] };
  P.deliverablesDone[card.key] = true;
  savePersistent();
  return { ok: true, msg: 'Marked done' };
}

// Swipe left: hide the card until tomorrow (local day). Writes P.cardDefers
// and nothing else: no session, no page, no schedule change. `at` keeps the
// defer times of the last 14 days so the card can say how often it was put
// off; stale and malformed entries are dropped on the same write. One save.
export function deferCard(id) {
  const card = getTodayCards().find(c => c.id === id);
  if (!card) return { ok: false };
  const today = todayIso();
  const cutoff = Date.now() - 14 * 86400000;
  const had = Object.prototype.hasOwnProperty.call(P.cardDefers, id);
  _lastCardAction = { type: 'defer', id, had, prev: had ? JSON.parse(JSON.stringify(P.cardDefers[id])) : null };
  Object.keys(P.cardDefers).forEach(k => {
    const d = getCardDefer(k);
    const at = d ? d.at.filter(t => t >= cutoff) : [];
    if (!d || (d.until <= today && !at.length)) delete P.cardDefers[k];
    else P.cardDefers[k] = { until: d.until, at };
  });
  const tomorrow = new Date(today + 'T12:00:00');
  tomorrow.setDate(tomorrow.getDate() + 1);
  const prior = getCardDefer(id);
  P.cardDefers[id] = { until: localDayKey(tomorrow), at: [...(prior ? prior.at : []), Date.now()] };
  savePersistent();
  return { ok: true, msg: 'Moved to tomorrow' };
}

// Reverse exactly the last card action. The session is found by reference,
// falling back to ts + bookKey (a pull or import rebuilds P.sessions).
export function undoCardAction() {
  const a = _lastCardAction;
  if (!a) return { ok: false, msg: 'Nothing to undo' };
  _lastCardAction = null;
  if (a.type === 'read') {
    let idx = P.sessions.indexOf(a.session);
    if (idx < 0) for (let i = P.sessions.length - 1; i >= 0; i--) {
      if (P.sessions[i] && P.sessions[i].ts === a.ts && P.sessions[i].bookKey === a.bookKey) { idx = i; break; }
    }
    if (idx < 0) return { ok: false, msg: 'Nothing to undo' };
    deleteSession(idx);
    return { ok: true, msg: 'Undone' };
  }
  if (a.type === 'del') {
    if (a.had) P.deliverablesDone[a.key] = a.prev;
    else delete P.deliverablesDone[a.key];
  } else if (a.type === 'accept') {
    if (a.had) P.game.accepted[a.id] = a.prev;
    else delete P.game.accepted[a.id];
  } else {
    if (a.had) P.cardDefers[a.id] = a.prev;
    else delete P.cardDefers[a.id];
  }
  savePersistent();
  return { ok: true, msg: 'Undone' };
}

// Swipe right in the deck: take the card on as one of today's quests. Writes
// P.game.accepted and nothing else; entries from earlier days are dropped on
// the same write, so an unfinished quest is simply offered again tomorrow.
export function acceptCard(id) {
  const card = getTodayCards().find(c => c.id === id);
  if (!card) return { ok: false };
  const today = todayIso();
  const acc = P.game.accepted;
  const had = Object.prototype.hasOwnProperty.call(acc, id);
  _lastCardAction = { type: 'accept', id, had, prev: acc[id] };
  Object.keys(acc).forEach(k => { if (acc[k] !== today) delete acc[k]; });
  acc[id] = today;
  savePersistent();
  return { ok: true, msg: 'Challenge accepted' };
}

// Today's cards split the way the deck shows them: `offers` are still to be
// accepted or deferred, `quests` were accepted today and wait to be finished.
export function getHomework() {
  const cards = getTodayCards();
  return { offers: cards.filter(c => !c.accepted), quests: cards.filter(c => c.accepted) };
}
