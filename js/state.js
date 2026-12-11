import * as db from './db.js';
import { statusBarDark, isNative } from './native.js';
import { tr, trv, LOCALE, isEN } from './i18n.js';

export const S = { project: null, projects: [], settings: null, activeStop: null, cleanup: [], mode: 'full' };

// Modos de trabajo sobre los mismos datos. Se recuerdan por dispositivo (no viajan en los respaldos).
export const MODES = [
  { id: 'field', label: tr('Terreno'), icon: 'bolt', desc: tr('Captura rápida en movimiento: parada, medición, foto, muestra, nota, y seguir.') },
  { id: 'full', label: tr('Completo'), icon: 'book', desc: tr('Toda la libreta, para describir y editar con calma.') },
  { id: 'lab', label: tr('Gabinete'), icon: 'flask', desc: tr('Laboratorio: análisis, envíos, resultados, tablas, importación y diagramas químicos.') },
];
const MODE_KEY = 'geolibreta.mode';
// La primera vez: teléfono en Terreno, computador en Gabinete, tablet u otros en Completo.
function defaultMode() {
  const coarse = matchMedia('(pointer: coarse)').matches;
  if (isNative || (coarse && Math.min(screen.width, screen.height) < 600)) return 'field';
  return matchMedia('(pointer: fine)').matches ? 'lab' : 'full';
}
export function loadMode() {
  let m = null;
  try { m = localStorage.getItem(MODE_KEY); } catch { /* sin almacenamiento */ }
  S.mode = MODES.some(x => x.id === m) ? m : defaultMode();
  document.documentElement.dataset.mode = S.mode;
}
export function setMode(m) {
  if (!MODES.some(x => x.id === m) || m === S.mode) return;
  S.mode = m;
  try { localStorage.setItem(MODE_KEY, m); } catch { /* sin almacenamiento */ }
  document.documentElement.dataset.mode = m;
  window.dispatchEvent(new Event('modechange'));
}
export const modeInfo = (m = S.mode) => MODES.find(x => x.id === m);
export const isLab = () => S.mode === 'lab';
export const isField = () => S.mode === 'field';

export const DEFAULT_TYPES = [
  { id: 'S0', name: 'Estratificación', abbr: 'S0', geom: 'plane', color: '#2563eb', fields: [] },
  { id: 'S1', name: 'Foliación S1', abbr: 'S1', geom: 'plane', color: '#7c3aed', fields: [] },
  { id: 'S2', name: 'Foliación S2', abbr: 'S2', geom: 'plane', color: '#c026d3', fields: [] },
  { id: 'CL', name: 'Clivaje', abbr: 'Cl', geom: 'plane', color: '#9333ea', fields: [] },
  { id: 'J', name: 'Diaclasa', abbr: 'J', geom: 'plane', color: '#0891b2', fields: ['espaciado (cm)', 'apertura (mm)', 'relleno', 'persistencia (m)'] },
  { id: 'F', name: 'Falla', abbr: 'F', geom: 'fault', color: '#dc2626', fields: ['espesor zona (cm)', 'salbanda / brecha', 'indicador cinemático', 'desplazamiento (m)'] },
  { id: 'V', name: 'Veta', abbr: 'V', geom: 'plane', color: '#ca8a04', fields: ['espesor (cm)', 'mineralogía', 'textura', 'halo de alteración'] },
  { id: 'VT', name: 'Vetilla', abbr: 'Vt', geom: 'plane', color: '#d97706', fields: ['espesor (mm)', 'relleno', 'halo'] },
  { id: 'DK', name: 'Dique', abbr: 'Dk', geom: 'plane', color: '#ea580c', fields: ['espesor (m)', 'litología'] },
  { id: 'CT', name: 'Contacto', abbr: 'Ct', geom: 'plane', color: '#16a34a', fields: ['tipo de contacto', 'unidades'] },
  { id: 'ZC', name: 'Zona de cizalle', abbr: 'ZC', geom: 'plane', color: '#be123c', fields: ['espesor (m)', 'sentido'] },
  { id: 'PA', name: 'Plano axial', abbr: 'PA', geom: 'plane', color: '#4f46e5', fields: [] },
  { id: 'BF', name: 'Bandeamiento / flujo', abbr: 'Bf', geom: 'plane', color: '#0d9488', fields: [] },
  { id: 'LM', name: 'Lineación mineral', abbr: 'Lm', geom: 'line', color: '#059669', fields: ['mineral'] },
  { id: 'LE', name: 'Lineación de estiramiento', abbr: 'Le', geom: 'line', color: '#65a30d', fields: [] },
  { id: 'EP', name: 'Eje de pliegue', abbr: 'Ep', geom: 'line', color: '#4338ca', fields: ['tipo de pliegue', 'vergencia'] },
  { id: 'LI', name: 'Lineación de intersección', abbr: 'Li', geom: 'line', color: '#0f766e', fields: [] },
  { id: 'OP', name: 'Otro plano', abbr: 'P?', geom: 'plane', color: '#64748b', fields: [] },
  { id: 'OL', name: 'Otra línea', abbr: 'L?', geom: 'line', color: '#475569', fields: [] },
];
export const DEFAULT_SAMPLE_TYPES = ['Roca fresca', 'Roca alterada', 'Roca mineralizada', 'Chip', 'Canal', 'Suelo', 'Sedimento de quebrada', 'Testigo', 'Rodado', 'Fósil', 'Otro'];
export const DEFAULT_ANALYSES = ['Corte transparente', 'Corte pulido', 'Geoquímica roca total', 'Ensayo Au / Cu', 'Multielemento ICP', 'DRX', 'SWIR / espectral', 'Geocronología U-Pb', 'Geocronología Ar-Ar', 'Inclusiones fluidas', 'Isótopos', 'Densidad'];
export const DEFAULT_SETTINGS = {
  planeFormat: 'dd', coordFormat: 'dd', avgMs: 1200, autoCapture: false, vibrate: true,
  photoMax: 2560, photoQuality: 0.85, stamp: true, theme: 'light', basemap: 'sat', net: 'schmidt',
  currentType: 'S0',
  types: DEFAULT_TYPES, sampleTypes: DEFAULT_SAMPLE_TYPES, analyses: DEFAULT_ANALYSES,
};

export const emit = () => window.dispatchEvent(new Event('statechange'));

export async function loadState() {
  const saved = await db.getMeta('settings', {});
  S.settings = { ...structuredClone(DEFAULT_SETTINGS), ...saved };
  S.projects = (await db.all('projects')).sort((a, b) => a.createdAt - b.createdAt);
  const pid = await db.getMeta('currentProject', null);
  S.project = S.projects.find(p => p.id === pid) || S.projects[0] || null;
  await loadActiveStop();
  applyTheme();
}
async function loadActiveStop() {
  S.activeStop = null;
  if (!S.project) return;
  const id = await db.getMeta('activeStop:' + S.project.id, null);
  if (id) S.activeStop = (await db.get('stops', id)) || null;
}
export function applyTheme() { document.documentElement.dataset.theme = S.settings.theme; statusBarDark(S.settings.theme === 'dark'); }
export async function saveSettings() { await db.setMeta('settings', S.settings); applyTheme(); emit(); }

// Abreviaturas en inglés de los tipos que vienen con la app (solo si la usuaria no las cambió).
const ABBR_EN = { VT: ['Vt', 'Vlt'], ZC: ['ZC', 'SZ'], PA: ['PA', 'AP'], BF: ['Bf', 'Fb'], LE: ['Le', 'Ls'], EP: ['Ep', 'FA'] };
export const typeAbbr = t => (isEN && ABBR_EN[t.id]?.[0] === t.abbr ? ABBR_EN[t.id][1] : t.abbr);
// Copia para mostrar: nombre y abreviatura en el idioma de la interfaz (lo guardado no cambia).
const shown = t => ({ ...t, name: trv(t.name), abbr: typeAbbr(t) });
export function typeById(id) {
  const t = S.settings.types.find(x => x.id === id);
  return t ? shown(t) : { id, name: id || tr('Sin tipo'), abbr: id || '?', geom: 'plane', color: '#64748b', fields: [] };
}
export const visibleTypes = () => S.settings.types.filter(t => !t.hidden).map(shown);

export async function setProject(p) {
  S.project = p;
  await db.setMeta('currentProject', p.id);
  await loadActiveStop();
  emit();
}
export async function setActiveStop(stop) {
  S.activeStop = stop || null;
  if (S.project) await db.setMeta('activeStop:' + S.project.id, stop ? stop.id : null);
  emit();
}
export async function createProject(data) {
  const p = await db.put('projects', {
    name: tr('Proyecto'), description: '', stopPrefix: 'P', samplePrefix: 'M',
    nextStop: 1, nextSample: 1, nextStructure: 1, utmZone: 'auto', declination: 0, ...data,
  });
  S.projects.push(p);
  await setProject(p);
  return p;
}
export async function saveProject() { await db.put('projects', S.project); emit(); }

// Los puntos GPS de paso se guardan como paradas con kind 'punto', con su propia numeración (PT-001…).
const CODE = { stop: ['stops', 'stopPrefix', 'nextStop'], sample: ['samples', 'samplePrefix', 'nextSample'], point: ['stops', 'pointPrefix', 'nextPoint'] };
export async function peekCode(kind) {
  const [store, prefKey, nextKey] = CODE[kind];
  const p = S.project;
  const used = new Set((await db.where(store, 'projectId', p.id)).map(r => r.code));
  const prefix = p[prefKey] ?? (kind === 'point' ? 'PT' : '');
  const pre = prefix ? prefix + '-' : '';
  let n = p[nextKey] || 1, code;
  for (;;) { code = pre + String(n).padStart(3, '0'); if (!used.has(code)) break; n++; }
  return { code, n };
}
export async function commitCode(kind, n) {
  const nextKey = CODE[kind][2];
  if ((S.project[nextKey] || 1) <= n) { S.project[nextKey] = n + 1; await db.put('projects', S.project); }
}
export async function nextStructureNum() {
  const n = S.project.nextStructure || 1;
  S.project.nextStructure = n + 1;
  await db.put('projects', S.project);
  return n;
}

export async function projectData(pid = S.project?.id) {
  const [stops, structures, samples, photos] = await Promise.all(
    ['stops', 'structures', 'samples', 'photos'].map(st => db.where(st, 'projectId', pid)));
  stops.sort((a, b) => (a.datetime || 0) - (b.datetime || 0));
  structures.sort((a, b) => (a.num || 0) - (b.num || 0));
  samples.sort((a, b) => String(a.code).localeCompare(String(b.code), LOCALE, { numeric: true }));
  photos.sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0));
  return { stops, structures, samples, photos };
}
export async function stopChildren(stopId) {
  const [structures, samples, photos] = await Promise.all([
    db.where('structures', 'stopId', stopId), db.where('samples', 'stopId', stopId), db.where('photos', 'stopId', stopId)]);
  structures.sort((a, b) => (a.num || 0) - (b.num || 0));
  samples.sort((a, b) => String(a.code).localeCompare(String(b.code), LOCALE, { numeric: true }));
  photos.sort((a, b) => (a.takenAt || 0) - (b.takenAt || 0));
  return { structures, samples, photos };
}

// Todo borrado va a la papelera (ver db.del); `batch` agrupa un registro con sus hijos para restaurarlos juntos.
async function deletePhotosOf(parentId, batch) { for (const p of await db.where('photos', 'parentId', parentId)) await db.del('photos', p.id, { batch }); }
export async function deleteStructure(id, batch = db.uid()) { await deletePhotosOf(id, batch); await db.del('structures', id, { batch }); }
export async function deleteSample(id, batch = db.uid()) { await deletePhotosOf(id, batch); await db.del('samples', id, { batch }); }
export async function deleteStop(id, batch = db.uid()) {
  const { structures, samples, photos } = await stopChildren(id);
  for (const x of structures) await db.del('structures', x.id, { batch });
  for (const x of samples) await db.del('samples', x.id, { batch });
  for (const x of photos) await db.del('photos', x.id, { batch });
  await db.del('stops', id, { batch });
  if (S.activeStop?.id === id) await setActiveStop(null);
}
export async function moveToStop(store, rec, stopId) {
  rec.stopId = stopId || null;
  await db.put(store, rec);
  for (const ph of await db.where('photos', 'parentId', rec.id)) { ph.stopId = rec.stopId; await db.put('photos', ph); }
}
export async function mergeStops(target, others) {
  for (const o of others) {
    const ch = await stopChildren(o.id);
    for (const x of ch.structures) { x.stopId = target.id; await db.put('structures', x); }
    for (const x of ch.samples) { x.stopId = target.id; await db.put('samples', x); }
    for (const x of ch.photos) { x.stopId = target.id; if (x.parentId === o.id) x.parentId = target.id; await db.put('photos', x); }
    const extra = [o.title, o.unit, o.description].filter(Boolean).join(' — ');
    if (extra) target.description = [target.description, `[${o.code}] ${extra}`].filter(Boolean).join('\n');
    target.tags = [...new Set([...(target.tags || []), ...(o.tags || [])])];
    target.attrs = { ...(o.attrs || {}), ...(target.attrs || {}) };
    await db.del('stops', o.id);
    if (S.activeStop?.id === o.id) await setActiveStop(target);
  }
  await db.put('stops', target);
}
