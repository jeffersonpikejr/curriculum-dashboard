// @ts-check
// ── SMALL SHARED HELPERS ──

/** @param {any} s */
export function escapeHtml(s) {
  if (!s) return '';
  return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/**
 * Card text to HTML. Escapes first, then the only markup cards use:
 * *title* for a work's title, '\n' for a line break, and consecutive lines
 * starting '• ' or '1. ' as a list. Safe for the user's own cards.
 * @param {string} text
 */
export function richText(text) {
  const lines = String(text || '').split('\n');
  // Typographer's quotes and apostrophes, then *title* emphasis.
  const curl = s => s.replace(/(^|[\s(\[—-])"/g, '$1\u201c').replace(/"/g, '\u201d').replace(/(^|[\s(\[—-])'/g, '$1\u2018').replace(/'/g, '\u2019');
  const em = s => escapeHtml(curl(s)).replace(/\*([^*\n]+)\*/g, '<em>$1</em>');
  let html = '', open = '';
  const close = () => { if (open) { html += `</${open}>`; open = ''; } };
  for (const raw of lines) {
    const line = raw.trim();
    const bullet = /^•\s+(.*)$/.exec(line);
    const num = /^\d+\.\s+(.*)$/.exec(line);
    if (bullet || num) {
      const tag = bullet ? 'ul' : 'ol';
      if (open !== tag) { close(); html += `<${tag}>`; open = tag; }
      html += `<li>${em((bullet || num)[1])}</li>`;
    } else {
      close();
      if (line) html += `<p>${em(line)}</p>`;
    }
  }
  close();
  return html;
}

/** Pick a type size step for a card face from how much text it holds. */
export function fitClass(text) {
  const s = String(text || '');
  const lines = s.split('\n').length;
  const n = s.length + (lines - 1) * 28;
  return n < 46 ? 'fit-xl' : n < 100 ? 'fit-lg' : n < 190 ? 'fit-md' : n < 320 ? 'fit-sm' : 'fit-xs';
}

/** @param {number} n */
export function plural(n, one, many) { return `${n} ${n === 1 ? one : (many || one + 's')}`; }

/** True when the user asked the system for less motion. */
export function reducedMotion() {
  try { return window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch (_) { return false; }
}
