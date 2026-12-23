// Funzionamento offline: l'app (non i dati di mercato) resta disponibile anche senza rete.
const CACHE = 'tp-2.2.1'; // per aggiornare, cambia anche VERSION in js/app.js
const FILES = ['./', 'index.html', 'style.css', 'manifest.webmanifest', 'js/theme.js', 'js/app.js', 'js/store.js', 'js/sync.js', 'js/degiro.js', 'js/engine.js', 'js/market.js', 'js/known.js', 'js/history.js', 'js/charts.js', 'js/investors.js', 'js/bigview.js', 'fonts/newsreader.woff2', 'fonts/libre-franklin.woff2', 'icons/icon.svg'];
self.addEventListener('install', (e) => e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin) return;
  // Prima la rete (per avere sempre l'ultima versione), poi la copia salvata.
  e.respondWith(fetch(e.request.url, { cache: 'no-cache', credentials: 'same-origin' }).then((r) => { if (!r.ok) return r; const c = r.clone(); caches.open(CACHE).then((x) => x.put(e.request, c)); return r; }).catch(() => caches.match(e.request)));
});
