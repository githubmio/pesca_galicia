/* =========================================================
   Pesca Galicia — sw.js
   Estrategias:
     · App shell (HTML/CSS/JS/CDN): cache-first, se precachea al instalar.
     · APIs (Open-Meteo, MeteoGalicia): network-first con respaldo de caché.
     · Teselas del mapa: cache-first con límite de entradas, para que las
       zonas ya vistas se puedan consultar sin cobertura.
   Cambia VERSION al publicar una versión nueva.
   ========================================================= */
const VERSION = 'pg-v40';
const SHELL_CACHE = `${VERSION}-shell`;
const API_CACHE = `${VERSION}-api`;
const TILE_CACHE = `${VERSION}-tiles`;
const MAX_TILES = 400;

const SHELL = [
  './', './index.html', './styles.css', './lubina.js', './especies.js', './app.js', './alertas.js', './zona.js', './actividad.js', './sync.js', './capturas.js', './invitaciones.js', './qrcode.js', './manifest.json',
  './icon-192.png', './icon-512.png', './config.js',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css',
  'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/suncalc/1.9.0/suncalc.min.js',
];

self.addEventListener('install', (e) => {
  // Cada fichero por separado: si falta uno, el resto se guarda igual y la
  // versión nueva se instala (con addAll, un solo 404 bloqueaba la actualización).
  e.waitUntil((async () => {
    const c = await caches.open(SHELL_CACHE);
    await Promise.all(SHELL.map((u) => c.add(u).catch((err) => console.warn('[SW] No se pudo guardar', u, err))));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => !k.startsWith(VERSION)).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const isAPI = (u) => /open-meteo\.com$|meteogalicia\.gal$|^rest\.emodnet-bathymetry\.eu$/.test(u.hostname);
const isTile = (u) => /tile\.openstreetmap\.org$|arcgisonline\.com$|^ows\.emodnet-bathymetry\.eu$/.test(u.hostname);

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);

  // Google (inicio de sesión y API de Drive): siempre directo a la red, nunca en caché
  if (/(^|\.)googleapis\.com$|^accounts\.google\.com$|(^|\.)gstatic\.com$/.test(url.hostname)) return;

  // config.js siempre de red (para que un cambio de clave se aplique al momento),
  // con copia en caché por si no hay cobertura
  if (url.origin === self.location.origin && url.pathname.endsWith('/config.js')) {
    e.respondWith(networkFirst(e.request));
  } else if (isAPI(url)) {
    e.respondWith(networkFirst(e.request));
  } else if (isTile(url)) {
    e.respondWith(tileCacheFirst(e.request));
  } else if (url.origin === self.location.origin) {
    // Ficheros de la app: primero la red (así una actualización nunca mezcla
    // versiones viejas y nuevas) y, sin cobertura, la copia guardada.
    e.respondWith(networkFirstShell(e.request));
  } else {
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request)));
  }
});

async function networkFirst(req) {
  const cache = await caches.open(API_CACHE);
  try {
    const res = await fetch(req);
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req);
    if (hit) return hit;
    throw err;
  }
}

async function networkFirstShell(req) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const res = await fetch(req, { cache: 'no-cache' });
    if (res.ok) cache.put(req, res.clone());
    return res;
  } catch (err) {
    const hit = await cache.match(req, { ignoreSearch: true });
    if (hit) return hit;
    throw err;
  }
}

async function tileCacheFirst(req) {
  const cache = await caches.open(TILE_CACHE);
  const hit = await cache.match(req);
  if (hit) return hit;
  try {
    const res = await fetch(req);
    if (res.ok || res.type === 'opaque') {
      await cache.put(req, res.clone());
      trim(cache);
    }
    return res;
  } catch {
    return new Response('', { status: 504 });
  }
}

async function trim(cache) {
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - MAX_TILES; i++) await cache.delete(keys[i]);
}
