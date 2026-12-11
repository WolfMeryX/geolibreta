import * as db from '../db.js';
import { S, loadState, emit } from '../state.js';
import { h, icon, field, toast, go, shareOrDownload, download, isTouch, sectionHead } from '../ui.js';
import { buildBackup, importFiles, buildGisPackage, csvBlob, kmlBlob, importLabResults } from '../exporter.js';
import { isNative, EXPORT_DIR } from '../native.js';
import { FOLDER_DEFAULT } from '../backup.js';
import { pickFiles } from '../camera.js';
import { tr, LOCALE } from '../i18n.js';

function progressBox() {
  const el = h('div', { class: 'progress', hidden: true }, h('i'));
  return {
    el,
    set(i, n, label) { el.hidden = false; el.firstChild.style.width = `${Math.round(i / Math.max(1, n) * 100)}%`; el.title = label || ''; },
    done() { el.hidden = true; },
  };
}

// Importa un respaldo .zip, o datos.json + fotos de la carpeta de respaldo automático (en dos pasos).
export async function importFlow(prog) {
  const files = await pickFiles({ accept: '.zip,application/zip,.json,application/json', multiple: true });
  if (!files.length) return;
  try {
    toast(tr('Importando…'));
    let st = await importFiles(files, (i, n) => prog.set(i, n));
    const json = files.find(f => /\.json$/i.test(f.name));
    if (json && st.fotosSinImagen && confirm(tr('El respaldo tiene {0} foto(s). Ahora elige las fotos de la carpeta "fotos" del respaldo (puedes seleccionarlas todas).', st.fotosSinImagen))) {
      const imgs = await pickFiles({ accept: 'image/jpeg,.jpg', multiple: true });
      if (imgs.length) {
        const st2 = await importFiles([json, ...imgs], (i, n) => prog.set(i, n));
        st = { ...st2, nuevos: st.nuevos + st2.nuevos, actualizados: st.actualizados + st2.actualizados };
      }
    }
    prog.done();
    await loadState();
    if (!S.project) { const ps = await db.all('projects'); if (ps[0]) { S.project = ps[0]; await db.setMeta('currentProject', ps[0].id); } }
    emit();
    toast(tr('Importado: {0} nuevos, {1} actualizados, {2} sin cambios', st.nuevos, st.actualizados, st.sinCambios) + (st.fotosSinImagen ? tr(' · {0} foto(s) sin imagen', st.fotosSinImagen) : ''), { ms: 7000 });
    go('#/');
  } catch (e) { console.error(e); prog.done(); toast(tr('Error: ') + e.message, { ms: 7000 }); }
}

export async function viewIO({ query = {} } = {}) {
  const prog = progressBox();
  const has = !!S.project;
  const out = async (fn, label) => {
    try {
      toast(label + '…');
      const { blob, name } = await fn();
      prog.done();
      const r = await shareOrDownload(blob, name);
      if (r === 'saved') toast(tr('{0} quedó en Documentos/{1}, pero no se envió fuera del teléfono', name, EXPORT_DIR), { ms: 6000 });
      else if (r !== 'cancelled') toast(tr('{0} ({1} MB) listo', name, (blob.size / 1048576).toFixed(1)));
      return r;
    } catch (e) { console.error(e); prog.done(); toast(tr('Error: ') + e.message); return 'error'; }
  };
  const backup = async all => {
    const r = await out(() => buildBackup(all, (i, n) => prog.set(i, n)), tr('Preparando respaldo'));
    // Cuenta como respaldo solo si el archivo salió del teléfono (compartido) o se descargó en el PC.
    if (r === 'shared' || r === 'downloaded') {
      await db.setMeta('lastBackup', Date.now());
      lastTxt.textContent = lastText(Date.now());
    }
  };
  const lastText = t => t ? tr('Último respaldo: {0}.', new Date(t).toLocaleString(LOCALE)) : tr('Aún no has hecho un respaldo.');
  const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
  const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
  const lastBackup = await db.getMeta('lastBackup', 0);
  const lastTxt = h('span', null, lastText(lastBackup));

  const page = h('div', { class: 'page narrow' },
    h('h1', null, tr('Exportar e importar')),
    prog.el,
    has && h('div', { class: 'card pad stack' },
      sectionHead(tr('Respaldo completo')),
      h('p', { class: 'muted small' }, tr('Un archivo .zip con todos los datos y fotos. Sirve para no perder información si el teléfono se daña, y para pasar los datos al computador (impórtalo allí desde esta misma pantalla). '),
        isNative ? tr('Se guarda en Documentos/{0} y se abre el menú para enviarlo a Drive, correo o WhatsApp. ', EXPORT_DIR) : '',
        lastTxt),
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn primary', onclick: () => backup(false) }, icon(isTouch() ? 'share' : 'download', 18), tr('Respaldar este proyecto')),
        h('button', { class: 'btn', onclick: () => backup(true) }, tr('Respaldar todos los proyectos')))),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Importar respaldo')),
      h('p', { class: 'muted small' }, tr('Fusiona un respaldo .zip (o el datos.json de la carpeta de respaldo automático) con los datos de este dispositivo: agrega lo que falta y actualiza lo que se editó más recientemente. No borra nada.')),
      h('button', { class: 'btn', onclick: () => importFlow(prog) }, icon('upload', 18), tr('Elegir archivo'))),
    has && h('div', { class: 'card pad stack' },
      sectionHead(tr('Exportar para SIG / QGIS')),
      h('p', { class: 'muted small' }, tr('Paquete .zip con GeoJSON (paradas, estructuras, muestras, fotos), CSV con coordenadas WGS84 y UTM, KML para Google Earth y las fotos renombradas por parada.')),
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn primary', onclick: () => out(() => buildGisPackage((i, n) => prog.set(i, n)), tr('Preparando paquete SIG')) }, icon('folder', 18), tr('Paquete SIG completo')),
        h('button', { class: 'btn', onclick: () => out(kmlBlob, tr('Preparando KML')) }, tr('Solo KML'))),
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn sm', onclick: () => out(() => csvBlob('stops'), 'CSV') }, tr('CSV paradas')),
        h('button', { class: 'btn sm', onclick: () => out(() => csvBlob('structures'), 'CSV') }, tr('CSV estructuras')),
        h('button', { class: 'btn sm', onclick: () => out(() => csvBlob('samples'), 'CSV') }, tr('CSV muestras')))),
    has && S.mode === 'lab' && h('div', { class: 'card pad stack', id: 'lab-import' },
      sectionHead(tr('Importar resultados de laboratorio')),
      h('p', { class: 'muted small' }, tr('CSV (coma o punto y coma) con una columna de código de muestra ("codigo", "muestra", "sample"…) y una columna por elemento, p. ej. "Cu (%)", "Au (ppm)". Cada valor se agrega a los resultados de la muestra con el mismo código.')),
      h('button', { class: 'btn', onclick: async () => {
        const [f] = await pickFiles({ accept: '.csv,text/csv,.txt' });
        if (!f) return;
        try {
          const r = await importLabResults(f);
          toast(tr('{0} muestra(s) actualizadas', r.matched) + (r.missing.length ? tr(' · {0} código(s) no encontrados: {1}{2}', r.missing.length, r.missing.slice(0, 5).join(', '), r.missing.length > 5 ? '…' : '') : ''), { ms: 8000 });
        } catch (e) { toast(tr('Error: ') + e.message); }
      } }, icon('upload', 18), tr('Elegir CSV'))),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Almacenamiento')),
      est && h('p', { class: 'small' }, tr('Usado: {0} MB de {1} GB disponibles para la app.', (est.usage / 1048576).toFixed(1), (est.quota / 1073741824).toFixed(1))),
      isNative ? h('p', { class: 'small' }, tr('En la app Android los datos se guardan dentro de la app: Android no los borra para liberar espacio, solo si desinstalas la app. Además, el respaldo automático deja una copia en Documentos/{0}.', FOLDER_DEFAULT)) : [
      h('p', { class: 'small ' + (persisted ? '' : 'warn-text') }, persisted ? tr('Almacenamiento persistente activado: el navegador no borrará los datos para liberar espacio.') : tr('El almacenamiento aún no es persistente. Instala la app en la pantalla de inicio (menú del navegador › "Instalar app") para protegerlo, y respalda con frecuencia.')),
      !persisted && navigator.storage?.persist && h('button', { class: 'btn sm', onclick: async () => { const ok = await navigator.storage.persist(); toast(ok ? tr('Almacenamiento persistente activado') : tr('El navegador no lo concedió (instala la app primero)')); go('#/io'); } }, tr('Solicitar almacenamiento persistente'))]));
  if (query.lab) page._mount = () => document.getElementById('lab-import')?.scrollIntoView({ block: 'start' });
  return page;
}
