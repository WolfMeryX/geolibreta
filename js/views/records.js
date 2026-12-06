import * as db from '../db.js';
import { S, typeById, peekCode, commitCode, deleteStructure, deleteSample, moveToStop, setMode } from '../state.js';
import { h, icon, field, chipGroup, toast, go, debounce, attrsEditor, tagsInput, sectionHead, backLink, objURL, download, isoLocal, fmtDate, fmtTime } from '../ui.js';
import { fmtUTM, fmtLatLon, fmtPlane, fmtLine, structValue } from '../fmt.js';
import { freshFix } from '../gps.js';
import { faultKinematics, vecLine } from '../sg.js';
import { stereoPlot, beachball } from '../stereonet.js';
import { structureLayers, photoGrid, stopSelect, notFound } from '../components.js';
import { openCamera, importFromGallery } from '../camera.js';
import { structureForm } from './measure.js';

function coordLine(rec) {
  if (rec.lat == null) return h('div', { class: 'muted small' }, 'Sin coordenadas propias');
  return h('div', null, h('div', { class: 'mono small' }, fmtUTM(rec.lat, rec.lon)), h('div', { class: 'mono muted small' }, fmtLatLon(rec.lat, rec.lon), rec.acc != null ? `  ±${Math.round(rec.acc)} m` : ''));
}

export async function viewStructure({ id }) {
  const st = await db.get('structures', id);
  if (!st) return notFound('Estructura no encontrada');
  st.attrs = st.attrs || {};
  const stop = st.stopId ? await db.get('stops', st.stopId) : null;
  const photos = await db.where('photos', 'parentId', st.id);
  const save = debounce(async () => { await db.put('structures', st); drawPlot(); }, 400);
  S.cleanup.push(() => save.flush());
  const refresh = () => go('#/structure/' + id);

  const plotBox = h('div', { class: 'plot-inline' });
  const drawPlot = () => {
    const k = st.geom === 'fault' ? faultKinematics(st) : null;
    plotBox.replaceChildren(stereoPlot(structureLayers([st]), { size: 200, net: S.settings.net, grid: true }));
    if (k && !k.error) plotBox.append(beachball({ n: k.n, u: k.u, P: k.P, T: k.T }, { size: 140, net: S.settings.net, title: 'Mecanismo' }));
  };
  drawPlot();
  const extra = h('div');
  const drawExtra = () => extra.replaceChildren(attrsEditor(st.attrs, [...(typeById(st.typeId).fields || [])], save));
  drawExtra();
  const typeName = h('span', { class: 'muted' }, typeById(st.typeId).name);
  const form = structureForm(st, { onChange: () => { save(); drawExtra(); typeName.textContent = typeById(st.typeId).name; } });
  const note = h('textarea', { rows: 3, value: st.note || '' });
  note.addEventListener('input', () => { st.note = note.value; save(); });
  const t = typeById(st.typeId);
  const photoCtx = { stopId: st.stopId, stopCode: stop?.code, parentType: 'structure', parentId: st.id, extra: `${t.name} ${structValue(st)}`, title: `Foto · #${st.num}` };

  return h('div', { class: 'page' },
    backLink(stop ? '#/stop/' + stop.id : '#/data?tab=structures', stop ? stop.code : 'Datos'),
    h('div', { class: 'page-head' }, h('h1', null, `Estructura #${st.num ?? ''} `, typeName)),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, form),
        h('div', { class: 'card pad stack' },
          field('Parada', await stopSelect(st.stopId, async sid => { await moveToStop('structures', st, sid); toast('Estructura movida'); })),
          field('Nota', note),
          field('Etiquetas', tagsInput(st.tags, v => { st.tags = v; save(); })),
          h('details', { class: 'more', open: Object.keys(st.attrs).length > 0 }, h('summary', null, 'Campos del tipo y atributos'), extra))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead('Estereograma'), plotBox),
        h('div', { class: 'card pad' }, sectionHead('Medición'),
          coordLine(st),
          h('div', { class: 'muted small' }, [st.datetime && `${fmtDate(st.datetime)} ${fmtTime(st.datetime)}`, st.method === 'sensor' ? `sensor (±${st.stability ?? '?'}°)` : 'manual', st.declination ? `decl. ${st.declination}°` : null].filter(Boolean).join(' · '))),
        h('div', { class: 'card pad' },
          sectionHead(`Fotos (${photos.length})`,
            h('button', { class: 'btn sm', onclick: () => openCamera({ ...photoCtx, onClose: n => n && refresh() }) }, icon('camera', 16), 'Cámara'),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery(photoCtx)) refresh(); } }, icon('image', 16), 'Galería')),
          photoGrid(photos) || h('p', { class: 'muted small' }, 'Sin fotos.')),
        h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: async () => {
          if (!confirm(`¿Eliminar la estructura #${st.num}${photos.length ? ` y sus ${photos.length} foto(s)` : ''}?`)) return;
          await deleteStructure(st.id); toast('Estructura eliminada'); go(stop ? '#/stop/' + stop.id : '#/');
        } }, icon('trash', 18), 'Eliminar')))));
}

export async function viewSample({ id, query }) {
  const isNew = id === 'new';
  let sm, codeInfo;
  if (isNew) {
    codeInfo = await peekCode('sample');
    const stopId = query.stop || S.activeStop?.id || null;
    sm = { projectId: S.project.id, code: codeInfo.code, stopId, type: S.settings.sampleTypes[0], analyses: [], results: [], structureIds: [], tags: [], attrs: {}, lab: {}, datetime: Date.now() };
  } else {
    sm = await db.get('samples', id);
    if (!sm) return notFound('Muestra no encontrada');
    sm.results = sm.results || []; sm.attrs = sm.attrs || {}; sm.lab = sm.lab || {}; sm.analyses = sm.analyses || []; sm.structureIds = sm.structureIds || [];
  }
  const save = debounce(() => { if (!isNew) db.put('samples', sm); }, 400);
  S.cleanup.push(() => save.flush());
  const bind = (key, el, obj = sm) => { el.value = obj[key] ?? ''; el.addEventListener('input', () => { obj[key] = el.value; save(); }); return el; };

  const structBox = h('div');
  const drawStructs = async () => {
    const list = sm.stopId ? await db.where('structures', 'stopId', sm.stopId) : [];
    list.sort((a, b) => (a.num || 0) - (b.num || 0));
    structBox.replaceChildren(list.length
      ? chipGroup(list.map(x => ({ value: x.id, label: `#${x.num} ${typeById(x.typeId).abbr} ${structValue(x)}`, color: typeById(x.typeId).color })), sm.structureIds, v => { sm.structureIds = v; save(); }, { multi: true })
      : h('p', { class: 'muted small' }, sm.stopId ? 'La parada no tiene estructuras.' : 'Asigna una parada para asociar estructuras.'));
  };
  await drawStructs();

  const typeSel = h('select', null, S.settings.sampleTypes.map(t => h('option', { value: t }, t)));
  bind('type', typeSel);
  const resBox = h('div', { class: 'results' });
  const drawResults = () => resBox.replaceChildren(
    h('div', { class: 'res-row head' }, h('span', null, 'Elemento / parámetro'), h('span', null, 'Valor'), h('span', null, 'Unidad'), h('span')),
    ...sm.results.map((r, i) => h('div', { class: 'res-row' },
      bind('key', h('input', { placeholder: 'Cu' }), r), bind('value', h('input', { placeholder: '0.45', inputmode: 'decimal' }), r), bind('unit', h('input', { placeholder: '%' }), r),
      h('button', { class: 'icon-btn sm', title: 'Quitar', onclick: () => { sm.results.splice(i, 1); save(); drawResults(); } }, icon('x', 16)))),
    h('button', { class: 'btn sm', onclick: () => { sm.results.push({ key: '', value: '', unit: '' }); drawResults(); resBox.querySelector('.res-row:last-of-type input')?.focus(); } }, '+ Resultado'));
  drawResults();

  const photos = isNew ? [] : await db.where('photos', 'parentId', sm.id);
  const stop = sm.stopId ? await db.get('stops', sm.stopId) : null;
  // Análisis pedidos, envío y resultados son trabajo de gabinete: en Terreno y Completo solo se avisa que existen.
  const lab = S.mode === 'lab';
  const nRes = sm.results.filter(r => r.key).length;
  const hasLab = sm.analyses.length > 0 || nRes > 0 || !!(sm.lab.name || sm.lab.sentDate || sm.lab.order);
  const labNote = !lab && hasLab && h('div', { class: 'card pad lab-note' },
    h('p', { class: 'small' }, icon('flask', 16), ' Esta muestra tiene datos de laboratorio',
      ` (${[sm.analyses.length && `${sm.analyses.length} análisis pedido(s)`, sm.lab.sentDate && `enviada el ${sm.lab.sentDate}`, nRes && `${nRes} resultado(s)`].filter(Boolean).join(', ') || 'envío'}). Se ven y editan en modo Gabinete.`),
    h('button', { class: 'btn sm', onclick: () => setMode('lab') }, 'Cambiar a Gabinete'));
  const refresh = () => go('#/sample/' + sm.id);
  const createNow = async () => {
    const fix = freshFix(120000);
    if (fix) Object.assign(sm, { lat: fix.lat, lon: fix.lon, alt: fix.alt, acc: fix.acc });
    sm.code = sm.code.trim() || codeInfo.code;
    await db.put('samples', sm);
    if (sm.code === codeInfo.code) await commitCode('sample', codeInfo.n);
    return sm;
  };
  const codeIn = bind('code', h('input', { autocapitalize: 'characters', class: 'mono' }));

  return h('div', { class: 'page' },
    backLink(stop ? '#/stop/' + stop.id : '#/', stop ? stop.code : 'Libreta'),
    h('div', { class: 'page-head' }, h('h1', null, isNew ? 'Nueva muestra' : `Muestra ${sm.code}`)),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          h('div', { class: 'grid2' }, field('Código', codeIn), field('Tipo', typeSel)),
          field('Parada', await stopSelect(sm.stopId, async sid => {
            if (isNew) sm.stopId = sid; else await moveToStop('samples', sm, sid);
            sm.structureIds = []; drawStructs();
          })),
          h('div', { class: 'grid2' }, field('Litología', bind('lithology', h('input'))), field('Peso (kg)', bind('weight', h('input', { inputmode: 'decimal' })))),
          h('div', { class: 'grid2' }, field('Alteración', bind('alteration', h('input'))), field('Mineralización', bind('mineralization', h('input')))),
          field('Descripción', bind('description', h('textarea', { rows: 4 }))),
          field('Etiquetas', tagsInput(sm.tags, v => { sm.tags = v; save(); }))),
        lab && h('div', { class: 'card pad stack' }, sectionHead('Análisis solicitados'),
          chipGroup(S.settings.analyses.map(a => ({ value: a, label: a })), sm.analyses, v => { sm.analyses = v; save(); }, { multi: true }),
          h('div', { class: 'grid3' }, field('Laboratorio', bind('name', h('input'), sm.lab)), field('Fecha de envío', bind('sentDate', h('input', { type: 'date' }), sm.lab)), field('N° orden / lote', bind('order', h('input'), sm.lab))))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead('Estructuras asociadas'), structBox),
        lab ? h('div', { class: 'card pad' }, sectionHead('Resultados', h('a', { class: 'btn sm', href: '#/io?lab=1' }, 'Importar CSV')), resBox) : labNote,
        h('div', { class: 'card pad' }, sectionHead('Otros datos'), attrsEditor(sm.attrs, [], save)),
        !isNew && h('div', { class: 'card pad' },
          sectionHead(`Fotos (${photos.length})`,
            h('button', { class: 'btn sm', onclick: () => openCamera({ stopId: sm.stopId, stopCode: stop?.code, parentType: 'sample', parentId: sm.id, extra: `Muestra ${sm.code}`, title: 'Foto · ' + sm.code, onClose: n => n && refresh() }) }, icon('camera', 16), 'Cámara'),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery({ stopId: sm.stopId, parentType: 'sample', parentId: sm.id })) refresh(); } }, icon('image', 16), 'Galería')),
          photoGrid(photos) || h('p', { class: 'muted small' }, 'Sin fotos.'),
          coordLine(sm)),
        isNew
          ? h('div', { class: 'btn-row sticky-actions' },
            h('button', { class: 'btn', onclick: async () => { await createNow(); toast(`Muestra ${sm.code} guardada`); openCamera({ stopId: sm.stopId, stopCode: stop?.code, parentType: 'sample', parentId: sm.id, extra: `Muestra ${sm.code}`, title: 'Foto · ' + sm.code, onClose: () => go('#/sample/' + sm.id) }); } }, icon('camera', 18), 'Guardar + foto'),
            h('button', { class: 'btn primary', onclick: async () => { await createNow(); toast(`Muestra ${sm.code} guardada`); go('#/sample/' + sm.id); } }, icon('check', 18), 'Guardar muestra'))
          : h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: async () => {
            if (!confirm(`¿Eliminar la muestra ${sm.code}?`)) return;
            await deleteSample(sm.id); toast('Muestra eliminada'); go(stop ? '#/stop/' + stop.id : '#/');
          } }, icon('trash', 18), 'Eliminar muestra')))));
}

export async function viewPhoto({ id }) {
  const ph = await db.get('photos', id);
  if (!ph) return notFound('Foto no encontrada');
  const stop = ph.stopId ? await db.get('stops', ph.stopId) : null;
  const save = debounce(() => db.put('photos', ph), 400);
  S.cleanup.push(() => save.flush());
  const cap = h('textarea', { rows: 2, value: ph.caption || '', placeholder: 'Leyenda / descripción' });
  cap.addEventListener('input', () => { ph.caption = cap.value; save(); });

  const [structs, samples] = stop ? await Promise.all([db.where('structures', 'stopId', stop.id), db.where('samples', 'stopId', stop.id)]) : [[], []];
  const parentSel = h('select', null,
    h('option', { value: 'stop:' }, stop ? `Parada ${stop.code}` : 'Sin parada'),
    structs.sort((a, b) => a.num - b.num).map(x => h('option', { value: 'structure:' + x.id }, `Estructura #${x.num} ${typeById(x.typeId).abbr} ${structValue(x)}`)),
    samples.map(x => h('option', { value: 'sample:' + x.id }, `Muestra ${x.code}`)));
  parentSel.value = ph.parentType && ph.parentType !== 'stop' ? `${ph.parentType}:${ph.parentId}` : 'stop:';
  parentSel.addEventListener('change', async () => {
    const [type, pid] = parentSel.value.split(':');
    ph.parentType = pid ? type : (stop ? 'stop' : null);
    ph.parentId = pid || (stop ? stop.id : null);
    await db.put('photos', ph);
    toast('Asociación actualizada');
  });
  const ext = (ph.mime || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg');

  return h('div', { class: 'page' },
    backLink(stop ? '#/stop/' + stop.id : '#/', stop ? stop.code : 'Libreta'),
    h('div', { class: 'photo-view' }, h('img', { src: objURL(ph.blob), alt: ph.caption || 'foto' })),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          field('Leyenda', cap),
          field('Parada', await stopSelect(ph.stopId, async sid => { ph.stopId = sid; ph.parentType = sid ? 'stop' : null; ph.parentId = sid; await db.put('photos', ph); go('#/photo/' + ph.id); })),
          stop && field('Asociada a', parentSel))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          h('div', { class: 'small' }, ph.takenAt ? isoLocal(ph.takenAt) : ''),
          coordLine(ph),
          ph.heading != null && h('div', { class: 'small muted' }, `Azimut de la cámara: ${Math.round(ph.heading)}°`),
          h('div', { class: 'small muted' }, `${ph.w}×${ph.h} px · ${(ph.blob.size / 1024).toFixed(0)} KB · ${ph.source || ''}`),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn', onclick: () => download(ph.blob, `${stop?.code || 'foto'}_${isoLocal(ph.takenAt || Date.now()).replace(/[: ]/g, '-')}.${ext}`) }, icon('download', 18), 'Descargar'),
            h('button', { class: 'btn danger', onclick: async () => { if (!confirm('¿Eliminar esta foto?')) return; await db.del('photos', ph.id); toast('Foto eliminada'); history.back(); } }, icon('trash', 18), 'Eliminar'))))));
}
