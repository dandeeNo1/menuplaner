/* Sorgt dafür, dass die App auch ohne Empfang (z. B. im Laden) startet.
   Bei jeder neuen Version die Nummer erhöhen. */
const CACHE = 'menuplaner-v4';
const FILES = ['./', 'index.html', 'style.css', 'config.js', 'data.js', 'vendor/supabase.js', 'sync.js', 'app.js', 'manifest.webmanifest', 'icons/icon-192.png', 'icons/icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE)
    .then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))
    .then(() => self.skipWaiting()));
});

self.addEventListener('activate', e => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Zuerst aus dem Internet holen (damit Neuerungen ankommen),
// nach 3 Sekunden oder ohne Empfang die gespeicherte Version nehmen.
self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const cached = await cache.match(req, { ignoreSearch: true });
    // cache: 'no-cache' = beim Server immer nachfragen, ob es eine neue Version gibt
    const network = fetch(req, { cache: 'no-cache' }).then(res => {
      if (res.ok) cache.put(req, res.clone());
      return res;
    });
    if (!cached) return network.catch(() => cache.match('index.html'));
    const timeout = new Promise(resolve => setTimeout(() => resolve(cached), 3000));
    return Promise.race([network.catch(() => cached), timeout]);
  })());
});
