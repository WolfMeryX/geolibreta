// Mapas sin conexión. Las teselas se guardan en IndexedDB ('geolibreta-mapas'), en tres modos:
//  - caché automática: lo que se ve con señal (hasta MAX_PASSIVE teselas; se borran las más antiguas);
//  - zonas descargadas: se eligen en el mapa antes de salir y no se borran solas;
//  - mapas propios: zip de teselas XYZ generado en QGIS (ortofotos, mapas geológicos…).
// Sin señal, si falta una tesela se dibuja ampliada la del zoom inferior más cercana que esté guardada.
import { readZip } from './zip.js';
import { tr } from './i18n.js';

export const BASES = {
  sat: {
    name: tr('Satélite'), url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    maxNativeZoom: 18, download: true, kbPerTile: 22, attribution: tr('Imágenes © Esri, Maxar, Earthstar Geographics'),
  },
  topo: {
    name: tr('Topográfico'), url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', subdomains: 'abc',
    maxNativeZoom: 17, download: true, kbPerTile: 28, attribution: tr('© OpenStreetMap, SRTM · estilo © OpenTopoMap (CC-BY-SA)'),
  },
  osm: {
    name: tr('Calles (OSM)'), url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    maxNativeZoom: 19, download: false, kbPerTile: 15, attribution: tr('© colaboradores de OpenStreetMap'),
  },
};
export const MAX_AREA_TILES = 6000;
const MAX_PASSIVE = 8000;
const DL_CONCURRENCY = 4;

// ---- Base de teselas ----
let dbP = null;
function tdb() {
  if (!dbP) dbP = new Promise((resolve, reject) => {
    const r = indexedDB.open('geolibreta-mapas', 2);
    r.onupgradeneeded = () => {
      const d = r.result, has = n => d.objectStoreNames.contains(n);
      if (!has('tiles')) {
        const t = d.createObjectStore('tiles', { keyPath: 'k' });
        t.createIndex('passive', ['p', 't']);
        t.createIndex('areas', 'areas', { multiEntry: true });
        t.createIndex('layer', 'layer');
      }
      for (const n of ['areas', 'layers']) if (!has(n)) d.createObjectStore(n, { keyPath: 'id' });
      if (!has('meta')) d.createObjectStore('meta', { keyPath: 'key' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return dbP;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });
async function store(name, mode = 'readonly') { return (await tdb()).transaction(name, mode).objectStore(name); }

const key = (layer, z, x, y) => `${layer}/${z}/${x}/${y}`;
async function getTile(k) { return req((await store('tiles')).get(k)); }

let puts = 0;
async function putPassive(layer, k, blob) {
  await req((await store('tiles', 'readwrite')).put({ k, layer, blob, t: Date.now(), p: 1, areas: [] }));
  if (++puts % 150 === 0) trimPassive().catch(() => {});
}
async function trimPassive() {
  const idx = (await store('tiles', 'readwrite')).index('passive');
  const range = IDBKeyRange.bound([1, 0], [1, Infinity]);
  const n = await req(idx.count(range));
  let extra = n - MAX_PASSIVE;
  if (extra <= 0) return;
  await new Promise((res, rej) => {
    const c = idx.openCursor(range);
    c.onsuccess = () => { const cur = c.result; if (!cur || extra-- <= 0) return res(); cur.delete(); cur.continue(); };
    c.onerror = () => rej(c.error);
  });
}

export function tileUrl(def, z, x, y) {
  const subs = def.subdomains || '';
  return def.url.replace('{s}', subs ? subs[(x + y) % subs.length] : '').replace('{z}', z).replace('{x}', x).replace('{y}', y);
}

// ---- Tesela ampliada desde un zoom menor ----
const bitmaps = new Map();
async function parentBitmap(k, blob) {
  if (bitmaps.has(k)) return bitmaps.get(k);
  const p = createImageBitmap(blob).catch(() => null);
  bitmaps.set(k, p);
  if (bitmaps.size > 40) { const [old] = bitmaps.keys(); bitmaps.get(old).then(b => b?.close?.()); bitmaps.delete(old); }
  return p;
}
async function fromParent(layer, z, x, y, minZ = 0) {
  for (let dz = 1; dz <= 6 && z - dz >= minZ; dz++) {
    const pk = key(layer, z - dz, x >> dz, y >> dz);
    const rec = await getTile(pk);
    if (!rec) continue;
    const bmp = await parentBitmap(pk, rec.blob);
    if (!bmp) return null;
    const f = 2 ** dz, sw = bmp.width / f, sh = bmp.height / f;
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    c.getContext('2d').drawImage(bmp, (x - ((x >> dz) << dz)) * sw, (y - ((y >> dz) << dz)) * sh, sw, sh, 0, 0, 256, 256);
    const b = await new Promise(r => c.toBlob(r, 'image/png'));
    return b && URL.createObjectURL(b);
  }
  return null;
}

// fetch con tiempo límite: con señal débil un pedido puede quedar colgado minutos.
async function fetchTile(url, ms, signal) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  const onAbort = () => ctl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', signal: ctl.signal });
    return { res, blob: res.ok ? await res.blob() : null };
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); }
}

async function tileSrc(layer, def, z, x, y, custom) {
  const k = key(layer, z, x, y);
  const rec = await getTile(k).catch(() => null);
  if (rec) {
    if (rec.p && Date.now() - rec.t > 3 * 864e5) { rec.t = Date.now(); store('tiles', 'readwrite').then(s => s.put(rec)).catch(() => {}); }
    return URL.createObjectURL(rec.blob);
  }
  if (!custom) {
    const url = tileUrl(def, z, x, y);
    try {
      const { blob } = await fetchTile(url, 10000);
      if (blob) {
        putPassive(layer, k, blob).catch(() => {});
        return URL.createObjectURL(blob);
      }
    } catch { /* sin señal, señal muy débil o sin CORS */ }
    const up = await fromParent(layer, z, x, y);
    if (up) return up;
    return navigator.onLine === false ? null : url;
  }
  return fromParent(layer, z, x, y, def.minZoom || 0);
}

const OfflineLayer = L.TileLayer.extend({
  initialize(url, options) {
    L.TileLayer.prototype.initialize.call(this, url, options);
    // Leaflet solo quita las teselas del zoom anterior si las nuevas terminan de aparecer en momentos distintos;
    // desde la base local llegan casi juntas, así que se limpia al terminar de cargar.
    const prune = (n = 0) => {
      if (!this._map) return;
      const fading = Object.values(this._tiles).some(t => t.current && !t.active);
      if (fading && n < 12) setTimeout(() => prune(n + 1), 250);
      else this._pruneTiles();
    };
    this.on('load', () => setTimeout(prune, 250));
  },
  createTile(coords, done) {
    const tile = document.createElement('img');
    tile.alt = '';
    tile.setAttribute('role', 'presentation');
    const o = this.options;
    tileSrc(o.cacheId, o.def, coords.z, coords.x, coords.y, o.custom).then(src => {
      if (!src) { done(new Error(tr('Tesela no disponible sin conexión')), tile); return; }
      const free = () => { if (src.startsWith('blob:')) URL.revokeObjectURL(src); };
      tile.onload = () => { free(); done(null, tile); };
      tile.onerror = e => { free(); done(e, tile); };
      tile.src = src;
    }, e => done(e, tile));
    return tile;
  },
});

export function baseLayer(id) {
  const def = BASES[id];
  return new OfflineLayer('', { cacheId: id, def, maxZoom: 19, maxNativeZoom: def.maxNativeZoom, attribution: def.attribution });
}
export function customLayer(meta) {
  const def = { minZoom: meta.minZoom };
  const b = meta.bounds;
  return new OfflineLayer('', {
    cacheId: meta.id, def, custom: true, maxZoom: 19, minNativeZoom: meta.minZoom, maxNativeZoom: meta.maxZoom,
    bounds: L.latLngBounds([b[0], b[1]]).pad(0.02), opacity: meta.opacity ?? 1, zIndex: 5,
  });
}

// ---- Rangos de teselas ----
const RAD = Math.PI / 180;
const lon2x = (lon, n) => Math.min(n - 1, Math.max(0, Math.floor((lon + 180) / 360 * n)));
const lat2y = (lat, n) => { const l = Math.max(-85.0511, Math.min(85.0511, lat)) * RAD; return Math.min(n - 1, Math.max(0, Math.floor((1 - Math.log(Math.tan(l) + 1 / Math.cos(l)) / Math.PI) / 2 * n))); };
const x2lon = (x, n) => x / n * 360 - 180;
const y2lat = (y, n) => Math.atan(Math.sinh(Math.PI * (1 - 2 * y / n))) / RAD;

// bounds: [[sur, oeste], [norte, este]]
export function tileRanges(bounds, zmin, zmax) {
  const [[s, w], [nn, e]] = bounds;
  const out = [];
  for (let z = zmin; z <= zmax; z++) {
    const n = 2 ** z;
    const r = { z, x0: lon2x(w, n), x1: lon2x(e, n), y0: lat2y(nn, n), y1: lat2y(s, n) };
    r.count = (r.x1 - r.x0 + 1) * (r.y1 - r.y0 + 1);
    out.push(r);
  }
  return out;
}
export function countTiles(bounds, zmin, zmax) { return tileRanges(bounds, zmin, zmax).reduce((a, r) => a + r.count, 0); }

// ---- Zonas descargadas ----
export async function listAreas() { return (await req((await store('areas')).getAll())).sort((a, b) => b.at - a.at); }

export async function downloadArea({ name, layers, bounds, zmin, zmax }, onProgress, signal) {
  const id = 'a' + Date.now();
  const jobs = [];
  for (const layer of layers) {
    const top = Math.min(zmax, BASES[layer].maxNativeZoom);
    for (const r of tileRanges(bounds, zmin, top)) for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) jobs.push([layer, r.z, x, y]);
  }
  const area = { id, name, layers, bounds, zmin, zmax, tiles: 0, bytes: 0, failed: 0, at: Date.now(), partial: false };
  await req((await store('areas', 'readwrite')).put(area));
  // Sin señal: tras OFFLINE_AFTER teselas seguidas sin respuesta del servidor se detiene. No se usa
  // navigator.onLine porque en algunos teléfonos (p. ej. con VPN) sigue en true en modo avión.
  const OFFLINE_AFTER = 8;
  let next = 0, done = 0, netFails = 0, offline = false;
  const worker = async () => {
    while (next < jobs.length && !signal?.aborted && !offline) {
      const [layer, z, x, y] = jobs[next++];
      const k = key(layer, z, x, y);
      try {
        const rec = await getTile(k);
        if (rec) {
          rec.areas = [...new Set([...(rec.areas || []), id])];
          delete rec.p;
          await req((await store('tiles', 'readwrite')).put(rec));
          area.tiles++; area.bytes += rec.blob.size;
        } else {
          let blob = null, reached = false;
          for (let attempt = 0; attempt < 3 && !blob && !offline; attempt++) {
            try {
              const r = await fetchTile(tileUrl(BASES[layer], z, x, y), 20000, signal);
              reached = true;
              blob = r.blob;
              if (r.res.status === 404) break;
            } catch (e) { if (signal?.aborted) break; await new Promise(r => setTimeout(r, 800 * (attempt + 1))); }
          }
          if (reached) netFails = 0;
          else if (!signal?.aborted && ++netFails >= OFFLINE_AFTER) offline = true;
          if (blob) {
            await req((await store('tiles', 'readwrite')).put({ k, layer, blob, t: Date.now(), areas: [id] }));
            area.tiles++; area.bytes += blob.size;
          } else area.failed++;
        }
      } catch (e) { area.failed++; }
      done++;
      onProgress && onProgress(done, jobs.length, area);
    }
  };
  await Promise.all(Array.from({ length: DL_CONCURRENCY }, worker));
  area.partial = !!signal?.aborted || offline;
  area.offline = offline;
  area.total = jobs.length;
  // Sin ninguna tesela no sirve como zona: se descarta en vez de dejar una zona vacía en la lista.
  if (!area.tiles) await req((await store('areas', 'readwrite')).delete(id));
  else await req((await store('areas', 'readwrite')).put(area));
  return area;
}

export async function deleteArea(id) {
  const d = await tdb();
  const tx = d.transaction(['tiles', 'areas'], 'readwrite');
  const tiles = await req(tx.objectStore('tiles').index('areas').getAll(IDBKeyRange.only(id)));
  for (const t of tiles) {
    t.areas = (t.areas || []).filter(a => a !== id);
    if (t.areas.length) tx.objectStore('tiles').put(t);
    else tx.objectStore('tiles').delete(t.k);
  }
  tx.objectStore('areas').delete(id);
  await txDone(tx);
}

// ---- Caché automática ----
export async function passiveStats() {
  const idx = (await store('tiles')).index('passive');
  return { count: await req(idx.count(IDBKeyRange.bound([1, 0], [1, Infinity]))), max: MAX_PASSIVE };
}
export async function clearPassive() {
  const idx = (await store('tiles', 'readwrite')).index('passive');
  await new Promise((res, rej) => {
    const c = idx.openCursor(IDBKeyRange.bound([1, 0], [1, Infinity]));
    c.onsuccess = () => { const cur = c.result; if (!cur) return res(); cur.delete(); cur.continue(); };
    c.onerror = () => rej(c.error);
  });
}

// ---- Mapas propios (QGIS: Generar teselas XYZ › Directorio, comprimido en .zip) ----
export async function listCustomLayers() { return (await req((await store('layers')).getAll())).sort((a, b) => a.at - b.at); }
export async function saveCustomLayer(meta) { await req((await store('layers', 'readwrite')).put(meta)); }

export async function importTilesZip(file, { name, tms } = {}, onProgress) {
  if (/\.mbtiles$/i.test(file.name)) throw new Error(tr('Los archivos .mbtiles no se pueden leer: en QGIS usa "Generar teselas XYZ (Directorio)" y comprime la carpeta en .zip'));
  const zip = await readZip(file);
  const re = /(?:^|\/)(\d{1,2})\/(\d+)\/(\d+)\.(png|jpe?g|webp)$/i;
  const found = [];
  for (const n of zip.names) { const m = n.match(re); if (m) found.push({ n, z: +m[1], x: +m[2], y: +m[3], ext: m[4].toLowerCase() }); }
  if (!found.length) throw new Error(tr('El .zip no tiene teselas con la estructura {z}/{x}/{y}.png'));
  if (tms == null) tms = zip.names.some(n => /tilemapresource\.xml$/i.test(n));   // gdal2tiles usa TMS
  const id = 'c' + Date.now();
  let zmin = 99, zmax = 0;
  for (const t of found) { if (tms) t.y = 2 ** t.z - 1 - t.y; zmin = Math.min(zmin, t.z); zmax = Math.max(zmax, t.z); }
  const top = found.filter(t => t.z === zmax), n = 2 ** zmax;
  const xs = top.map(t => t.x), ys = top.map(t => t.y);
  const bounds = [[y2lat(Math.max(...ys) + 1, n), x2lon(Math.min(...xs), n)], [y2lat(Math.min(...ys), n), x2lon(Math.max(...xs) + 1, n)]];
  let bytes = 0;
  const BATCH = 80;
  for (let i = 0; i < found.length; i += BATCH) {
    const part = found.slice(i, i + BATCH);
    const blobs = await Promise.all(part.map(t => zip.blob(t.n, t.ext === 'png' ? 'image/png' : t.ext === 'webp' ? 'image/webp' : 'image/jpeg')));
    const d = await tdb();
    const tx = d.transaction('tiles', 'readwrite');
    part.forEach((t, j) => { bytes += blobs[j].size; tx.objectStore('tiles').put({ k: key(id, t.z, t.x, t.y), layer: id, blob: blobs[j], t: Date.now(), areas: [id] }); });
    await txDone(tx);
    onProgress && onProgress(Math.min(found.length, i + BATCH), found.length);
  }
  const meta = { id, name: name || file.name.replace(/\.zip$/i, ''), minZoom: zmin, maxZoom: zmax, bounds, tms, count: found.length, bytes, opacity: 1, at: Date.now() };
  await saveCustomLayer(meta);
  return meta;
}

export async function deleteCustomLayer(id) {
  const d = await tdb();
  const tx = d.transaction(['tiles', 'layers'], 'readwrite');
  const keys = await req(tx.objectStore('tiles').index('layer').getAllKeys(IDBKeyRange.only(id)));
  for (const k of keys) tx.objectStore('tiles').delete(k);
  tx.objectStore('layers').delete(id);
  await txDone(tx);
}

// ---- Migración: teselas que guardaba el service worker anterior (caché 'tiles-v1') ----
export async function migrateOldTileCache() {
  if (!('caches' in window)) return 0;
  const m = await req((await store('meta')).get('migrated-v1'));
  if (m) return 0;
  let n = 0;
  if (await caches.has('tiles-v1')) {
    const c = await caches.open('tiles-v1');
    for (const r of await c.keys()) {
      const u = new URL(r.url);
      let layer, z, x, y, mm;
      if (u.hostname.endsWith('arcgisonline.com') && (mm = u.pathname.match(/\/tile\/(\d+)\/(\d+)\/(\d+)/))) { layer = 'sat'; [z, y, x] = mm.slice(1).map(Number); }
      else if (u.hostname.endsWith('opentopomap.org') && (mm = u.pathname.match(/^\/(\d+)\/(\d+)\/(\d+)\.png/))) { layer = 'topo'; [z, x, y] = mm.slice(1).map(Number); }
      else if (u.hostname.endsWith('openstreetmap.org') && (mm = u.pathname.match(/^\/(\d+)\/(\d+)\/(\d+)\.png/))) { layer = 'osm'; [z, x, y] = mm.slice(1).map(Number); }
      if (!layer) continue;
      const res = await c.match(r);
      if (!res) continue;
      await req((await store('tiles', 'readwrite')).put({ k: key(layer, z, x, y), layer, blob: await res.blob(), t: Date.now(), p: 1, areas: [] }));
      n++;
    }
    await caches.delete('tiles-v1');
  }
  await req((await store('meta', 'readwrite')).put({ key: 'migrated-v1', value: Date.now() }));
  return n;
}
