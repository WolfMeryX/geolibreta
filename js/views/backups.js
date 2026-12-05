import * as db from '../db.js';
import { TRASH_DAYS } from '../db.js';
import { S, typeById, loadState, emit } from '../state.js';
import { h, icon, toast, go, sheet, sectionHead, fmtShortDate, fmtTime, objURL } from '../ui.js';
import { structValue } from '../fmt.js';
import { isNative } from '../native.js';
import { backup, backupNow, listSnapshots, snapshotData, diffSnapshot, restoreSnapshot, readFolderBackup, checkIntegrity, collectData, countsOf } from '../backup.js';
import { importFlow } from './io.js';

const STORE_LABEL = { projects: 'proyectos', stops: 'paradas', structures: 'estructuras', samples: 'muestras', photos: 'fotos' };
const FIELD = {
  code: 'código', title: 'título', unit: 'unidad', description: 'descripción', lat: 'coordenadas', lon: 'coordenadas', alt: 'altitud', acc: 'precisión',
  dipDir: 'dir. de manteo', dip: 'manteo', trend: 'azimut', plunge: 'inmersión', rake: 'pitch', sense: 'sentido', striaTrend: 'estría', striaPlunge: 'estría',
  note: 'nota', tags: 'etiquetas', attrs: 'atributos', results: 'resultados', lab: 'laboratorio', type: 'tipo', typeId: 'tipo', geom: 'geometría',
  lithology: 'litología', alteration: 'alteración', mineralization: 'mineralización', stopId: 'parada', analyses: 'análisis', weight: 'peso',
  datetime: 'fecha', name: 'nombre', declination: 'declinación', confidence: 'confianza', structureIds: 'estructuras asociadas', caption: 'leyenda',
  nextStop: 'contador de paradas', nextSample: 'contador de muestras', nextStructure: 'contador de estructuras', stopPrefix: 'prefijo', samplePrefix: 'prefijo',
};
const REASON = { auto: 'automático', inicio: 'al abrir', manual: 'manual' };

function label(store, r) {
  if (!r) return '';
  if (store === 'stops') return `Parada ${r.code}${r.title ? ' · ' + r.title : ''}`;
  if (store === 'structures') return `Estructura #${r.num ?? '?'} ${typeById(r.typeId).abbr} ${structValue(r)}`;
  if (store === 'samples') return `Muestra ${r.code}`;
  if (store === 'photos') return 'Foto' + (r.caption ? ' · ' + r.caption : '');
  if (store === 'projects') return `Proyecto ${r.name}`;
  return store;
}
const when = ts => `${fmtShortDate(ts)} ${fmtTime(ts)}`;
const countsLine = c => ['stops', 'structures', 'samples', 'photos'].map(k => `${c[k] || 0} ${STORE_LABEL[k]}`).join(' · ');

function progressBox() {
  const el = h('div', { class: 'progress', hidden: true }, h('i'));
  return { el, set(i, n) { el.hidden = false; el.firstChild.style.width = `${Math.round(i / Math.max(1, n) * 100)}%`; }, done() { el.hidden = true; } };
}

async function afterRestore(msg) {
  await loadState();
  if (!S.project) { const ps = await db.all('projects'); if (ps[0]) { S.project = ps[0]; await db.setMeta('currentProject', ps[0].id); } }
  await checkIntegrity();
  emit();
  toast(msg, { ms: 7000 });
  go('#/backups');
}

function snapshotSheet(meta) {
  sheet('Punto de restauración · ' + when(meta.at), api => {
    const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, 'Comparando con los datos actuales…'));
    (async () => {
      const data = await snapshotData(meta.id);
      if (!data) { body.replaceChildren(h('p', null, 'No se encontraron los datos de este punto.')); return; }
      const d = await diffSnapshot(data);
      const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
      const line = o => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `${n} ${STORE_LABEL[k]}`).join(', ') || 'nada';
      const restore = async mode => {
        const what = mode === 'missing' ? 'agregar lo que falta' : 'volver a este punto';
        if (!confirm(`¿${what[0].toUpperCase() + what.slice(1)}? No se borra nada: lo creado después se mantiene, y la versión actual de cada registro queda en "Cambios recientes".`)) return;
        let photoBlob = null;
        if (isNative) { const f = await readFolderBackup().catch(() => null); photoBlob = f?.photoBlob; }
        const st = await restoreSnapshot(data, mode, photoBlob);
        api.close();
        afterRestore(`Restaurado: ${st.agregados} agregados, ${st.revertidos} revertidos` + (st.fotosSinImagen ? ` · ${st.fotosSinImagen} foto(s) sin imagen disponible` : ''));
      };
      body.replaceChildren(
        h('p', null, h('b', null, 'Contenía: '), countsLine(meta.counts)),
        h('p', null, h('b', null, 'Falta hoy: '), line(d.missing)),
        h('p', null, h('b', null, 'Editado desde entonces: '), line(d.changed)),
        h('p', { class: 'muted small' }, `Creado después de este punto (se mantiene): ${line(d.newer)}.`),
        h('div', { class: 'btn-row wrap' },
          h('button', { class: 'btn primary', disabled: !sum(d.missing), onclick: () => restore('missing') }, 'Recuperar lo que falta'),
          h('button', { class: 'btn', disabled: !sum(d.missing) && !sum(d.changed), onclick: () => restore('revert') }, 'Volver a este punto')),
        h('p', { class: 'muted small' }, 'Las imágenes de las fotos no van en los puntos de restauración: se recuperan desde la papelera' + (isNative ? ' o desde la carpeta de respaldo del teléfono.' : '. Para lo demás, usa un respaldo .zip.')));
    })().catch(e => body.replaceChildren(h('p', { class: 'warn-text' }, 'Error: ' + e.message)));
    return body;
  });
}

function versionSheet(v) {
  sheet(label(v.store, v.record), api => {
    const body = h('div', { class: 'stack' });
    (async () => {
      const cur = await db.get(v.store, v.recId);
      const diff = cur ? [...new Set(Object.keys({ ...cur, ...v.record }).filter(k => k !== 'updatedAt' && JSON.stringify(cur[k]) !== JSON.stringify(v.record[k])).map(k => FIELD[k] || k))] : [];
      body.replaceChildren(
        h('p', null, `Versión guardada el ${when(v.savedAt)}, antes de editar el registro.`),
        cur ? h('p', null, h('b', null, 'Distinto a la versión actual en: '), diff.join(', ') || 'nada (es igual a la actual)')
          : h('p', { class: 'warn-text' }, 'El registro ya no existe (puede estar en la papelera).'),
        h('button', { class: 'btn primary', disabled: !diff.length && !!cur, onclick: async () => {
          if (!confirm('¿Restaurar esta versión? La versión actual quedará guardada en el historial.')) return;
          await db.put(v.store, structuredClone(v.record), { touch: true });
          api.close();
          afterRestore('Versión restaurada');
        } }, 'Restaurar esta versión'));
    })();
    return body;
  });
}

export async function viewBackups() {
  const prog = progressBox();
  const [snaps, trash, versions, folderMeta, lastZip] = await Promise.all([
    listSnapshots(), db.trashEntries(), db.recentVersions(80), db.getMeta('folderBackup', null), db.getMeta('lastBackup', 0)]);
  const cur = countsOf(await collectData());

  // --- Estado ---
  const status = h('div', { class: 'card pad stack' },
    sectionHead('Respaldo automático'),
    h('p', { class: 'small' }, backup.lastSnapshot ? `Último punto de restauración: ${when(backup.lastSnapshot)}.` : 'Aún no hay puntos de restauración.',
      ' Se guarda solo unos segundos después de cada cambio y al cerrar la app.'),
    isNative
      ? h('p', { class: 'small' }, folderMeta
        ? [`Carpeta en el teléfono: `, h('b', null, `Documentos/${folderMeta.dir}`), ` · actualizada ${when(folderMeta.at)}. Incluye datos.json, un historial diario y todas las fotos, y se conserva aunque desinstales la app.`]
        : 'La carpeta Documentos/GeoLibreta/respaldo se crea con el primer respaldo.')
      : h('p', { class: 'small warn-text' }, 'En el navegador los puntos de restauración quedan dentro del mismo navegador: protegen contra errores de la app, pero no si se borran los datos del navegador o se pierde el teléfono. Exporta un respaldo .zip con frecuencia.'),
    h('p', { class: 'small muted' }, lastZip ? `Último respaldo .zip exportado: ${when(lastZip)}.` : 'Aún no has exportado un respaldo .zip para guardar fuera del teléfono.'),
    backup.error && h('p', { class: 'small warn-text' }, 'El último respaldo automático falló: ' + backup.error),
    h('div', { class: 'btn-row wrap' },
      h('button', { class: 'btn primary', onclick: async () => { toast('Respaldando…'); await backupNow(); toast(backup.error ? 'Error: ' + backup.error : 'Respaldo al día'); go('#/backups'); } }, icon('check', 18), 'Respaldar ahora'),
      h('a', { class: 'btn', href: '#/io' }, icon('download', 18), 'Exportar .zip'),
      isNative && h('button', { class: 'btn', onclick: async () => {
        const f = await readFolderBackup().catch(e => { toast('Error: ' + e.message); return null; });
        if (!f) { toast('No hay respaldo en la carpeta (o lo creó otra instalación: usa Importar respaldo)'); return; }
        if (!confirm(`Recuperar desde Documentos/${f.dir}: ${countsLine(countsOf(f.data))}. Solo se agrega lo que falta. ¿Continuar?`)) return;
        const st = await restoreSnapshot(f.data, 'missing', f.photoBlob);
        afterRestore(`Recuperado: ${st.agregados} registros` + (st.fotosSinImagen ? ` · ${st.fotosSinImagen} foto(s) sin imagen` : ''));
      } }, icon('upload', 18), 'Recuperar desde la carpeta')));

  const integrity = backup.integrity && h('div', { class: 'banner warn' }, icon('shield', 18),
    h('span', null, `Faltan ${backup.integrity.missing} registro(s) que estaban en el respaldo automático del ${when(backup.integrity.at)} y no pasaron por la papelera. `,
      h('button', { class: 'btn sm', onclick: () => snapshotSheet(snaps.find(s => s.id === backup.integrity.snapId)) }, 'Revisar y recuperar')));

  // --- Puntos de restauración ---
  const snapList = snaps.length ? h('div', { class: 'list' }, snaps.map(s => h('button', { class: 'row', onclick: () => snapshotSheet(s) },
    h('span', { class: 'row-main' }, h('b', null, when(s.at)), h('small', { class: 'muted' }, countsLine(s.counts))),
    h('span', { class: 'row-side small muted' }, s.pinned ? 'antes de un borrado' : REASON[s.reason] || s.reason))))
    : h('p', { class: 'muted small' }, 'Aún no hay puntos de restauración.');

  // --- Papelera ---
  const batches = new Map();
  for (const t of trash) { if (!batches.has(t.batch)) batches.set(t.batch, []); batches.get(t.batch).push(t); }
  const rank = { projects: 0, stops: 1, structures: 2, samples: 3, photos: 4 };
  const trashList = batches.size ? h('div', { class: 'list' }, [...batches.values()].map(items => {
    items.sort((a, b) => rank[a.store] - rank[b.store]);
    const main = items[0];
    const rest = items.slice(1).reduce((m, t) => (m[t.store] = (m[t.store] || 0) + 1, m), {});
    const extra = Object.entries(rest).map(([k, n]) => `${n} ${STORE_LABEL[k]}`).join(', ');
    const left = Math.max(0, TRASH_DAYS - Math.floor((Date.now() - main.deletedAt) / 864e5));
    const thumb = main.store === 'photos' && (main.record.thumb || main.record.blob);
    return h('div', { class: 'row' },
      thumb && h('img', { class: 'tbl-thumb', src: objURL(thumb), alt: '' }),
      h('span', { class: 'row-main' }, h('b', null, label(main.store, main.record)),
        h('small', { class: 'muted' }, `Borrado ${when(main.deletedAt)}${extra ? ' · con ' + extra : ''} · se elimina en ${left} día(s)`)),
      h('button', { class: 'btn sm', onclick: async () => {
        const r = await db.restoreTrash(items.map(t => t.tid));
        afterRestore(`${r.restored} registro(s) restaurados` + (r.skipped ? ` · ${r.skipped} ya existían` : ''));
      } }, 'Restaurar'));
  })) : h('p', { class: 'muted small' }, 'La papelera está vacía.');

  // --- Cambios recientes ---
  const vis = versions.filter(v => v.store !== 'projects').slice(0, 40);
  const versionList = vis.length ? h('div', { class: 'list' }, vis.map(v => h('button', { class: 'row', onclick: () => versionSheet(v) },
    h('span', { class: 'row-main' }, h('b', null, label(v.store, v.record)), h('small', { class: 'muted' }, `Versión anterior a la edición del ${when(v.savedAt)}`)))))
    : h('p', { class: 'muted small' }, 'Aún no hay ediciones registradas.');

  return h('div', { class: 'page narrow' },
    h('h1', null, 'Respaldos'),
    prog.el,
    integrity,
    status,
    h('div', { class: 'card pad stack' },
      sectionHead('Papelera', trash.length ? h('button', { class: 'btn sm danger', onclick: async () => {
        if (!confirm(`¿Vaciar la papelera? Se eliminarán definitivamente ${trash.length} registro(s). No se puede deshacer.`)) return;
        await db.purgeTrash(trash.map(t => t.tid));
        toast('Papelera vaciada'); go('#/backups');
      } }, 'Vaciar') : null),
      h('p', { class: 'muted small' }, `Lo que borras queda aquí ${TRASH_DAYS} días.`),
      trashList),
    h('div', { class: 'card pad stack' },
      sectionHead('Cambios recientes'),
      h('p', { class: 'muted small' }, 'Antes de cada edición se guarda la versión anterior del registro (las últimas 12 por registro, durante 90 días).'),
      versionList),
    h('div', { class: 'card pad stack' },
      sectionHead('Puntos de restauración'),
      h('p', { class: 'muted small' }, `Copias completas de los datos (sin las imágenes): las últimas 24 y una por día durante 60 días. Hoy hay ${countsLine(cur)}.`),
      snapList),
    h('div', { class: 'card pad stack' },
      sectionHead('Importar respaldo'),
      h('p', { class: 'muted small' }, 'Un respaldo .zip, o el datos.json de la carpeta de respaldo automático (después se te pedirán las fotos). Solo agrega y actualiza: no borra nada.'),
      h('button', { class: 'btn', onclick: () => importFlow(prog) }, icon('upload', 18), 'Elegir archivo')));
}
