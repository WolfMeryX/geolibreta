import * as db from '../db.js';
import { S, typeById, peekCode, commitCode, deleteStructure, deleteSample, moveToStop, setMode } from '../state.js';
import { h, icon, field, chipGroup, toast, go, debounce, sheet, attrsEditor, tagsInput, sectionHead, backLink, objURL, download, isoLocal, fmtDate, fmtTime } from '../ui.js';
import { fmtUTM, fmtLatLon, fmtPlane, fmtLine, structValue } from '../fmt.js';
import { freshFix } from '../gps.js';
import { faultKinematics, vecLine } from '../sg.js';
import { stereoPlot, beachball } from '../stereonet.js';
import { structureLayers, photoGrid, stopSelect, notFound } from '../components.js';
import { openCamera, importFromGallery } from '../camera.js';
import { structureForm } from './measure.js';
import { locationPicker } from './stop.js';
import { tr, trv } from '../i18n.js';

function coordLine(rec) {
  if (rec.lat == null) return h('div', { class: 'muted small' }, tr('Sin coordenadas propias'));
  return h('div', null, h('div', { class: 'mono small' }, fmtUTM(rec.lat, rec.lon)), h('div', { class: 'mono muted small' }, fmtLatLon(rec.lat, rec.lon), rec.acc != null ? `  ±${Math.round(rec.acc)} m` : ''));
}

export async function viewStructure({ id }) {
  const st = await db.get('structures', id);
  if (!st) return notFound(tr('Estructura no encontrada'));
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
    if (k && !k.error) plotBox.append(beachball({ n: k.n, u: k.u, P: k.P, T: k.T }, { size: 140, net: S.settings.net, title: tr('Mecanismo') }));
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
  const photoCtx = { stopId: st.stopId, stopCode: stop?.code, parentType: 'structure', parentId: st.id, extra: `${t.name} ${structValue(st)}`, title: tr('Foto · #{0}', st.num) };
  const locBox = h('div', null, coordLine(st));
  const setLoc = async (v, api) => {
    Object.assign(st, v);
    await db.put('structures', st);
    locBox.replaceChildren(coordLine(st)); api.close(); toast(tr('Ubicación actualizada'));
  };
  const editLoc = () => {
    const picker = locationPicker(st.lat != null ? st : null);
    sheet(tr('Ubicación de #{0}', st.num), api => h('div', { class: 'stack' }, picker.el,
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn', onclick: () => api.close() }, tr('Cancelar')),
        st.lat != null && h('button', { class: 'btn', onclick: () => setLoc({ lat: null, lon: null, alt: null, acc: null, locSource: 'stop' }, api) }, tr('Usar la de la parada')),
        h('button', { class: 'btn primary', onclick: () => {
          const v = picker.value();
          if (!v) { toast(tr('Coordenadas no válidas')); return; }
          setLoc({ lat: v.lat, lon: v.lon, alt: v.alt ?? null, acc: v.acc ?? null, locSource: v.source }, api);
        } }, tr('Aplicar')))), { onClose: () => picker.destroy() });
  };

  return h('div', { class: 'page' },
    backLink(stop ? '#/stop/' + stop.id : '#/data?tab=structures', stop ? stop.code : tr('Datos')),
    h('div', { class: 'page-head' }, h('h1', null, tr('Estructura #{0} ', st.num ?? ''), typeName)),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, form),
        h('div', { class: 'card pad stack' },
          field(tr('Parada'), await stopSelect(st.stopId, async sid => { await moveToStop('structures', st, sid); toast(tr('Estructura movida')); })),
          field(tr('Nota'), note),
          field(tr('Etiquetas'), tagsInput(st.tags, v => { st.tags = v; save(); })),
          h('details', { class: 'more', open: Object.keys(st.attrs).length > 0 }, h('summary', null, tr('Campos del tipo y atributos')), extra))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead(tr('Estereograma')), plotBox),
        h('div', { class: 'card pad' }, sectionHead(tr('Medición'), h('button', { class: 'btn sm', onclick: editLoc }, icon('locate', 16), tr('Ubicación'))),
          locBox,
          h('div', { class: 'muted small' }, [st.datetime && `${fmtDate(st.datetime)} ${fmtTime(st.datetime)}`, st.method === 'sensor' ? tr('sensor (±{0}°)', st.stability ?? '?') : 'manual', st.declination ? tr('decl. {0}°', st.declination) : null].filter(Boolean).join(' · '))),
        h('div', { class: 'card pad' },
          sectionHead(tr('Fotos ({0})', photos.length),
            h('button', { class: 'btn sm', onclick: () => openCamera({ ...photoCtx, onClose: n => n && refresh() }) }, icon('camera', 16), tr('Cámara')),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery(photoCtx)) refresh(); } }, icon('image', 16), tr('Galería'))),
          photoGrid(photos) || h('p', { class: 'muted small' }, tr('Sin fotos.'))),
        h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: async () => {
          if (!confirm(tr('¿Eliminar la estructura #{0}{1}?', st.num, photos.length ? tr(' y sus {0} foto(s)', photos.length) : ''))) return;
          await deleteStructure(st.id); toast(tr('Estructura eliminada')); go(stop ? '#/stop/' + stop.id : '#/');
        } }, icon('trash', 18), tr('Eliminar'))))));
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
    if (!sm) return notFound(tr('Muestra no encontrada'));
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
      : h('p', { class: 'muted small' }, sm.stopId ? tr('La parada no tiene estructuras.') : tr('Asigna una parada para asociar estructuras.')));
  };
  await drawStructs();

  const typeSel = h('select', null, S.settings.sampleTypes.map(t => h('option', { value: t }, trv(t))));
  bind('type', typeSel);
  const resBox = h('div', { class: 'results' });
  const drawResults = () => resBox.replaceChildren(
    h('div', { class: 'res-row head' }, h('span', null, tr('Elemento / parámetro')), h('span', null, tr('Valor')), h('span', null, tr('Unidad')), h('span')),
    ...sm.results.map((r, i) => h('div', { class: 'res-row' },
      bind('key', h('input', { placeholder: 'Cu' }), r), bind('value', h('input', { placeholder: '0.45', inputmode: 'decimal' }), r), bind('unit', h('input', { placeholder: '%' }), r),
      h('button', { class: 'icon-btn sm', title: tr('Quitar'), onclick: () => { sm.results.splice(i, 1); save(); drawResults(); } }, icon('x', 16)))),
    h('button', { class: 'btn sm', onclick: () => { sm.results.push({ key: '', value: '', unit: '' }); drawResults(); resBox.querySelector('.res-row:last-of-type input')?.focus(); } }, tr('+ Resultado')));
  drawResults();

  const photos = isNew ? [] : await db.where('photos', 'parentId', sm.id);
  const stop = sm.stopId ? await db.get('stops', sm.stopId) : null;
  // Análisis pedidos, envío y resultados son trabajo de gabinete: en Terreno y Completo solo se avisa que existen.
  const lab = S.mode === 'lab';
  const nRes = sm.results.filter(r => r.key).length;
  const hasLab = sm.analyses.length > 0 || nRes > 0 || !!(sm.lab.name || sm.lab.sentDate || sm.lab.order);
  const labNote = !lab && hasLab && h('div', { class: 'card pad lab-note' },
    h('p', { class: 'small' }, icon('flask', 16), tr(' Esta muestra tiene datos de laboratorio'),
      tr(' ({0}). Se ven y editan en modo Gabinete.', [sm.analyses.length && tr('{0} análisis pedido(s)', sm.analyses.length), sm.lab.sentDate && tr('enviada el {0}', sm.lab.sentDate), nRes && `${nRes} resultado(s)`].filter(Boolean).join(', ') || tr('envío'))),
    h('button', { class: 'btn sm', onclick: () => setMode('lab') }, tr('Cambiar a Gabinete')));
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
    backLink(stop ? '#/stop/' + stop.id : '#/', stop ? stop.code : tr('Libreta')),
    h('div', { class: 'page-head' }, h('h1', null, isNew ? tr('Nueva muestra') : tr('Muestra {0}', sm.code))),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          h('div', { class: 'grid2' }, field(tr('Código'), codeIn), field(tr('Tipo'), typeSel)),
          field(tr('Parada'), await stopSelect(sm.stopId, async sid => {
            if (isNew) sm.stopId = sid; else await moveToStop('samples', sm, sid);
            sm.structureIds = []; drawStructs();
          })),
          h('div', { class: 'grid2' }, field(tr('Litología'), bind('lithology', h('input'))), field(tr('Peso (kg)'), bind('weight', h('input', { inputmode: 'decimal' })))),
          h('div', { class: 'grid2' }, field(tr('Alteración'), bind('alteration', h('input'))), field(tr('Mineralización'), bind('mineralization', h('input')))),
          field(tr('Descripción'), bind('description', h('textarea', { rows: 4 }))),
          field(tr('Etiquetas'), tagsInput(sm.tags, v => { sm.tags = v; save(); }))),
        lab && h('div', { class: 'card pad stack' }, sectionHead(tr('Análisis solicitados')),
          chipGroup(S.settings.analyses.map(a => ({ value: a, label: trv(a) })), sm.analyses, v => { sm.analyses = v; save(); }, { multi: true }),
          h('div', { class: 'grid3' }, field(tr('Laboratorio'), bind('name', h('input'), sm.lab)), field(tr('Fecha de envío'), bind('sentDate', h('input', { type: 'date' }), sm.lab)), field(tr('N° orden / lote'), bind('order', h('input'), sm.lab))))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad' }, sectionHead(tr('Estructuras asociadas')), structBox),
        lab ? h('div', { class: 'card pad' }, sectionHead(tr('Resultados'), h('a', { class: 'btn sm', href: '#/io?lab=1' }, tr('Importar CSV'))), resBox) : labNote,
        h('div', { class: 'card pad' }, sectionHead(tr('Otros datos')), attrsEditor(sm.attrs, [], save)),
        !isNew && h('div', { class: 'card pad' },
          sectionHead(tr('Fotos ({0})', photos.length),
            h('button', { class: 'btn sm', onclick: () => openCamera({ stopId: sm.stopId, stopCode: stop?.code, parentType: 'sample', parentId: sm.id, extra: tr('Muestra {0}', sm.code), title: tr('Foto · ') + sm.code, onClose: n => n && refresh() }) }, icon('camera', 16), tr('Cámara')),
            h('button', { class: 'btn sm', onclick: async () => { if (await importFromGallery({ stopId: sm.stopId, parentType: 'sample', parentId: sm.id })) refresh(); } }, icon('image', 16), tr('Galería'))),
          photoGrid(photos) || h('p', { class: 'muted small' }, tr('Sin fotos.')),
          coordLine(sm)),
        isNew
          ? h('div', { class: 'btn-row sticky-actions' },
            h('button', { class: 'btn', onclick: async () => { await createNow(); toast(tr('Muestra {0} guardada', sm.code)); openCamera({ stopId: sm.stopId, stopCode: stop?.code, parentType: 'sample', parentId: sm.id, extra: tr('Muestra {0}', sm.code), title: tr('Foto · ') + sm.code, onClose: () => go('#/sample/' + sm.id) }); } }, icon('camera', 18), tr('Guardar + foto')),
            h('button', { class: 'btn primary', onclick: async () => { await createNow(); toast(tr('Muestra {0} guardada', sm.code)); go('#/sample/' + sm.id); } }, icon('check', 18), tr('Guardar muestra')))
          : h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: async () => {
            if (!confirm(tr('¿Eliminar la muestra {0}?', sm.code))) return;
            await deleteSample(sm.id); toast(tr('Muestra eliminada')); go(stop ? '#/stop/' + stop.id : '#/');
          } }, icon('trash', 18), tr('Eliminar muestra'))))));
}

export async function viewPhoto({ id }) {
  const ph = await db.get('photos', id);
  if (!ph) return notFound(tr('Foto no encontrada'));
  const stop = ph.stopId ? await db.get('stops', ph.stopId) : null;
  const save = debounce(() => db.put('photos', ph), 400);
  S.cleanup.push(() => save.flush());
  const cap = h('textarea', { rows: 2, value: ph.caption || '', placeholder: tr('Leyenda / descripción') });
  cap.addEventListener('input', () => { ph.caption = cap.value; save(); });

  const [structs, samples] = stop ? await Promise.all([db.where('structures', 'stopId', stop.id), db.where('samples', 'stopId', stop.id)]) : [[], []];
  const parentSel = h('select', null,
    h('option', { value: 'stop:' }, stop ? tr('Parada {0}', stop.code) : tr('Sin parada')),
    structs.sort((a, b) => a.num - b.num).map(x => h('option', { value: 'structure:' + x.id }, tr('Estructura #{0} {1} {2}', x.num, typeById(x.typeId).abbr, structValue(x)))),
    samples.map(x => h('option', { value: 'sample:' + x.id }, tr('Muestra {0}', x.code))));
  parentSel.value = ph.parentType && ph.parentType !== 'stop' ? `${ph.parentType}:${ph.parentId}` : 'stop:';
  parentSel.addEventListener('change', async () => {
    const [type, pid] = parentSel.value.split(':');
    ph.parentType = pid ? type : (stop ? 'stop' : null);
    ph.parentId = pid || (stop ? stop.id : null);
    await db.put('photos', ph);
    toast(tr('Asociación actualizada'));
  });
  const ext = (ph.mime || 'image/jpeg').split('/')[1].replace('jpeg', 'jpg');

  return h('div', { class: 'page' },
    backLink(stop ? '#/stop/' + stop.id : '#/', stop ? stop.code : tr('Libreta')),
    h('div', { class: 'photo-view' }, h('img', { src: objURL(ph.blob), alt: ph.caption || tr('foto') })),
    h('div', { class: 'cols' },
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          field(tr('Leyenda'), cap),
          field(tr('Parada'), await stopSelect(ph.stopId, async sid => { ph.stopId = sid; ph.parentType = sid ? 'stop' : null; ph.parentId = sid; await db.put('photos', ph); go('#/photo/' + ph.id); })),
          stop && field(tr('Asociada a'), parentSel))),
      h('div', { class: 'col' },
        h('div', { class: 'card pad stack' },
          h('div', { class: 'small' }, ph.takenAt ? isoLocal(ph.takenAt) : ''),
          coordLine(ph),
          ph.heading != null && h('div', { class: 'small muted' }, tr('Azimut de la cámara: {0}°', Math.round(ph.heading))),
          h('div', { class: 'small muted' }, tr('{0}×{1} px · {2} KB · {3}', ph.w, ph.h, (ph.blob.size / 1024).toFixed(0), ph.source || '')),
          h('div', { class: 'btn-row' },
            h('button', { class: 'btn', onclick: () => download(ph.blob, `${stop?.code || tr('foto')}_${isoLocal(ph.takenAt || Date.now()).replace(/[: ]/g, '-')}.${ext}`) }, icon('download', 18), tr('Descargar')),
            h('button', { class: 'btn danger', onclick: async () => { if (!confirm(tr('¿Eliminar esta foto?'))) return; await db.del('photos', ph.id); toast(tr('Foto eliminada')); history.back(); } }, icon('trash', 18), tr('Eliminar')))))));
}
