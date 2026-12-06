import * as db from '../db.js';
import { S, peekCode, commitCode, setActiveStop, stopChildren, deleteStop, typeById } from '../state.js';
import { h, icon, field, segmented, sheet, toast, go, debounce, attrsEditor, tagsInput, sectionHead, backLink, fmtDate, fmtTime, isoLocal } from '../ui.js';
import { gps, onGPS, createAverager } from '../gps.js';
import { toUTM, fromUTM, utmZoneOf } from '../geo.js';
import { fmtUTM, fmtLatLon, utmOf } from '../fmt.js';
import { faultKinematics } from '../sg.js';
import { stereoPlot } from '../stereonet.js';
import { structRow, sampleRow, photoGrid, structureLayers, notFound } from '../components.js';
import { openCamera, importFromGallery } from '../camera.js';
import { openStructureSheet } from './measure.js';

export function locationPicker(initial = null) {
  let mode = initial?.lat != null ? 'manual' : 'gps';
  const avg = createAverager();
  const live = h('div', { class: 'loc-live' });
  const defZone = S.project?.utmZone && S.project.utmZone !== 'auto' ? +S.project.utmZone : (gps.fix ? utmZoneOf(gps.fix.lon) : 19);
  const sys = h('select', null, h('option', { value: 'utm' }, 'UTM WGS84'), h('option', { value: 'll' }, 'Lat/Lon WGS84 (grados decimales)'));
  const numIn = (ph, extra = {}) => h('input', { type: 'number', step: 'any', inputmode: 'decimal', placeholder: ph, ...extra });
  const zone = numIn('19', { min: 1, max: 60, value: defZone });
  const hemi = h('select', null, h('option', { value: 'S' }, 'Sur'), h('option', { value: 'N' }, 'Norte'));
  const E = numIn('Este (m)'), N = numIn('Norte (m)'), lat = numIn('-23.123456'), lon = numIn('-69.123456'), alt = numIn('m s.n.m.');
  if (initial?.lat != null) {
    const u = utmOf(initial.lat, initial.lon);
    zone.value = u.zone; hemi.value = u.south ? 'S' : 'N'; E.value = Math.round(u.E); N.value = Math.round(u.N);
    lat.value = initial.lat.toFixed(7); lon.value = initial.lon.toFixed(7);
    if (initial.alt != null) alt.value = Math.round(initial.alt);
  } else if (gps.fix?.lat < 0) hemi.value = 'S';
  const utmBox = h('div', { class: 'grid2' }, field('Huso', zone), field('Hemisferio', hemi), field('Este (m)', E), field('Norte (m)', N));
  const llBox = h('div', { class: 'grid2' }, field('Latitud', lat), field('Longitud', lon));
  const drawSys = () => { utmBox.hidden = sys.value !== 'utm'; llBox.hidden = sys.value === 'utm'; };
  sys.addEventListener('change', drawSys);
  drawSys();
  const manualPane = h('div', null, field('Sistema', sys), utmBox, llBox, field('Altitud (opcional)', alt));
  const gpsPane = h('div', null, live, h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { avg.reset(); drawLive(); } }, 'Reiniciar promedio')));
  const drawMode = () => { manualPane.hidden = mode !== 'manual'; gpsPane.hidden = mode !== 'gps'; };
  function drawLive() {
    const r = avg.result();
    if (!r) { live.replaceChildren(h('div', { class: 'muted' }, gps.error || 'Esperando señal GPS… (al aire libre suele tardar unos segundos)')); return; }
    const q = r.acc <= 5 ? 'ok' : r.acc <= 15 ? 'mid' : 'bad';
    live.replaceChildren(
      h('div', { class: 'loc-row' }, h('span', { class: 'acc ' + q }, `±${Math.round(r.acc)} m`), h('span', { class: 'muted' }, `${r.nFix} lectura${r.nFix > 1 ? 's' : ''} promediada${r.nFix > 1 ? 's' : ''}`)),
      h('div', { class: 'mono' }, fmtUTM(r.lat, r.lon)),
      h('div', { class: 'mono muted small' }, fmtLatLon(r.lat, r.lon), r.alt != null ? `  ·  ${Math.round(r.alt)} m` : ''));
  }
  const off = onGPS(drawLive);
  drawLive(); drawMode();
  const el = h('div', { class: 'loc-picker' },
    segmented([{ value: 'gps', label: 'GPS (promedio)' }, { value: 'manual', label: 'Coordenadas manuales' }], mode, v => { mode = v; drawMode(); }),
    gpsPane, manualPane);
  return {
    el,
    value() {
      if (mode === 'gps') { const r = avg.result(); return r ? { ...r, source: 'gps' } : null; }
      const a = alt.value === '' ? null : parseFloat(alt.value);
      if (sys.value === 'utm') {
        const z = parseInt(zone.value, 10), e = parseFloat(E.value), n = parseFloat(N.value);
        if (!(z >= 1 && z <= 60) || isNaN(e) || isNaN(n)) return null;
        const ll = fromUTM(z, hemi.value === 'S', e, n);
        return { lat: ll.lat, lon: ll.lon, alt: a, acc: null, nFix: 0, source: 'manual' };
      }
      const la = parseFloat(lat.value), lo = parseFloat(lon.value);
      if (isNaN(la) || isNaN(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
      return { lat: la, lon: lo, alt: a, acc: null, nFix: 0, source: 'manual' };
    },
    destroy() { avg.stop(); off(); },
  };
}

export async function viewNewStop({ query }) {
  const { code, n } = await peekCode('stop');
  const init = query.lat ? { lat: +query.lat, lon: +query.lon } : null;
  const picker = locationPicker(init);
  S.cleanup.push(() => picker.destroy());
  const f = {
    code: h('input', { value: code, autocapitalize: 'characters' }),
    title: h('input', { placeholder: 'Ej. Afloramiento en quebrada, contacto norte…' }),
    unit: h('input', { placeholder: 'Litología / unidad' }),
    description: h('textarea', { rows: 4, placeholder: 'Descripción del afloramiento…' }),
  };
  let saving = false;
  const save = async () => {
    if (saving) return;
    const loc = picker.value();
    if (!loc && !confirm('No hay coordenadas válidas. ¿Guardar la parada sin ubicación?')) return;
    saving = true;
    const stop = await db.put('stops', {
      projectId: S.project.id, code: f.code.value.trim() || code,
      title: f.title.value.trim(), unit: f.unit.value.trim(), description: f.description.value.trim(),
      tags: [], attrs: {}, datetime: Date.now(),
      lat: loc?.lat ?? null, lon: loc?.lon ?? null, alt: loc?.alt ?? null, acc: loc?.acc ?? null, nFix: loc?.nFix ?? 0, locSource: loc?.source || null,
    });
    if (stop.code === code) await commitCode('stop', n);
    await setActiveStop(stop);
    toast(`Parada ${stop.code} creada y activa`);
    go(query.ret === 'measure' ? '#/measure' : isField ? '#/' : '#/stop/' + stop.id);
  };
  // En Terreno basta la ubicación, el código y la unidad; el título y la descripción se completan después.
  const isField = S.mode === 'field';
  return h('div', { class: 'page narrow' },
    backLink(query.ret === 'measure' ? '#/measure' : '#/'),
    h('h1', null, 'Nueva parada'),
    h('div', { class: 'card pad' }, h('h3', null, 'Ubicación'), picker.el),
    h('div', { class: 'card pad stack' },
      h('div', { class: 'grid2' }, field('Código', f.code), field('Unidad / litología', f.unit)),
      !isField && [field('Título', f.title), field('Descripción', f.description)]),
    h('div', { class: 'btn-row sticky-actions' }, h('button', { class: 'btn primary xl', onclick: save }, icon('check'), 'Guardar parada')));
}

export async function viewStop({ id }) {
  const stop = await db.get('stops', id);
  if (!stop) return notFound('Parada no encontrada');
  const { structures, samples, photos } = await stopChildren(id);
  const save = debounce(() => db.put('stops', stop), 500);
  S.cleanup.push(() => save.flush());
  const bind = (key, el) => { el.value = stop[key] || ''; el.addEventListener('input', () => { stop[key] = el.value; save(); }); return el; };
  const isActive = S.activeStop?.id === stop.id;
  const refresh = () => go('#/stop/' + id);
  const photoCtx = { stopId: stop.id, stopCode: stop.code, parentType: 'stop', parentId: stop.id, title: 'Foto · ' + stop.code };

  const locBox = h('div', { class: 'loc-view' });
  const drawLoc = () => locBox.replaceChildren(
    ...(stop.lat != null ? [
      h('div', { class: 'mono big-coords' }, fmtUTM(stop.lat, stop.lon)),
      h('div', { class: 'mono muted small' }, fmtLatLon(stop.lat, stop.lon) + ' WGS84'),
      h('div', { class: 'muted small' }, [stop.alt != null && `Alt. ${Math.round(stop.alt)} m`, stop.acc != null && `±${Math.round(stop.acc)} m`, stop.nFix > 1 && `${stop.nFix} lecturas`, stop.locSource === 'manual' && 'ingresada a mano'].filter(Boolean).join('  ·  ')),
    ] : [h('div', { class: 'muted' }, 'Sin coordenadas')]),
    h('div', { class: 'muted small' }, `${fmtDate(stop.datetime)} · ${fmtTime(stop.datetime)}`));
  drawLoc();

  const editLoc = () => {
    const picker = locationPicker(stop.lat != null ? stop : null);
    sheet('Ubicación de ' + stop.code, api => h('div', { class: 'stack' }, picker.el,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => api.close() }, 'Cancelar'),
        h('button', { class: 'btn primary', onclick: async () => {
          const v = picker.value();
          if (!v) { toast('Coordenadas no válidas'); return; }
          Object.assign(stop, { lat: v.lat, lon: v.lon, alt: v.alt ?? stop.alt, acc: v.acc, nFix: v.nFix, locSource: v.source });
          await db.put('stops', stop); drawLoc(); api.close(); toast('Ubicación actualizada');
        } }, 'Aplicar'))), { onClose: () => picker.destroy() });
  };

  const hasFocal = structures.some(s => s.geom === 'fault' && faultKinematics(s) && !faultKinematics(s).error);
  const plot = structures.length ? stereoPlot(structureLayers(structures, { planesAs: 'gc' }), { size: 230, net: S.settings.net }) : null;

  const codeIn = bind('code', h('input', { autocapitalize: 'characters' }));
  return h('div', { class: 'page' },
    backLink('#/', 'Libreta'),
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, h('span', { class: 'code lg' }, stop.code), ' ', stop.title || ''),
        isActive ? h('span', { class: 'badge accent' }, 'Parada activa') : null),
      h('div', { class: 'btn-row' },
        !isActive && h('button', { class: 'btn', onclick: async () => { await setActiveStop(stop); toast(stop.code + ' es ahora la parada activa'); refresh(); } }, icon('check', 18), 'Activar'),
        h('a', { class: 'btn', href: '#/map?focus=' + stop.id }, icon('map', 18), 'Mapa'))),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead('Ubicación', h('button', { class: 'btn sm', onclick: editLoc }, icon('locate', 16), 'Editar')), locBox),
        h('div', { class: 'card pad stack' },
          h('div', { class: 'grid2' }, field('Código', codeIn), field('Unidad / litología', bind('unit', h('input')))),
          h('a', { class: 'btn sm rk-link', href: `#/analysis?stops=${stop.id}&tab=rocks` }, icon('rock', 16), 'Clasificar la roca con diagramas'),
          field('Título', bind('title', h('input'))),
          field('Descripción', bind('description', h('textarea', { rows: 6, placeholder: 'Descripción del afloramiento, litología, alteración, mineralización, relaciones de contacto…' }))),
          field('Etiquetas', tagsInput(stop.tags, t => { stop.tags = t; save(); })),
          h('details', { class: 'more' }, h('summary', null, `Atributos adicionales${Object.keys(stop.attrs || {}).length ? ` (${Object.keys(stop.attrs).length})` : ''}`),
            attrsEditor(stop.attrs = stop.attrs || {}, [], save))),
        h('div', { class: 'card pad' },
          sectionHead(`Fotos (${photos.length})`,
            h('button', { class: 'btn sm', onclick: () => openCamera({ ...photoCtx, onClose: n => n && refresh() }) }, icon('camera', 16), 'Cámara'),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery(photoCtx)) refresh(); } }, icon('image', 16), 'Galería')),
          photoGrid(photos) || h('p', { class: 'muted small' }, 'Sin fotos.'))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' },
          sectionHead(`Estructuras (${structures.length})`,
            h('a', { class: 'btn sm primary', href: '#/measure', onclick: () => setActiveStop(stop) }, icon('compass', 16), 'Medir'),
            h('button', { class: 'btn sm', onclick: () => openStructureSheet({ stopId: stop.id, method: 'manual' }, { onSaved: refresh }) }, icon('keyboard', 16), 'Manual')),
          structures.length ? h('div', { class: 'list' }, structures.map(structRow)) : h('p', { class: 'muted small' }, 'Sin mediciones.'),
          plot && h('div', { class: 'plot-inline' }, plot,
            h('div', { class: 'btn-col' },
              h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}` }, icon('stereo', 16), 'Estereograma'),
              hasFocal && h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}&tab=focal` }, 'Mecanismo focal'),
              h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}&tab=rose` }, 'Rosetas')))),
        h('div', { class: 'card pad' },
          sectionHead(`Muestras (${samples.length})`, h('a', { class: 'btn sm', href: '#/sample/new?stop=' + stop.id }, icon('plus', 16), 'Muestra')),
          samples.length ? h('div', { class: 'list' }, samples.map(sampleRow)) : h('p', { class: 'muted small' }, 'Sin muestras.')),
        h('div', { class: 'danger-zone' },
          h('button', { class: 'btn danger', onclick: async () => {
            const msg = `¿Eliminar la parada ${stop.code}` + (structures.length + samples.length + photos.length ? ` junto con ${structures.length} estructura(s), ${samples.length} muestra(s) y ${photos.length} foto(s)` : '') + '? No se puede deshacer.';
            if (!confirm(msg)) return;
            await deleteStop(stop.id); toast('Parada eliminada'); go('#/');
          } }, icon('trash', 18), 'Eliminar parada')))));
}
