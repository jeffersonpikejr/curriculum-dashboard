// @ts-check
// ── IMPORT AN ANKI DECK ──
// A sheet in three steps: choose the file, see what is in it, import. The
// file is read on the device and never leaves it: cards and images go to
// IndexedDB (js/core/decks.js), and each studied card's schedule, converted
// from Anki's SM-2 numbers to FSRS, goes into the save.
import { mediaType, readAnkiMedia, readAnkiPackage } from '../anki/package.js';
import { decksSupported, storeImported } from '../core/decks.js';
import { escapeHtml, plural } from '../core/util.js';
import { mergeImportedSchedule } from '../game/session.js';
import { SFX, haptic } from './feedback.js';
import { toast } from './chrome.js';
import { openSheet } from './sheets.js';
import { render } from './shell.js';

const num = n => Number(n).toLocaleString('en-US');

export function openImport() {
  openSheet({
    title: 'Import an Anki deck', cls: 'sheet-import',
    html: decksSupported() ? `
      <div class="imp" id="imp">
        <p class="imp-lede">Export from Anki (File, Export: a deck as .apkg, or the whole collection as .colpkg), then choose the file here. It is read on this device and goes nowhere else.</p>
        <label class="btn-wide btn-brass imp-pick"><input type="file" id="imp-file" hidden><span>Choose a .apkg or .colpkg file</span></label>
        <div class="imp-status" id="imp-status" aria-live="polite"></div>
      </div>` : '<div class="sheet-empty">This browser has no on-device storage for decks, so an Anki deck cannot be imported here.</div>',
    onMount: (el, close) => {
      const input = /** @type {HTMLInputElement|null} */ (el.querySelector('#imp-file'));
      const box = /** @type {HTMLElement|null} */ (el.querySelector('#imp'));
      const status = /** @type {HTMLElement|null} */ (el.querySelector('#imp-status'));
      if (!input || !box || !status) return;
      input.addEventListener('change', async () => {
        const file = input.files && input.files[0];
        if (!file) return;
        status.className = 'imp-status';
        status.textContent = `Reading ${file.name}…`;
        try {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const pkg = await readAnkiPackage(bytes);
          if (!pkg.cards.length) { status.className = 'imp-status bad'; status.textContent = 'No cards were found in that file.'; return; }
          review(box, close, bytes, pkg);
        } catch (e) {
          console.error('Anki import failed:', e);
          status.className = 'imp-status bad';
          status.textContent = `That file could not be read as an Anki export. ${e && e.message ? e.message : ''}`;
        }
      });
    },
  });
}

/**
 * Step two: what is in the file, and which decks to bring in.
 * @param {HTMLElement} box @param {() => void} close @param {Uint8Array} bytes @param {import('../anki/package.js').AnkiPackage} pkg
 */
function review(box, close, bytes, pkg) {
  const chosen = new Set(pkg.decks.map(d => d.top));
  let history = true;
  const draw = () => {
    const picked = pkg.cards.filter(c => chosen.has(c.top));
    const studied = picked.filter(c => c.srs).length;
    const due = pkg.decks.filter(d => chosen.has(d.top)).reduce((n, d) => n + d.due, 0);
    box.innerHTML = `
      <p class="imp-lede">${num(pkg.cards.length)} cards from ${plural(pkg.notes, 'note')} in ${plural(pkg.decks.length, 'deck')}${pkg.media.length ? `, with ${plural(pkg.media.length, 'image')}` : ''}.</p>
      <div class="imp-decks">${pkg.decks.map(d => `
        <label class="imp-deck">
          <input type="checkbox" data-deck="${escapeHtml(d.top)}" ${chosen.has(d.top) ? 'checked' : ''}>
          <span><b>${escapeHtml(d.top)}</b><em>${num(d.cards)} cards · ${num(d.studied)} studied${d.due ? ` · ${num(d.due)} due` : ''}${d.fresh ? ` · ${num(d.fresh)} new` : ''}</em></span>
        </label>`).join('')}</div>
      <label class="check-row"><input type="checkbox" id="imp-history" ${history ? 'checked' : ''}><span>Keep my review history (${num(studied)} cards keep their schedule)</span></label>
      ${history && due ? `<p class="imp-note">${num(due)} of them are due now. They are dealt longest-overdue first, up to your daily review limit, so the backlog comes in at a steady pace.</p>` : ''}
      ${pkg.warnings.map(w => `<p class="imp-note">${escapeHtml(w)}</p>`).join('')}
      <div class="sheet-actions">
        <span class="imp-status" id="imp-status" aria-live="polite"></span>
        <button class="btn-wide btn-brass" id="imp-go" ${picked.length ? '' : 'disabled'}>Import ${num(picked.length)} cards</button>
      </div>`;
    box.querySelectorAll('[data-deck]').forEach(cb => cb.addEventListener('change', () => {
      const t = /** @type {HTMLInputElement} */ (cb);
      if (t.checked) chosen.add(t.dataset.deck || ''); else chosen.delete(t.dataset.deck || '');
      draw();
    }));
    const h = /** @type {HTMLInputElement|null} */ (box.querySelector('#imp-history'));
    if (h) h.addEventListener('change', () => { history = h.checked; draw(); });
    const go = /** @type {HTMLButtonElement|null} */ (box.querySelector('#imp-go'));
    if (go) go.addEventListener('click', async () => {
      const status = /** @type {HTMLElement} */ (box.querySelector('#imp-status'));
      go.disabled = true;
      go.textContent = 'Importing…';
      try {
        const cards = pkg.cards.filter(c => chosen.has(c.top));
        const used = new Set();
        for (const c of cards) for (const m of (c.frontHtml + c.backHtml).matchAll(/data-ak-src="([^"]*)"/g)) used.add(m[1].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>'));
        const media = [];
        for (const m of pkg.media) {
          const type = mediaType(m.name);
          if (!type || !used.has(m.name)) continue;
          const data = await readAnkiMedia(bytes, m);
          if (data) media.push({ name: m.name, type, data: data.slice().buffer });
        }
        await storeImported(cards, media);
        const kept = history ? mergeImportedSchedule(cards) : 0;
        SFX.quest(); haptic('success');
        close();
        render();
        toast(`Imported ${num(cards.length)} cards${kept ? `. ${num(kept)} kept their schedule.` : '.'}`);
      } catch (e) {
        console.error('Anki import failed:', e);
        status.className = 'imp-status bad';
        status.textContent = `The import did not finish: ${e && e.message ? e.message : 'storage error'}. Nothing was changed.`;
        go.disabled = false;
        go.textContent = `Import ${num(pkg.cards.filter(c => chosen.has(c.top)).length)} cards`;
      }
    });
  };
  draw();
}
