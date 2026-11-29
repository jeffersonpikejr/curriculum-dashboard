# Personal Learning Curriculum — dashboard

A static, zero-dependency tracker for a 14-month self-study curriculum: a weekly reading plan fitted to real capacity, a session log, a schedule audit trail, and optional GitHub Gist sync. Live at <https://jeffersonpikejr.github.io/curriculum-dashboard/>.

Files: `index.html` (loader), `data.js` (the curriculum: calendar, books, topics), `app.js` (engine, rendering, state), `styles.css`. State lives in the browser's localStorage under `curriculum_v4_state`; per-device view state (tab, zoom, detail, open sections) under `curriculum_ui`, which never syncs.

## Run locally

```bash
python3 -m http.server 8642
```

Then open <http://localhost:8642>. In Claude Code, the preview config `curriculum-dashboard` (in `~/.claude/launch.json`) does the same.

A localhost origin has its own storage, separate from the live site. Don't connect sync there unless you mean to write to the real gist.

## Test

```bash
npm test            # node:test + node:vm, zero dependencies, under a second
npm run test:todo   # the Session 2 acceptance contract (each test is a known, open defect)
```

Tests load the real `data.js` and `app.js` into a vm with a fixed clock (`tests/harness.js`). Fixtures are synthetic (`tests/fixtures.js`). This repo is public, so never commit real state as a fixture.

Enable the pre-commit gate once per clone. It checks both files' syntax and runs the suite; any failure blocks the commit:

```bash
git config core.hooksPath .githooks
```

## Deploy

Push to `main` and GitHub Pages redeploys in about a minute. Bump `APP_VERSION` at the top of `app.js` in the ship commit, then prove the new bytes are live:

```bash
curl -s "https://jeffersonpikejr.github.io/curriculum-dashboard/app.js?cb=$(date +%s)" | grep -o "APP_VERSION = '[^']*'"
```

After a hard refresh, the footer shows the same version.

## Changelog

- **v30** (2026-11-29): Swipe cards. The top of This Week is a deck of today's cards, at most two books plus this week's practice deliverables: swipe right (or Done, or →) logs the page you stopped at or ticks the deliverable, swipe left (or Later, or ←) moves the card to tomorrow, and every action can be undone. A deferral never touches pace or backlog. Books in play, the 35-day grid and clusters moved behind collapsible sections.
- **v29** (2026-11-28): Daily use. Log Session takes the page you stopped on; Esc, Enter and autofocus work in every modal. A page raised in Edit counts as reading. Read Now names the book you are actually reading, with an aim capped at one reading lane. Mark Done asks first and Reopen gives the page back. Topic tabs have names, and a reload reopens the tab you were on.
- **v28** (2026-09-24): Now & Shelf. Shelve books to take them out of the plan, and Start reading one when you're ready; the behind banner offers Right-size while more than two books are in play. Removed never-used features (Add Resource and drafts, the dice, the timer, the in-app leverage log, the slip badge). Export no longer writes the sync token. Default capacity is 40 pp/wk (was 120). First committed tests and a pre-commit hook that can fail.
- **v27** (2026-07-04): Focus-mode rebalancer, undo last rebalance, chronic-slip badge, gist conflict guard, dynamic week Gantt, stale-week banner (ROADMAP P2).
- **v26** (2026-07-03): Autobalance. A capacity-fit rebalancer with preview and apply, a behind banner, and audit provenance (ROADMAP P1).
- **v1–v25** (2026-05-18/19): Initial build sprint: timeline, This Week pacing, session log, gist sync, schedule audit log.
