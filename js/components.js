import * as db from './db.js';
import { S, typeById } from './state.js';
import { h, icon, objURL, field } from './ui.js';
import { structValue, utmOf, parseDeg } from './fmt.js';
import { gps } from './gps.js';
import { fromUTM, utmZoneOf } from './geo.js';
import { lineVec, poleVec, faultKinematics, striaVec } from './sg.js';
import { tr, trv } from './i18n.js';

// Coordenadas escritas a mano: UTM, o lat/lon en grados decimales o grados-minutos-segundos.
// Recuerda el sistema, huso y hemisferio de la última vez, para ingresar varias seguidas.
const lastCoord = { sys: 'utm', zone: null, hemi: null };
export function coordFields(initial = null) {
  const ref = initial?.lat != null ? initial : gps.fix || (S.activeStop?.lat != null ? S.activeStop : null);
  const fixedZone = S.project?.utmZone && S.project.utmZone !== 'auto' ? +S.project.utmZone : null;
  const numIn = (ph, extra = {}) => h('input', { type: 'number', step: 'any', inputmode: 'decimal', placeholder: ph, ...extra });
  const txtIn = ph => h('input', { type: 'text', autocomplete: 'off', spellcheck: false, placeholder: ph });
  const sys = h('select', null, h('option', { value: 'utm' }, tr('UTM WGS84')), h('option', { value: 'll' }, tr('Lat/Lon WGS84')));
  const zone = numIn('19', { min: 1, max: 60 });
  const hemi = h('select', null, h('option', { value: 'S' }, tr('Sur')), h('option', { value: 'N' }, tr('Norte')));
  const E = numIn(tr('Este (m)')), N = numIn(tr('Norte (m)')), alt = numIn(tr('m s.n.m.'));
  const lat = txtIn('-23.58 · 23 34 48 S'), lon = txtIn('-69.48 · 69 28 48 W');
  sys.value = lastCoord.sys;
  zone.value = lastCoord.zone || fixedZone || (ref ? utmZoneOf(ref.lon) : 19);
  hemi.value = lastCoord.hemi || (ref ? (ref.lat < 0 ? 'S' : 'N') : 'S');
  if (initial?.lat != null) {
    const u = utmOf(initial.lat, initial.lon);
    zone.value = u.zone; hemi.value = u.south ? 'S' : 'N'; E.value = Math.round(u.E); N.value = Math.round(u.N);
    lat.value = initial.lat.toFixed(7); lon.value = initial.lon.toFixed(7);
    if (initial.alt != null) alt.value = Math.round(initial.alt);
  }
  const utmBox = h('div', { class: 'grid2' }, field(tr('Huso'), zone), field(tr('Hemisferio'), hemi), field(tr('Este (m)'), E), field(tr('Norte (m)'), N));
  const llBox = h('div', null, h('div', { class: 'grid2' }, field(tr('Latitud'), lat), field(tr('Longitud'), lon)),
    h('small', { class: 'hint' }, tr('Grados decimales (-23.58) o grados, minutos y segundos (23 34 48.0 S).')));
  const drawSys = () => { utmBox.hidden = sys.value !== 'utm'; llBox.hidden = sys.value === 'utm'; };
  sys.addEventListener('change', drawSys);
  drawSys();
  return {
    el: h('div', { class: 'coord-fields' }, field(tr('Sistema'), sys), utmBox, llBox, field(tr('Altitud (opcional)'), alt)),
    value() {
      const a = alt.value === '' ? null : parseFloat(alt.value);
      let ll;
      if (sys.value === 'utm') {
        const z = parseInt(zone.value, 10), e = parseFloat(E.value), n = parseFloat(N.value);
        // Este fuera de 100–900 km o Norte negativo: casi siempre Este y Norte invertidos o un dígito de más/menos.
        if (!(z >= 1 && z <= 60) || isNaN(e) || isNaN(n) || e < 100000 || e > 900000 || n < 0 || n > 10000000) return null;
        ll = fromUTM(z, hemi.value === 'S', e, n);
        lastCoord.zone = z; lastCoord.hemi = hemi.value;
      } else {
        const la = parseDeg(lat.value, 'N', 'S'), lo = parseDeg(lon.value, 'E', 'W');
        if (la == null || lo == null || Math.abs(la) > 90 || Math.abs(lo) > 180) return null;
        ll = { lat: la, lon: lo };
      }
      lastCoord.sys = sys.value;
      return { lat: ll.lat, lon: ll.lon, alt: a == null || isNaN(a) ? null : a };
    },
  };
}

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
      h('span', null, h('b', null, sm.code), ' ', h('span', { class: 'muted' }, trv(sm.type) || '')),
      (sm.lithology || sm.description) && h('small', { class: 'muted ellipsis' }, [sm.lithology, sm.description].filter(Boolean).join(' · '))),
    h('span', { class: 'row-side muted' }, S.mode === 'lab' && sm.results?.length ? `${sm.results.length} res.` : ''));
}

export function photoGrid(photos) {
  if (!photos.length) return null;
  return h('div', { class: 'photo-grid' }, photos.map(p => h('a', { href: '#/photo/' + p.id, class: 'thumb' },
    h('img', { src: objURL(p.thumb || p.blob), loading: 'lazy', alt: p.caption || tr('foto') }),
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
    h('option', { value: '' }, tr('— Sin parada —')),
    stops.map(s => h('option', { value: s.id }, `${s.code}${s.title ? ' · ' + s.title : ''}`)));
}

export function legend(items) {
  return h('div', { class: 'legend' }, items.map(it => h('span', { class: 'legend-item' },
    h('i', { class: 'sw ' + (it.shape || ''), style: { '--c': it.color } }), it.label)));
}

export function notFound(msg) {
  return h('div', { class: 'page' }, h('div', { class: 'empty' }, h('p', null, msg), h('a', { class: 'btn', href: '#/' }, tr('Ir a la libreta'))));
}
