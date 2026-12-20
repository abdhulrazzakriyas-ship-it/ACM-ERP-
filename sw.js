// ATASO BOOK INDUSTRIES - Service Worker (Offline App Shell Cache)
const CACHE_NAME = 'ataso-cheque-v1.2.0';
const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './main.css',
  './components.css',
  './print.css',
  './app.js',
  './supabase-client.js',
  './sync-engine.js',
  './bulk-cheques.js',
  './format.js',
  './qr.js',
  './ui.js',
  './calendar.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).catch(() => null)
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Network-first for API & HTML, cache-first for static assets
self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && !url.pathname.endsWith('config.js')) {
          const clone = res.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, clone));
        }
        return res;
      })
      .catch(() => caches.match(request))
  );
});
