import * as db from './db.js';
import { S, typeById } from './state.js';
import { h, icon, objURL } from './ui.js';
import { structValue } from './fmt.js';
import { lineVec, poleVec, faultKinematics, striaVec } from './sg.js';

export function structRow(st) {
  const t = typeById(st.typeId);
  return h('a', { class: 'row', href: '#/structure/' + st.id },
    h('i', { class: 'dot', style: { '--c': t.color } }),
    h('span', { class: 'row-main' },
      h('span', null, h('b', null, t.abbr), ' ', h('span', { class: 'mono' }, structValue(st))),
      !!(st.note || st.tags?.length) && h('small', { class: 'muted ellipsis' }, [st.note, ...(st.tags || []).map(x => '#' + x)].filter(Boolean).join(' '))),
    h('span', { class: 'row-side muted' }, st.num != null ? '#' + st.num : ''));
}

export function sampleRow(sm) {
  return h('a', { class: 'row', href: '#/sample/' + sm.id },
    h('span', { class: 'row-icon' }, icon('rock', 18)),
    h('span', { class: 'row-main' },
      h('span', null, h('b', null, sm.code), ' ', h('span', { class: 'muted' }, sm.type || '')),
      (sm.lithology || sm.description) && h('small', { class: 'muted ellipsis' }, [sm.lithology, sm.description].filter(Boolean).join(' · '))),
    h('span', { class: 'row-side muted' }, S.mode === 'lab' && sm.results?.length ? `${sm.results.length} res.` : ''));
}

export function photoGrid(photos) {
  if (!photos.length) return null;
  return h('div', { class: 'photo-grid' }, photos.map(p => h('a', { href: '#/photo/' + p.id, class: 'thumb' },
    h('img', { src: objURL(p.thumb || p.blob), loading: 'lazy', alt: p.caption || 'foto' }),
    p.parentType && p.parentType !== 'stop' && h('span', { class: 'thumb-tag' }, p.parentType === 'structure' ? 'E' : 'M'))));
}

export function structureLayers(structs, { planesAs = 'gc', striae = true, emphasize } = {}) {
  const layers = [];
  for (const st of structs) {
    const t = typeById(st.typeId);
    const op = emphasize && emphasize !== st.id ? 0.35 : 1;
    if (st.geom === 'line') {
      if (st.trend != null) layers.push({ type: 'point', v: lineVec(st.trend, st.plunge), shape: 'square', color: t.color, r: 3, opacity: op });
      continue;
    }
    if (st.dipDir == null || st.dip == null) continue;
    if (planesAs !== 'pole') layers.push({ type: 'gc', dipDir: st.dipDir, dip: st.dip, color: t.color, width: st.geom === 'fault' ? 1.4 : 1, opacity: op });
    if (planesAs !== 'gc') layers.push({ type: 'point', v: poleVec(st.dipDir, st.dip), shape: 'circle', color: t.color, r: 2.8, opacity: op });
    if (st.geom === 'fault' && striae) {
      const L = striaVec(st);
      if (!L) continue;
      layers.push({ type: 'point', v: L, shape: 'diamond', color: t.color, r: 2.4, opacity: op });
      const k = faultKinematics(st);
      if (k && !k.error) layers.push({ type: 'arrow', v: L, u: k.u, color: t.color });
    }
  }
  return layers;
}

export async function stopOptions() {
  const stops = await db.where('stops', 'projectId', S.project.id);
  return stops.sort((a, b) => (b.datetime || 0) - (a.datetime || 0));
}
export async function stopSelect(value, onChange) {
  const stops = await stopOptions();
  return h('select', { value: value || '', onchange: e => onChange(e.target.value || null, stops.find(s => s.id === e.target.value)) },
    h('option', { value: '' }, '— Sin parada —'),
    stops.map(s => h('option', { value: s.id }, `${s.code}${s.title ? ' · ' + s.title : ''}`)));
}

export function legend(items) {
  return h('div', { class: 'legend' }, items.map(it => h('span', { class: 'legend-item' },
    h('i', { class: 'sw ' + (it.shape || ''), style: { '--c': it.color } }), it.label)));
}

export function notFound(msg) {
  return h('div', { class: 'page' }, h('div', { class: 'empty' }, h('p', null, msg), h('a', { class: 'btn', href: '#/' }, 'Ir a la libreta')));
}
