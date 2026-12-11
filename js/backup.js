// Respaldos automáticos. Tres capas, de la más cercana a la más segura:
//  1. Papelera e historial de versiones (db.js): deshacen borrados y ediciones.
//  2. Puntos de restauración: copia de todos los datos (sin las imágenes) en una base aparte del navegador,
//     tomada unos segundos después de cada cambio y al cerrar la app.
//  3. En el APK: carpeta Documentos/GeoFieldbook/backup con datos.json, historial diario y todas las fotos.
//     Queda fuera de la app, así que sobrevive si se desinstala o se borran sus datos.
import * as db from './db.js';
import { DATA_STORES } from './db.js';
import { S } from './state.js';
import { isNative, writeBlob, writeText, readText, readBlob, exists, list, remove, rename, ROOT, OLD_ROOT } from './native.js';
import { isoLocal } from './ui.js';
import { tr } from './i18n.js';

const SNAP_DB = 'geolibreta-respaldos';
const KEEP_RECENT = 24;          // puntos de restauración recientes que se conservan siempre
const KEEP_DAYS = 60;            // además, uno por día durante 60 días
const KEEP_PINNED_DAYS = 120;    // los anteriores a un borrado grande se guardan más tiempo
const DEBOUNCE_MS = 15e3, MAX_WAIT_MS = 2 * 60e3;
export const FOLDER_DEFAULT = `${ROOT}/backup`;

export const backup = { lastSnapshot: 0, lastFolder: 0, folder: null, error: null, running: false, integrity: null };
const notify = () => window.dispatchEvent(new Event('geo:backup'));

// ---- Base de puntos de restauración (separada de la base principal) ----
let sdbP = null;
function sdb() {
  if (!sdbP) sdbP = new Promise((resolve, reject) => {
    const r = indexedDB.open(SNAP_DB, 1);
    r.onupgradeneeded = () => {
      const d = r.result;
      d.createObjectStore('snapshots', { keyPath: 'id' });
      d.createObjectStore('snapshotData', { keyPath: 'id' });
    };
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
  return sdbP;
}
const req = r => new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const txDone = tx => new Promise((res, rej) => { tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); });

export async function listSnapshots() {
  const d = await sdb();
  return (await req(d.transaction('snapshots').objectStore('snapshots').getAll())).sort((a, b) => b.at - a.at);
}
export async function snapshotData(id) {
  const d = await sdb();
  return (await req(d.transaction('snapshotData').objectStore('snapshotData').get(id)))?.data || null;
}
async function deleteSnapshots(ids) {
  if (!ids.length) return;
  const d = await sdb();
  const tx = d.transaction(['snapshots', 'snapshotData'], 'readwrite');
  for (const id of ids) { tx.objectStore('snapshots').delete(id); tx.objectStore('snapshotData').delete(id); }
  await txDone(tx);
}
async function pinSnapshot(meta) {
  const d = await sdb();
  const tx = d.transaction('snapshots', 'readwrite');
  tx.objectStore('snapshots').put({ ...meta, pinned: true });
  await txDone(tx);
}

async function rotate() {
  const snaps = await listSnapshots();
  const now = Date.now(), days = new Set(), drop = [];
  snaps.forEach((s, i) => {
    const age = now - s.at, day = isoLocal(s.at).slice(0, 10);
    if (i < KEEP_RECENT) { days.add(day); return; }
    if (s.pinned && age < KEEP_PINNED_DAYS * 864e5) return;
    if (age < KEEP_DAYS * 864e5 && !days.has(day)) { days.add(day); return; }
    drop.push(s.id);
  });
  await deleteSnapshots(drop);
}

// ---- Datos ----
export async function collectData() {
  const [projects, stops, structures, samples, photos] = await Promise.all(DATA_STORES.map(st => db.all(st)));
  return {
    app: 'GeoLibreta', format: 2, exportedAt: Date.now(),
    projects, stops, structures, samples,
    photos: photos.map(({ blob, thumb, ...meta }) => meta),
    settings: S.settings,
  };
}
export const countsOf = d => ({ projects: d.projects.length, stops: d.stops.length, structures: d.structures.length, samples: d.samples.length, photos: d.photos.length });
const total = c => c.stops + c.structures + c.samples + c.photos;
function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return (h >>> 0).toString(36);
}
const bigDrop = (prev, cur) => total(prev) - total(cur) >= Math.max(5, total(prev) * 0.1);

export async function takeSnapshot(reason = 'auto') {
  const data = await collectData();
  const { exportedAt, ...body } = data;
  const hash = fnv(JSON.stringify(body));
  const counts = countsOf(data);
  const [last] = await listSnapshots();
  const fileJson = JSON.stringify(data);
  if (last && last.hash === hash) return { skipped: true, fileJson, counts, drop: false };
  const drop = !!last && bigDrop(last.counts, counts);
  if (drop) await pinSnapshot(last);           // conserva el estado anterior a un borrado grande
  const at = Date.now(), id = 's' + at;
  const d = await sdb();
  const tx = d.transaction(['snapshots', 'snapshotData'], 'readwrite');
  tx.objectStore('snapshots').put({ id, at, reason, counts, hash, size: fileJson.length });
  tx.objectStore('snapshotData').put({ id, data });
  await txDone(tx);
  await rotate();
  backup.lastSnapshot = at;
  return { skipped: false, fileJson, counts, drop };
}

// ---- Carpeta en el teléfono (solo APK) ----
const LEEME = tr('GeoFieldbook — respaldo automático\n=================================\n\nEsta carpeta la escribe la app sola, unos segundos después de cada cambio.\n\ndatos.json            todos los proyectos, paradas, estructuras y muestras (estado más reciente)\nhistorial/            una copia de datos.json por día (últimos {0} días)\n                      y copias "antes_de_borrar" cuando desaparecen muchos registros de una vez\nfotos/                todas las fotos, una por archivo (el nombre es el identificador de la foto)\n\nPara recuperar los datos (por ejemplo, en un teléfono nuevo o después de reinstalar):\n  GeoFieldbook › Más › Respaldos › Importar respaldo › elige datos.json\n  y después, cuando lo pida, selecciona todas las fotos de la carpeta fotos/.\n\nTambién puedes copiar esta carpeta completa al computador por cable USB.\nLos datos quedan en el teléfono: copia esta carpeta (o un respaldo .zip) fuera del teléfono con frecuencia.\n', KEEP_DAYS);

async function writeFolder(dir, fileJson, counts, drop) {
  const day = isoLocal(Date.now()).slice(0, 10);
  if (drop && await exists(`${dir}/datos.json`)) {
    await rename(`${dir}/datos.json`, `${dir}/historial/antes_de_borrar_${isoLocal(Date.now()).replace(/[: ]/g, '-')}.json`);
  }
  await writeText(`${dir}/historial/datos_${day}.json`, fileJson);
  await writeText(`${dir}/datos.json`, fileJson);
  const hist = (await list(`${dir}/historial`)).filter(n => n.startsWith('datos_')).sort();
  for (const n of hist.slice(0, Math.max(0, hist.length - KEEP_DAYS))) await remove(`${dir}/historial/${n}`);
  const have = new Set(await list(`${dir}/fotos`));
  for (const id of await db.keys('photos')) {
    if (have.has(`${id}.jpg`)) continue;
    const ph = await db.get('photos', id);
    if (ph?.blob) await writeBlob(`${dir}/fotos/${id}.jpg`, ph.blob);
  }
  if (!await exists(`${dir}/LEEME.txt`)) await writeText(`${dir}/LEEME.txt`, LEEME);
  await db.setMeta('folderBackup', { at: Date.now(), dir, counts });
}

export async function syncFolder(fileJson, counts, drop) {
  if (!isNative) return;
  let dir = await db.getMeta('backupDir', FOLDER_DEFAULT);
  try {
    await writeFolder(dir, fileJson, counts, drop);
  } catch (e) {
    // Si la carpeta la creó una instalación anterior de la app, Android no deja sobrescribirla: se usa otra.
    if (dir !== FOLDER_DEFAULT) throw e;
    console.warn('Carpeta de respaldo no escribible, se usa otra', e);
    dir = `${ROOT}/backup_${isoLocal(Date.now()).slice(0, 10)}`;
    await db.setMeta('backupDir', dir);
    await writeFolder(dir, fileJson, counts, drop);
  }
  backup.folder = dir;
  backup.lastFolder = Date.now();
}

// Lee el respaldo de la carpeta (mismo teléfono, misma instalación).
export async function readFolderBackup() {
  const dir = await db.getMeta('backupDir', FOLDER_DEFAULT);
  if (!await exists(`${dir}/datos.json`)) return null;
  const data = JSON.parse(await readText(`${dir}/datos.json`));
  return { data, dir, photoBlob: async id => (await exists(`${dir}/fotos/${id}.jpg`)) ? readBlob(`${dir}/fotos/${id}.jpg`, 'image/jpeg') : null };
}

// ---- Programación ----
let timer = null, maxTimer = null, pending = false;
function schedule() {
  pending = true;
  clearTimeout(timer);
  timer = setTimeout(() => run('auto'), DEBOUNCE_MS);
  if (!maxTimer) maxTimer = setTimeout(() => run('auto'), MAX_WAIT_MS);
}
async function run(reason, { force = false } = {}) {
  clearTimeout(timer); clearTimeout(maxTimer); timer = maxTimer = null;
  if (backup.running) { schedule(); return; }
  backup.running = true; pending = false;
  try {
    const r = await takeSnapshot(reason);
    if (isNative && (force || !r.skipped || !backup.lastFolder)) await syncFolder(r.fileJson, r.counts, r.drop);
    backup.error = null;
  } catch (e) {
    console.error('Respaldo automático', e);
    backup.error = e.message || String(e);
  } finally {
    backup.running = false;
    notify();
  }
}
export const backupNow = () => run('manual', { force: true });
export function flush() { if (pending) run('auto'); }

// Compara la base con el último punto de restauración: si faltan registros que no pasaron por la papelera,
// algo los borró por fuera de la app (o por un error) y se avisa.
export async function checkIntegrity() {
  const [last] = await listSnapshots();
  if (!last) return null;
  const data = await snapshotData(last.id);
  if (!data) return null;
  const inTrash = await db.trashRecIds();
  let missing = 0;
  for (const store of DATA_STORES) {
    const cur = new Set(await db.keys(store));
    for (const r of data[store] || []) if (!cur.has(r.id) && !inTrash.has(r.id)) missing++;
  }
  backup.integrity = missing ? { missing, snapId: last.id, at: last.at } : null;
  return backup.integrity;
}

// 1.5.1: la carpeta pasó de Documentos/GeoLibreta (respaldo, exportaciones) a Documentos/GeoFieldbook (backup, exports).
// Se intenta mover entera. Si Android no lo permite (p. ej. la creó una instalación anterior), se deja donde está
// y el primer respaldo de la sesión escribe todo de nuevo (datos y fotos) en la carpeta nueva.
async function moveOldFolder() {
  if (!isNative || await db.getMeta('folderMoved', false)) return;
  let moved = false;
  if (await exists(OLD_ROOT) && !await exists(ROOT)) {
    try { await rename(OLD_ROOT, ROOT); moved = true; } catch (e) { console.warn('No se pudo mover la carpeta antigua', e); }
  }
  if (moved) {
    for (const n of await list(ROOT)) {
      const to = n === 'exportaciones' ? 'exports' : n.replace(/^respaldo/, 'backup');
      if (to !== n) { try { await rename(`${ROOT}/${n}`, `${ROOT}/${to}`); } catch (e) { console.warn('No se pudo renombrar ' + n, e); } }
    }
  }
  const old = await db.getMeta('backupDir', null);
  const dir = old && moved ? old.replace(`${OLD_ROOT}/respaldo`, `${ROOT}/backup`) : FOLDER_DEFAULT;
  await db.setMeta('backupDir', dir.startsWith(ROOT + '/') && await exists(dir) ? dir : FOLDER_DEFAULT);
  if (moved) await remove(`${FOLDER_DEFAULT}/LEEME.txt`);   // se reescribe con el nombre nuevo
  await db.setMeta('folderBackup', null);                    // fuerza escribir la carpeta en el primer respaldo
  await db.setMeta('folderMoved', moved ? 'moved' : 'new');
}

export async function initBackups() {
  try {
    await moveOldFolder();
    const purged = await db.purgeOld();
    if (isNative && purged.some(p => p.store === 'photos')) {
      const dir = await db.getMeta('backupDir', FOLDER_DEFAULT);
      for (const p of purged) if (p.store === 'photos') await remove(`${dir}/fotos/${p.recId}.jpg`);
    }
    await checkIntegrity();
    const [last] = await listSnapshots();
    backup.lastSnapshot = last?.at || 0;
    const fb = await db.getMeta('folderBackup', null);
    if (fb) { backup.lastFolder = fb.at; backup.folder = fb.dir; }
  } catch (e) { console.error('Revisión de respaldos', e); }
  window.addEventListener('geo:dbchange', schedule);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
  window.addEventListener('pagehide', flush);
  // Primer punto de restauración de la sesión (no se repite si nada cambió).
  if (!backup.integrity) setTimeout(() => run('inicio'), 4000);
  notify();
}

// ---- Restaurar ----
// mode 'missing': solo agrega lo que falta. mode 'revert': además devuelve los registros editados a como estaban
// (la versión actual queda en el historial, así que también se puede deshacer).
export async function diffSnapshot(data) {
  const out = { missing: {}, changed: {}, newer: {} };
  for (const store of DATA_STORES) {
    const cur = new Map((await db.all(store)).map(r => [r.id, r]));
    const snapIds = new Set();
    let m = 0, c = 0;
    for (const r of data[store] || []) {
      snapIds.add(r.id);
      const x = cur.get(r.id);
      if (!x) m++;
      else if (store !== 'photos' && (x.updatedAt || 0) !== (r.updatedAt || 0)) c++;
    }
    out.missing[store] = m; out.changed[store] = c;
    out.newer[store] = [...cur.keys()].filter(id => !snapIds.has(id)).length;
  }
  return out;
}

export async function restoreSnapshot(data, mode, photoBlob) {
  const stats = { agregados: 0, revertidos: 0, fotosSinImagen: 0 };
  const trash = new Map((await db.trashEntries()).map(t => [t.recId, t]));
  for (const store of DATA_STORES) {
    for (const r of data[store] || []) {
      const cur = await db.get(store, r.id);
      if (!cur) {
        if (store === 'photos') {
          const t = trash.get(r.id);
          if (t) { await db.restoreTrash([t.tid]); stats.agregados++; continue; }
          const blob = photoBlob && await photoBlob(r.id);
          if (!blob) { stats.fotosSinImagen++; continue; }
          await db.put('photos', { ...r, blob }, { touch: false });
        } else await db.put(store, structuredClone(r), { touch: false });
        stats.agregados++;
      } else if (mode === 'revert' && store !== 'photos' && (cur.updatedAt || 0) !== (r.updatedAt || 0)) {
        await db.put(store, structuredClone(r), { touch: false });
        stats.revertidos++;
      }
    }
  }
  return stats;
}
