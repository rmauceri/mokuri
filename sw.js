// Mokuri Studio — Service Worker (cache-first with background update)
// KEEP IN SYNC with MOKURI_VERSION in index.html (mokuri-v117 → 1.17)
const CACHE_NAME = 'mokuri-v117';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './manifest.dev.json',
  './print-engine.js',
  './block-plan-engine.js',
  './audio-engine.js',
  './assets/elements.js',
  './assets/extended-elements.js',
  './assets/fauna-elements.js',
  './assets/scene-elements.js',
  './assets/hanko-elements.js',
  './assets/forms-elements.js',
  './assets/figures-elements.js',
  './assets/gallery.js',
  './assets/palette-catalog.js',
  './assets/pack-registry.js',
  './assets/kacho-elements.js',
  './assets/kacho-pack.js',
  './assets/moribana-elements.js',
  './assets/moribana-pack.js',
  './assets/pnw-elements.js',
  './assets/pnw-pack.js',
  './assets/test-elements.js',
  './assets/test-pack.js',
  './assets/icon-192.png',
  './assets/icon-512.png',
];

// Install: cache the full app shell
self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME)
      .then(cache => cache.addAll(APP_SHELL))
      .then(() => self.skipWaiting())
  );
});

// Activate: clean up old cache versions
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys
        .filter(k => k.startsWith('mokuri-') && k !== CACHE_NAME)
        .map(k => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

// Fetch: cache-first, fallback to network, update cache in background
self.addEventListener('fetch', (e) => {
  // Only handle same-origin GET requests
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  const photoPath = new URL('p2b/', self.registration.scope).pathname;
  if (url.origin !== self.location.origin || url.pathname === photoPath.slice(0, -1)
    || url.pathname.startsWith(photoPath)) return;

  e.respondWith(
    caches.open(CACHE_NAME).then(cache => cache.match(e.request)).then(cached => {
      // Serve from cache immediately if available
      const fetchPromise = fetch(e.request).then(response => {
        // Update cache with fresh copy (stale-while-revalidate)
        if (response.ok) {
          const clone = response.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(e.request, clone));
        }
        return response;
      }).catch(() => cached); // Network failure: fall back to cached version

      return cached || fetchPromise;
    })
  );
});
