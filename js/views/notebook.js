import * as db from '../db.js';
import { S, projectData, createProject, typeById } from '../state.js';
import { h, icon, field, fmtDate, fmtTime, dayKey, go, emptyState, iosInstallHint, sectionHead } from '../ui.js';
import { fmtUTM } from '../fmt.js';
import { openCamera } from '../camera.js';
import { backup } from '../backup.js';
import { isNative } from '../native.js';
import { sampleRow } from '../components.js';
import { viewField } from './field.js';
import { tr, trv, APP_NAME } from '../i18n.js';

export async function viewNotebook() {
  if (!S.project) return welcome();
  if (S.mode === 'field') return viewField();
  const { stops, structures, samples, photos } = await projectData();
  const realStops = stops.filter(s => s.kind !== 'punto');
  const countBy = arr => arr.reduce((m, x) => (x.stopId && m.set(x.stopId, (m.get(x.stopId) || 0) + 1), m), new Map());
  const cE = countBy(structures), cM = countBy(samples), cF = countBy(photos);
  const today = dayKey(Date.now());
  const isToday = x => dayKey(x.datetime || x.takenAt) === today;
  const lastBackup = await db.getMeta('lastBackup', 0);
  const loose = structures.filter(s => !s.stopId).length + samples.filter(s => !s.stopId).length;

  const text = new Map(stops.map(s => [s.id, [s.code, s.title, s.unit, s.description, ...(s.tags || []), ...Object.values(s.attrs || {})]]));
  for (const st of structures) text.get(st.stopId)?.push(typeById(st.typeId).name, st.note, ...(st.tags || []));
  for (const sm of samples) text.get(sm.stopId)?.push(sm.code, sm.type, trv(sm.type), sm.lithology, sm.description, ...(sm.tags || []));

  const active = S.activeStop;
  const list = h('div', { class: 'stop-list' });
  const cards = [];
  const groups = new Map();
  for (const st of [...stops].reverse()) {
    const k = dayKey(st.datetime);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(st);
  }
  for (const items of groups.values()) {
    const sec = h('section', { class: 'day' },
      h('h3', { class: 'day-head' }, fmtDate(items[0].datetime), h('span', { class: 'muted' }, tr(' · {0} parada{1}', items.length, items.length > 1 ? 's' : ''))));
    for (const st of items) {
      const pt = st.kind === 'punto';
      const card = h('a', { class: 'card stop-card' + (active?.id === st.id ? ' active' : '') + (pt ? ' pt' : ''), href: '#/stop/' + st.id },
        h('div', { class: 'sc-top' },
          pt && icon('flag', 15),
          h('span', { class: 'code' }, st.code),
          h('span', { class: 'sc-title' }, st.title || st.unit || h('span', { class: 'muted' }, tr('Sin título'))),
          h('span', { class: 'muted sc-time' }, fmtTime(st.datetime))),
        h('div', { class: 'sc-coords mono muted' }, st.lat != null ? fmtUTM(st.lat, st.lon) + (st.alt != null ? tr('  ·  {0} m', Math.round(st.alt)) : '') : tr('Sin coordenadas')),
        h('div', { class: 'badges' },
          active?.id === st.id && h('span', { class: 'badge accent' }, 'activa'),
          pt && h('span', { class: 'badge' }, tr('punto GPS')),
          badge('compass', cE.get(st.id), 'estructuras'), badge('rock', cM.get(st.id), 'muestras'), badge('camera', cF.get(st.id), 'fotos')));
      card._text = text.get(st.id).filter(Boolean).join(' ').toLowerCase();
      cards.push(card);
      sec.append(card);
    }
    list.append(sec);
  }

  const search = h('input', { type: 'search', class: 'search', placeholder: tr('Buscar en paradas, notas, tipos, etiquetas…'), 'aria-label': tr('Buscar') });
  search.addEventListener('input', () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const c of cards) c.hidden = words.length > 0 && !words.every(w => c._text.includes(w));
    for (const sec of list.children) sec.hidden = [...sec.querySelectorAll('.stop-card')].every(c => c.hidden);
  });

  // En el APK hay respaldo automático en una carpeta del teléfono; el aviso es para copiar fuera de él.
  const needBackup = stops.length > 0 && Date.now() - lastBackup > (isNative ? 3 : 1) * 24 * 3600e3;
  const stopCtx = active ? { stopId: active.id, stopCode: active.code, parentType: 'stop', parentId: active.id, title: tr('Foto · ') + active.code } : { title: tr('Foto sin parada') };

  return h('div', { class: 'page' },
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, S.project.name), S.project.description && h('p', { class: 'muted' }, S.project.description))),
    iosInstallHint(),
    backup.integrity && h('a', { class: 'banner warn', href: '#/backups' }, icon('shield', 18),
      h('span', null, tr('Faltan {0} registro(s) que estaban en el respaldo automático. ', backup.integrity.missing), h('b', null, tr('Revisar y recuperar')))),
    needBackup && h('a', { class: 'banner warn', href: '#/io' }, icon('download', 18),
      h('span', null, lastBackup ? tr('Último respaldo .zip hace {0} día(s). ', Math.floor((Date.now() - lastBackup) / 864e5)) : tr('Aún no has exportado un respaldo de este proyecto. '),
        isNative ? tr('El respaldo automático queda en el teléfono; guarda también una copia fuera de él. ') : '', h('b', null, tr('Respaldar ahora')))),
    S.mode === 'lab' ? labPanel(samples) : h('div', { class: 'quick' },
      h('a', { class: 'qbtn primary', href: '#/stop/new' }, icon('pin'), tr('Nueva parada')),
      h('a', { class: 'qbtn', href: '#/measure' }, icon('compass'), tr('Medir')),
      h('button', { class: 'qbtn', onclick: () => openCamera({ ...stopCtx, onClose: n => n && go(location.hash) }) }, icon('camera'), tr('Foto')),
      h('a', { class: 'qbtn', href: '#/sample/new' + (active ? '?stop=' + active.id : '') }, icon('rock'), tr('Muestra'))),
    h('div', { class: 'stats' },
      stat(tr('Paradas'), realStops.length, realStops.filter(isToday).length),
      stat(tr('Estructuras'), structures.length, structures.filter(isToday).length),
      stat(tr('Muestras'), samples.length, samples.filter(isToday).length),
      stat(tr('Fotos'), photos.length, photos.filter(isToday).length)),
    loose > 0 && h('a', { class: 'banner', href: '#/data?tab=structures&loose=1' }, tr('{0} registro(s) sin parada asignada. ', loose), h('b', null, tr('Revisar'))),
    stops.length ? [search, list] : emptyState(tr('Aún no hay paradas. Crea la primera con tu posición GPS actual.'), h('a', { class: 'btn primary', href: '#/stop/new' }, tr('+ Nueva parada'))));
}

// Gabinete: estado de las muestras en el laboratorio y accesos a tablas, importación y diagramas químicos.
function labPanel(samples) {
  const hasRes = s => (s.results || []).some(r => r.key);
  const sent = s => !!(s.lab?.sentDate || s.lab?.order || s.lab?.name);
  const withAn = samples.filter(s => s.analyses?.length);
  const pending = samples.filter(s => (s.analyses?.length || sent(s)) && !hasRes(s));
  const noRequest = samples.filter(s => !s.analyses?.length && !sent(s) && !hasRes(s));
  const link = (href, ic, label) => h('a', { class: 'qbtn', href }, icon(ic), label);
  return h('div', { class: 'card pad lab-panel' },
    sectionHead(tr('Gabinete')),
    h('div', { class: 'stats' },
      stat(tr('Muestras'), samples.length),
      stat(tr('Con análisis'), withAn.length),
      stat(tr('Enviadas'), samples.filter(sent).length),
      stat(tr('Con resultados'), samples.filter(hasRes).length)),
    h('div', { class: 'quick' },
      link('#/data?tab=samples', 'table', tr('Tabla de muestras')),
      link('#/io?lab=1', 'upload', tr('Importar resultados')),
      link('#/analysis?tab=rocks&rock=chem', 'flask', tr('Diagramas químicos')),
      link('#/io', 'download', tr('Exportar'))),
    pending.length
      ? h('details', { class: 'more', open: pending.length <= 6 }, h('summary', null, tr('Esperando resultados ({0})', pending.length)),
        h('div', { class: 'list' }, pending.slice(0, 30).map(sampleRow)),
        pending.length > 30 && h('a', { class: 'btn sm', href: '#/data?tab=samples' }, tr('Ver las {0} en la tabla', pending.length)))
      : h('p', { class: 'muted small' }, samples.length ? tr('Ninguna muestra con análisis pedidos está esperando resultados.') : tr('Aún no hay muestras en este proyecto.')),
    noRequest.length > 0 && h('p', { class: 'muted small' }, tr('{0} muestra(s) todavía sin análisis asignados.', noRequest.length)));
}

function badge(ic, n, title) {
  if (!n) return null;
  return h('span', { class: 'badge', title }, icon(ic, 14), n);
}
function stat(label, total, today) {
  return h('div', { class: 'stat' }, h('b', null, total), h('span', null, label), today ? h('small', null, tr('+{0} hoy', today)) : null);
}

function welcome() {
  const f = {
    name: h('input', { placeholder: tr('Ej. Prospecto Cerro Negro — campaña 2026') }),
    stopPrefix: h('input', { value: 'P', maxlength: 8 }),
    samplePrefix: h('input', { value: 'M', maxlength: 8 }),
    declination: h('input', { type: 'number', step: '0.1', value: '0', inputmode: 'decimal' }),
  };
  const create = async () => {
    await createProject({
      name: f.name.value.trim() || tr('Proyecto 1'),
      stopPrefix: f.stopPrefix.value.trim(), samplePrefix: f.samplePrefix.value.trim(),
      declination: parseFloat(f.declination.value) || 0,
    });
    go('#/');
  };
  return h('div', { class: 'page narrow' },
    iosInstallHint(),
    h('div', { class: 'hero' },
      h('h1', null, APP_NAME),
      h('p', null, tr('Libreta de campo geológica: paradas con coordenadas, datos estructurales con el sensor del teléfono, fotos con sello, muestras y análisis estereográfico. Todo queda guardado en este dispositivo y funciona sin conexión.'))),
    h('div', { class: 'card pad' },
      h('h2', null, tr('Crea tu primer proyecto')),
      field(tr('Nombre del proyecto'), f.name),
      h('div', { class: 'grid2' }, field(tr('Prefijo de paradas'), f.stopPrefix), field(tr('Prefijo de muestras'), f.samplePrefix)),
      field(tr('Declinación magnética (°, positiva al Este)'), f.declination, tr('Se suma a los azimuts medidos con la brújula del teléfono. Puedes cambiarla después en Ajustes.')),
      h('button', { class: 'btn primary block', onclick: create }, tr('Crear proyecto'))),
    h('p', { class: 'muted center' }, tr('¿Ya tienes un respaldo? '), h('a', { href: '#/io' }, tr('Importar respaldo'))));
}
