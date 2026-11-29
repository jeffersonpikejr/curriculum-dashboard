// @ts-check
// ── RECALL CARDS, GENERATED FROM THE CURRICULUM ──
// Pure: takes the data.js objects, returns card objects. Every answer is text
// that already exists in data.js (a reading's author, a sub-topic's focus, a
// week's deliverable, a priority chapter's name), so a generated card is
// accurate by construction; tests/recall.test.js checks exactly that.
//
// Card ids are built from data.js keys (topic id, sub letter, week key, book
// key, a slug of a reading's title), never from positions, so FSRS memory in
// P.srs survives reordering and rewording. Renaming a reading's title makes a
// new card; the old card's memory is simply left unused.
//
// `at` is the curriculum week index (monthIdx*4 + week, May 2026 W1 = 1) from
// which a card may be introduced: nothing asks about a block before its week.

/**
 * @typedef {'author'|'canon'|'track'|'tracks'|'practice'|'rule'|'chapter'|'chapters'|'prompt'|'cluster'|'concept'|'custom'|'anki'} CardKind
 * @typedef {{
 *   id: string, kind: CardKind, topic: number,
 *   kicker: string,      // small label above the question
 *   front: string,       // the question
 *   hint?: string,       // one quiet line under the question
 *   back: string,        // the answer; '\n' separates lines, '• ' starts a list item
 *   backLabel?: string,  // a quiet line above the answer, when the back is not a plain answer
 *   note?: string,       // provenance under the answer
 *   at: number,          // unlock week index
 *   weight: number,      // share of the new-card mix (higher = sooner)
 *   self?: boolean,      // self-graded free recall (no single right answer)
 *   frontHtml?: string, backHtml?: string, // an imported card: sanitized HTML faces (front/back hold the plain text)
 *   whole?: boolean,     // imported: the back is the complete answer side (cloze), so the question is not repeated above it
 *   rank?: number,       // imported: fixed place in the new-card order (-1..0), instead of the weighted shuffle
 *   deck?: string, deckPath?: string, color?: string, // imported: top-level deck, full deck path, the deck's colour
 * }} RecallCard
 */

/** @param {string} s */
export function slug(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

/** 'm-Ww' -> m*4+w, or null. Same convention as weekIdx() in the engine. */
function wkIdx(wk) {
  if (!wk || typeof wk !== 'string') return null;
  const [m, w] = wk.split('-W').map(Number);
  return (isNaN(m) || isNaN(w)) ? null : m * 4 + w;
}

/** Title without trailing qualifiers: "Story (McKee) Part 1" stays, "(selected)" goes. */
function bareTitle(t) {
  return String(t || '').replace(/\s*\((selected[^)]*|selective|cardio chapters|\d+(st|nd|rd|th) ed\.)\)/gi, '').trim();
}

// Readings whose "author" is an organisation or a placeholder: no "who wrote" card.
const NO_AUTHOR = /^(community|various|fema|deal case studies|raps|cotccc|fda)\b/i;
// Week resources that are not a source you can recall ideas from.
const NO_SOURCE = /^(—|all prior|none\b|synthesize|as encountered|ongoing|own output|topics from|self-assessment|cross-reference|review own|specialized ref|emerging|new fda|daily review|expert network|local emergency|self-generated)/i;

/**
 * @param {{ T: any[], BOOK_PROGRESS: Record<string, any>, SYNTOPIC_CLUSTERS: Record<string, any[]>, MF: string[], MY: number[] }} data
 * @returns {RecallCard[]}
 */
export function generateCards(data) {
  const { T, BOOK_PROGRESS, SYNTOPIC_CLUSTERS, MF, MY } = data;
  /** @type {RecallCard[]} */
  const cards = [];
  const seen = new Set();
  /** @param {RecallCard} c */
  const add = c => {
    if (!c.front || !c.back || seen.has(c.id)) return;
    seen.add(c.id);
    cards.push(c);
  };
  const list = items => items.map(x => '• ' + x).join('\n');

  for (const t of T) {
    const subs = Array.isArray(t.subs) ? t.subs : [];
    const readings = Array.isArray(t.readings) ? t.readings : [];
    const starts = subs.flatMap(s => (s.weeks || []).map(w => wkIdx(w.wk))).filter(n => n !== null);
    const topicAt = starts.length ? Math.min(...starts) : 1;
    const name = t.short || t.title;

    // Topic level: how you practice it, the rule you set for it, its tracks, its reading list.
    if (t.practice) add({
      id: `practice:${t.id}`, kind: 'practice', topic: t.id, kicker: `${name} · Practice`,
      front: `How do you practice ${t.title}, not just read about it?`,
      back: t.practice, note: t.burn ? `${t.burn} · ${t.tf}` : t.tf, at: topicAt, weight: 2,
    });
    if (t.notes) add({
      id: `rule:${t.id}`, kind: 'rule', topic: t.id, kicker: `${name} · Operating rule`,
      front: `What rule did you set for ${t.title}?`,
      back: t.notes, note: t.scope, at: topicAt, weight: 1.5,
    });
    if (subs.length > 1) add({
      id: `tracks:${t.id}`, kind: 'tracks', topic: t.id, kicker: `${name} · Map`,
      front: `Name the ${subs.length} tracks of ${t.title}.`,
      back: list(subs.map(s => s.n)), note: t.scope, at: topicAt, weight: 1.5,
    });
    if (readings.length > 1) add({
      id: `canon:${t.id}`, kind: 'canon', topic: t.id, kicker: `${name} · Reading list`,
      front: `Name the core readings for ${t.title}.`,
      hint: `${readings.length} sources`,
      back: list(readings.map(r => `${bareTitle(r.t)}, ${r.a}`)), at: topicAt, weight: 1.5,
    });

    // Sub-topics: what each track covers.
    for (const s of subs) {
      if (!s.f) continue;
      const first = (s.weeks || []).map(w => wkIdx(w.wk)).filter(n => n !== null);
      const months = Array.isArray(s.mo) && s.mo.length
        ? (s.mo.length === 1 ? `${MF[s.mo[0]]} ${MY[s.mo[0]]}` : `${MF[s.mo[0]]} ${MY[s.mo[0]]} to ${MF[s.mo[s.mo.length - 1]]} ${MY[s.mo[s.mo.length - 1]]}`)
        : '';
      add({
        id: `track:${t.id}-${s.l}`, kind: 'track', topic: t.id, kicker: `${name} · Track ${s.l}`,
        front: `${s.n}: what does this track cover?`,
        back: s.f, note: months, at: first.length ? Math.min(...first) : topicAt, weight: 1.5,
      });

      // Weeks: free recall of the block, self-graded.
      for (const w of (s.weeks || [])) {
        const at = wkIdx(w.wk);
        if (at === null || !w.focus || !w.del) continue;
        const res = String(w.res || '').replace(/\s*✓/g, '').trim();
        const pages = String(w.pages || '').replace(/\s*✓/g, '').trim();
        const hasSource = !!res && !NO_SOURCE.test(res);
        // An open-ended maintenance block with no source has nothing to recall.
        if (!hasSource && /^(ongoing|rotating|sustained)\b/i.test(w.focus)) continue;
        add({
          id: `prompt:${t.id}-${s.l}-${w.wk}`, kind: 'prompt', topic: t.id, self: true,
          kicker: `${name} · Free recall · ${w.w}`,
          front: w.focus,
          hint: hasSource ? `From ${res}. Say three ideas worth keeping, out loud.` : 'What was the point of this block, and what did you produce?',
          backLabel: 'What you set out to produce',
          back: w.del,
          note: [hasSource ? `Source: ${res}${pages && pages !== '—' ? ` (${pages})` : ''}` : '', 'Grade the recall, not the reading: blank, fragments, three ideas, or could teach it.'].filter(Boolean).join('\n'),
          at: at + 1, weight: 1,
        });
      }
    }

    // Readings: who wrote it.
    for (const r of readings) {
      if (!r.t || !r.a || NO_AUTHOR.test(r.a)) continue;
      const title = bareTitle(r.t);
      // No card when the title is generic ("Essays") or gives the answer away ("Plutarch's Lives").
      const surname = String(r.a).replace(/\s*\(.*$/, '').split(/[\s,&]+/).filter(Boolean).pop() || '';
      if (/^(selected\s+)?essays$/i.test(title) || (surname.length > 2 && title.toLowerCase().includes(surname.toLowerCase()))) continue;
      const key = slug(title.replace(/^the\s+/i, '').replace(/\s*\(.*$/, ''));
      const book = r.progressKey && BOOK_PROGRESS[r.progressKey];
      const at = book ? (wkIdx(book.startWeek) || topicAt) : topicAt;
      const kind = String(r.type || 'Reading');
      add({
        id: `author:${key}`, kind: 'author', topic: t.id, kicker: `${name} · ${kind.charAt(0) + kind.slice(1).toLowerCase()}`,
        front: `Who wrote *${title}*?`,
        back: r.a, note: r.when ? `On the plan: ${String(r.when).replace(/\s*✓/g, '')}` : '', at, weight: 2,
      });
    }
  }

  // Books read by priority chapter: what each chapter is.
  for (const [key, b] of Object.entries(BOOK_PROGRESS)) {
    const chapters = Array.isArray(b.priorityChapters) ? b.priorityChapters : [];
    if (!chapters.length) continue;
    const at = wkIdx(b.startWeek) || 1;
    const short = String(b.title).replace(/\s*\(.*$/, '').replace(/^Fundamentals of Clinical Trials$/, 'Friedman, Fundamentals of Clinical Trials');
    const topicName = (T.find(t => t.id === b.topic) || {}).short || 'Reading';
    add({
      id: `chapters:${key}`, kind: 'chapters', topic: b.topic, kicker: `${topicName} · Priority cut`,
      front: `${short}: which chapters are on your priority list?`,
      hint: `${chapters.length} of them`,
      back: list(chapters.map(c => `Ch. ${c.ch}: ${c.name}`)), note: b.note || '', at, weight: 2,
    });
    for (const c of chapters) add({
      id: `chapter:${key}-${c.ch}`, kind: 'chapter', topic: b.topic, kicker: `${topicName} · Chapter`,
      front: `${short}: what is chapter ${c.ch}?`,
      back: c.name, note: `pp. ${c.pages}`, at, weight: 2,
    });
  }

  // Syntopic clusters: which sources are read against each other.
  const monthStart = span => {
    const m = /(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)/.exec(String(span).split(/[–-]/)[0] || '');
    const years = String(span).match(/20\d{2}/g) || [];
    if (!m || !years.length) return 1;
    for (let i = 0; i < MF.length; i++) if (MF[i] === m[1] && MY[i] === +years[0]) return i * 4 + 1;
    return 1;
  };
  for (const [tid, clusters] of Object.entries(SYNTOPIC_CLUSTERS)) {
    const topicName = (T.find(t => t.id === +tid) || {}).short || 'Cluster';
    for (const c of clusters) add({
      id: `cluster:${tid}-${slug(c.title)}`, kind: 'cluster', topic: +tid, kicker: `${topicName} · Syntopic cluster`,
      front: `${c.title}: which sources do you read against each other?`,
      hint: `${c.items.length} sources`,
      back: list(c.items.map(i => String(i.title).replace(/\s*—\s*current:.*$/, ''))), note: c.desc, at: monthStart(c.span), weight: 1.5,
    });
  }

  return cards;
}

/**
 * Deterministic 0..1 hash of a string (FNV-1a), for a stable shuffle: the
 * new-card order never depends on Math.random or on the day.
 * @param {string} s
 */
export function hash01(s) {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return ((h >>> 0) % 100000) / 100000;
}

/** Order in which unlocked new cards are introduced: weighted, stable shuffle. */
export function newCardRank(card) {
  // Efraimidis-Spirakis weighted order: smaller key = sooner.
  return -Math.pow(Math.max(1e-6, hash01(card.id)), 1 / Math.max(0.1, card.weight || 1));
}
