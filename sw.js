// Keeps a copy of PhotoSheet on the device so it opens with no signal. Reports and photos are not
// handled here; they are already stored in the browser (IndexedDB).
//
// - The page comes from the network when it can, so updates show up right away, and from the copy
//   when there is no connection or a weak one.
// - The libraries never change at a given address, so they always come from the copy.
//
// When a library in index.html changes, change it here too and raise the number in CACHE.
const CACHE = 'photosheet-1';
const FILES = [
  './', 'manifest.webmanifest', 'icon.svg', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/Sortable/1.15.2/Sortable.min.js',
  'https://cdn.jsdelivr.net/npm/exifr@7.1.3/dist/lite.umd.js',
  'https://cdn.jsdelivr.net/npm/heic-to@1.5.2/dist/iife/heic-to.js',
];
const WAIT_MS = 4000; // how long to wait for the network before opening the saved page

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES))); // all or nothing, so "ready" is true
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    await self.clients.claim();
  })());
});

const appPage = new URL('./', self.location).pathname;

self.addEventListener('fetch', (e) => {
  const { request } = e;
  if (request.method !== 'GET') return;
  if (request.mode === 'navigate') {
    const { pathname } = new URL(request.url);
    if (pathname !== appPage && pathname !== appPage + 'index.html') return;
    // GitHub Pages lets browsers reuse a page for 10 minutes; no-cache always asks for the latest.
    const latest = fetch(appPage, { cache: 'no-cache' }).then(async (res) => {
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      await (await caches.open(CACHE)).put('./', res.clone());
      return res;
    });
    e.waitUntil(latest.catch(() => {})); // a slow answer still updates the copy for next time
    const saved = () => caches.match('./');
    const slow = new Promise((resolve) => { setTimeout(resolve, WAIT_MS); }).then(saved);
    e.respondWith(Promise.race([latest, slow]).then((res) => res || latest).catch(async (err) => (await saved()) || Promise.reject(err)));
  } else {
    e.respondWith(caches.match(request, { ignoreVary: true }).then((hit) => hit || fetch(request)));
  }
});
