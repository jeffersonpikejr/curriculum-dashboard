// @ts-check
// ── SOURCES: WHAT EACH CARD TESTS YOU ON ──
// Every built-in card is tied to the resources it draws on: a book, a
// guidance document, a paper, a course. A card is only dealt once the
// resources it needs are switched on in "What you've read"; the calendar
// alone no longer unlocks it. This file is pure: it builds the list of
// sources from js/data.js and maps any piece of card text (a week's
// resource line, a concept card's citation) to the sources it names.
// js/game/session.js decides, from your save, which sources are on.
//
// The list is every reading on a topic's reading list, plus EXTRA_SOURCES:
// guidances, papers and courses that a week of the plan or a concept card
// cites without them being on a reading list. Matching uses the curated
// patterns in ALIASES; tests/sources.test.js fails if a resource line in
// data.js maps to nothing (unless it is plainly not a source: "All prior",
// "None — execution"), or if one source's pattern catches another's title.

/**
 * @typedef {{
 *   id: string, title: string, author: string, topic: number, type: string, when: string,
 *   extra: boolean,            // not on any reading list: cited by a card or a week of the plan
 *   book: string|null,         // BOOK_PROGRESS key when its pages are tracked
 *   checked: boolean,          // the reading list already marks it done (✓)
 *   match: RegExp[],
 *   chapters: { ch: number, name: string, count: number, secondary: boolean }[] | null,
 *   dels: [number, string, string][] // deliverables (topic, track, week) of the weeks that use it
 * }} Source
 */

/** The switch for cards about the plan itself: tracks, practice rules, reading lists, clusters. */
export const PLAN_SOURCE = 'plan';

/** @param {string} s */
export function slug(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

/** Title without trailing qualifiers: "(selected)", "(5th ed.)", "(cardio chapters)". */
export function bareTitle(t) {
  return String(t || '').replace(/\s*\((selected[^)]*|selective|cardio chapters|\d+(st|nd|rd|th) ed\.)\)/gi, '').trim();
}

/** The id of a reading-list entry. Two topics listing the same book share one id. */
export function readingId(r) {
  const key = slug(bareTitle(r.t).replace(/^the\s+/i, '').replace(/\s*\(.*$/, ''));
  if (/^(selected-)?essays$/.test(key)) return 'r:' + slug(String(r.a).split(/[\s(]/)[0]) + '-essays';
  return 'r:' + key;
}

// How each source is named in card text. Case-insensitive, matched against
// resource lines and citations, never against focus or deliverable text.
const ALIASES = {
  'r:memory-craft': [/memory craft/],
  'r:make-it-stick': [/make it stick/],
  'r:anki-manual-supermemo-20-rules': [/\banki\b/, /supermemo/, /\b20 rules\b/],
  'r:fda-guidance-adaptive-designs': [/adaptive designs?\b/],
  'r:putting-a-price-on-biotechnology': [/putting a price on biotechnology/, /\bstewart\b/],
  'r:fundamentals-of-clinical-trials': [/fundamentals of clinical trials/, /\bfriedman\b/],
  'r:raps-regulatory-affairs-fundamentals': [/\braps\b/],
  'r:valuation-in-life-sciences': [/valuation in life sciences/, /\bbogdan\b/],
  'r:pharma-and-biotech-m-and-a-playbook': [/m&a playbook/],
  'r:range-why-generalists-triumph': [/\brange\b/, /\bepstein\b/],
  'r:letters-from-a-stoic': [/letters from a stoic/, /\bseneca\b/],
  'r:plutarch-s-lives': [/\bplutarch/],
  'r:prince': [/\bthe prince\b/, /\bmachiavelli\b/],
  'r:genealogy-of-morals': [/genealogy of morals/, /\bnietzsche\b/],
  'r:iliad': [/\biliad\b/],
  'r:brothers-karamazov': [/karamazov/],
  'r:hamlet': [/\bhamlet\b/, /king lear/],
  'r:montaigne-essays': [/\bmontaigne\b/],
  'r:orwell-essays': [/orwell:? selected essays/, /selected essays.{0,6}orwell/],
  'r:slouching-towards-bethlehem': [/slouching towards bethlehem/, /\bdidion\b/],
  'r:story': [/\bstory \(/, /\bstory part\b/, /\bmckee\b/],
  'r:several-short-sentences-about-writing': [/several short sentences/, /\bklinkenborg\b/],
  'r:on-writing': [/\bon writing\b(?! well)/, /stephen king/, /\(king\)/],
  'r:outlive': [/\boutlive\b/, /\battia\b/],
  'r:science-and-practice-of-strength-training': [/science (&|and) practice of strength training/, /zatsiorsky/],
  'r:why-we-sleep': [/why we sleep/],
  'r:sas-survival-handbook': [/sas survival/],
  'r:tccc-guidelines': [/\btccc\b/, /\bnaemt\b/],
  'r:fema-ready-gov-plans': [/\bfema\b/, /ready\.gov/],
  'r:tragedy-of-great-power-politics': [/great power politics/, /mearsheimer/],
  'r:prisoners-of-geography': [/prisoners of geography/],
  'r:superforecasting': [/superforecasting/, /\btetlock\b/],
  'r:thinking-in-bets': [/thinking in bets/, /annie duke/, /\(duke\)/],
  'r:salt-fat-acid-heat': [/salt,? fat,? acid,? (and )?heat/, /\bnosrat\b/],
  'r:food-lab': [/food lab/, /knife skills/, /l[oó]pez-alt/],
  'r:serious-eats': [/serious eats/],
  'r:on-writing-well': [/on writing well/, /\bzinsser\b/],
  'r:draft-no-4': [/draft no\.? 4/, /\bmcphee\b/],
  'r:politics-and-the-english-language': [/politics and the english language/],
};

/** Cited by the plan or by concept cards, but on no reading list. */
export const EXTRA_SOURCES = Object.freeze([
  { id: 'x:atomic-habits', title: 'Atomic Habits', author: 'James Clear', topic: 7, type: 'BOOK', match: [/atomic habits/] },
  { id: 'x:chess-patterns', title: 'Chess pattern research (chunking)', author: 'Chase & Simon and after', topic: 7, type: 'PAPERS', match: [/chess pattern/] },
  { id: 'x:fda-pro-coa', title: 'FDA PRO/COA guidance', author: 'FDA', topic: 2, type: 'GUIDANCE', match: [/pro\/coa/] },
  { id: 'x:patisiran-review', title: 'Patisiran FDA review and AdCom documents', author: 'FDA, Alnylam', topic: 2, type: 'CASE', match: [/patisiran/, /fda review docs/, /advisory committee transcripts/] },
  { id: 'x:single-pivotal', title: 'FDA single-pivotal trial guidance', author: 'FDA', topic: 2, type: 'GUIDANCE', match: [/single-pivotal/] },
  { id: 'x:alnylam-deals', title: 'Alnylam-Roche and Alnylam-Regeneron deal documents', author: 'Alnylam', topic: 2, type: 'CASE', match: [/alnylam-roche/, /alnylam-regeneron/] },
  { id: 'x:ci-reports', title: 'Evaluate Pharma and Cortellis competitive reports', author: 'Evaluate, Clarivate', topic: 2, type: 'REPORTS', match: [/evaluate pharma/, /cortellis/, /attr-cm landscape/] },
  { id: 'x:campbell', title: 'The Hero with a Thousand Faces', author: 'Joseph Campbell', topic: 6, type: 'BOOK', match: [/campbell refs/, /hero with a thousand faces/] },
  { id: 'x:stop-the-bleed', title: 'Stop the Bleed course', author: 'American College of Surgeons', topic: 4, type: 'COURSE', match: [/stop the bleed/] },
  { id: 'x:bayes', title: 'A Bayes primer', author: '', topic: 5, type: 'PRIMER', match: [/\bbayes\b/] },
  { id: 'x:kahneman', title: 'Kahneman and Tversky papers', author: 'Kahneman, Tversky', topic: 5, type: 'PAPERS', match: [/kahneman/, /tversky/] },
  { id: 'x:allison', title: 'Destined for War', author: 'Graham Allison', topic: 5, type: 'BOOK', match: [/destined for war/] },
]);

/**
 * Resource lines that name no source: synthesis, execution, ongoing habits.
 * A free-recall card for such a week is dealt once its deliverable is done.
 */
export const NOT_A_SOURCE = /^(all prior|synthesize|expert network|new fda guidances|emerging data|war-gaming|cross-reference|as encountered|self-assessment|ongoing reflection|selected (longevity )?research papers|none\b|local emergency|ft \/ economist|self-generated|daily review|topics from active|own output|specialized references)/i;

/** @param {RegExp} re */
const ci = re => new RegExp(re.source, 'i');

/**
 * @param {{ T: any[], BOOK_PROGRESS: Record<string, any> }} data
 * @returns {{ list: Source[], byId: Map<string, Source>, byBook: Map<string, Source> }}
 */
export function buildSources(data) {
  const { T, BOOK_PROGRESS } = data;
  /** @type {Map<string, Source>} */
  const byId = new Map();
  for (const t of T) for (const r of (t.readings || [])) {
    const id = readingId(r);
    const prev = byId.get(id);
    if (prev) {
      // The same book on two topics' lists: one source. Keep the tracked one's details.
      if (!prev.book && r.progressKey) prev.book = r.progressKey;
      if (/✓/.test(r.when || '')) prev.checked = true;
      continue;
    }
    const title = bareTitle(r.t);
    const pattern = new RegExp('\\b' + title.toLowerCase().replace(/^the\s+/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    byId.set(id, {
      id, title, author: r.a || '', topic: t.id, type: r.type || 'READING', when: String(r.when || '').replace(/\s*✓/g, ''),
      extra: false, book: r.progressKey && BOOK_PROGRESS[r.progressKey] ? r.progressKey : null,
      checked: /✓/.test(r.when || ''), match: (ALIASES[id] || [pattern]).map(ci), chapters: null, dels: [],
    });
  }
  for (const x of EXTRA_SOURCES) {
    byId.set(x.id, { ...x, when: '', extra: true, book: null, checked: false, match: x.match.map(ci), chapters: null, dels: [] });
  }
  /** @type {Map<string, Source>} */
  const byBook = new Map();
  for (const s of byId.values()) {
    if (!s.book) continue;
    byBook.set(s.book, s);
    const b = BOOK_PROGRESS[s.book];
    const pri = (b.priorityChapters || []).map(c => ({ ch: c.ch, name: c.name, count: +c.count || 0, secondary: false }));
    const sec = (b.secondaryChapters || []).map(c => ({ ch: c.ch, name: c.name, count: +c.count || 0, secondary: true }));
    if (pri.length) s.chapters = [...pri, ...sec];
  }
  const reg = { list: [...byId.values()], byId, byBook };
  // Which weeks of the plan use each source: their deliverables count as proof of reading.
  for (const t of T) for (const sub of (t.subs || [])) for (const w of (sub.weeks || [])) {
    for (const id of matchSources(w.res, reg)) /** @type {Source} */ (byId.get(id)).dels.push([t.id, sub.l, w.wk]);
  }
  return reg;
}

/**
 * The sources a resource line or citation names, in registry order.
 * @param {string} text @param {{ list: Source[] }} reg @returns {string[]}
 */
export function matchSources(text, reg) {
  const s = String(text || '').toLowerCase();
  if (!s.trim()) return [];
  return reg.list.filter(src => src.match.some(re => re.test(s))).map(src => src.id);
}

/**
 * Chapter numbers a text asks about, for the one chaptered book it names.
 * "RAPS ch.3 (Regulatory Pathways) + ch.4" -> { 'r:raps-…': [3, 4] }.
 * Numbers that are not chapters of that book are dropped.
 * @param {string} text @param {string[]} ids @param {{ byId: Map<string, Source> }} reg
 * @returns {Record<string, number[]>|null}
 */
export function chaptersIn(text, ids, reg) {
  const chaptered = ids.filter(id => { const s = reg.byId.get(id); return !!(s && s.chapters); });
  if (chaptered.length !== 1) return null;
  const src = /** @type {Source} */ (reg.byId.get(chaptered[0]));
  const known = new Set((src.chapters || []).map(c => c.ch));
  const nums = [...String(text || '').matchAll(/\bch\.?\s*(\d+)/gi)].map(m => +m[1]).filter(n => known.has(n));
  return nums.length ? { [src.id]: [...new Set(nums)] } : null;
}

/**
 * Which chapters a page count has reached, priority chapters in reading order.
 * A chapter counts as reached once you are past its first page.
 * @param {Source} src @param {number} page @param {boolean} complete
 * @returns {Map<number, boolean>}
 */
export function chaptersReached(src, page, complete) {
  const out = new Map();
  let before = 0;
  for (const c of (src.chapters || [])) {
    if (c.secondary) { out.set(c.ch, false); continue; }
    out.set(c.ch, complete || page > before);
    before += c.count;
  }
  return out;
}
