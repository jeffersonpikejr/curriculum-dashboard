// Service worker: offline, and instant repeat loads, without ever pinning an
// old version.
//
//   - The page (index.html) is NETWORK-FIRST: online, you always get the
//     newest page, and with it the newest asset URLs. Offline, or when the
//     network takes longer than SHELL_TIMEOUT_MS, the last good copy is used.
//   - Stamped assets (js, css: "?v=<sha256 prefix>") are CACHE-FIRST. Their
//     URL changes when their bytes do, so a cached copy is right forever.
//     Before one is stored, its bytes are hashed and checked against the
//     stamp in its URL: a CDN edge still serving the previous deploy can
//     never poison the cache.
//   - Everything else same-origin (icons, the manifest) is
//     stale-while-revalidate. Other origins (the GitHub API) are not touched.
//
// The page posts {type:'keep', urls} after each load and assets it no longer
// references are dropped. STAMP is rewritten by tools/stamp.mjs on every
// release, so the worker itself updates with the app.
const STAMP = 'a37858ef2d9a65bb';
const ASSETS = 'curriculum-assets-v1';
const SHELL = 'curriculum-shell-v1';
const SHELL_TIMEOUT_MS = 3500;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(n => n.startsWith('curriculum-') && n !== ASSETS && n !== SHELL).map(n => caches.delete(n)));
    await self.clients.claim();
  })());
});

async function sha256Prefix(buffer, length) {
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('').slice(0, length);
}

async function shell(request) {
  const cache = await caches.open(SHELL);
  const key = new URL('./', self.registration.scope).href;
  // By URL, not by Request: a navigation Request cannot be re-issued with new
  // options in every browser.
  const fromNetwork = fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(async res => {
    if (res && res.ok) await cache.put(key, res.clone());
    return res;
  });
  const timeout = new Promise(resolve => setTimeout(() => resolve(null), SHELL_TIMEOUT_MS));
  try {
    const res = await Promise.race([fromNetwork, timeout]);
    if (res && res.ok) return res;
  } catch (_) { /* offline: fall through to the cached page */ }
  const cached = await cache.match(key);
  if (cached) return cached;
  return fromNetwork; // nothing cached yet: wait for the network after all
}

async function stamped(request, want) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  if (hit) return hit;
  for (const mode of ['default', 'reload']) {
    const res = await fetch(request, { cache: mode });
    if (!res || !res.ok) return res;
    const got = await sha256Prefix(await res.clone().arrayBuffer(), want.length);
    if (got === want) { await cache.put(request, res.clone()); return res; }
    if (mode === 'reload') return res; // still the old bytes: serve, do not store; the next load retries
  }
}

async function refreshing(request) {
  const cache = await caches.open(ASSETS);
  const hit = await cache.match(request);
  const fresh = fetch(request).then(res => { if (res && res.ok) cache.put(request, res.clone()); return res; }).catch(() => hit);
  return hit || fresh;
}

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.mode === 'navigate') { event.respondWith(shell(request)); return; }
  const v = url.searchParams.get('v');
  if (v && /^[0-9a-f]{8,64}$/.test(v)) { event.respondWith(stamped(request, v)); return; }
  if (url.pathname.endsWith('/sw.js')) return;
  event.respondWith(refreshing(request));
});

self.addEventListener('message', event => {
  const data = event.data || {};
  if (data.type !== 'keep' || !Array.isArray(data.urls)) return;
  const keep = new Set(data.urls);
  event.waitUntil((async () => {
    const cache = await caches.open(ASSETS);
    for (const request of await cache.keys()) {
      const stampedUrl = new URL(request.url).searchParams.has('v');
      if (stampedUrl && !keep.has(request.url)) await cache.delete(request);
    }
  })());
});

self.STAMP = STAMP;
