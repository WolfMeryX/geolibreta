import * as db from '../db.js';
import { TRASH_DAYS } from '../db.js';
import { S, typeById, loadState, emit } from '../state.js';
import { h, icon, toast, go, sheet, sectionHead, fmtShortDate, fmtTime, objURL } from '../ui.js';
import { structValue } from '../fmt.js';
import { isNative } from '../native.js';
import { FOLDER_DEFAULT, backup, backupNow, listSnapshots, snapshotData, diffSnapshot, restoreSnapshot, readFolderBackup, checkIntegrity, collectData, countsOf } from '../backup.js';
import { importFlow } from './io.js';
import { tr } from '../i18n.js';

const STORE_LABEL = { projects: tr('proyectos'), stops: tr('paradas'), structures: tr('estructuras'), samples: tr('muestras'), photos: tr('fotos') };
const FIELD = {
  code: tr('código'), title: tr('título'), unit: tr('unidad'), description: tr('descripción'), lat: tr('coordenadas'), lon: tr('coordenadas'), alt: tr('altitud'), acc: tr('precisión'),
  dipDir: tr('dir. de manteo'), dip: tr('manteo'), trend: tr('azimut'), plunge: tr('inmersión'), rake: tr('pitch'), sense: tr('sentido'), striaTrend: tr('estría'), striaPlunge: tr('estría'),
  note: tr('nota'), tags: tr('etiquetas'), attrs: tr('atributos'), results: tr('resultados'), lab: tr('laboratorio'), type: tr('tipo'), typeId: tr('tipo'), geom: tr('geometría'),
  lithology: tr('litología'), alteration: tr('alteración'), mineralization: tr('mineralización'), stopId: tr('parada'), analyses: tr('análisis'), weight: tr('peso'),
  datetime: tr('fecha'), name: tr('nombre'), declination: tr('declinación'), confidence: tr('confianza'), structureIds: tr('estructuras asociadas'), caption: tr('leyenda'),
  nextStop: tr('contador de paradas'), nextSample: tr('contador de muestras'), nextStructure: tr('contador de estructuras'), stopPrefix: tr('prefijo'), samplePrefix: tr('prefijo'),
};
const REASON = { auto: tr('automático'), inicio: tr('al abrir'), manual: tr('manual') };

function label(store, r) {
  if (!r) return '';
  if (store === 'stops') return tr('Parada {0}{1}', r.code, r.title ? ' · ' + r.title : '');
  if (store === 'structures') return tr('Estructura #{0} {1} {2}', r.num ?? '?', typeById(r.typeId).abbr, structValue(r));
  if (store === 'samples') return tr('Muestra {0}', r.code);
  if (store === 'photos') return tr('Foto') + (r.caption ? ' · ' + r.caption : '');
  if (store === 'projects') return tr('Proyecto {0}', r.name);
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
  sheet(tr('Punto de restauración · ') + when(meta.at), api => {
    const body = h('div', { class: 'stack' }, h('p', { class: 'muted' }, tr('Comparando con los datos actuales…')));
    (async () => {
      const data = await snapshotData(meta.id);
      if (!data) { body.replaceChildren(h('p', null, tr('No se encontraron los datos de este punto.'))); return; }
      const d = await diffSnapshot(data);
      const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
      const line = o => Object.entries(o).filter(([, n]) => n).map(([k, n]) => `${n} ${STORE_LABEL[k]}`).join(', ') || 'nada';
      const restore = async mode => {
        const what = mode === 'missing' ? tr('agregar lo que falta') : tr('volver a este punto');
        if (!confirm(tr('¿{0}? No se borra nada: lo creado después se mantiene, y la versión actual de cada registro queda en "Cambios recientes".', what[0].toUpperCase() + what.slice(1)))) return;
        let photoBlob = null;
        if (isNative) { const f = await readFolderBackup().catch(() => null); photoBlob = f?.photoBlob; }
        const st = await restoreSnapshot(data, mode, photoBlob);
        api.close();
        afterRestore(tr('Restaurado: {0} agregados, {1} revertidos', st.agregados, st.revertidos) + (st.fotosSinImagen ? tr(' · {0} foto(s) sin imagen disponible', st.fotosSinImagen) : ''));
      };
      body.replaceChildren(
        h('p', null, h('b', null, tr('Contenía: ')), countsLine(meta.counts)),
        h('p', null, h('b', null, tr('Falta hoy: ')), line(d.missing)),
        h('p', null, h('b', null, tr('Editado desde entonces: ')), line(d.changed)),
        h('p', { class: 'muted small' }, tr('Creado después de este punto (se mantiene): {0}.', line(d.newer))),
        h('div', { class: 'btn-row wrap' },
          h('button', { class: 'btn primary', disabled: !sum(d.missing), onclick: () => restore('missing') }, tr('Recuperar lo que falta')),
          h('button', { class: 'btn', disabled: !sum(d.missing) && !sum(d.changed), onclick: () => restore('revert') }, tr('Volver a este punto'))),
        h('p', { class: 'muted small' }, tr('Las imágenes de las fotos no van en los puntos de restauración: se recuperan desde la papelera') + (isNative ? tr(' o desde la carpeta de respaldo del teléfono.') : tr('. Para lo demás, usa un respaldo .zip.'))));
    })().catch(e => body.replaceChildren(h('p', { class: 'warn-text' }, tr('Error: ') + e.message)));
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
        h('p', null, tr('Versión guardada el {0}, antes de editar el registro.', when(v.savedAt))),
        cur ? h('p', null, h('b', null, tr('Distinto a la versión actual en: ')), diff.join(', ') || tr('nada (es igual a la actual)'))
          : h('p', { class: 'warn-text' }, tr('El registro ya no existe (puede estar en la papelera).')),
        h('button', { class: 'btn primary', disabled: !diff.length && !!cur, onclick: async () => {
          if (!confirm(tr('¿Restaurar esta versión? La versión actual quedará guardada en el historial.'))) return;
          await db.put(v.store, structuredClone(v.record), { touch: true });
          api.close();
          afterRestore(tr('Versión restaurada'));
        } }, tr('Restaurar esta versión')));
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
    sectionHead(tr('Respaldo automático')),
    h('p', { class: 'small' }, backup.lastSnapshot ? tr('Último punto de restauración: {0}.', when(backup.lastSnapshot)) : tr('Aún no hay puntos de restauración.'),
      tr(' Se guarda solo unos segundos después de cada cambio y al cerrar la app.')),
    isNative
      ? h('p', { class: 'small' }, folderMeta
        ? [tr('Carpeta en el teléfono: '), h('b', null, tr('Documentos/{0}', folderMeta.dir)), tr(' · actualizada {0}. Incluye datos.json, un historial diario y todas las fotos, y se conserva aunque desinstales la app.', when(folderMeta.at))]
        : tr('La carpeta Documentos/{0} se crea con el primer respaldo.', FOLDER_DEFAULT))
      : h('p', { class: 'small warn-text' }, tr('En el navegador los puntos de restauración quedan dentro del mismo navegador: protegen contra errores de la app, pero no si se borran los datos del navegador o se pierde el teléfono. Exporta un respaldo .zip con frecuencia.')),
    h('p', { class: 'small muted' }, lastZip ? tr('Último respaldo .zip exportado: {0}.', when(lastZip)) : tr('Aún no has exportado un respaldo .zip para guardar fuera del teléfono.')),
    backup.error && h('p', { class: 'small warn-text' }, tr('El último respaldo automático falló: ') + backup.error),
    h('div', { class: 'btn-row wrap' },
      h('button', { class: 'btn primary', onclick: async () => { toast(tr('Respaldando…')); await backupNow(); toast(backup.error ? tr('Error: ') + backup.error : tr('Respaldo al día')); go('#/backups'); } }, icon('check', 18), tr('Respaldar ahora')),
      h('a', { class: 'btn', href: '#/io' }, icon('download', 18), tr('Exportar .zip')),
      isNative && h('button', { class: 'btn', onclick: async () => {
        const f = await readFolderBackup().catch(e => { toast(tr('Error: ') + e.message); return null; });
        if (!f) { toast(tr('No hay respaldo en la carpeta (o lo creó otra instalación: usa Importar respaldo)')); return; }
        if (!confirm(tr('Recuperar desde Documentos/{0}: {1}. Solo se agrega lo que falta. ¿Continuar?', f.dir, countsLine(countsOf(f.data))))) return;
        const st = await restoreSnapshot(f.data, 'missing', f.photoBlob);
        afterRestore(tr('Recuperado: {0} registros', st.agregados) + (st.fotosSinImagen ? tr(' · {0} foto(s) sin imagen', st.fotosSinImagen) : ''));
      } }, icon('upload', 18), tr('Recuperar desde la carpeta'))));

  const integrity = backup.integrity && h('div', { class: 'banner warn' }, icon('shield', 18),
    h('span', null, tr('Faltan {0} registro(s) que estaban en el respaldo automático del {1} y no pasaron por la papelera. ', backup.integrity.missing, when(backup.integrity.at)),
      h('button', { class: 'btn sm', onclick: () => snapshotSheet(snaps.find(s => s.id === backup.integrity.snapId)) }, tr('Revisar y recuperar'))));

  // --- Puntos de restauración ---
  const snapList = snaps.length ? h('div', { class: 'list' }, snaps.map(s => h('button', { class: 'row', onclick: () => snapshotSheet(s) },
    h('span', { class: 'row-main' }, h('b', null, when(s.at)), h('small', { class: 'muted' }, countsLine(s.counts))),
    h('span', { class: 'row-side small muted' }, s.pinned ? tr('antes de un borrado') : REASON[s.reason] || s.reason))))
    : h('p', { class: 'muted small' }, tr('Aún no hay puntos de restauración.'));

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
        h('small', { class: 'muted' }, tr('Borrado {0}{1} · se elimina en {2} día(s)', when(main.deletedAt), extra ? tr(' · con ') + extra : '', left))),
      h('button', { class: 'btn sm', onclick: async () => {
        const r = await db.restoreTrash(items.map(t => t.tid));
        afterRestore(tr('{0} registro(s) restaurados', r.restored) + (r.skipped ? tr(' · {0} ya existían', r.skipped) : ''));
      } }, tr('Restaurar')));
  })) : h('p', { class: 'muted small' }, tr('La papelera está vacía.'));

  // --- Cambios recientes ---
  const vis = versions.filter(v => v.store !== 'projects').slice(0, 40);
  const versionList = vis.length ? h('div', { class: 'list' }, vis.map(v => h('button', { class: 'row', onclick: () => versionSheet(v) },
    h('span', { class: 'row-main' }, h('b', null, label(v.store, v.record)), h('small', { class: 'muted' }, tr('Versión anterior a la edición del {0}', when(v.savedAt)))))))
    : h('p', { class: 'muted small' }, tr('Aún no hay ediciones registradas.'));

  return h('div', { class: 'page narrow' },
    h('h1', null, tr('Respaldos')),
    prog.el,
    integrity,
    status,
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Papelera'), trash.length ? h('button', { class: 'btn sm danger', onclick: async () => {
        if (!confirm(tr('¿Vaciar la papelera? Se eliminarán definitivamente {0} registro(s). No se puede deshacer.', trash.length))) return;
        await db.purgeTrash(trash.map(t => t.tid));
        toast(tr('Papelera vaciada')); go('#/backups');
      } }, tr('Vaciar')) : null),
      h('p', { class: 'muted small' }, tr('Lo que borras queda aquí {0} días.', TRASH_DAYS)),
      trashList),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Cambios recientes')),
      h('p', { class: 'muted small' }, tr('Antes de cada edición se guarda la versión anterior del registro (las últimas 12 por registro, durante 90 días).')),
      versionList),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Puntos de restauración')),
      h('p', { class: 'muted small' }, tr('Copias completas de los datos (sin las imágenes): las últimas 24 y una por día durante 60 días. Hoy hay {0}.', countsLine(cur))),
      snapList),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Importar respaldo')),
      h('p', { class: 'muted small' }, tr('Un respaldo .zip, o el datos.json de la carpeta de respaldo automático (después se te pedirán las fotos). Solo agrega y actualiza: no borra nada.')),
      h('button', { class: 'btn', onclick: () => importFlow(prog) }, icon('upload', 18), tr('Elegir archivo'))));
}
