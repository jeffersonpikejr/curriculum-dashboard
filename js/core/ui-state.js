// @ts-check
import { T } from '../data.js';

// ── VIEW STATE ──
// Where you are and how this device likes its feedback. Lives under its own
// localStorage key, never inside P, so it does not sync to the gist: each
// device keeps its own place and its own sound setting.
//
// view 'deck' is the landing screen and always what a fresh load shows; `tab`
// is the page behind the menu that was open last ('this-week', 'reading',
// 'sources', 'timeline', 'log', 'cards', 'progress', 'settings' or a topic 't<id>').
export const PAGES = ['this-week', 'reading', 'sources', 'timeline', 'log', 'cards', 'progress', 'settings'];

export let S = {
  view: 'deck',
  tab: 'this-week',
  zoom: 'monthly', tier: 'all', detail: 3,
  viewDate: /** @type {string|null} */ (null), // 'YYYY-MM-DD' or null = today
  bookOverlay: true,
  topicFilter: /** @type {Set<number>|null} */ (null), // null = all topics
  topicFilterOpen: false,
  shelfOpen: /** @type {boolean|null} */ (null), // null = auto
  sections: { books: false, streak: false, clusters: false }, // This Week <details> open state
  sound: true, haptics: true,
  intro: false, // the how-it-works sheet has been seen on this device
  sourcesSeen: false, // the "cards now follow what you've read" note has been seen
  cardFilter: 'all', cardQuery: '',
};

export const UI_KEY = 'curriculum_ui';

/** @param {string} tab */
export function isPage(tab) {
  return PAGES.includes(tab) || T.some(t => 't' + t.id === tab);
}

export function loadUiState() {
  try {
    const u = JSON.parse(localStorage.getItem(UI_KEY) || 'null');
    if (!u || typeof u !== 'object') return;
    S.tab = isPage(u.tab) ? u.tab : 'this-week';
    if (u.zoom === 'monthly' || u.zoom === 'weekly') S.zoom = u.zoom;
    if ([1, 2, 3, 4, 5].includes(u.detail)) S.detail = u.detail;
    if (u.sections && typeof u.sections === 'object') {
      Object.keys(S.sections).forEach(k => { if (typeof u.sections[k] === 'boolean') S.sections[k] = u.sections[k]; });
    }
    if (typeof u.sound === 'boolean') S.sound = u.sound;
    if (typeof u.haptics === 'boolean') S.haptics = u.haptics;
    if (u.intro === true) S.intro = true;
    if (u.sourcesSeen === true) S.sourcesSeen = true;
  } catch (_) { S.tab = 'this-week'; }
}
export function saveUiState() {
  try {
    localStorage.setItem(UI_KEY, JSON.stringify({ tab: S.tab, zoom: S.zoom, detail: S.detail, sections: S.sections, sound: S.sound, haptics: S.haptics, intro: S.intro, sourcesSeen: S.sourcesSeen }));
  } catch (_) {}
}
loadUiState();

// Remember a This Week section's open state. No render(): the browser has
// already opened or closed the <details>.
export function setSectionOpen(key, open) {
  if (!Object.prototype.hasOwnProperty.call(S.sections, key)) return;
  S.sections[key] = !!open;
  saveUiState();
}
