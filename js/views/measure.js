import * as db from '../db.js';
import { S, typeById, visibleTypes, saveSettings, setActiveStop, nextStructureNum, deleteStructure } from '../state.js';
import { h, s, icon, field, chipGroup, segmented, sheet, toast, vibrate, attrsEditor } from '../ui.js';
import { fmtPlane, fmtPlaneAlt, fmtLine, parsePlane, parseLine, PLANE_FORMATS, p3, SENSE_LABEL, structValue, fmtUTM } from '../fmt.js';
import { norm360, faultKinematics, lineOffPlane, vecLine, angle } from '../sg.js';
import { startOrientation, onOrientationStatus, ori, reading, planeFromZ, lineFromY, needsPermission, phoneHeading } from '../sensors.js';
import { freshFix } from '../gps.js';
import { haversine } from '../geo.js';
import { stereoPlot } from '../stereonet.js';
import { structureLayers, structRow, stopSelect, stopOptions, coordFields } from '../components.js';
import { openCamera } from '../camera.js';
import { quickStop } from './field.js';
import { tr, LOCALE } from '../i18n.js';

const r1 = v => v == null || isNaN(v) ? '' : String(Math.round(v * 10) / 10);
const num = (inp, min, max) => { const v = parseFloat(String(inp.value).replace(',', '.')); return isNaN(v) || v < min || v > max ? null : v; };

export function typePicker(value, onChange, { compact = false } = {}) {
  return chipGroup(visibleTypes().map(t => ({ value: t.id, label: compact ? t.abbr : `${t.abbr} · ${t.name}`, title: t.name, color: t.color })), value, onChange, { className: 'type-chips' + (compact ? ' compact' : '') });
}

function planeInputs(st, changed) {
  const fmt = S.settings.planeFormat;
  const ph = fmt === 'quad' ? 'N30E/45SE' : fmt === 'rhr' ? '030/45' : '120/45';
  const notation = h('input', { class: 'mono big-input', value: st.dipDir != null ? fmtPlane(st.dipDir, st.dip) : '', placeholder: ph, autocapitalize: 'characters', autocomplete: 'off', spellcheck: 'false' });
  const dd = h('input', { type: 'number', min: 0, max: 360, step: 'any', inputmode: 'decimal', value: r1(st.dipDir) });
  const dip = h('input', { type: 'number', min: 0, max: 90, step: 'any', inputmode: 'decimal', value: r1(st.dip) });
  const alt = h('div', { class: 'muted mono small' });
  const sync = () => { alt.textContent = st.dipDir != null ? fmtPlaneAlt(st.dipDir, st.dip) : ''; };
  notation.addEventListener('input', () => {
    const p = parsePlane(notation.value);
    notation.classList.toggle('bad', !!notation.value.trim() && !p);
    if (p) { st.dipDir = p.dipDir; st.dip = p.dip; dd.value = r1(p.dipDir); dip.value = r1(p.dip); sync(); changed(); }
  });
  const fromNums = () => {
    const a = num(dd, 0, 360), b = num(dip, 0, 90);
    if (a == null || b == null) return;
    st.dipDir = norm360(a); st.dip = b;
    notation.value = fmtPlane(st.dipDir, st.dip); notation.classList.remove('bad');
    sync(); changed();
  };
  dd.addEventListener('input', fromNums);
  dip.addEventListener('input', fromNums);
  sync();
  return h('div', { class: 'vals' },
    field(tr('Plano — {0}', PLANE_FORMATS[fmt]), notation, tr('También acepta N30E/45SE, NS/60E o 120/45')),
    h('div', { class: 'grid2' }, field(tr('Dirección de manteo'), dd), field(tr('Manteo'), dip)), alt);
}

function lineInputs(st, changed, keys = ['trend', 'plunge'], label = tr('Línea — azimut/inmersión')) {
  const [kt, kp] = keys;
  const notation = h('input', { class: 'mono big-input', value: st[kt] != null ? fmtLine(st[kt], st[kp]) : '', placeholder: '210/30', autocomplete: 'off', inputmode: 'text' });
  const trIn = h('input', { type: 'number', min: 0, max: 360, step: 'any', inputmode: 'decimal', value: r1(st[kt]) });
  const pl = h('input', { type: 'number', min: 0, max: 90, step: 'any', inputmode: 'decimal', value: r1(st[kp]) });
  notation.addEventListener('input', () => {
    const l = parseLine(notation.value);
    notation.classList.toggle('bad', !!notation.value.trim() && !l);
    if (l) { st[kt] = l.trend; st[kp] = l.plunge; trIn.value = r1(l.trend); pl.value = r1(l.plunge); changed(); }
  });
  const fromNums = () => {
    const a = num(trIn, 0, 360), b = num(pl, 0, 90);
    if (a == null || b == null) return;
    st[kt] = norm360(a); st[kp] = b; notation.value = fmtLine(st[kt], st[kp]); changed();
  };
  trIn.addEventListener('input', fromNums);
  pl.addEventListener('input', fromNums);
  return h('div', { class: 'vals' }, field(label, notation), h('div', { class: 'grid2' }, field(tr('Azimut'), trIn), field(tr('Inmersión'), pl)));
}

function faultInputs(st, changed) {
  const box = h('div', { class: 'fault-box' });
  const info = h('div', { class: 'kin' });
  const updateInfo = () => {
    const parts = [];
    if (st.dipDir != null && st.striaTrend != null) {
      const off = lineOffPlane(st.dipDir, st.dip, st.striaTrend, st.striaPlunge);
      if (off > 12) parts.push(h('div', { class: 'warn-text' }, tr('La estría está {0}° fuera del plano: se proyectará sobre él. Revisa la medición.', Math.round(off))));
    }
    const k = faultKinematics(st);
    if (k?.error) parts.push(h('div', { class: 'warn-text' }, k.error));
    else if (k) {
      const P = vecLine(k.P), T = vecLine(k.T);
      parts.push(h('div', null, h('b', null, k.label), tr(' · pitch {0}°', Math.round(k.rake))),
        h('div', { class: 'mono small' }, `P ${fmtLine(P.trend, P.plunge)}   T ${fmtLine(T.trend, T.plunge)}`));
    } else if (st.dipDir != null) parts.push(h('div', { class: 'muted small' }, tr('Agrega estría y sentido para calcular ejes P/T y el mecanismo focal.')));
    info.replaceChildren(...parts);
  };
  let mode = st.rake != null && st.striaTrend == null ? 'pitch' : 'stria';
  const striaBox = h('div');
  const drawStria = () => {
    if (mode === 'stria') {
      striaBox.replaceChildren(lineInputs(st, () => { st.rake = null; changed(); updateInfo(); }, ['striaTrend', 'striaPlunge'], tr('Estría — azimut/inmersión')));
    } else {
      const rk = h('input', { type: 'number', min: 0, max: 180, step: 'any', inputmode: 'decimal', value: r1(st.rake) });
      rk.addEventListener('input', () => { const v = num(rk, 0, 180); if (v == null) return; st.rake = v; st.striaTrend = st.striaPlunge = null; changed(); updateInfo(); });
      striaBox.replaceChildren(field(tr('Pitch (rake) 0–180°, medido desde el rumbo RHR'), rk,
        st.dipDir != null ? tr('Rumbo RHR {0}°: 0° = horizontal hacia el rumbo, 90° = máxima pendiente', p3(st.dipDir - 90)) : ''));
    }
  };
  drawStria();
  box.append(
    segmented([{ value: 'stria', label: tr('Estría az/inm') }, { value: 'pitch', label: tr('Pitch') }], mode, v => { mode = v; drawStria(); }),
    striaBox,
    field(tr('Sentido de movimiento'), chipGroup([...Object.entries(SENSE_LABEL).map(([value, label]) => ({ value, label })), { value: '', label: tr('No determinado') }], st.sense || '', v => { st.sense = v || null; changed(); updateInfo(); })),
    field(tr('Confianza del indicador'), chipGroup(['cierta', 'probable', 'supuesta'].map(v => ({ value: v, label: tr(v) })), st.confidence || '', v => { st.confidence = v; changed(); })),
    info);
  updateInfo();
  return { el: box, updateInfo };
}

// Formulario reutilizable para crear/editar una estructura. Modifica `st` en sitio.
export function structureForm(st, { onChange = () => {}, showTypes = true } = {}) {
  const root = h('div', { class: 'sform' });
  const draw = () => {
    const t = typeById(st.typeId);
    st.geom = t.geom;
    let fault = null;
    const changed = () => { onChange(); fault && fault.updateInfo(); };
    const parts = [];
    if (showTypes) parts.push(h('div', { class: 'field' },
      h('span', { class: 'field-label' }, tr('Tipo: '), h('span', { class: 'type-name' }, h('i', { class: 'dot', style: { '--c': t.color } }), ` ${t.abbr} · ${t.name}`)),
      typePicker(st.typeId, id => { st.typeId = id; st.geom = typeById(id).geom; onChange(); draw(); }, { compact: true })));
    if (st.geom === 'line') parts.push(lineInputs(st, changed));
    else {
      parts.push(planeInputs(st, changed));
      if (st.geom === 'fault') { fault = faultInputs(st, onChange); parts.push(fault.el); }
    }
    root.replaceChildren(...parts);
  };
  draw();
  return root;
}

export function structureValid(st) {
  if (st.geom === 'line') return st.trend != null && st.plunge != null;
  return st.dipDir != null && st.dip != null;
}

export async function saveNewStructure(st) {
  const fix = freshFix(120000);
  st.projectId = S.project.id;
  st.num = await nextStructureNum();
  st.datetime = st.datetime || Date.now();
  if (fix && st.lat == null && st.locSource !== 'stop') Object.assign(st, { lat: fix.lat, lon: fix.lon, alt: fix.alt, acc: fix.acc, locSource: 'gps' });
  if (st.method === 'sensor') st.declination = +S.project.declination || 0;
  st.tags = st.tags || [];
  st.attrs = Object.fromEntries(Object.entries(st.attrs || {}).filter(([, v]) => v !== ''));
  if (S.settings.currentType !== st.typeId) { S.settings.currentType = st.typeId; saveSettings(); }
  return db.put('structures', st);
}

let lastLocMode = 'gps';   // se recuerda mientras la app está abierta (para ingresar varias mediciones seguidas)
export async function openStructureSheet(draft, { onSaved, onClose, title } = {}) {
  const st = { attrs: {}, tags: [], ...draft };
  if (!st.typeId) st.typeId = S.settings.currentType || 'S0';
  st.geom = typeById(st.typeId).geom;
  const stopSel = await stopSelect(st.stopId, id => { st.stopId = id; });
  const note = h('textarea', { rows: 2, placeholder: tr('Nota rápida (opcional)'), value: st.note || '' });
  note.addEventListener('input', () => { st.note = note.value; });
  const extra = h('div');
  const drawExtra = () => extra.replaceChildren(attrsEditor(st.attrs, [...(typeById(st.typeId).fields || [])], () => {}));
  drawExtra();
  const form = structureForm(st, { onChange: drawExtra });
  // Ubicación, solo en el ingreso manual: mi GPS, coordenadas escritas (p. ej. mediciones de otra persona,
  // sin crear paradas) o la de la parada. El mapa y las exportaciones usan la propia o, si no tiene, la de la parada.
  const manualLoc = st.method === 'manual';
  let locMode = lastLocMode, coords = null, locBox = null;
  if (manualLoc) {
    coords = coordFields();
    const f = freshFix(120000);
    const gpsInfo = h('div', { class: 'muted small mono' }, f ? `${fmtUTM(f.lat, f.lon)}  ±${Math.round(f.acc)} m` : tr('Sin posición GPS: queda con la ubicación de la parada.'));
    const stopInfo = h('div', { class: 'muted small' }, tr('En el mapa se muestra en la posición de su parada.'));
    const drawLoc = () => { gpsInfo.hidden = locMode !== 'gps'; coords.el.hidden = locMode !== 'manual'; stopInfo.hidden = locMode !== 'stop'; };
    locBox = h('div', { class: 'field' }, h('span', { class: 'field-label' }, tr('Ubicación')),
      h('div', { class: 'stack-s' }, segmented([{ value: 'gps', label: tr('Mi GPS') }, { value: 'manual', label: tr('Coordenadas') }, { value: 'stop', label: tr('De la parada') }], locMode, v => { locMode = lastLocMode = v; drawLoc(); }),
        gpsInfo, coords.el, stopInfo));
    drawLoc();
  }

  return sheet(title || (st.method === 'sensor' ? tr('Guardar medición') : tr('Nueva estructura')), api => {
    const save = async withPhoto => {
      if (!structureValid(st)) { toast(tr('Falta el valor de la medición')); return; }
      if (manualLoc && locMode === 'manual') {
        const v = coords.value();
        if (!v) { toast(tr('Coordenadas no válidas')); return; }
        Object.assign(st, { lat: v.lat, lon: v.lon, alt: v.alt, acc: null, locSource: 'manual' });
      } else if (manualLoc && locMode === 'stop') Object.assign(st, { lat: null, lon: null, alt: null, acc: null, locSource: 'stop' });
      const rec = await saveNewStructure(st);
      api.close();
      const stop = rec.stopId ? await db.get('stops', rec.stopId) : null;
      const label = `${typeById(rec.typeId).abbr} ${structValue(rec)}`;
      toast(`#${rec.num} ${label}${stop ? ' → ' + stop.code : ''}`, {
        action: tr('Deshacer'), onAction: async () => { await deleteStructure(rec.id); toast(tr('Medición eliminada')); onSaved && onSaved(null); },
      });
      onSaved && onSaved(rec);
      if (withPhoto) openCamera({ stopId: rec.stopId, stopCode: stop?.code, parentType: 'structure', parentId: rec.id, extra: `${typeById(rec.typeId).name} ${structValue(rec)}`, title: tr('Foto · #{0} {1}', rec.num, label) });
    };
    return h('div', { class: 'stack' },
      form,
      field(tr('Nota'), note),
      locBox,
      h('details', { class: 'more' }, h('summary', null, tr('Más datos (parada, campos del tipo, atributos)')),
        field(tr('Parada'), stopSel), extra),
      h('div', { class: 'btn-row sticky-actions' },
        h('button', { class: 'btn', onclick: () => api.close() }, tr('Cancelar')),
        h('button', { class: 'btn', onclick: () => save(true) }, icon('camera', 18), tr('Guardar + foto')),
        h('button', { class: 'btn primary', onclick: () => save(false) }, icon('check', 18), tr('Guardar'))));
  }, { onClose });
}

export async function viewMeasure() {
  const decl = +S.project.declination || 0;
  let stop = S.activeStop;
  let typeId = S.settings.currentType;
  if (!typeById(typeId) || !visibleTypes().some(t => t.id === typeId)) typeId = visibleTypes()[0]?.id || 'S0';
  let held = null, faultPlane = null, stableSince = 0, autoRef = null, sheetOpen = false, tickN = 0;
  let recent = [];

  const geom = () => typeById(typeId).geom;
  const lineMode = () => geom() === 'line' || (geom() === 'fault' && !!faultPlane);

  const big = h('div', { class: 'm-big mono' }, '—');
  const sub = h('div', { class: 'm-sub mono muted' });
  const hint = h('div', { class: 'm-hint' });
  const stabFill = h('i');
  const stab = h('div', { class: 'm-stab', title: tr('Estabilidad') }, stabFill);
  const stabTxt = h('span', { class: 'muted small' });
  // Brújula de referencia: dónde queda el norte respecto del teléfono. Solo orienta; no se guarda con la medición.
  const rose = s('g', null,
    s('circle', { cx: 24, cy: 24, r: 21, fill: 'none', stroke: 'currentColor', 'stroke-opacity': 0.35, 'stroke-width': 1.5 }),
    ...[45, 90, 135, 180, 225, 270, 315].map(a => s('line', { x1: 24, y1: 3.5, x2: 24, y2: a % 90 ? 6.5 : 8, stroke: 'currentColor', 'stroke-opacity': a % 90 ? 0.35 : 0.6, 'stroke-width': 1.3, transform: `rotate(${a} 24 24)` })),
    s('text', { x: 24, y: 8.6, 'text-anchor': 'middle', 'dominant-baseline': 'central', 'font-size': 8.5, 'font-weight': 800, fill: '#dc2626' }, 'N'),
    s('path', { d: 'M24 13 L27 24 L21 24 Z', fill: '#dc2626' }),
    s('path', { d: 'M24 37 L27 24 L21 24 Z', fill: 'currentColor', 'fill-opacity': 0.35 }),
    s('circle', { cx: 24, cy: 24, r: 1.8, fill: 'currentColor' }));
  const roseVal = h('b');
  const compass = h('div', { class: 'm-compass off', title: tr('Brújula de referencia: muestra el norte respecto del teléfono. No se guarda con la medición.') },
    s('svg', { viewBox: '0 0 48 48', 'aria-hidden': 'true' }, rose),
    h('span', { class: 'm-compass-txt' }, roseVal, h('small', { class: 'muted' }, tr('rumbo del teléfono'))));
  const DIR8 = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  function drawCompass() {
    const r = reading(250);
    const hd = r && r.absolute ? phoneHeading(r.y, r.z, decl) : null;
    compass.classList.toggle('off', hd == null);
    rose.setAttribute('transform', `rotate(${hd == null ? 0 : -hd} 24 24)`);
    roseVal.textContent = hd == null ? tr('sin norte') : `${p3(hd)}° ${DIR8[Math.round(hd / 45) % 8]}`;
  }
  const mini = h('div', { class: 'm-mini' });
  const sensorBox = h('div', { class: 'm-sensor' });
  const distBox = h('div');
  const recentBox = h('div', { class: 'list' });
  const stopChip = h('button', { class: 'stop-chip', onclick: chooseStop });
  const holdBtn = h('button', { class: 'btn', onclick: toggleHold });
  const lastBox = h('div', { class: 'm-last', hidden: true });
  const fieldMode = S.mode === 'field';
  // En Terreno, "+ Parada" abre la hoja rápida sin salir de Medir.
  const newStop = e => {
    if (!fieldMode) return;
    e?.preventDefault();
    quickStop({ onDone: s => { stop = s; drawStopChip(); refreshRecent(); drawDistance(); } });
  };
  const skipStria = h('button', { class: 'btn', onclick: () => finishFault(null) }, tr('Sin estría'));
  const resetFault = h('button', { class: 'btn', onclick: () => { faultPlane = null; updateHint(); } }, tr('Repetir plano'));

  const typeName = h('span', { class: 'type-name' });
  const types = typePicker(typeId, id => {
    typeId = id; faultPlane = null;
    S.settings.currentType = id; saveSettings();
    updateHint();
  }, { compact: true });

  function drawStopChip() {
    stopChip.replaceChildren(icon('pin', 16), stop ? h('span', null, tr('Parada '), h('b', null, stop.code)) : h('span', null, tr('Sin parada activa')), icon('edit', 14));
    stopChip.classList.toggle('warn', !stop);
  }
  function toggleHold() {
    held = held ? null : reading(S.settings.avgMs);
    drawHold();
  }
  function drawHold() {
    holdBtn.replaceChildren(icon(held ? 'play' : 'pause', 18), held ? tr('Soltar') : tr('Retener'));
    holdBtn.classList.toggle('on', !!held);
  }
  function updateHint() {
    const t = typeById(typeId);
    let msg;
    if (t.geom === 'line') msg = tr('Apoya el borde largo del teléfono sobre la lineación ({0}), con la parte superior hacia donde inclina.', t.name);
    else if (t.geom === 'fault' && !faultPlane) msg = tr('Paso 1/2: apoya el dorso del teléfono sobre el plano de falla y captura.');
    else if (t.geom === 'fault') msg = tr('Paso 2/2: plano {0} ✓ — apoya el borde largo sobre la estría y captura.', fmtPlane(faultPlane.dipDir, faultPlane.dip));
    else msg = tr('Apoya el dorso del teléfono sobre el plano ({0}) y captura.', t.name);
    hint.textContent = msg;
    typeName.replaceChildren(h('i', { class: 'dot', style: { '--c': t.color } }), ` ${t.abbr} · ${t.name}`);
    skipStria.hidden = !(t.geom === 'fault' && faultPlane);
    resetFault.hidden = skipStria.hidden;
  }
  async function refreshRecent() {
    const list = stop ? await db.where('structures', 'stopId', stop.id) : [];
    list.sort((a, b) => (b.num || 0) - (a.num || 0));
    recentBox.replaceChildren(...(list.length ? list.slice(0, 12).map(structRow) : [h('p', { class: 'muted small pad-s' }, stop ? tr('Aún no hay mediciones en esta parada.') : tr('Las mediciones sin parada quedan sueltas; puedes asignarlas después.'))]));
    recent = list;
  }
  function drawSensor() {
    const st = ori.status;
    const r = reading(500);
    if (st === 'on' && r && !r.absolute) sensorBox.replaceChildren(h('div', { class: 'banner warn' }, ori.ios
      ? tr('Para fijar el norte en el iPhone, deja el teléfono horizontal (pantalla hacia arriba) un par de segundos. Mientras tanto el manteo es válido, pero el azimut no.')
      : tr('El navegador no entrega orientación absoluta (brújula): el manteo es válido, pero el azimut no. Usa Chrome en Android o activa la brújula.')));
    else if (st === 'on') sensorBox.replaceChildren();
    else if (st === 'waiting') sensorBox.replaceChildren(h('div', { class: 'banner' }, tr('Esperando sensores de orientación…')));
    else if (st === 'need-permission') sensorBox.replaceChildren(h('div', { class: 'banner' }, tr('Se necesita permiso para usar la brújula y el clinómetro. '), h('button', { class: 'btn sm primary', onclick: async () => { await startOrientation(); drawSensor(); } }, tr('Activar sensores'))));
    else sensorBox.replaceChildren(h('div', { class: 'banner warn' }, tr('Este dispositivo no entrega orientación (p. ej. computador). Usa el ingreso manual.')));
  }
  function drawDistance() {
    const fix = freshFix(30000);
    distBox.replaceChildren();
    if (!stop || stop.lat == null || !fix) return;
    const d = haversine(stop.lat, stop.lon, fix.lat, fix.lon);
    if (d > Math.max(150, fix.acc * 3)) distBox.append(h('div', { class: 'banner warn' }, tr('Estás a {0} de {1}. ', d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m', stop.code), h('a', { class: 'btn sm', href: '#/stop/new?ret=measure', onclick: newStop }, tr('+ Nueva parada aquí'))));
  }

  function tick() {
    tickN++;
    drawCompass();
    const r = held || reading(S.settings.avgMs);
    if (tickN % 8 === 1) { drawSensor(); drawDistance(); }
    if (!r) { big.textContent = '—'; sub.textContent = ''; stabFill.style.width = '0%'; stabTxt.textContent = ''; return; }
    let layers = structureLayers(recent, { planesAs: 'gc' }).map(l => ({ ...l, opacity: 0.3 }));
    if (lineMode()) {
      const l = lineFromY(r.y, decl);
      big.textContent = fmtLine(l.trend, l.plunge);
      sub.textContent = tr('azimut {0}°  ·  inmersión {1}°', p3(l.trend), Math.round(l.plunge));
      if (faultPlane) layers.push({ type: 'gc', dipDir: faultPlane.dipDir, dip: faultPlane.dip, color: '#dc2626', width: 1.6 });
      layers.push({ type: 'point', trend: l.trend, plunge: l.plunge, shape: 'square', color: '#111827', r: 4 });
    } else {
      const p = planeFromZ(r.z, decl);
      big.textContent = fmtPlane(p.dipDir, p.dip);
      sub.textContent = fmtPlaneAlt(p.dipDir, p.dip);
      layers.push({ type: 'gc', dipDir: p.dipDir, dip: p.dip, color: typeById(typeId).color, width: 2.2 });
      layers.push({ type: 'point', trend: p.dipDir + 180, plunge: 90 - p.dip, shape: 'circle', color: typeById(typeId).color, r: 3.5 });
    }
    const q = Math.max(0, Math.min(1, 1 - r.stability / 4));
    stabFill.style.width = Math.round(q * 100) + '%';
    stab.dataset.q = q > 0.8 ? 'ok' : q > 0.5 ? 'mid' : 'bad';
    stabTxt.textContent = held ? 'retenido' : `±${r.stability.toFixed(1)}°`;
    if (tickN % 2 === 0) mini.replaceChildren(stereoPlot(layers, { size: 170, net: S.settings.net, ticks: true }));
    if (S.settings.autoCapture && !held && !sheetOpen) {
      if (r.stability < 0.7 && (!autoRef || angle(lineMode() ? r.y : r.z, autoRef) > 12)) {
        stableSince = stableSince || performance.now();
        if (performance.now() - stableSince > 1500) { autoRef = lineMode() ? r.y : r.z; stableSince = 0; capture(); }
      } else stableSince = 0;
    }
  }

  // Terreno: la medición del sensor se guarda al capturar, sin ventana; queda "Deshacer" y la franja de la última.
  async function quickSave(draft) {
    const st = { attrs: {}, tags: [], ...draft };
    st.geom = typeById(st.typeId).geom;
    const rec = await saveNewStructure(st);
    const label = `${typeById(rec.typeId).abbr} ${structValue(rec)}`;
    big.classList.remove('saved'); void big.offsetWidth; big.classList.add('saved');
    toast(`#${rec.num} ${label}${stop ? ' → ' + stop.code : ''}`, { action: tr('Deshacer'), onAction: () => undo(rec) });
    drawLast(rec);
    refreshRecent();
  }
  async function undo(rec) {
    await deleteStructure(rec.id);
    toast(tr('Medición eliminada'));
    lastBox.hidden = true;
    refreshRecent();
  }
  function drawLast(rec) {
    const t = typeById(rec.typeId);
    const save = () => db.put('structures', rec);
    const note = () => sheet(tr('Nota · #{0} {1}', rec.num, t.abbr), a => {
      const ta = h('textarea', { rows: 3, value: rec.note || '', placeholder: tr('Nota de la medición') });
      setTimeout(() => ta.focus(), 60);
      return h('div', { class: 'stack' }, ta, h('button', { class: 'btn primary block', onclick: async () => { rec.note = ta.value.trim(); await save(); a.close(); toast(tr('Nota guardada')); drawLast(rec); refreshRecent(); } }, icon('check', 18), tr('Guardar nota')));
    });
    lastBox.hidden = false;
    lastBox.replaceChildren(
      h('div', { class: 'm-last-head' },
        h('span', null, tr('Última: '), h('i', { class: 'dot', style: { '--c': t.color } }), ' ', h('b', null, `#${rec.num} ${t.abbr}`), ' ', h('span', { class: 'mono' }, structValue(rec))),
        h('div', { class: 'btn-row' },
          h('button', { class: 'btn sm', onclick: () => openCamera({ stopId: rec.stopId, stopCode: stop?.code, parentType: 'structure', parentId: rec.id, extra: `${t.name} ${structValue(rec)}`, title: tr('Foto · #{0} {1}', rec.num, t.abbr) }) }, icon('camera', 16), tr('Foto')),
          h('button', { class: 'btn sm', onclick: note }, icon('note', 16), rec.note ? tr('Editar nota') : tr('Nota')),
          h('button', { class: 'btn sm', onclick: () => undo(rec) }, tr('Deshacer')))),
      ...(rec.geom === 'fault' ? [h('div', { class: 'm-last-sense' }, h('span', { class: 'muted small' }, tr('Sentido:')),
        chipGroup(Object.entries(SENSE_LABEL).map(([value, label]) => ({ value, label })), rec.sense || '', async v => { rec.sense = v; await save(); refreshRecent(); }))] : []));
  }

  function openSheet(draft) {
    if (fieldMode && draft.method === 'sensor') return quickSave(draft);
    sheetOpen = true;
    openStructureSheet(draft, { onSaved: () => refreshRecent(), onClose: () => { sheetOpen = false; } });
  }
  function capture() {
    const r = held || reading(S.settings.avgMs);
    if (!r) return manual();
    vibrate(S.settings.vibrate ? 40 : 0);
    const base = { typeId, method: 'sensor', stability: Math.round(r.stability * 10) / 10, stopId: stop?.id || null };
    held = null; drawHold();
    if (geom() === 'line') return openSheet({ ...base, ...lineFromY(r.y, decl) });
    if (geom() === 'plane') return openSheet({ ...base, ...planeFromZ(r.z, decl) });
    if (!faultPlane) { faultPlane = { ...planeFromZ(r.z, decl), stability: r.stability }; updateHint(); return; }
    finishFault(lineFromY(r.y, decl));
  }
  function finishFault(l) {
    const d = { typeId, method: 'sensor', stopId: stop?.id || null, stability: Math.round((faultPlane?.stability || 0) * 10) / 10, dipDir: faultPlane.dipDir, dip: faultPlane.dip, striaTrend: l?.trend ?? null, striaPlunge: l?.plunge ?? null };
    faultPlane = null; updateHint();
    openSheet(d);
  }
  function manual() { openSheet({ typeId, method: 'manual', stopId: stop?.id || null }); }

  async function chooseStop() {
    const stops = await stopOptions();
    const api = sheet(tr('Parada activa'), a => h('div', { class: 'list' },
      h('a', { class: 'row', href: '#/stop/new?ret=measure', onclick: e => { a.close(); newStop(e); } }, icon('plus', 18), h('span', { class: 'row-main' }, h('b', null, tr('Nueva parada aquí')))),
      stops.map(s => h('button', { class: 'row' + (stop?.id === s.id ? ' on' : ''), onclick: async () => { stop = s; await setActiveStop(s); drawStopChip(); refreshRecent(); a.close(); } },
        h('span', { class: 'row-main' }, h('span', null, h('b', null, s.code), ' ', s.title || ''), h('small', { class: 'muted' }, new Date(s.datetime).toLocaleString(LOCALE))))),
      h('button', { class: 'row', onclick: async () => { stop = null; await setActiveStop(null); drawStopChip(); refreshRecent(); a.close(); } }, h('span', { class: 'row-main muted' }, tr('Medir sin parada')))));
    return api;
  }

  drawStopChip(); drawHold(); updateHint();
  await refreshRecent();
  await startOrientation();
  drawSensor();
  const offStatus = onOrientationStatus(drawSensor);
  const iv = setInterval(tick, 120);
  S.cleanup.push(() => { clearInterval(iv); offStatus(); });

  return h('div', { class: 'page measure' },
    h('div', { class: 'm-top' }, stopChip, h('a', { class: 'btn sm', href: '#/stop/new?ret=measure', onclick: newStop }, icon('plus', 16), tr('Parada'))),
    sensorBox, distBox,
    h('div', { class: 'm-panel card' },
      h('div', { class: 'm-read' }, big, sub, h('div', { class: 'm-stab-row' }, stab, stabTxt), compass),
      mini),
    h('div', { class: 'm-actions' },
      h('button', { class: 'btn primary xl capture', onclick: capture }, icon('target', 24), fieldMode ? tr('Capturar y guardar') : tr('Capturar')),
      h('div', { class: 'btn-row' }, holdBtn, h('button', { class: 'btn', onclick: manual }, icon('keyboard', 18), tr('Manual')), skipStria, resetFault)),
    lastBox,
    hint,
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, tr('Tipo: '), typeName), types),
    h('div', { class: 'sec-head' }, h('h3', null, stop ? tr('Mediciones en {0}', stop.code) : tr('Mediciones')), stop && h('a', { class: 'btn sm', href: '#/stop/' + stop.id }, tr('Ver parada'))),
    recentBox);
}
