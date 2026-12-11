import * as db from './db.js';
import { S, typeById, projectData, saveSettings } from './state.js';
import { ZipWriter, readZip } from './zip.js';
import { utmOf, fmtPlane, structValue } from './fmt.js';
import { faultKinematics, vecLine, norm360, SENSES } from './sg.js';
import { isoLocal, escapeXml } from './ui.js';
import { makeThumb } from './camera.js';
import { tr, trv, APP_NAME, isEN } from './i18n.js';

// Nombres de columna: internamente en español; en inglés se exportan con estos nombres.
const COLS_EN = {
  codigo: 'code', tipo: 'type', titulo: 'title', unidad: 'unit', precision_m: 'accuracy_m', utm_huso: 'utm_zone', utm_este: 'utm_easting', utm_norte: 'utm_northing',
  fecha: 'date', n_estructuras: 'n_structures', n_muestras: 'n_samples', n_fotos: 'n_photos', descripcion: 'description', etiquetas: 'tags',
  parada: 'stop', abrev: 'abbr', geometria: 'geometry', dir_manteo: 'dip_dir', manteo: 'dip', rumbo_rhr: 'strike_rhr', notacion: 'notation',
  azimut: 'trend', inmersion: 'plunge', estria_az: 'stria_trend', estria_inm: 'stria_plunge', pitch: 'rake', sentido: 'sense', cinematica: 'kinematics',
  P_az: 'P_trend', P_inm: 'P_plunge', T_az: 'T_trend', T_inm: 'T_plunge', confianza: 'confidence', metodo: 'method', estabilidad_grados: 'stability_deg',
  declinacion: 'declination', nota: 'note', litologia: 'lithology', alteracion: 'alteration', mineralizacion: 'mineralization', peso_kg: 'weight_kg',
  analisis: 'analyses', laboratorio: 'lab', fecha_envio: 'date_sent', orden_lab: 'lab_order', estructuras: 'structures', archivo: 'file',
  asociada_a: 'attached_to', azimut_camara: 'camera_azimuth', leyenda: 'caption',
};
export const colName = k => !isEN ? k : k.startsWith('attr_') ? 'attr_' + trv(k.slice(5)) : COLS_EN[k] ?? k;

const r1 = v => v == null || isNaN(v) ? '' : Math.round(v * 10) / 10;
const r6 = v => v == null ? '' : Math.round(v * 1e7) / 1e7;

function utmCols(lat, lon) {
  if (lat == null || lon == null) return { utm_huso: '', utm_este: '', utm_norte: '' };
  const u = utmOf(lat, lon);
  return { utm_huso: `${u.zone}${u.south ? 'S' : 'N'}`, utm_este: Math.round(u.E * 10) / 10, utm_norte: Math.round(u.N * 10) / 10 };
}
const prefixed = (obj, pre) => Object.fromEntries(Object.entries(obj || {}).map(([k, v]) => [pre + k, v]));

export function stopRows(d) {
  const n = key => d[key].reduce((m, x) => (x.stopId && m.set(x.stopId, (m.get(x.stopId) || 0) + 1), m), new Map());
  const nE = n('structures'), nM = n('samples'), nF = n('photos');
  return d.stops.map(s => ({
    codigo: s.code, tipo: tr(s.kind === 'punto' ? 'punto' : 'parada'), titulo: s.title || '', unidad: s.unit || '',
    lat: r6(s.lat), lon: r6(s.lon), alt_m: r1(s.alt), precision_m: r1(s.acc), ...utmCols(s.lat, s.lon),
    fecha: s.datetime ? isoLocal(s.datetime) : '',
    n_estructuras: nE.get(s.id) || 0, n_muestras: nM.get(s.id) || 0, n_fotos: nF.get(s.id) || 0,
    descripcion: s.description || '', etiquetas: (s.tags || []).join('; '), ...prefixed(s.attrs, 'attr_'),
    _lat: s.lat, _lon: s.lon, _alt: s.alt, _id: s.id,
  }));
}

export function structureRows(d) {
  const stops = new Map(d.stops.map(s => [s.id, s]));
  return d.structures.map(st => {
    const t = typeById(st.typeId), stop = stops.get(st.stopId);
    const lat = st.lat ?? stop?.lat, lon = st.lon ?? stop?.lon;
    const k = st.geom === 'fault' ? faultKinematics(st) : null;
    const P = k && !k.error ? vecLine(k.P) : null, T = k && !k.error ? vecLine(k.T) : null;
    const isPlane = st.geom !== 'line';
    return {
      num: st.num ?? '', parada: stop?.code || '', tipo: t.name, abrev: t.abbr, geometria: st.geom,
      dir_manteo: isPlane ? r1(st.dipDir) : '', manteo: isPlane ? r1(st.dip) : '',
      rumbo_rhr: isPlane && st.dipDir != null ? r1(norm360(st.dipDir - 90)) : '',
      notacion: isPlane ? fmtPlane(st.dipDir, st.dip, 'quad') : '',
      azimut: !isPlane ? r1(st.trend) : '', inmersion: !isPlane ? r1(st.plunge) : '',
      estria_az: r1(st.striaTrend), estria_inm: r1(st.striaPlunge), pitch: k && !k.error ? r1(k.rake) : r1(st.rake),
      sentido: st.sense ? SENSES[st.sense] : '', cinematica: k && !k.error ? k.label : '',
      P_az: P ? r1(P.trend) : '', P_inm: P ? r1(P.plunge) : '', T_az: T ? r1(T.trend) : '', T_inm: T ? r1(T.plunge) : '',
      confianza: st.confidence ? tr(st.confidence) : '', metodo: st.method || '', estabilidad_grados: r1(st.stability), declinacion: r1(st.declination),
      lat: r6(lat), lon: r6(lon), alt_m: r1(st.alt ?? stop?.alt), ...utmCols(lat, lon),
      fecha: st.datetime ? isoLocal(st.datetime) : '', nota: st.note || '', etiquetas: (st.tags || []).join('; '),
      ...prefixed(st.attrs, 'attr_'),
      _lat: lat, _lon: lon, _id: st.id,
    };
  });
}

export function sampleRows(d) {
  const stops = new Map(d.stops.map(s => [s.id, s]));
  const structs = new Map(d.structures.map(s => [s.id, s]));
  return d.samples.map(sm => {
    const stop = stops.get(sm.stopId);
    const lat = sm.lat ?? stop?.lat, lon = sm.lon ?? stop?.lon;
    const res = Object.fromEntries((sm.results || []).map(r => [`res_${r.key}${r.unit ? ` (${r.unit})` : ''}`, r.value]));
    return {
      codigo: sm.code, parada: stop?.code || '', tipo: trv(sm.type) || '', litologia: sm.lithology || '', alteracion: sm.alteration || '',
      mineralizacion: sm.mineralization || '', descripcion: sm.description || '', peso_kg: sm.weight ?? '',
      analisis: (sm.analyses || []).map(trv).join('; '), laboratorio: sm.lab?.name || '', fecha_envio: sm.lab?.sentDate || '', orden_lab: sm.lab?.order || '',
      estructuras: (sm.structureIds || []).map(id => structs.get(id)).filter(Boolean).map(s => `#${s.num} ${typeById(s.typeId).abbr} ${structValue(s)}`).join('; '),
      lat: r6(lat), lon: r6(lon), alt_m: r1(sm.alt ?? stop?.alt), ...utmCols(lat, lon),
      fecha: sm.datetime ? isoLocal(sm.datetime) : '', nota: sm.note || '', etiquetas: (sm.tags || []).join('; '),
      ...prefixed(sm.attrs, 'attr_'), ...res,
      _lat: lat, _lon: lon, _id: sm.id,
    };
  });
}

function photoName(p, stops, idx) {
  const stop = stops.get(p.stopId);
  return `${(stop?.code || tr('sin_parada')).replace(/[^\w\-]+/g, '_')}_${String(idx).padStart(2, '0')}.jpg`;
}

export function toCSV(rows) {
  const cols = [...new Set(rows.flatMap(r => Object.keys(r)))].filter(c => !c.startsWith('_'));
  const q = v => { const t = String(v ?? ''); return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  return '﻿' + [cols.map(colName).join(','), ...rows.map(r => cols.map(c => q(r[c])).join(','))].join('\r\n');
}

export function toGeoJSON(rows, name) {
  return JSON.stringify({
    type: 'FeatureCollection', name,
    crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:OGC:1.3:CRS84' } },
    features: rows.filter(r => r._lat != null && r._lon != null).map(r => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [r._lon, r._lat] },
      properties: Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('_')).map(([k, v]) => [colName(k), v])),
    })),
  });
}

export function toKML(d, title) {
  const stopRowsL = stopRows(d), stRows = structureRows(d), smRows = sampleRows(d);
  const desc = r => Object.entries(r).filter(([k, v]) => !k.startsWith('_') && v !== '' && v != null).map(([k, v]) => `<b>${escapeXml(colName(k))}</b>: ${escapeXml(v)}`).join('<br/>');
  const pm = (name, r, style) => r._lat == null ? '' :
    `<Placemark><name>${escapeXml(name)}</name><styleUrl>#${style}</styleUrl><description><![CDATA[${desc(r)}]]></description><Point><coordinates>${r._lon},${r._lat}</coordinates></Point></Placemark>`;
  const style = (id, color, scale) => `<Style id="${id}"><IconStyle><color>${color}</color><scale>${scale}</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/placemark_circle.png</href></Icon></IconStyle></Style>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${escapeXml(title)}</name>
${style('parada', 'ff1f63e6', 1.2)}${style('estructura', 'ff2626dc', 0.8)}${style('muestra', 'ff04a2ca', 1.0)}
<Folder><name>${tr('Paradas')}</name>${stopRowsL.map(r => pm(r.codigo, r, 'parada')).join('')}</Folder>
<Folder><name>${tr('Estructuras')}</name>${stRows.map(r => pm(`${r.abrev} ${r.geometria === 'line' ? `${r.azimut}/${r.inmersion}` : `${r.dir_manteo}/${r.manteo}`}`, r, 'estructura')).join('')}</Folder>
<Folder><name>${tr('Muestras')}</name>${smRows.map(r => pm(r.codigo, r, 'muestra')).join('')}</Folder>
</Document></kml>`;
}

const fname = s => String(s || tr('proyecto')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\-]+/g, '_').slice(0, 40);
const stamp = () => isoLocal(Date.now()).replace(/[: ]/g, '-').slice(0, 16);

export async function buildGisPackage(onProgress) {
  const d = await projectData();
  const z = new ZipWriter();
  const sr = stopRows(d), str = structureRows(d), smr = sampleRows(d);
  const [pa, es, mu, fo] = ['paradas', 'estructuras', 'muestras', 'fotos'].map(x => tr(x));
  await z.add(`${pa}.geojson`, toGeoJSON(sr, pa));
  await z.add(`${es}.geojson`, toGeoJSON(str, es));
  await z.add(`${mu}.geojson`, toGeoJSON(smr, mu));
  await z.add(`${pa}.csv`, toCSV(sr));
  await z.add(`${es}.csv`, toCSV(str));
  await z.add(`${mu}.csv`, toCSV(smr));
  await z.add(`${fname(S.project.name)}.kml`, toKML(d, S.project.name));
  const stops = new Map(d.stops.map(s => [s.id, s]));
  const per = new Map(), photoRows = [];
  for (const [i, p] of d.photos.entries()) {
    const k = p.stopId || '-';
    per.set(k, (per.get(k) || 0) + 1);
    const name = await z.add(fo + '/' + photoName(p, stops, per.get(k)), p.blob);
    const parent = p.parentType === 'structure' ? d.structures.find(x => x.id === p.parentId) : p.parentType === 'sample' ? d.samples.find(x => x.id === p.parentId) : null;
    photoRows.push({
      archivo: name, parada: stops.get(p.stopId)?.code || '',
      asociada_a: p.parentType === 'structure' && parent ? tr('estructura #{0}', parent.num) : p.parentType === 'sample' && parent ? tr('muestra {0}', parent.code) : tr('parada'),
      fecha: p.takenAt ? isoLocal(p.takenAt) : '', lat: r6(p.lat), lon: r6(p.lon), azimut_camara: r1(p.heading), leyenda: p.caption || '',
      _lat: p.lat, _lon: p.lon,
    });
    onProgress && onProgress(i + 1, d.photos.length);
  }
  await z.add(`${fo}.csv`, toCSV(photoRows));
  await z.add(`${fo}.geojson`, toGeoJSON(photoRows, fo));
  await z.add(tr('LEEME.txt'), [
    tr('Proyecto: {0}', S.project.name), tr('Exportado: {0}', isoLocal(Date.now())), '',
    tr('Coordenadas en WGS84 (EPSG:4326). Los CSV incluyen además UTM WGS84.'),
    tr('En QGIS: arrastra los .geojson al mapa (Capa > Añadir capa vectorial).'),
    tr('Símbolos de rumbo/manteo: estilo "Símbolo SVG" con rotación = campo rumbo_rhr y etiqueta = manteo.'),
    tr('Las direcciones de manteo y azimuts ya incluyen la declinación magnética configurada en el proyecto.'),
  ].join('\r\n'));
  return { blob: z.finish(), name: `${fname(S.project.name)}_${tr('SIG')}_${stamp()}.zip` };
}

export async function buildBackup(allProjects, onProgress) {
  const projects = allProjects ? await db.all('projects') : [S.project];
  const z = new ZipWriter();
  const out = { app: 'GeoLibreta', format: 1, exportedAt: Date.now(), projects, stops: [], structures: [], samples: [], photos: [], settings: S.settings };
  const photos = [];
  for (const p of projects) {
    const d = await projectData(p.id);
    out.stops.push(...d.stops); out.structures.push(...d.structures); out.samples.push(...d.samples);
    photos.push(...d.photos);
  }
  for (const [i, ph] of photos.entries()) {
    const { blob, thumb, ...meta } = ph;
    await z.add(`fotos/${ph.id}.jpg`, blob);
    if (thumb) await z.add(`miniaturas/${ph.id}.jpg`, thumb);
    out.photos.push(meta);
    onProgress && onProgress(i + 1, photos.length);
  }
  await z.add('datos.json', JSON.stringify(out));
  return { blob: z.finish(), name: `${APP_NAME}_${tr('respaldo')}_${allProjects ? tr('todo') : fname(S.project.name)}_${stamp()}.zip` };
}

// Acepta: un respaldo .zip, o el datos.json de la carpeta de respaldo automático junto con las fotos (<id>.jpg).
export async function importFiles(files, onProgress) {
  const zipFile = files.find(f => /\.zip$/i.test(f.name) || f.type === 'application/zip');
  if (zipFile) return importBackup(zipFile, onProgress);
  const jsonFile = files.find(f => /\.json$/i.test(f.name));
  if (!jsonFile) throw new Error(tr('Elige un respaldo .zip o el archivo datos.json'));
  const data = parseBackupJson(await jsonFile.text());
  const images = new Map(files.filter(f => /\.jpe?g$/i.test(f.name)).map(f => [f.name.replace(/\.jpe?g$/i, ''), f]));
  return mergeBackup(data, async id => images.get(id) || null, onProgress);
}
function parseBackupJson(raw) {
  let data;
  try { data = JSON.parse(raw); } catch { throw new Error(tr('El archivo de datos está dañado (JSON inválido)')); }
  if (data?.app !== 'GeoLibreta' && data?.app !== APP_NAME) throw new Error(tr('El archivo no es un respaldo de {0}', APP_NAME));
  return data;
}

// Fusiona un respaldo: agrega lo que falta y reemplaza solo si el registro importado es más reciente.
export async function importBackup(file, onProgress) {
  const zip = await readZip(file);
  const raw = await zip.text('datos.json');
  if (!raw) throw new Error(tr('El ZIP no contiene datos.json de {0}', APP_NAME));
  const data = parseBackupJson(raw);
  return mergeBackup(data, async (id, kind) => zip.blob(`${kind === 'thumb' ? 'miniaturas' : 'fotos'}/${id}.jpg`, 'image/jpeg'), onProgress);
}

// photoBlob(id, 'photo' | 'thumb') devuelve la imagen o null.
export async function mergeBackup(data, photoBlob, onProgress) {
  const stats = { nuevos: 0, actualizados: 0, sinCambios: 0, fotosSinImagen: 0 };
  const merge = async (store, rec) => {
    const cur = await db.get(store, rec.id);
    if (!cur) { await db.put(store, rec, { touch: false }); stats.nuevos++; return true; }
    if ((rec.updatedAt || 0) > (cur.updatedAt || 0)) { await db.put(store, { ...cur, ...rec }, { touch: false }); stats.actualizados++; return true; }
    stats.sinCambios++;
    return false;
  };
  for (const p of data.projects || []) await merge('projects', p);
  for (const store of ['stops', 'structures', 'samples']) for (const r of data[store] || []) await merge(store, r);
  for (const [i, meta] of (data.photos || []).entries()) {
    const cur = await db.get('photos', meta.id);
    if (!cur || (meta.updatedAt || 0) > (cur.updatedAt || 0)) {
      const blob = cur?.blob || await photoBlob(meta.id, 'photo');
      const thumb = cur?.thumb || await photoBlob(meta.id, 'thumb') || (blob && await makeThumb(blob));
      if (blob) await merge('photos', { ...meta, blob, thumb });
      else stats.fotosSinImagen++;
    } else stats.sinCambios++;
    onProgress && onProgress(i + 1, data.photos.length);
  }
  if (data.settings?.types) {
    const have = new Set(S.settings.types.map(t => t.id));
    const extra = data.settings.types.filter(t => !have.has(t.id));
    if (extra.length) { S.settings.types.push(...extra); await saveSettings(); }
  }
  return stats;
}

export function parseCSV(text) {
  text = text.replace(/^﻿/, '');
  const firstLine = text.split(/\r?\n/, 1)[0];
  const delim = [';', '\t', ','].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0];
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); cell = '';
      if (row.some(x => x.trim() !== '')) rows.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some(x => x.trim() !== '')) rows.push(row);
  return rows;
}

// CSV de laboratorio: una columna con el código de muestra, las demás se agregan como resultados.
export async function importLabResults(file, labName) {
  const rows = parseCSV(await file.text());
  if (rows.length < 2) throw new Error(tr('El CSV no tiene filas de datos'));
  const head = rows[0].map(x => x.trim());
  let ci = head.findIndex(x => /^(c[oó]d|code|muestra|sample|id)/i.test(x));
  if (ci < 0) ci = 0;
  const samples = await db.where('samples', 'projectId', S.project.id);
  const byCode = new Map(samples.map(s => [String(s.code).trim().toUpperCase(), s]));
  let matched = 0;
  const missing = [];
  for (const r of rows.slice(1)) {
    const code = (r[ci] || '').trim();
    if (!code) continue;
    const sm = byCode.get(code.toUpperCase());
    if (!sm) { missing.push(code); continue; }
    sm.results = sm.results || [];
    head.forEach((hd, i) => {
      if (i === ci || !hd || (r[i] ?? '').trim() === '') return;
      const m = hd.match(/^(.*?)\s*[([]\s*([^)\]]+)\s*[)\]]\s*$/);
      const key = (m ? m[1] : hd).trim(), unit = m ? m[2].trim() : '';
      const existing = sm.results.find(x => x.key === key);
      if (existing) { existing.value = r[i].trim(); existing.unit = unit || existing.unit; }
      else sm.results.push({ key, value: r[i].trim(), unit });
    });
    if (labName) sm.lab = { ...(sm.lab || {}), name: sm.lab?.name || labName };
    await db.put('samples', sm);
    matched++;
  }
  return { matched, missing };
}

export async function csvBlob(kind) {
  const d = await projectData();
  const rows = kind === 'stops' ? stopRows(d) : kind === 'structures' ? structureRows(d) : sampleRows(d);
  const names = { stops: tr('paradas'), structures: tr('estructuras'), samples: tr('muestras') };
  return { blob: new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), name: `${fname(S.project.name)}_${names[kind]}_${stamp()}.csv` };
}
export async function kmlBlob() {
  const d = await projectData();
  return { blob: new Blob([toKML(d, S.project.name)], { type: 'application/vnd.google-earth.kml+xml' }), name: `${fname(S.project.name)}_${stamp()}.kml` };
}
