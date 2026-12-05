import * as db from '../db.js';
import { S, projectData, typeById, moveToStop, deleteStructure, deleteSample, deleteStop, mergeStops } from '../state.js';
import { h, icon, segmented, sheet, toast, go, objURL, isoLocal, fmtShortDate } from '../ui.js';
import { fmtUTM, structValue } from '../fmt.js';
import { stopOptions } from '../components.js';

function table(cols, rows, { selected, onOpen, onSelect }) {
  let sortKey = null, dir = 1;
  const tbody = h('tbody');
  const all = h('input', { type: 'checkbox', 'aria-label': 'Seleccionar todo' });
  const draw = () => {
    const sorted = sortKey == null ? rows : [...rows].sort((a, b) => {
      const c = cols.find(c => c.key === sortKey);
      const va = c.sort ? c.sort(a) : c.get(a), vb = c.sort ? c.sort(b) : c.get(b);
      return (typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va ?? '').localeCompare(String(vb ?? ''), 'es', { numeric: true })) * dir;
    });
    tbody.replaceChildren(...sorted.map(r => h('tr', { class: selected.has(r.id) ? 'sel' : '', onclick: e => {
      if (e.target.closest('input,a,button')) return;
      const cb = e.target.closest('td.cb')?.querySelector('input');
      if (cb) { cb.checked = !cb.checked; cb.dispatchEvent(new Event('change')); return; }
      onOpen(r);
    } },
      h('td', { class: 'cb' }, h('input', { type: 'checkbox', checked: selected.has(r.id), onchange: e => { e.target.checked ? selected.add(r.id) : selected.delete(r.id); e.target.closest('tr').classList.toggle('sel', e.target.checked); onSelect(); } })),
      ...cols.map(c => h('td', { class: c.cls || '' }, c.render ? c.render(r) : c.get(r))))));
    all.checked = rows.length > 0 && rows.every(r => selected.has(r.id));
  };
  all.addEventListener('change', () => { for (const r of rows) all.checked ? selected.add(r.id) : selected.delete(r.id); draw(); onSelect(); });
  const thead = h('thead', null, h('tr', null, h('th', { class: 'cb' }, all), cols.map(c => h('th', {
    class: 'sortable', onclick: () => { dir = sortKey === c.key ? -dir : 1; sortKey = c.key; draw(); },
  }, c.label))));
  draw();
  return h('div', { class: 'table-wrap' }, h('table', { class: 'tbl' }, thead, tbody));
}

export async function viewData({ query }) {
  const data = await projectData();
  const stopById = new Map(data.stops.map(s => [s.id, s]));
  const code = id => stopById.get(id)?.code || '—';
  let tab = query.tab || 'stops';
  let looseOnly = query.loose === '1';
  const selected = new Set();
  const body = h('div');
  const bar = h('div', { class: 'bulk-bar' });
  const search = h('input', { type: 'search', class: 'search', placeholder: 'Filtrar filas…' });

  const COLS = {
    stops: [
      { key: 'code', label: 'Código', get: r => r.code, cls: 'mono b' },
      { key: 'title', label: 'Título', get: r => r.title || '' },
      { key: 'unit', label: 'Unidad', get: r => r.unit || '' },
      { key: 'utm', label: 'UTM', get: r => fmtUTM(r.lat, r.lon), cls: 'mono nowrap' },
      { key: 'alt', label: 'Alt.', get: r => r.alt != null ? Math.round(r.alt) : '', sort: r => r.alt ?? -1e9 },
      { key: 'date', label: 'Fecha', get: r => isoLocal(r.datetime).slice(0, 16), cls: 'nowrap' },
      { key: 'nE', label: 'E', get: r => data.structures.filter(x => x.stopId === r.id).length },
      { key: 'nM', label: 'M', get: r => data.samples.filter(x => x.stopId === r.id).length },
      { key: 'tags', label: 'Etiquetas', get: r => (r.tags || []).join(', ') },
    ],
    structures: [
      { key: 'num', label: '#', get: r => r.num, sort: r => r.num || 0 },
      { key: 'stop', label: 'Parada', get: r => code(r.stopId), cls: 'mono' },
      { key: 'type', label: 'Tipo', get: r => typeById(r.typeId).name, render: r => h('span', null, h('i', { class: 'dot', style: { '--c': typeById(r.typeId).color } }), ' ', typeById(r.typeId).name) },
      { key: 'val', label: 'Medición', get: r => structValue(r), cls: 'mono' },
      { key: 'method', label: 'Método', get: r => r.method === 'sensor' ? `sensor ±${r.stability ?? '?'}°` : 'manual' },
      { key: 'date', label: 'Fecha', get: r => r.datetime ? isoLocal(r.datetime).slice(0, 16) : '', cls: 'nowrap' },
      { key: 'note', label: 'Nota', get: r => [r.note, ...(r.tags || []).map(t => '#' + t)].filter(Boolean).join(' ') },
    ],
    samples: [
      { key: 'code', label: 'Código', get: r => r.code, cls: 'mono b' },
      { key: 'stop', label: 'Parada', get: r => code(r.stopId), cls: 'mono' },
      { key: 'type', label: 'Tipo', get: r => r.type || '' },
      { key: 'lith', label: 'Litología', get: r => r.lithology || '' },
      { key: 'an', label: 'Análisis', get: r => (r.analyses || []).join(', ') },
      { key: 'lab', label: 'Lab.', get: r => r.lab?.name || '' },
      { key: 'res', label: 'Resultados', get: r => (r.results || []).filter(x => x.key).map(x => `${x.key}=${x.value}${x.unit ? ' ' + x.unit : ''}`).join('; ') },
    ],
    photos: [
      { key: 'img', label: '', get: () => '', render: r => h('img', { class: 'tbl-thumb', src: objURL(r.thumb || r.blob), loading: 'lazy', alt: '' }) },
      { key: 'stop', label: 'Parada', get: r => code(r.stopId), cls: 'mono' },
      { key: 'parent', label: 'Asociada a', get: r => r.parentType === 'structure' ? 'estructura' : r.parentType === 'sample' ? 'muestra' : 'parada' },
      { key: 'date', label: 'Fecha', get: r => r.takenAt ? isoLocal(r.takenAt).slice(0, 16) : '', cls: 'nowrap' },
      { key: 'cap', label: 'Leyenda', get: r => r.caption || '' },
    ],
  };
  const STORE = { stops: 'stops', structures: 'structures', samples: 'samples', photos: 'photos' };
  const OPEN = { stops: 'stop', structures: 'structure', samples: 'sample', photos: 'photo' };

  const rowsFor = () => {
    let rows = data[tab];
    if (looseOnly && tab !== 'stops') rows = rows.filter(r => !r.stopId);
    const q = search.value.trim().toLowerCase();
    if (q) rows = rows.filter(r => COLS[tab].some(c => String(c.get(r) ?? '').toLowerCase().includes(q)));
    return rows;
  };
  const draw = () => {
    const rows = rowsFor();
    body.replaceChildren(rows.length ? table(COLS[tab], rows, { selected, onOpen: r => go(`#/${OPEN[tab]}/${r.id}`), onSelect: drawBar }) : h('p', { class: 'muted pad' }, 'Sin registros.'));
    if (looseOnly && tab !== 'stops') body.prepend(h('div', { class: 'banner' }, 'Mostrando solo registros sin parada. ', h('button', { class: 'btn sm', onclick: () => { looseOnly = false; draw(); } }, 'Ver todos')));
    drawBar();
  };
  search.addEventListener('input', draw);

  const pickStop = async title => {
    const stops = await stopOptions();
    return new Promise(resolve => {
      const api = sheet(title, a => h('div', { class: 'list' },
        h('button', { class: 'row', onclick: () => { resolve(null); a.close(); } }, h('span', { class: 'row-main muted' }, 'Sin parada')),
        stops.map(s => h('button', { class: 'row', onclick: () => { resolve(s); a.close(); } }, h('span', { class: 'row-main' }, h('span', null, h('b', null, s.code), ' ', s.title || ''))))), { onClose: () => resolve(undefined) });
      return api;
    });
  };

  function drawBar() {
    const n = selected.size;
    if (!n) { bar.replaceChildren(); bar.hidden = true; return; }
    bar.hidden = false;
    const ids = [...selected];
    const items = data[tab].filter(r => selected.has(r.id));
    const acts = [h('b', null, `${n} seleccionado(s)`)];
    if (tab === 'structures') {
      acts.push(h('a', { class: 'btn sm primary', href: `#/analysis?ids=${ids.join(',')}` }, icon('stereo', 16), 'Estereograma'));
      acts.push(h('a', { class: 'btn sm', href: `#/analysis?ids=${ids.join(',')}&tab=focal` }, 'Mecanismo focal'));
    }
    if (tab === 'stops') acts.push(h('a', { class: 'btn sm primary', href: `#/analysis?stops=${ids.join(',')}` }, icon('stereo', 16), 'Analizar'));
    if (tab === 'structures' || tab === 'samples' || tab === 'photos') acts.push(h('button', { class: 'btn sm', onclick: async () => {
      const s = await pickStop('Mover a la parada…');
      if (s === undefined) return;
      for (const r of items) {
        if (tab === 'photos') { r.stopId = s?.id || null; r.parentType = s ? 'stop' : null; r.parentId = s?.id || null; await db.put('photos', r); }
        else await moveToStop(STORE[tab], r, s?.id);
      }
      toast(`${items.length} registro(s) movidos a ${s ? s.code : 'sin parada'}`); go(location.hash);
    } }, 'Mover a parada'));
    if (tab !== 'photos') acts.push(h('button', { class: 'btn sm', onclick: async () => {
      const tag = prompt('Etiqueta a agregar (ej. "dominio-norte", "revisar"):');
      if (!tag) return;
      for (const r of items) { r.tags = [...new Set([...(r.tags || []), tag.trim()])]; await db.put(STORE[tab], r); }
      toast('Etiqueta agregada'); draw();
    } }, '+ Etiqueta'));
    if (tab === 'stops' && n >= 2) acts.push(h('button', { class: 'btn sm', onclick: async () => {
      const sorted = items.sort((a, b) => a.datetime - b.datetime);
      if (!confirm(`¿Unir ${n} paradas en ${sorted[0].code}? Las estructuras, muestras y fotos de las demás pasarán a ${sorted[0].code} y las demás paradas se eliminarán.`)) return;
      await mergeStops(sorted[0], sorted.slice(1));
      toast(`Paradas unidas en ${sorted[0].code}`); go('#/data?tab=stops');
    } }, 'Unir paradas'));
    acts.push(h('button', { class: 'btn sm danger', onclick: async () => {
      if (!confirm(`¿Eliminar ${n} registro(s)?${tab === 'stops' ? ' También se eliminarán sus estructuras, muestras y fotos.' : ''} Quedarán 30 días en la papelera (Más › Respaldos).`)) return;
      for (const id of ids) {
        if (tab === 'stops') await deleteStop(id);
        else if (tab === 'structures') await deleteStructure(id);
        else if (tab === 'samples') await deleteSample(id);
        else await db.del('photos', id);
      }
      toast('Eliminado'); go(location.hash);
    } }, icon('trash', 16), 'Eliminar'));
    acts.push(h('button', { class: 'btn sm', onclick: () => { selected.clear(); draw(); } }, 'Limpiar'));
    bar.replaceChildren(...acts);
  }

  const tabs = segmented([
    { value: 'stops', label: `Paradas (${data.stops.length})` },
    { value: 'structures', label: `Estructuras (${data.structures.length})` },
    { value: 'samples', label: `Muestras (${data.samples.length})` },
    { value: 'photos', label: `Fotos (${data.photos.length})` },
  ], tab, v => { tab = v; selected.clear(); history.replaceState(null, '', `#/data?tab=${v}`); draw(); });
  draw();
  return h('div', { class: 'page wide' },
    h('div', { class: 'page-head' }, h('h1', null, 'Datos'), h('a', { class: 'btn sm', href: '#/io' }, icon('download', 16), 'Exportar')),
    h('div', { class: 'tabs-scroll' }, tabs), search, bar, body);
}
