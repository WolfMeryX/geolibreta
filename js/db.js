import { tr } from './i18n.js';
const DB_NAME = 'geolibreta';
const VERSION = 2;
let dbPromise = null;

// Lo que se borra de estos almacenes va a la papelera; lo que se edita en VERSIONED guarda la versión anterior.
export const DATA_STORES = ['projects', 'stops', 'structures', 'samples', 'photos'];
const TRACKED = new Set(DATA_STORES);
const VERSIONED = new Set(['projects', 'stops', 'structures', 'samples']);
const MAX_VERSIONS = 12;          // versiones guardadas por registro
const COALESCE_MS = 2 * 60e3;     // ediciones seguidas (autoguardado) cuentan como una sola versión
export const TRASH_DAYS = 30;
const HISTORY_DAYS = 90;

export function uid() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return 'id-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

function open() {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const r = indexedDB.open(DB_NAME, VERSION);
    r.onupgradeneeded = e => {
      const db = r.result;
      const store = (name, indexes, keyPath = 'id') => {
        const s = db.createObjectStore(name, { keyPath });
        for (const i of indexes) s.createIndex(i, i);
      };
      if (e.oldVersion < 1) {
        store('projects', []);
        store('stops', ['projectId']);
        store('structures', ['projectId', 'stopId']);
        store('samples', ['projectId', 'stopId']);
        store('photos', ['projectId', 'parentId', 'stopId']);
        db.createObjectStore('meta', { keyPath: 'key' });
      }
      if (e.oldVersion < 2) {
        store('trash', ['deletedAt', 'batch', 'recId'], 'tid');
        store('history', ['recId', 'savedAt'], 'hid');
      }
    };
    r.onblocked = () => console.warn('IndexedDB: actualización bloqueada por otra pestaña abierta');
    r.onsuccess = () => {
      const db = r.result;
      db.onversionchange = () => { db.close(); dbPromise = null; };
      resolve(db);
    };
    r.onerror = () => reject(r.error);
  });
  return dbPromise;
}

const wrap = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const done = tx => new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error || new Error(tr('Transacción abortada'))); });

async function os(store, mode = 'readonly') {
  const db = await open();
  return db.transaction(store, mode).objectStore(store);
}

function changed(store, op, id) {
  if (TRACKED.has(store)) window.dispatchEvent(new CustomEvent('geo:dbchange', { detail: { store, op, id } }));
}

const comparable = r => { const { updatedAt, ...rest } = r; return JSON.stringify(rest); };

export async function get(store, id) {
  if (id == null) return undefined;
  return wrap((await os(store)).get(id));
}
export async function all(store) { return wrap((await os(store)).getAll()); }
export async function keys(store) { return wrap((await os(store)).getAllKeys()); }
export async function count(store) { return wrap((await os(store)).count()); }
export async function where(store, index, value) {
  if (value == null) return [];
  return wrap((await os(store)).index(index).getAll(value));
}

// history: false = no guardar versión anterior (p. ej. al restaurar desde la papelera)
export async function put(store, obj, { touch = true, history = true } = {}) {
  const now = Date.now();
  if (!obj.id) obj.id = uid();
  if (!obj.createdAt) obj.createdAt = now;
  if (touch || !obj.updatedAt) obj.updatedAt = now;
  if (!VERSIONED.has(store) || !history) {
    await wrap((await os(store, 'readwrite')).put(obj));
    changed(store, 'put', obj.id);
    return obj;
  }
  const db = await open();
  const tx = db.transaction([store, 'history'], 'readwrite');
  const s = tx.objectStore(store), hs = tx.objectStore('history');
  const prev = await wrap(s.get(obj.id));
  if (prev && comparable(prev) !== comparable(obj)) {
    const versions = (await wrap(hs.index('recId').getAll(obj.id))).sort((a, b) => b.savedAt - a.savedAt);
    if (!versions[0] || now - versions[0].savedAt > COALESCE_MS) {
      const entry = { hid: uid(), store, recId: obj.id, savedAt: now, record: prev };
      hs.put(entry);
      versions.unshift(entry);
    }
    for (const old of versions.slice(MAX_VERSIONS)) hs.delete(old.hid);
  }
  s.put(obj);
  await done(tx);
  changed(store, 'put', obj.id);
  return obj;
}

// Borrado recuperable: el registro pasa a la papelera. `batch` agrupa lo que se borró junto (parada + hijos).
export async function del(store, id, { batch } = {}) {
  if (!TRACKED.has(store)) return wrap((await os(store, 'readwrite')).delete(id));
  const db = await open();
  const tx = db.transaction([store, 'trash'], 'readwrite');
  const s = tx.objectStore(store);
  const rec = await wrap(s.get(id));
  if (rec) {
    tx.objectStore('trash').put({ tid: uid(), batch: batch || uid(), store, recId: id, deletedAt: Date.now(), record: rec });
    s.delete(id);
  }
  await done(tx);
  if (rec) changed(store, 'del', id);
}

export async function getMeta(key, fallback) {
  const r = await wrap((await os('meta')).get(key));
  return r ? r.value : fallback;
}
export async function setMeta(key, value) { return wrap((await os('meta', 'readwrite')).put({ key, value })); }

// ---- Papelera ----
export async function trashEntries() { return (await all('trash')).sort((a, b) => b.deletedAt - a.deletedAt); }
export async function trashRecIds() { return new Set((await all('trash')).map(t => t.recId)); }

export async function restoreTrash(tids) {
  const db = await open();
  const tx = db.transaction(['trash', ...DATA_STORES], 'readwrite');
  const ts = tx.objectStore('trash');
  let restored = 0, skipped = 0;
  for (const tid of tids) {
    const t = await wrap(ts.get(tid));
    if (!t) continue;
    const s = tx.objectStore(t.store);
    if (await wrap(s.get(t.recId))) skipped++;
    else { s.put(t.record); restored++; }
    ts.delete(tid);
  }
  await done(tx);
  window.dispatchEvent(new CustomEvent('geo:dbchange', { detail: { store: 'trash', op: 'restore' } }));
  return { restored, skipped };
}

export async function purgeTrash(tids) {
  const db = await open();
  const tx = db.transaction('trash', 'readwrite');
  for (const tid of tids) tx.objectStore('trash').delete(tid);
  await done(tx);
}

// Limpieza al iniciar: papelera > 30 días, versiones > 90 días. Devuelve los registros eliminados definitivamente.
export async function purgeOld() {
  const now = Date.now();
  const db = await open();
  const tx = db.transaction(['trash', 'history'], 'readwrite');
  const purged = [];
  const oldTrash = await wrap(tx.objectStore('trash').index('deletedAt').getAll(IDBKeyRange.upperBound(now - TRASH_DAYS * 864e5)));
  for (const t of oldTrash) { purged.push({ store: t.store, recId: t.recId }); tx.objectStore('trash').delete(t.tid); }
  const oldHist = await wrap(tx.objectStore('history').index('savedAt').getAllKeys(IDBKeyRange.upperBound(now - HISTORY_DAYS * 864e5)));
  for (const k of oldHist) tx.objectStore('history').delete(k);
  await done(tx);
  return purged;
}

// ---- Historial de versiones ----
export async function versionsOf(recId) { return (await where('history', 'recId', recId)).sort((a, b) => b.savedAt - a.savedAt); }
export async function recentVersions(limit = 60) {
  const db = await open();
  const idx = db.transaction('history').objectStore('history').index('savedAt');
  return new Promise((res, rej) => {
    const out = [];
    const r = idx.openCursor(null, 'prev');
    r.onsuccess = () => { const c = r.result; if (!c || out.length >= limit) return res(out); out.push(c.value); c.continue(); };
    r.onerror = () => rej(r.error);
  });
}
