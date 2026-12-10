// Offline support: cache the app shell, serve it cache-first.
// Bump the version here and in Settings (index.html) whenever app files change.
const CACHE_VERSION = 'accounting-app-v10';
const FILES = [
  './', 'index.html', 'styles.css', 'manifest.webmanifest',
  'js/app.js', 'js/calc.js', 'js/config.js', 'js/store.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

// Re-download all app files without using the browser HTTP cache.
async function refreshCache() {
  const cache = await caches.open(CACHE_VERSION);
  await cache.addAll(FILES.map(path => new Request(path, { cache: 'reload' })));
}

self.addEventListener('install', event => {
  event.waitUntil(refreshCache().then(() => self.skipWaiting()));
});

self.addEventListener('message', event => {
  if (event.data !== 'refresh-app' || !event.ports[0]) return;
  event.waitUntil(refreshCache().then(
    () => event.ports[0].postMessage(true),
    () => event.ports[0].postMessage(false),
  ));
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k !== CACHE_VERSION).map(async key => {
      // Remove this app's previous caches, including the old unprefixed versions.
      if (key.startsWith('accounting-app-') || (/^v\d+$/.test(key) &&
        await (await caches.open(key)).match(new URL('js/app.js', self.location.href)))) {
        await caches.delete(key);
      }
    })))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(caches.open(CACHE_VERSION)
    .then(cache => cache.match(event.request, { ignoreSearch: true }))
    .then(hit => hit || fetch(event.request)));
});
