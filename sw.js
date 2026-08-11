// Service worker: deixa o app funcionar offline.
// Ao publicar uma versão nova, mude CACHE para forçar a atualização.
const CACHE = 'gelato-lab-v12';
const ASSETS = ['./', 'index.html', 'app.css?v=12', 'app.js?v=12', 'calc.js?v=12', 'suggest.js?v=12', 'data.js?v=12', 'manifest.webmanifest', 'icon-192.png?v=12', 'icon-512.png?v=12'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())
  );
});

// Rede primeiro (sempre pega a versão mais nova); sem internet, cai no cache.
self.addEventListener('fetch', (e) => {
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
        return res;
      })
      .catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
