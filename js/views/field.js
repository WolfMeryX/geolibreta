// Modo Terreno: inicio con un flujo fijo para capturar rápido en movimiento.
// Llegar → Nueva parada (GPS y código automáticos) → Medir · Foto · Muestra · Nota → Terminar y seguir.
import * as db from '../db.js';
import { S, peekCode, commitCode, setActiveStop, projectData, deleteStop, deleteSample, typeById } from '../state.js';
import { h, icon, field, chipGroup, sheet, toast, go, fmtTime, dayKey, vibrate, emptyState } from '../ui.js';
import { gps, onGPS, freshFix, createAverager } from '../gps.js';
import { haversine } from '../geo.js';
import { fmtUTM, structValue } from '../fmt.js';
import { openCamera } from '../camera.js';
import { backup } from '../backup.js';
import { isNative } from '../native.js';
import { tr, trv } from '../i18n.js';

const POINT_KINDS = ['Contacto', 'Estructura', 'Alteración', 'Mineralización', 'Observación'];
const distTxt = d => d > 1000 ? (d / 1000).toFixed(1) + ' km' : Math.round(d) + ' m';
const agoTxt = t => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? tr('recién creada') : m < 120 ? tr('hace {0} min', m) : tr('desde las ') + fmtTime(t); };

// Lectura GPS en vivo para las hojas rápidas (promedia mientras la hoja está abierta)
function gpsLive(avg) {
  const el = h('div', { class: 'loc-live fd-gps' });
  const draw = () => {
    const r = avg.result();
    if (!r) { el.replaceChildren(h('span', { class: 'muted' }, gps.error || tr('Esperando señal GPS…'))); return; }
    const q = r.acc <= 5 ? 'ok' : r.acc <= 15 ? 'mid' : 'bad';
    el.replaceChildren(h('div', { class: 'loc-row' }, h('span', { class: 'acc ' + q }, `±${Math.round(r.acc)} m`), h('span', { class: 'muted small' }, tr('{0} lectura{1}', r.nFix, r.nFix > 1 ? 's' : ''))),
      h('div', { class: 'mono small' }, fmtUTM(r.lat, r.lon)));
  };
  const off = onGPS(draw);
  draw();
  return { el, off };
}

// Nueva parada en una hoja: el GPS promedia mientras está abierta; se puede guardar en cualquier momento.
export function quickStop({ onDone } = {}) {
  const avg = createAverager();
  const live = gpsLive(avg);
  let info = null, saving = false;
  const codeIn = h('input', { class: 'mono', autocapitalize: 'characters', autocomplete: 'off' });
  peekCode('stop').then(r => { info = r; if (!codeIn.value) codeIn.value = r.code; });
  const unit = h('input', { placeholder: tr('Opcional'), autocomplete: 'off' });
  const api = sheet(tr('Nueva parada'), () => h('div', { class: 'stack' },
    live.el,
    h('div', { class: 'grid2' }, field(tr('Código'), codeIn), field(tr('Litología / unidad'), unit)),
    h('p', { class: 'muted small' }, tr('Mientras la hoja está abierta, el GPS sigue promediando. Puedes guardar cuando quieras.')),
    h('button', { class: 'btn primary xl', onclick: save }, icon('check'), tr('Guardar parada'))),
  { onClose: () => { avg.stop(); live.off(); } });
  async function save() {
    if (saving) return;
    const loc = avg.result() || freshFix(60000);
    if (!loc && !confirm(tr('Todavía no hay posición GPS. ¿Guardar la parada sin coordenadas? Podrás agregarlas después.'))) return;
    saving = true;
    info = info || await peekCode('stop');
    const stop = await db.put('stops', {
      projectId: S.project.id, code: codeIn.value.trim() || info.code,
      title: '', unit: unit.value.trim(), description: '', tags: [], attrs: {}, datetime: Date.now(),
      lat: loc?.lat ?? null, lon: loc?.lon ?? null, alt: loc?.alt ?? null, acc: loc?.acc ?? null, nFix: loc ? loc.nFix || 1 : 0, locSource: loc ? 'gps' : null,
    });
    if (stop.code === info.code) await commitCode('stop', info.n);
    await setActiveStop(stop);
    api.close();
    vibrate(S.settings.vibrate ? 30 : 0);
    toast(tr('Parada {0} creada y activa', stop.code));
    onDone ? onDone(stop) : go('#/');
  }
  return api;
}

// Muestra sin salir del flujo: código, tipo y una línea; los datos de laboratorio quedan para Gabinete.
export async function quickSample(stop, { onDone } = {}) {
  const { code, n } = await peekCode('sample');
  const sm = { projectId: S.project.id, code, stopId: stop?.id || null, type: S.settings.sampleTypes[0], analyses: [], results: [], structureIds: [], tags: [], attrs: {}, lab: {}, datetime: Date.now() };
  const codeIn = h('input', { class: 'mono', value: code, autocapitalize: 'characters', autocomplete: 'off' });
  const lith = h('input', { placeholder: tr('Litología o descripción corta (opcional)') });
  let busy = false;
  const save = async withPhoto => {
    if (busy) return;
    busy = true;
    const fix = freshFix(120000);
    if (fix) Object.assign(sm, { lat: fix.lat, lon: fix.lon, alt: fix.alt, acc: fix.acc });
    sm.code = codeIn.value.trim() || code;
    sm.lithology = lith.value.trim();
    await db.put('samples', sm);
    if (sm.code === code) await commitCode('sample', n);
    api.close();
    toast(tr('Muestra {0} guardada{1}', sm.code, stop ? ' → ' + stop.code : ''), { action: tr('Deshacer'), onAction: async () => { await deleteSample(sm.id); toast(tr('Muestra eliminada')); onDone && onDone(); } });
    if (withPhoto) openCamera({ stopId: sm.stopId, stopCode: stop?.code, parentType: 'sample', parentId: sm.id, extra: tr('Muestra {0}', sm.code), title: tr('Foto · ') + sm.code, onClose: () => onDone && onDone() });
    else onDone && onDone();
  };
  const api = sheet(stop ? tr('Muestra en {0}', stop.code) : tr('Muestra sin parada'), () => h('div', { class: 'stack' },
    field(tr('Código'), codeIn),
    field(tr('Tipo'), chipGroup(S.settings.sampleTypes.map(t => ({ value: t, label: trv(t) })), sm.type, v => { sm.type = v; })),
    field(tr('Litología'), lith),
    h('div', { class: 'btn-row' },
      h('button', { class: 'btn', onclick: () => save(false) }, icon('check', 18), tr('Guardar')),
      h('button', { class: 'btn primary', onclick: () => save(true) }, icon('camera', 18), tr('Guardar + foto')))));
  return api;
}

async function savePoint({ category, note, loc }) {
  loc = loc || freshFix(60000);
  const { code, n } = await peekCode('point');
  const p = await db.put('stops', {
    projectId: S.project.id, kind: 'punto', code, title: tr(category), unit: '', description: note || '', tags: [], attrs: {}, datetime: Date.now(),
    lat: loc?.lat ?? null, lon: loc?.lon ?? null, alt: loc?.alt ?? null, acc: loc?.acc ?? null, nFix: loc ? loc.nFix || 1 : 0, locSource: loc ? 'gps' : null,
  });
  await commitCode('point', n);
  return p;
}

// Nota con hora: se agrega a la descripción de la parada activa; sin parada, queda como punto GPS.
export function quickNote(stop, { onDone } = {}) {
  const ta = h('textarea', { rows: 4, placeholder: tr('Lo que viste… (el micrófono del teclado sirve para dictar)') });
  let busy = false;
  const save = async () => {
    const text = ta.value.trim();
    if (!text) { api.close(); return; }
    if (busy) return;
    busy = true;
    if (stop) {
      const st = await db.get('stops', stop.id);
      const prev = st.description || '';
      st.description = (prev ? prev.trimEnd() + '\n' : '') + `[${fmtTime(Date.now())}] ${text}`;
      await db.put('stops', st);
      if (S.activeStop?.id === st.id) await setActiveStop(st);
      api.close();
      toast(tr('Nota agregada a {0}', st.code), { action: tr('Deshacer'), onAction: async () => {
        const cur = await db.get('stops', st.id);
        cur.description = prev; await db.put('stops', cur);
        if (S.activeStop?.id === cur.id) await setActiveStop(cur);
        toast(tr('Nota quitada')); onDone && onDone();
      } });
    } else {
      const p = await savePoint({ category: 'Nota', note: text });
      api.close();
      toast(tr('Nota guardada como punto {0}{1}', p.code, p.lat == null ? tr(' (sin GPS)') : ''));
    }
    onDone && onDone();
  };
  const api = sheet(stop ? tr('Nota en {0}', stop.code) : tr('Nota sin parada activa'), () => h('div', { class: 'stack' },
    !stop && h('p', { class: 'muted small' }, tr('No hay parada activa: la nota se guarda como punto GPS de paso, con tu posición actual.')),
    ta,
    h('button', { class: 'btn primary xl', onclick: save }, icon('check'), tr('Guardar nota'))));
  setTimeout(() => ta.focus(), 60);
  return api;
}

// Punto GPS de paso: marca un lugar (contacto, traza, observación) sin crear parada ni cambiar la activa.
export function quickPoint({ onDone } = {}) {
  const avg = createAverager();
  const live = gpsLive(avg);
  let cat = 'Observación', busy = false;
  const note = h('input', { placeholder: tr('Nota corta (opcional)') });
  const save = async () => {
    if (busy) return;
    const loc = avg.result() || freshFix(60000);
    if (!loc) { toast(tr('Todavía no hay posición GPS')); return; }
    busy = true;
    const p = await savePoint({ category: cat, note: note.value.trim(), loc });
    api.close();
    vibrate(S.settings.vibrate ? 30 : 0);
    toast(tr('Punto {0} · {1}', p.code, tr(cat)), { action: tr('Deshacer'), onAction: async () => { await deleteStop(p.id); toast(tr('Punto eliminado')); onDone && onDone(); } });
    onDone && onDone();
  };
  const api = sheet(tr('Punto GPS de paso'), () => h('div', { class: 'stack' },
    live.el,
    field(tr('Qué es'), chipGroup(POINT_KINDS.map(k => ({ value: k, label: tr(k) })), cat, v => { cat = v; })),
    field(tr('Nota'), note),
    h('p', { class: 'muted small' }, tr('No crea parada ni cambia la activa; tiene su propia numeración (PT-001…). Aparece en el mapa y en las exportaciones.')),
    h('button', { class: 'btn primary xl', onclick: save }, icon('flag'), tr('Guardar punto'))),
  { onClose: () => { avg.stop(); live.off(); } });
  return api;
}

function badge(ic, n, title) {
  return h('span', { class: 'badge' + (n ? '' : ' zero'), title }, icon(ic, 14), n || 0);
}

export async function viewField() {
  const data = await projectData();
  const stop = S.activeStop ? data.stops.find(x => x.id === S.activeStop.id) || null : null;
  const refresh = () => go('#/');
  const today = dayKey(Date.now());
  const lastBackup = await db.getMeta('lastBackup', 0);
  const needBackup = data.stops.length > 0 && Date.now() - lastBackup > (isNative ? 3 : 1) * 24 * 3600e3;
  const of = (arr, id) => arr.filter(x => x.stopId === id);

  // --- parada activa ---
  let head;
  if (stop) {
    const E = of(data.structures, stop.id), M = of(data.samples, stop.id), F = of(data.photos, stop.id);
    const notes = (stop.description || '').match(/^\[\d{1,2}:\d{2}\]/gm)?.length || 0;
    const since = h('span', { class: 'muted small' });
    const dist = h('div');
    const drawSince = () => { since.textContent = agoTxt(stop.datetime); };
    const drawDist = () => {
      const fix = freshFix(30000);
      if (!fix || stop.lat == null) { dist.replaceChildren(); return; }
      const d = haversine(stop.lat, stop.lon, fix.lat, fix.lon);
      dist.replaceChildren(d > Math.max(150, fix.acc * 3)
        ? h('div', { class: 'banner warn' }, h('span', null, tr('Estás a {0} de {1}. ¿Ya seguiste camino?', distTxt(d), stop.code)),
          h('button', { class: 'btn sm', onclick: finish }, tr('Terminarla')), h('button', { class: 'btn sm primary', onclick: () => quickStop() }, tr('Nueva aquí')))
        : '');
    };
    drawSince(); drawDist();
    const iv = setInterval(drawSince, 30000);
    const off = onGPS(drawDist);
    S.cleanup.push(() => { clearInterval(iv); off(); });
    async function finish() {
      await setActiveStop(null);
      toast(tr('{0} terminada: {1} medición(es), {2} muestra(s), {3} foto(s)', stop.code, E.length, M.length, F.length), { ms: 4000 });
      refresh();
    }
    const recent = [
      ...E.map(x => ({ t: x.datetime || 0, el: h('a', { class: 'fd-item', href: '#/structure/' + x.id }, h('i', { class: 'dot', style: { '--c': typeById(x.typeId).color } }), h('b', null, typeById(x.typeId).abbr), h('span', { class: 'mono' }, structValue(x))) })),
      ...M.map(x => ({ t: x.datetime || 0, el: h('a', { class: 'fd-item', href: '#/sample/' + x.id }, icon('rock', 15), h('b', null, x.code), h('span', { class: 'muted' }, x.type || '')) })),
    ].sort((a, b) => b.t - a.t).slice(0, 6);
    head = h('div', { class: 'card pad fd-stop' },
      h('div', { class: 'fd-stop-top' },
        h('span', { class: 'fd-label' }, tr('Parada activa')), since),
      h('a', { class: 'fd-stop-name', href: '#/stop/' + stop.id },
        h('span', { class: 'code lg' }, stop.code), h('span', { class: 'ellipsis' }, stop.unit || stop.title || h('span', { class: 'muted' }, tr('sin litología')))),
      h('div', { class: 'badges' }, badge('compass', E.length, 'mediciones'), badge('rock', M.length, 'muestras'), badge('camera', F.length, 'fotos'), badge('note', notes, 'notas')),
      recent.length > 0 && h('div', { class: 'fd-recent' }, recent.map(r => r.el)),
      dist,
      h('button', { class: 'btn fd-finish', onclick: finish }, tr('Terminar parada y seguir'), icon('next', 18)));
  } else {
    head = h('div', { class: 'fd-nostop' },
      h('button', { class: 'btn primary xl fd-new', onclick: () => quickStop() }, icon('pin'), tr('Nueva parada aquí')),
      h('p', { class: 'muted small center' }, tr('Al llegar al afloramiento: el GPS y el código son automáticos. Lo que captures queda en esa parada.')));
  }

  const photoCtx = stop ? { stopId: stop.id, stopCode: stop.code, parentType: 'stop', parentId: stop.id, title: tr('Foto · ') + stop.code } : { title: tr('Foto sin parada') };
  const big = (ic, label, attrs, cls = '') => h(attrs.href ? 'a' : 'button', { class: 'fd-btn ' + cls, ...attrs }, icon(ic, 30), h('span', null, label));
  const grid = h('div', { class: 'fd-grid' },
    big('compass', tr('Medir'), { href: '#/measure' }, 'primary'),
    big('camera', tr('Foto'), { onclick: () => openCamera({ ...photoCtx, onClose: n => n && refresh() }) }),
    big('rock', tr('Muestra'), { onclick: () => quickSample(stop, { onDone: refresh }) }),
    big('note', tr('Nota'), { onclick: () => quickNote(stop, { onDone: refresh }) }),
    big('flag', tr('Punto GPS'), { onclick: () => quickPoint({ onDone: refresh }) }),
    big('layers', tr('Clasificar roca'), { href: '#/analysis?tab=rocks' + (stop ? '&stops=' + stop.id : '') }));

  // --- hoy: paradas para retomar y puntos de paso ---
  const todays = data.stops.filter(x => dayKey(x.datetime) === today).reverse();
  const dayList = todays.length ? h('div', { class: 'card list' }, todays.map(x => {
    const pt = x.kind === 'punto';
    const n = of(data.structures, x.id).length + of(data.samples, x.id).length + of(data.photos, x.id).length;
    return h(pt ? 'a' : 'button', {
      class: 'row' + (stop?.id === x.id ? ' on' : ''),
      ...(pt ? { href: '#/stop/' + x.id } : { onclick: async () => { if (stop?.id === x.id) return; await setActiveStop(x); toast(x.code + tr(' es la parada activa')); refresh(); } }),
    },
    h('span', { class: 'row-icon' }, icon(pt ? 'flag' : 'pin', 18)),
    h('span', { class: 'row-main' }, h('span', null, h('b', null, x.code), ' ', x.unit || x.title || ''), x.description && pt && h('small', { class: 'muted ellipsis' }, x.description)),
    h('span', { class: 'row-side muted' }, fmtTime(x.datetime) + (n ? ` · ${n}` : '')),
    !pt && stop?.id !== x.id && h('span', { class: 'badge' }, 'activar'));
  })) : emptyState(tr('Hoy todavía no hay paradas.'));

  return h('div', { class: 'page narrow field-home' },
    backup.integrity && h('a', { class: 'banner warn', href: '#/backups' }, icon('shield', 18),
      h('span', null, tr('Faltan {0} registro(s) del respaldo automático. ', backup.integrity.missing), h('b', null, tr('Revisar')))),
    needBackup && h('a', { class: 'banner warn', href: '#/io' }, icon('download', 18),
      h('span', null, lastBackup ? tr('Último respaldo .zip hace {0} día(s). ', Math.floor((Date.now() - lastBackup) / 864e5)) : tr('Aún no has exportado un respaldo. '), h('b', null, tr('Respaldar')))),
    head,
    grid,
    stop && h('button', { class: 'btn block fd-new2', onclick: () => quickStop() }, icon('pin', 18), tr('Nueva parada aquí')),
    h('h3', { class: 'day-head' }, tr('Hoy')),
    dayList);
}
