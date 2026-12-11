// Puente con Android cuando la app corre dentro del APK (Capacitor). En el navegador, isNative = false
// y las funciones de archivos no se usan.
import { Capacitor, registerPlugin, SystemBars } from '../vendor/capacitor/core.js';
import { tr } from './i18n.js';

export const isNative = Capacitor.isNativePlatform();
const Filesystem = isNative ? registerPlugin('Filesystem') : null;
const Share = isNative ? registerPlugin('Share') : null;
const Haptics = isNative ? registerPlugin('Haptics') : null;

const DOCS = 'DOCUMENTS', CACHE = 'CACHE';
// Desde 1.5.1 la carpeta es Documentos/GeoFieldbook; hasta 1.5.0 era Documentos/GeoLibreta (respaldo, exportaciones).
// backup.js mueve la antigua al abrir la app.
export const ROOT = 'GeoFieldbook';
export const OLD_ROOT = 'GeoLibreta';
export const EXPORT_DIR = `${ROOT}/exports`;

function b64(blob) {
  return new Promise((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(String(r.result).slice(String(r.result).indexOf(',') + 1));
    r.onerror = () => rej(r.error);
    r.readAsDataURL(blob);
  });
}

// Escribe un Blob por partes para no agotar la memoria con archivos grandes (respaldos con fotos).
export async function writeBlob(path, blob, directory = DOCS) {
  const CHUNK = 3 * 1024 * 1024;
  await Filesystem.writeFile({ path, directory, data: await b64(blob.slice(0, CHUNK)), recursive: true });
  for (let off = CHUNK; off < blob.size; off += CHUNK) {
    await Filesystem.appendFile({ path, directory, data: await b64(blob.slice(off, off + CHUNK)) });
  }
}
export async function writeText(path, text, directory = DOCS) {
  await Filesystem.writeFile({ path, directory, data: text, encoding: 'utf8', recursive: true });
}
export async function readText(path, directory = DOCS) {
  return (await Filesystem.readFile({ path, directory, encoding: 'utf8' })).data;
}
export async function readBlob(path, type = '', directory = DOCS) {
  const { data } = await Filesystem.readFile({ path, directory });
  if (data instanceof Blob) return data;
  return (await fetch(`data:${type || 'application/octet-stream'};base64,${data}`)).blob();
}
export async function exists(path, directory = DOCS) {
  try { await Filesystem.stat({ path, directory }); return true; } catch { return false; }
}
export async function list(path, directory = DOCS) {
  try { return (await Filesystem.readdir({ path, directory })).files.map(f => f.name); } catch { return []; }
}
export async function remove(path, directory = DOCS) {
  try { await Filesystem.deleteFile({ path, directory }); } catch { /* ya no está */ }
}
export async function rename(from, to, directory = DOCS) {
  await Filesystem.rename({ from, to, directory, toDirectory: directory });
}

// Guarda en Documentos/GeoFieldbook/exports y abre el menú Compartir de Android.
export async function saveAndShare(blob, name) {
  const path = `${EXPORT_DIR}/${name}`;
  await writeBlob(path, blob);
  try {
    const { uri } = await Filesystem.getUri({ path, directory: DOCS });
    await Share.share({ title: name, files: [uri] });
    return 'shared';
  } catch (e) {
    if (/cancel/i.test(e?.message || '')) return 'saved';
    console.warn('Compartir', e);
    return 'saved';
  }
}
export async function saveFile(blob, name) {
  await writeBlob(`${EXPORT_DIR}/${name}`, blob);
  return `${tr('Documentos')}/${EXPORT_DIR}/${name}`;
}

export function haptic(ms) {
  if (Haptics) Haptics.vibrate({ duration: ms }).catch(() => {});
}
// Íconos de la barra de estado de Android: oscuros sobre fondo claro (dark=false) o claros sobre fondo oscuro.
// La app tiene su propio tema, así que no se deja al modo oscuro del sistema.
export function statusBarDark(dark) {
  if (isNative) SystemBars.setStyle({ style: dark ? 'DARK' : 'LIGHT' }).catch(() => {});
}
export { DOCS, CACHE };
