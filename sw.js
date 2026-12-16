// Service worker sencillo: la app abre sin cobertura con los últimos datos descargados.
const CACHE = 'cargadores-v4';
const BASE = ['./', 'index.html', 'manifest.json', 'icon.svg', 'ruta.js', 'estado.js', 'lib/leaflet.js', 'lib/leaflet.css', 'lib/leaflet.markercluster.js', 'lib/MarkerCluster.css', 'lib/MarkerCluster.Default.css'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(BASE)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
// Red primero (datos frescos); si no hay cobertura, lo guardado.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  if (url.hostname.endsWith('tile.openstreetmap.org')) return; // los mapas no se guardan
  e.respondWith(
    fetch(e.request).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); }
      return r;
    }).catch(() => caches.match(e.request))
  );
});
