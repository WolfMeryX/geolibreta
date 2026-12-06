import * as db from '../db.js';
import { S, projectData, createProject, typeById } from '../state.js';
import { h, icon, field, fmtDate, fmtTime, dayKey, go, emptyState, iosInstallHint, sectionHead } from '../ui.js';
import { fmtUTM } from '../fmt.js';
import { openCamera } from '../camera.js';
import { backup } from '../backup.js';
import { isNative } from '../native.js';
import { sampleRow } from '../components.js';
import { viewField } from './field.js';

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
  for (const sm of samples) text.get(sm.stopId)?.push(sm.code, sm.type, sm.lithology, sm.description, ...(sm.tags || []));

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
      h('h3', { class: 'day-head' }, fmtDate(items[0].datetime), h('span', { class: 'muted' }, ` · ${items.length} parada${items.length > 1 ? 's' : ''}`)));
    for (const st of items) {
      const pt = st.kind === 'punto';
      const card = h('a', { class: 'card stop-card' + (active?.id === st.id ? ' active' : '') + (pt ? ' pt' : ''), href: '#/stop/' + st.id },
        h('div', { class: 'sc-top' },
          pt && icon('flag', 15),
          h('span', { class: 'code' }, st.code),
          h('span', { class: 'sc-title' }, st.title || st.unit || h('span', { class: 'muted' }, 'Sin título')),
          h('span', { class: 'muted sc-time' }, fmtTime(st.datetime))),
        h('div', { class: 'sc-coords mono muted' }, st.lat != null ? fmtUTM(st.lat, st.lon) + (st.alt != null ? `  ·  ${Math.round(st.alt)} m` : '') : 'Sin coordenadas'),
        h('div', { class: 'badges' },
          active?.id === st.id && h('span', { class: 'badge accent' }, 'activa'),
          pt && h('span', { class: 'badge' }, 'punto GPS'),
          badge('compass', cE.get(st.id), 'estructuras'), badge('rock', cM.get(st.id), 'muestras'), badge('camera', cF.get(st.id), 'fotos')));
      card._text = text.get(st.id).filter(Boolean).join(' ').toLowerCase();
      cards.push(card);
      sec.append(card);
    }
    list.append(sec);
  }

  const search = h('input', { type: 'search', class: 'search', placeholder: 'Buscar en paradas, notas, tipos, etiquetas…', 'aria-label': 'Buscar' });
  search.addEventListener('input', () => {
    const words = search.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    for (const c of cards) c.hidden = words.length > 0 && !words.every(w => c._text.includes(w));
    for (const sec of list.children) sec.hidden = [...sec.querySelectorAll('.stop-card')].every(c => c.hidden);
  });

  // En el APK hay respaldo automático en una carpeta del teléfono; el aviso es para copiar fuera de él.
  const needBackup = stops.length > 0 && Date.now() - lastBackup > (isNative ? 3 : 1) * 24 * 3600e3;
  const stopCtx = active ? { stopId: active.id, stopCode: active.code, parentType: 'stop', parentId: active.id, title: 'Foto · ' + active.code } : { title: 'Foto sin parada' };

  return h('div', { class: 'page' },
    h('div', { class: 'page-head' },
      h('div', null, h('h1', null, S.project.name), S.project.description && h('p', { class: 'muted' }, S.project.description))),
    iosInstallHint(),
    backup.integrity && h('a', { class: 'banner warn', href: '#/backups' }, icon('shield', 18),
      h('span', null, `Faltan ${backup.integrity.missing} registro(s) que estaban en el respaldo automático. `, h('b', null, 'Revisar y recuperar'))),
    needBackup && h('a', { class: 'banner warn', href: '#/io' }, icon('download', 18),
      h('span', null, lastBackup ? `Último respaldo .zip hace ${Math.floor((Date.now() - lastBackup) / 864e5)} día(s). ` : 'Aún no has exportado un respaldo de este proyecto. ',
        isNative ? 'El respaldo automático queda en el teléfono; guarda también una copia fuera de él. ' : '', h('b', null, 'Respaldar ahora'))),
    S.mode === 'lab' ? labPanel(samples) : h('div', { class: 'quick' },
      h('a', { class: 'qbtn primary', href: '#/stop/new' }, icon('pin'), 'Nueva parada'),
      h('a', { class: 'qbtn', href: '#/measure' }, icon('compass'), 'Medir'),
      h('button', { class: 'qbtn', onclick: () => openCamera({ ...stopCtx, onClose: n => n && go(location.hash) }) }, icon('camera'), 'Foto'),
      h('a', { class: 'qbtn', href: '#/sample/new' + (active ? '?stop=' + active.id : '') }, icon('rock'), 'Muestra')),
    h('div', { class: 'stats' },
      stat('Paradas', realStops.length, realStops.filter(isToday).length),
      stat('Estructuras', structures.length, structures.filter(isToday).length),
      stat('Muestras', samples.length, samples.filter(isToday).length),
      stat('Fotos', photos.length, photos.filter(isToday).length)),
    loose > 0 && h('a', { class: 'banner', href: '#/data?tab=structures&loose=1' }, `${loose} registro(s) sin parada asignada. `, h('b', null, 'Revisar')),
    stops.length ? [search, list] : emptyState('Aún no hay paradas. Crea la primera con tu posición GPS actual.', h('a', { class: 'btn primary', href: '#/stop/new' }, '+ Nueva parada')));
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
    sectionHead('Gabinete'),
    h('div', { class: 'stats' },
      stat('Muestras', samples.length),
      stat('Con análisis', withAn.length),
      stat('Enviadas', samples.filter(sent).length),
      stat('Con resultados', samples.filter(hasRes).length)),
    h('div', { class: 'quick' },
      link('#/data?tab=samples', 'table', 'Tabla de muestras'),
      link('#/io?lab=1', 'upload', 'Importar resultados'),
      link('#/analysis?tab=rocks&rock=chem', 'flask', 'Diagramas químicos'),
      link('#/io', 'download', 'Exportar')),
    pending.length
      ? h('details', { class: 'more', open: pending.length <= 6 }, h('summary', null, `Esperando resultados (${pending.length})`),
        h('div', { class: 'list' }, pending.slice(0, 30).map(sampleRow)),
        pending.length > 30 && h('a', { class: 'btn sm', href: '#/data?tab=samples' }, `Ver las ${pending.length} en la tabla`))
      : h('p', { class: 'muted small' }, samples.length ? 'Ninguna muestra con análisis pedidos está esperando resultados.' : 'Aún no hay muestras en este proyecto.'),
    noRequest.length > 0 && h('p', { class: 'muted small' }, `${noRequest.length} muestra(s) todavía sin análisis asignados.`));
}

function badge(ic, n, title) {
  if (!n) return null;
  return h('span', { class: 'badge', title }, icon(ic, 14), n);
}
function stat(label, total, today) {
  return h('div', { class: 'stat' }, h('b', null, total), h('span', null, label), today ? h('small', null, `+${today} hoy`) : null);
}

function welcome() {
  const f = {
    name: h('input', { placeholder: 'Ej. Prospecto Cerro Negro — campaña 2026' }),
    stopPrefix: h('input', { value: 'P', maxlength: 8 }),
    samplePrefix: h('input', { value: 'M', maxlength: 8 }),
    declination: h('input', { type: 'number', step: '0.1', value: '0', inputmode: 'decimal' }),
  };
  const create = async () => {
    await createProject({
      name: f.name.value.trim() || 'Proyecto 1',
      stopPrefix: f.stopPrefix.value.trim(), samplePrefix: f.samplePrefix.value.trim(),
      declination: parseFloat(f.declination.value) || 0,
    });
    go('#/');
  };
  return h('div', { class: 'page narrow' },
    iosInstallHint(),
    h('div', { class: 'hero' },
      h('h1', null, 'GeoLibreta'),
      h('p', null, 'Libreta de campo geológica: paradas con coordenadas, datos estructurales con el sensor del teléfono, fotos con sello, muestras y análisis estereográfico. Todo queda guardado en este dispositivo y funciona sin conexión.')),
    h('div', { class: 'card pad' },
      h('h2', null, 'Crea tu primer proyecto'),
      field('Nombre del proyecto', f.name),
      h('div', { class: 'grid2' }, field('Prefijo de paradas', f.stopPrefix), field('Prefijo de muestras', f.samplePrefix)),
      field('Declinación magnética (°, positiva al Este)', f.declination, 'Se suma a los azimuts medidos con la brújula del teléfono. Puedes cambiarla después en Ajustes.'),
      h('button', { class: 'btn primary block', onclick: create }, 'Crear proyecto')),
    h('p', { class: 'muted center' }, '¿Ya tienes un respaldo? ', h('a', { href: '#/io' }, 'Importar respaldo')));
}
