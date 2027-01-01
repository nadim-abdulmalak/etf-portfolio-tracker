// v4 also evicts what v3 got wrong: it cached /positions, /analytics and the
// other routes as if they were static assets, so reloading on one of them kept
// serving the HTML of an old deploy — and the old bundle with it — indefinitely.
// Raise this when the logo or anything else precached below changes.
const SHELL_CACHE = 'nido-shell-v5';
const ASSET_CACHE = 'nido-assets-v4';
// Public market data only. Cleared on sign-out (see lib/auth.jsx).
const DATA_CACHE = 'nido-data-v1';
const KEEP = [SHELL_CACHE, ASSET_CACHE, DATA_CACHE];
const MAX_ASSETS = 60;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(SHELL_CACHE).then((c) => c.addAll(['/', '/manifest.webmanifest', '/favicon.svg', '/theme.js']))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !KEEP.includes(k)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isHtml = (res) => (res.headers.get('Content-Type') || '').includes('text/html');

// Fresh when online, last good copy when not. `key` lets every route share the
// single cached app shell.
async function networkFirst(request, cacheName, key, cacheable) {
  const cache = await caches.open(cacheName);
  try {
    const res = await fetch(request);
    if (res.ok && cacheable(res)) await cache.put(key, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(key);
    if (hit) return hit;
    throw err;
  }
}

// Safe because filenames contain a content hash.
async function cacheFirst(request) {
  const hit = await caches.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  // An HTML body here is the single-page fallback standing in for a file that
  // no longer exists. Storing it under a .js URL would break the app for good.
  if (res.ok && res.type === 'basic' && !isHtml(res)) {
    const cache = await caches.open(ASSET_CACHE);
    await cache.put(request, res.clone());
    // Oldest first: old deploys' bundles would otherwise pile up forever.
    const keys = await cache.keys();
    await Promise.all(keys.slice(0, Math.max(0, keys.length - MAX_ASSETS)).map((k) => cache.delete(k)));
  }
  return res;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirst(request, SHELL_CACHE, '/', isHtml));
    return;
  }

  // Daily closes are worth having offline. Live prices are deliberately not
  // cached: a stale quote served as a success would hide a price outage.
  if (url.pathname === '/api/history') {
    event.respondWith(networkFirst(request, DATA_CACHE, request, (res) => !isHtml(res)));
    return;
  }
  if (url.pathname.startsWith('/api/')) return;

  event.respondWith(cacheFirst(request));
});
