// @ts-check
import { render } from '../ui/shell.js';
import { localDayKey } from './dates.js';
import { GIST_DESCRIPTION, P, SYNC_DEBOUNCE_MS, adoptState, cloneDefault, savePersistent, savePersistentLocalOnly, setP, snapshotBefore } from './state.js';
import { toast } from '../ui/chrome.js';

// ── EXPORT / IMPORT ──
export function exportState() {
  // statePayload() strips P.sync, so the file never carries the GitHub token
  // (CUR-027). Flat on purpose: any version's importState can read it.
  const data = JSON.stringify(statePayload(), null, 2);
  const blob = new Blob([data], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `curriculum-state-${localDayKey(new Date())}.json`;
  a.click();
  URL.revokeObjectURL(url);
  toast('State exported');
}

export function importState(file) {
  const reader = new FileReader();
  reader.onload = e => {
    try {
      const parsed = JSON.parse(String(e.target.result));
      const preservedSync = P.sync;
      snapshotBefore('import');
      setP(adoptState(parsed, preservedSync, P));
      savePersistent();
      render();
      toast('State imported');
    } catch (err) {
      toast('Invalid file', true);
    }
  };
  reader.readAsText(file);
}

export function resetState() {
  if (!confirm('Reset all progress, sessions, and notes? This cannot be undone.')) return;
  const preservedSync = P.sync; // don't nuke sync config on reset
  snapshotBefore('reset'); // recoverable from Data, Backups
  setP({...cloneDefault(), sync: preservedSync});
  savePersistent();
  render();
  toast('State reset');
}

// ── GITHUB GIST SYNC ──
//
// Mirrors P (minus the sync config itself) to a private gist on the user's
// GitHub account. Push is auto-debounced 2s after any state change.
// Pull is manual or on connect.
//
// Token is stored in localStorage (per-device). User can paste the same PAT
// on another device to sync.

export let _syncDebounce = null;

export function syncEnabled() {
  return !!(P.sync && P.sync.token);
}

export function scheduleAutoSync() {
  if (!syncEnabled()) return;
  clearTimeout(_syncDebounce);
  _syncDebounce = setTimeout(() => { _syncDebounce = null; pushToGist().catch(() => {}); }, SYNC_DEBOUNCE_MS);
}

// A push that is still waiting out its debounce when the app is put away
// (the phone locks, the tab closes) is sent at once, best effort.
export function flushAutoSync() {
  if (!_syncDebounce || !syncEnabled()) return;
  clearTimeout(_syncDebounce);
  _syncDebounce = null;
  pushToGist().catch(() => {});
}

export async function gistFetch(url, opts = {}) {
  if (!P.sync?.token) throw new Error('Not connected');
  const res = await fetch(url, {
    ...opts,
    headers: {
      'Authorization': `token ${P.sync.token}`,
      'Accept': 'application/vnd.github.v3+json',
      'Content-Type': 'application/json',
      ...(opts.headers || {}),
    },
  });
  if (!res.ok) {
    if (res.status === 401) throw new Error('Invalid token (401) — regenerate PAT with gist scope');
    if (res.status === 404) throw new Error('Gist not found (404) — may have been deleted');
    throw new Error(`HTTP ${res.status}`);
  }
  return res.json();
}

export async function findExistingGist() {
  // GitHub returns up to 30 per page; the curriculum gist will be near the top
  // unless the user has many gists. Check first 100.
  for (let page = 1; page <= 4; page++) {
    const list = await gistFetch(`https://api.github.com/gists?per_page=30&page=${page}`);
    const match = list.find(g => g.description === GIST_DESCRIPTION);
    if (match) return match.id;
    if (list.length < 30) break;
  }
  return null;
}

export function statePayload() {
  // Strip sync config — each device manages its own connection
  const {sync, ...rest} = P;
  return rest;
}

export async function pushToGist() {
  if (!syncEnabled()) return;
  P.sync.status = 'syncing';
  P.sync.lastError = null;
  updateSyncBadge();
  try {
    const stateContent  = JSON.stringify(statePayload(), null, 2);
    const files = {
      'state.json':  { content: stateContent },
    };
    let result;
    if (P.sync.gistId) {
      // P2 #2.4: conflict guard. A blind PATCH is last-writer-wins — if
      // another device pushed since we last synced, it would silently clobber
      // that write. Compare the remote's updated_at against our baseline and
      // refuse rather than overwrite. Null baseline = first push after connect
      // (nothing to compare); auto-sync swallows the throw but the error badge
      // + message still surface, and local state is never touched.
      if (P.sync.lastKnownUpdatedAt) {
        const meta = await gistFetch(`https://api.github.com/gists/${P.sync.gistId}`);
        if (meta && meta.updated_at && meta.updated_at !== P.sync.lastKnownUpdatedAt) {
          throw new Error('Remote changed on another device — Pull before pushing (your local changes are safe)');
        }
      }
      // Update existing
      result = await gistFetch(`https://api.github.com/gists/${P.sync.gistId}`, {
        method: 'PATCH',
        body: JSON.stringify({ description: GIST_DESCRIPTION, files }),
      });
    } else {
      // Create new
      result = await gistFetch('https://api.github.com/gists', {
        method: 'POST',
        body: JSON.stringify({ description: GIST_DESCRIPTION, public: false, files }),
      });
      P.sync.gistId = result.id;
    }
    if (result && result.updated_at) P.sync.lastKnownUpdatedAt = result.updated_at;
    P.sync.lastPushAt = Date.now();
    P.sync.status = 'idle';
    savePersistentLocalOnly();
    updateSyncBadge();
  } catch (e) {
    P.sync.status = 'error';
    P.sync.lastError = e.message;
    savePersistentLocalOnly();
    updateSyncBadge();
    throw e;
  }
}

export async function pullFromGist() {
  if (!syncEnabled()) return;
  if (!P.sync.gistId) {
    const found = await findExistingGist();
    if (found) P.sync.gistId = found;
    else throw new Error('No gist found — push first to create one');
  }
  P.sync.status = 'syncing';
  P.sync.lastError = null;
  updateSyncBadge();
  try {
    const data = await gistFetch(`https://api.github.com/gists/${P.sync.gistId}`);
    const stateFile = data.files && data.files['state.json'];
    if (!stateFile) throw new Error('Gist missing state.json');
    const readFile = async f => {
      if (f.truncated && f.raw_url) {
        const raw = await fetch(f.raw_url);
        return raw.text();
      }
      return f.content;
    };
    const stateContent = await readFile(stateFile);
    const remote = JSON.parse(stateContent);
    const preservedSync = P.sync;
    // Normalize the remote just like localStorage — a malformed gist must not
    // land null/typo'd fields into P and crash the next render().
    // Never-wipe: keep what this device had before the remote replaces it.
    snapshotBefore('pull');
    setP(adoptState(remote, preservedSync, P));
    P.sync.lastPullAt = Date.now();
    // P2 #2.4: record the remote's updated_at as the new conflict baseline —
    // we're now in sync with it, so the next push compares against this.
    if (data && data.updated_at) P.sync.lastKnownUpdatedAt = data.updated_at;
    P.sync.status = 'idle';
    savePersistentLocalOnly();

    render();
    toast('Pulled latest state');
  } catch (e) {
    P.sync.status = 'error';
    P.sync.lastError = e.message;
    savePersistentLocalOnly();
    updateSyncBadge();
    throw e;
  }
}

export async function connectSync(token) {
  if (!token || !token.trim()) {
    toast('Token is empty', true);
    return;
  }
  P.sync = {
    token: token.trim(),
    gistId: null,
    lastPushAt: null,
    lastPullAt: null,
    lastError: null,
    status: 'syncing',
    lastKnownUpdatedAt: null,
  };
  savePersistentLocalOnly();
  updateSyncBadge();
  try {
    // Look for an existing curriculum gist on this account
    const existingId = await findExistingGist();
    if (existingId) {
      P.sync.gistId = existingId;
      savePersistentLocalOnly();
      await pullFromGist();
      toast('Connected — pulled existing state');
    } else {
      // No gist yet — create one with current local state
      await pushToGist();
      toast('Connected — created new gist');
    }
    render();
  } catch (e) {
    P.sync.status = 'error';
    P.sync.lastError = e.message;
    savePersistentLocalOnly();
    toast('Sync failed: ' + e.message, true);
    render();
  }
}

export function disconnectSync() {
  P.sync = cloneDefault().sync;
  savePersistentLocalOnly();
  toast('Disconnected from GitHub');
  render();
}

export function updateSyncBadge() {
  const el = document.getElementById('sync-badge');
  if (!el) return;
  el.textContent = syncBadgeText();
  el.className = 'sync-badge ' + syncBadgeClass();
}

export function syncBadgeText() {
  if (!syncEnabled()) return 'Local only';
  if (P.sync.status === 'syncing') return 'Syncing…';
  if (P.sync.status === 'error') return 'Sync error';
  if (P.sync.lastPushAt) {
    const secs = Math.floor((Date.now() - P.sync.lastPushAt) / 1000);
    if (secs < 60) return `Synced ${secs}s ago`;
    if (secs < 3600) return `Synced ${Math.floor(secs/60)}m ago`;
    return `Synced ${Math.floor(secs/3600)}h ago`;
  }
  return 'Synced';
}

export function syncBadgeClass() {
  if (!syncEnabled()) return 'local';
  if (P.sync.status === 'syncing') return 'syncing';
  if (P.sync.status === 'error') return 'error';
  return 'ok';
}
