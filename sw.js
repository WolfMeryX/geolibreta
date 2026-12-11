const VERSION = 'v11';
const SHELL = `shell-${VERSION}`;
const FILES = [
  './', 'index.html', 'manifest.webmanifest', 'css/app.css',
  'js/app.js', 'js/db.js', 'js/geo.js', 'js/sg.js', 'js/ui.js', 'js/state.js', 'js/fmt.js', 'js/gps.js', 'js/sensors.js',
  'js/stereonet.js', 'js/ternary.js', 'js/rockdefs.js', 'js/zip.js', 'js/camera.js', 'js/exporter.js', 'js/components.js',
  'js/backup.js', 'js/native.js', 'js/tiles.js', 'js/version.js', 'js/i18n.js', 'js/lang-en.js', 'vendor/capacitor/core.js',
  'js/views/backups.js', 'js/views/offline.js',
  'js/views/notebook.js', 'js/views/stop.js', 'js/views/measure.js', 'js/views/records.js', 'js/views/mapview.js',
  'js/views/analysis.js', 'js/views/rocks.js', 'js/views/field.js', 'js/views/data.js', 'js/views/io.js', 'js/views/settings.js',
  'vendor/leaflet/leaflet.js', 'vendor/leaflet/leaflet.css', 'vendor/leaflet/images/layers.png', 'vendor/leaflet/images/layers-2x.png',
  'icons/icon.svg', 'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(SHELL).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('shell-') && k !== SHELL).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Las teselas del mapa las guarda la propia página (js/tiles.js), no el service worker.
  if (url.origin !== location.origin) return;
  // Caché primero (funciona sin señal); se actualiza en segundo plano para la próxima apertura.
  e.respondWith(caches.open(SHELL).then(async c => {
    const key = req.mode === 'navigate' ? 'index.html' : req;
    const hit = await c.match(key, { ignoreSearch: true });
    const net = fetch(req).then(res => { if (res.ok) c.put(key, res.clone()); return res; }).catch(() => null);
    if (hit) { e.waitUntil(net); return hit; }
    return (await net) || new Response('Sin conexión', { status: 503 });
  }));
});
