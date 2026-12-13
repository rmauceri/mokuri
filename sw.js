// Mokuri Studio — Service Worker (atomic, versioned offline app shell)
// KEEP IN SYNC with MOKURI_VERSION in index.html (mokuri-v118 → 1.18)
const CACHE_NAME = 'mokuri-v118';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './manifest.dev.json',
  './print-engine.js',
  './paint.js',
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
      .then(cache => cache.addAll(APP_SHELL.map(path =>
        new Request(new URL(path, self.location.href), { cache: 'reload', redirect: 'error' })
      )))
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

const APP_SHELL_URLS = new Set(APP_SHELL.map(path => new URL(path, self.location.href).href));

// Only this app's shell is handled; Photo to Blocks keeps its own worker.
// Installed shell entries never refresh independently. A new worker installs the next set.
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  if (!APP_SHELL_URLS.has(e.request.url)) return;
  e.respondWith(
    caches.open(CACHE_NAME)
      .then(cache => cache.match(e.request))
      .then(cached => cached || fetch(e.request))
  );
});
