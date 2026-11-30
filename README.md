# Personal Learning Curriculum

An iPhone-first learning game for a 14-month self-study curriculum. The landing screen is a deck of cards: spaced-repetition recall cards built from the topics, readings and sub-topics in `js/data.js`, mixed with the day's reading and practice challenges. Everything else (the weekly plan, reading list, timeline, topic pages, session log, sync) is behind the menu button in the bottom-left corner. Live at <https://jeffersonpikejr.github.io/curriculum-dashboard/>.

A static site with no build step: native ES modules, one vendored library, no bundler, no `npm install`.

## How it plays

- **Recall cards.** Tap to turn, then swipe right (Good), left (Again), up (Easy) or down (Hard), or use the buttons, which show when each grade brings the card back. Scheduling is FSRS-6. Tap again to turn the card back to the question (`F` on a keyboard); once you have seen the answer you can grade with either side up. **Archive**, on the back of every card, retires a card that is not worth memorizing: it stops coming up, keeps its history, and can be brought back from the card library (or with undo).
- **Challenge cards.** Today's reading slice and this week's deliverables. Right accepts one as a quest for the day, left defers it to tomorrow, up finishes one you have already done. Accepted quests wait behind the flag button.
- **Your own cards.** The + button: question, answer, topic, optionally the reverse card. Dealt the same day.
- **Your Anki decks.** Menu, Import an Anki deck: choose a `.apkg` or a whole-collection `.colpkg`. The file is read on the device (zip, zstd, SQLite and Anki's templates are all handled in the browser) and each studied card keeps its schedule, converted from SM-2 to FSRS the way Anki itself does it. Imported decks can be paused, filed under a topic, or removed from the card library. A daily review limit (Settings) deals a backlog longest-overdue first instead of all at once.
- **XP, levels, combo, daily goal, streak.** A remembered card pays 10 XP, up to double on a run of hits; a miss still pays 4. Reading pays 2 XP a page, a deliverable 50. Meeting the daily goal extends the streak; every seventh day banks a freeze that covers one missed day. Undo reverses the last action, exactly.

Where the cards come from: 225 are generated from `js/data.js` by `js/game/recall.js` (authors, priority chapters, what each track covers, how each topic is practised, and a self-graded free-recall prompt per week of the plan), so they are right by construction and change when the curriculum does. 93 concept cards in `js/game/seed-cards.js` are hand-written from the readings and were fact-checked.

**Cards only test what you have read.** Every built-in card names the book, guidance, paper or course it tests (`js/game/sources.js` maps each resource line and citation to one of 50 sources), and is dealt only when that source is on in Menu, What you've read. A source is on by itself once your save shows you started it: pages logged in it, a deliverable done for a week that uses it, or a ✓ on the reading list; switch any source on or off by hand. Friedman and RAPS chapter cards follow your page count chapter by chapter. On a card, **Not read yet** switches its source off in one tap (undoable). Cards about the plan itself (tracks, practice rules, reading lists) still unlock with the curriculum week, behind one switch of their own. A card whose source goes off is set aside with its memory kept.

## Layout

```
index.html              shell: import map + modulepreloads, stamped by tools/stamp.mjs
sw.js                   service worker: network-first page, cache-first stamped assets
css/app.css             the deck, sheets, pages; the look (walnut room, chart-paper cards) is its tokens plus one detailing section
css/legacy.css          components of the pages behind the menu (pre-v31)
js/main.js              entry
js/data.js              the curriculum: calendar, books, topics. Edit this to change content
js/version.js           APP_VERSION
js/core/                state + save migration, engine, plan, rebalance, homework cards, gist sync
js/game/                FSRS adapter, card generation, concept cards, sources (what each card tests), XP/streak rules, the session engine
js/ui/                  deck, sheets, menu, pages, sound/haptics, effects, shell (render + routing)
js/views/               the older pages: this week, books, timeline, topic, log, modals, event binding
js/anki/                Anki import: zip reader, read-only SQLite reader, templates, HTML sanitizer, package reader
vendor/ts-fsrs/         FSRS-6 scheduler (MIT), vendored unmodified
vendor/fzstd/           Zstandard decompressor (MIT), vendored unmodified: Anki packages are zstd-compressed
tools/stamp.mjs         writes content-hash asset versions into index.html and sw.js
tests/                  node:test suites, fixtures, the vm harness
```

Every module starts with `// @ts-check` and carries JSDoc types; `jsconfig.json` is set up so an editor (or `npx -p typescript tsc -p jsconfig.json`) checks the whole of `js/` with no errors.

## Your data

State lives in the browser's localStorage under `curriculum_v4_state`, as one JSON object with a `schema` number (currently 2). Per-device view state (last page, sound, haptics) is under `curriculum_ui` and never syncs.

- **Migrations** are in `js/core/migrate.js`: additive, idempotent, and never applied to a save from a newer schema. A save with no `schema` field (v1 to v30) is schema 1; upgrading it adds card memory, your own cards and the game state, and credits the pages, deliverables and books already logged as XP.
- **Backups.** The exact bytes are copied to `curriculum_backup:schema-<n>` before a migration first touches them. One snapshot a day is kept for three days, and import, pull, reset and restore each snapshot the state they replace. A save that cannot be parsed is copied aside and left in place. Menu, Backup and data lists the snapshots and restores any of them.
- **Sync** (optional) mirrors state to a private GitHub gist. The token stays on the device and is never exported.
- **Imported decks** are stored in IndexedDB on the device (`curriculum_decks`): card text and images can be megabytes and never change, so they stay out of the save. Your memory of each imported card is in the save like any other (`srs['a:<anki card id>']`) and syncs. On a second device, import the same file and the synced schedule lines up. A re-import keeps whichever review of a card is newer. Deck HTML only ever reaches the page through `js/anki/sanitize.js`, which rebuilds allow-listed tags from scratch; images are served from the import, never fetched.

## Run locally

```bash
npm run serve          # python3 -m http.server 8642
```

Then open <http://localhost:8642>. ES modules need http, so opening `index.html` from disk will not work. A localhost origin has its own storage, separate from the live site. Don't connect sync there unless you mean to write to the real gist.

In the console, `CD.state()` is the live save, `CD.queue()` is what the deck holds, and `CD.show(id)` puts any card on top.

## Test

```bash
npm test            # node:test, zero dependencies, about two seconds
npm run test:todo   # the Session 2 acceptance contract (each test is a known, open defect)
```

- `tests/migration.test.js` runs the save migration against `tests/fixtures/state-v30.json`, a synthetic save shaped like a real one, both as a pure function and by booting the whole app on it.
- `tests/recall.test.js` checks every generated card's answer against `js/data.js`.
- `tests/sources.test.js` checks that every reading and resource line in `js/data.js` maps to a source, and that no card is dealt while its source is off.
- `tests/game.test.js` covers XP, streaks, FSRS scheduling, the queue, quests and undo.
- `tests/modules.test.js` checks the import graph the way a browser resolves it, and that the asset stamps are current.
- `tests/anki.test.js` covers the importer against two synthetic packages (current and legacy Anki layouts) built by `tests/fixtures/make-anki-fixture.cjs`: the SQLite reader row for row, templates and cloze, the sanitizer against the usual injection disguises, the schedule conversion, and imported cards in the queue.
- The older suites cover the engine, shelf, rebalance and the pages.

The engine tests need a fresh synchronous realm per simulated date, so `tests/harness.js` flattens the module graph into one script for `node:vm`. That is why top-level names are unique across `js/` and imports are single-line. This repo is public, so never commit real state as a fixture.

Enable the pre-commit gate once per clone. It syntax-checks every module, checks the asset stamps and runs the suite; any failure blocks the commit:

```bash
git config core.hooksPath .githooks
```

## Deploy

GitHub Pages publishes `main`. To ship:

1. Bump `APP_VERSION` in `js/version.js` and add a changelog line below.
2. `npm run stamp`. This rewrites the `?v=<sha256>` on every asset URL in `index.html` (stylesheets, the import map, the modulepreloads) and the `STAMP` in `sw.js`. A file's URL changes exactly when its bytes do, so unchanged files stay cached and changed ones cannot be served stale. Nothing is compiled; the stamps are the only generated text in the repo, and `npm test` fails if they are out of date.
3. Commit, push, then prove the new bytes are live:

```bash
curl -s "https://jeffersonpikejr.github.io/curriculum-dashboard/?cb=$(date +%s)" | grep -o 'app-version" content="[^"]*"\|app-stamp" content="[^"]*"'
grep -o 'app-stamp" content="[^"]*"' index.html      # must match
```

The menu footer shows the same version. An installed copy updates itself the next time it is opened online: the service worker fetches the page network-first.

## Changelog

- **v36** (2026-11-30): Tap a turned card to turn it back to the question; grading stays open with either side up. Archive on the back of every card retires it from the deck, with undo, and the card library lists it under Archived (the old Suspended, renamed), with Bring back.
- **v35** (2026-11-30): What you've read. Cards no longer unlock by the calendar alone: each built-in card is tied to the source it tests and is dealt only once that source is on. Sources switch on by themselves from pages logged, deliverables done and ✓ marks, and by hand on the new What you've read page (with chapter switches for Friedman and RAPS). Not read yet on a card turns its source off, with undo, and offers to shelve a book you have not started that is still on the reading plan. Concept cards name their source on the front.
- **v34** (2026-11-29): New app icon: a chart-paper index card with an ink check mark on the walnut desk, over a leather card. Supplied as artwork; cut to the iOS, PWA, maskable and favicon sizes.
- **v33** (2026-11-29): The reading room. A new look: a lodge library after dark (walnut, oxblood leather, green baize, aged brass) crossed with the chart from Ink Before Dark. Recall cards are sheets of that chart paper, with its dot grid, a neatline and blue-black ink; challenges are leather cards with brass tooling. One serif family throughout (Iowan Old Style, then Palatino, then Georgia), italic titles, small tracked capitals for labels, hairline boxes instead of pills, and cloth-binding topic colours. Emoji are gone from the older pages. Fixed: a card dealt straight back after a grade arrived face up.
- **v32** (2026-11-29): Anki import. A `.apkg` or `.colpkg` is opened on the device: a zip reader, a vendored zstd decompressor and a small read-only SQLite reader get at the collection; note-type templates (conditionals, cloze, reversed cards) are rendered and sanitized; images come along; each studied card's SM-2 schedule becomes an FSRS state. Imported decks live in IndexedDB, keep Anki's new-card order, can be paused or filed under a topic, and show in the card library and on the progress page. New daily review limit (default 50, longest-overdue first) with "review more" at the end of the deck.
- **v31** (2026-11-29): The deck. The landing screen is a swipeable stack of recall cards (FSRS-6, 318 cards: 225 generated from `data.js`, 93 fact-checked concept cards, plus your own) mixed with the homework cards, which are now challenges to accept or defer. XP, levels, combos, a daily goal, streaks with freezes, badges, sound and haptics. This week, the reading list, timeline, topics, log, sync and data moved behind a menu sheet; new pages for the card library, progress and settings. Saves are schema-versioned with pre-migration and daily backups and a restore screen; older saves are migrated with their history credited as XP. `app.js` became native ES modules with `// @ts-check`; `ts-fsrs` is vendored; the `Date.now()` cache-buster became content-hash asset versions plus a service worker (works offline).
- **v30** (2026-11-29): Swipe cards. The top of This Week is a deck of today's cards, at most two books plus this week's practice deliverables: swipe right (or Done, or →) logs the page you stopped at or ticks the deliverable, swipe left (or Later, or ←) moves the card to tomorrow, and every action can be undone. A deferral never touches pace or backlog. Books in play, the 35-day grid and clusters moved behind collapsible sections.
- **v29** (2026-11-28): Daily use. Log Session takes the page you stopped on; Esc, Enter and autofocus work in every modal. A page raised in Edit counts as reading. Read Now names the book you are actually reading, with an aim capped at one reading lane. Mark Done asks first and Reopen gives the page back. Topic tabs have names, and a reload reopens the tab you were on.
- **v28** (2026-09-24): Now & Shelf. Shelve books to take them out of the plan, and Start reading one when you're ready; the behind banner offers Right-size while more than two books are in play. Removed never-used features (Add Resource and drafts, the dice, the timer, the in-app leverage log, the slip badge). Export no longer writes the sync token. Default capacity is 40 pp/wk (was 120). First committed tests and a pre-commit hook that can fail.
- **v27** (2026-07-04): Focus-mode rebalancer, undo last rebalance, chronic-slip badge, gist conflict guard, dynamic week Gantt, stale-week banner (ROADMAP P2).
- **v26** (2026-07-03): Autobalance. A capacity-fit rebalancer with preview and apply, a behind banner, and audit provenance (ROADMAP P1).
- **v1–v25** (2026-05-18/19): Initial build sprint: timeline, This Week pacing, session log, gist sync, schedule audit log.
