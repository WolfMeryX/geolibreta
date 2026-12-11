import * as db from '../db.js';
import { S, peekCode, commitCode, setActiveStop, stopChildren, deleteStop, typeById } from '../state.js';
import { h, icon, field, segmented, sheet, toast, go, debounce, attrsEditor, tagsInput, sectionHead, backLink, fmtDate, fmtTime, isoLocal } from '../ui.js';
import { gps, onGPS, createAverager } from '../gps.js';
import { toUTM, fromUTM, utmZoneOf } from '../geo.js';
import { fmtUTM, fmtLatLon, utmOf } from '../fmt.js';
import { faultKinematics } from '../sg.js';
import { stereoPlot } from '../stereonet.js';
import { structRow, sampleRow, photoGrid, structureLayers, notFound, coordFields } from '../components.js';
import { openCamera, importFromGallery } from '../camera.js';
import { openStructureSheet } from './measure.js';
import { tr } from '../i18n.js';

export function locationPicker(initial = null) {
  let mode = initial?.lat != null ? 'manual' : 'gps';
  const avg = createAverager();
  const live = h('div', { class: 'loc-live' });
  const coords = coordFields(initial);
  const manualPane = coords.el;
  const gpsPane = h('div', null, live, h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', onclick: () => { avg.reset(); drawLive(); } }, tr('Reiniciar promedio'))));
  const drawMode = () => { manualPane.hidden = mode !== 'manual'; gpsPane.hidden = mode !== 'gps'; };
  function drawLive() {
    const r = avg.result();
    if (!r) { live.replaceChildren(h('div', { class: 'muted' }, gps.error || tr('Esperando señal GPS… (al aire libre suele tardar unos segundos)'))); return; }
    const q = r.acc <= 5 ? 'ok' : r.acc <= 15 ? 'mid' : 'bad';
    live.replaceChildren(
      h('div', { class: 'loc-row' }, h('span', { class: 'acc ' + q }, `±${Math.round(r.acc)} m`), h('span', { class: 'muted' }, tr('{0} lectura{1} promediada{2}', r.nFix, r.nFix > 1 ? 's' : '', r.nFix > 1 ? 's' : ''))),
      h('div', { class: 'mono' }, fmtUTM(r.lat, r.lon)),
      h('div', { class: 'mono muted small' }, fmtLatLon(r.lat, r.lon), r.alt != null ? tr('  ·  {0} m', Math.round(r.alt)) : ''));
  }
  const off = onGPS(drawLive);
  drawLive(); drawMode();
  const el = h('div', { class: 'loc-picker' },
    segmented([{ value: 'gps', label: tr('GPS (promedio)') }, { value: 'manual', label: tr('Coordenadas manuales') }], mode, v => { mode = v; drawMode(); }),
    gpsPane, manualPane);
  return {
    el,
    value() {
      if (mode === 'gps') { const r = avg.result(); return r ? { ...r, source: 'gps' } : null; }
      const v = coords.value();
      return v ? { ...v, acc: null, nFix: 0, source: 'manual' } : null;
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
    title: h('input', { placeholder: tr('Ej. Afloramiento en quebrada, contacto norte…') }),
    unit: h('input', { placeholder: tr('Litología / unidad') }),
    description: h('textarea', { rows: 4, placeholder: tr('Descripción del afloramiento…') }),
  };
  let saving = false;
  const save = async () => {
    if (saving) return;
    const loc = picker.value();
    if (!loc && !confirm(tr('No hay coordenadas válidas. ¿Guardar la parada sin ubicación?'))) return;
    saving = true;
    const stop = await db.put('stops', {
      projectId: S.project.id, code: f.code.value.trim() || code,
      title: f.title.value.trim(), unit: f.unit.value.trim(), description: f.description.value.trim(),
      tags: [], attrs: {}, datetime: Date.now(),
      lat: loc?.lat ?? null, lon: loc?.lon ?? null, alt: loc?.alt ?? null, acc: loc?.acc ?? null, nFix: loc?.nFix ?? 0, locSource: loc?.source || null,
    });
    if (stop.code === code) await commitCode('stop', n);
    await setActiveStop(stop);
    toast(tr('Parada {0} creada y activa', stop.code));
    go(query.ret === 'measure' ? '#/measure' : isField ? '#/' : '#/stop/' + stop.id);
  };
  // En Terreno basta la ubicación, el código y la unidad; el título y la descripción se completan después.
  const isField = S.mode === 'field';
  return h('div', { class: 'page narrow' },
    backLink(query.ret === 'measure' ? '#/measure' : '#/'),
    h('h1', null, tr('Nueva parada')),
    h('div', { class: 'card pad' }, h('h3', null, tr('Ubicación')), picker.el),
    h('div', { class: 'card pad stack' },
      h('div', { class: 'grid2' }, field(tr('Código'), f.code), field(tr('Unidad / litología'), f.unit)),
      !isField && [field(tr('Título'), f.title), field(tr('Descripción'), f.description)]),
    h('div', { class: 'btn-row sticky-actions' }, h('button', { class: 'btn primary xl', onclick: save }, icon('check'), tr('Guardar parada'))));
}

export async function viewStop({ id }) {
  const stop = await db.get('stops', id);
  if (!stop) return notFound(tr('Parada no encontrada'));
  const { structures, samples, photos } = await stopChildren(id);
  const save = debounce(() => db.put('stops', stop), 500);
  S.cleanup.push(() => save.flush());
  const bind = (key, el) => { el.value = stop[key] || ''; el.addEventListener('input', () => { stop[key] = el.value; save(); }); return el; };
  const isActive = S.activeStop?.id === stop.id;
  const refresh = () => go('#/stop/' + id);
  const photoCtx = { stopId: stop.id, stopCode: stop.code, parentType: 'stop', parentId: stop.id, title: tr('Foto · ') + stop.code };

  const locBox = h('div', { class: 'loc-view' });
  const drawLoc = () => locBox.replaceChildren(
    ...(stop.lat != null ? [
      h('div', { class: 'mono big-coords' }, fmtUTM(stop.lat, stop.lon)),
      h('div', { class: 'mono muted small' }, fmtLatLon(stop.lat, stop.lon) + ' WGS84'),
      h('div', { class: 'muted small' }, [stop.alt != null && tr('Alt. {0} m', Math.round(stop.alt)), stop.acc != null && `±${Math.round(stop.acc)} m`, stop.nFix > 1 && tr('{0} lecturas', stop.nFix), stop.locSource === 'manual' && tr('ingresada a mano')].filter(Boolean).join('  ·  ')),
    ] : [h('div', { class: 'muted' }, tr('Sin coordenadas'))]),
    h('div', { class: 'muted small' }, `${fmtDate(stop.datetime)} · ${fmtTime(stop.datetime)}`));
  drawLoc();

  const editLoc = () => {
    const picker = locationPicker(stop.lat != null ? stop : null);
    sheet(tr('Ubicación de ') + stop.code, api => h('div', { class: 'stack' }, picker.el,
      h('div', { class: 'btn-row' }, h('button', { class: 'btn', onclick: () => api.close() }, tr('Cancelar')),
        h('button', { class: 'btn primary', onclick: async () => {
          const v = picker.value();
          if (!v) { toast(tr('Coordenadas no válidas')); return; }
          Object.assign(stop, { lat: v.lat, lon: v.lon, alt: v.alt ?? stop.alt, acc: v.acc, nFix: v.nFix, locSource: v.source });
          await db.put('stops', stop); drawLoc(); api.close(); toast(tr('Ubicación actualizada'));
        } }, tr('Aplicar')))), { onClose: () => picker.destroy() });
  };

  const hasFocal = structures.some(s => s.geom === 'fault' && faultKinematics(s) && !faultKinematics(s).error);
  const plot = structures.length ? stereoPlot(structureLayers(structures, { planesAs: 'gc' }), { size: 230, net: S.settings.net }) : null;

  const codeIn = bind('code', h('input', { autocapitalize: 'characters' }));
  return h('div', { class: 'page' },
    backLink('#/', tr('Libreta')),
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, h('span', { class: 'code lg' }, stop.code), ' ', stop.title || ''),
        isActive ? h('span', { class: 'badge accent' }, tr('Parada activa')) : null),
      h('div', { class: 'btn-row' },
        !isActive && h('button', { class: 'btn', onclick: async () => { await setActiveStop(stop); toast(stop.code + tr(' es ahora la parada activa')); refresh(); } }, icon('check', 18), tr('Activar')),
        h('a', { class: 'btn', href: '#/map?focus=' + stop.id }, icon('map', 18), tr('Mapa')))),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead(tr('Ubicación'), h('button', { class: 'btn sm', onclick: editLoc }, icon('locate', 16), tr('Editar'))), locBox),
        h('div', { class: 'card pad stack' },
          h('div', { class: 'grid2' }, field(tr('Código'), codeIn), field(tr('Unidad / litología'), bind('unit', h('input')))),
          h('a', { class: 'btn sm rk-link', href: `#/analysis?stops=${stop.id}&tab=rocks` }, icon('rock', 16), tr('Clasificar la roca con diagramas')),
          field(tr('Título'), bind('title', h('input'))),
          field(tr('Descripción'), bind('description', h('textarea', { rows: 6, placeholder: tr('Descripción del afloramiento, litología, alteración, mineralización, relaciones de contacto…') }))),
          field(tr('Etiquetas'), tagsInput(stop.tags, t => { stop.tags = t; save(); })),
          h('details', { class: 'more' }, h('summary', null, tr('Atributos adicionales{0}', Object.keys(stop.attrs || {}).length ? ` (${Object.keys(stop.attrs).length})` : '')),
            attrsEditor(stop.attrs = stop.attrs || {}, [], save))),
        h('div', { class: 'card pad' },
          sectionHead(tr('Fotos ({0})', photos.length),
            h('button', { class: 'btn sm', onclick: () => openCamera({ ...photoCtx, onClose: n => n && refresh() }) }, icon('camera', 16), tr('Cámara')),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery(photoCtx)) refresh(); } }, icon('image', 16), tr('Galería'))),
          photoGrid(photos) || h('p', { class: 'muted small' }, tr('Sin fotos.')))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' },
          sectionHead(tr('Estructuras ({0})', structures.length),
            h('a', { class: 'btn sm primary', href: '#/measure', onclick: () => setActiveStop(stop) }, icon('compass', 16), tr('Medir')),
            h('button', { class: 'btn sm', onclick: () => openStructureSheet({ stopId: stop.id, method: 'manual' }, { onSaved: refresh }) }, icon('keyboard', 16), tr('Manual'))),
          structures.length ? h('div', { class: 'list' }, structures.map(structRow)) : h('p', { class: 'muted small' }, tr('Sin mediciones.')),
          plot && h('div', { class: 'plot-inline' }, plot,
            h('div', { class: 'btn-col' },
              h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}` }, icon('stereo', 16), tr('Estereograma')),
              hasFocal && h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}&tab=focal` }, tr('Mecanismo focal')),
              h('a', { class: 'btn sm', href: `#/analysis?stops=${stop.id}&tab=rose` }, tr('Rosetas'))))),
        h('div', { class: 'card pad' },
          sectionHead(tr('Muestras ({0})', samples.length), h('a', { class: 'btn sm', href: '#/sample/new?stop=' + stop.id }, icon('plus', 16), tr('Muestra'))),
          samples.length ? h('div', { class: 'list' }, samples.map(sampleRow)) : h('p', { class: 'muted small' }, tr('Sin muestras.'))),
        h('div', { class: 'danger-zone' },
          h('button', { class: 'btn danger', onclick: async () => {
            const msg = tr('¿Eliminar la parada {0}', stop.code) + (structures.length + samples.length + photos.length ? tr(' junto con {0} estructura(s), {1} muestra(s) y {2} foto(s)', structures.length, samples.length, photos.length) : '') + tr('? No se puede deshacer.');
            if (!confirm(msg)) return;
            await deleteStop(stop.id); toast(tr('Parada eliminada')); go('#/');
          } }, icon('trash', 18), tr('Eliminar parada'))))));
}
