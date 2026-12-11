import { h, icon, sheet, toast, field, sectionHead, fmtShortDate } from '../ui.js';
import { pickFiles } from '../camera.js';
import {
  BASES, MAX_AREA_TILES, countTiles, downloadArea, listAreas, deleteArea,
  listCustomLayers, importTilesZip, deleteCustomLayer, saveCustomLayer, passiveStats, clearPassive,
} from '../tiles.js';
import { tr, LOCALE } from '../i18n.js';

const mb = b => (b / 1048576).toFixed(b < 10485760 ? 1 : 0) + ' MB';
const ZMIN = 8;
let running = null;   // descarga en curso (sigue aunque se cierre la ventana)

function kmSize(b) {
  const [[s, w], [n, e]] = b;
  const lat = (s + n) / 2 * Math.PI / 180;
  return [(e - w) * 111.32 * Math.cos(lat), (n - s) * 110.57];
}

// map: mapa Leaflet; onChange(): vuelve a dibujar capas y zonas
export function openOfflineSheet(map, onChange) {
  sheet(tr('Mapas sin conexión'), api => {
    const root = h('div', { class: 'stack' });
    const draw = async () => {
      const b = map.getBounds();
      const bounds = [[b.getSouth(), b.getWest()], [b.getNorth(), b.getEast()]];
      const [kw, kh] = kmSize(bounds);
      const zoom = map.getZoom();

      // --- Guardar la zona visible ---
      const layerSel = new Set(['sat']);
      const zmaxSel = h('select', null, [13, 14, 15, 16, 17, 18].map(z => h('option', { value: z, selected: z === 16 }, tr('Hasta zoom {0}', z) + (z === 16 ? ' (recomendado)' : z >= 17 ? tr(' (mucho detalle)') : ''))));
      const name = h('input', { value: tr('Zona {0}', fmtShortDate(Date.now())), maxlength: 60 });
      const info = h('p', { class: 'small' });
      const dlBtn = h('button', { class: 'btn primary' }, icon('download', 18), tr('Descargar zona'));
      const bar = h('div', { class: 'progress', hidden: true }, h('i'));
      const status = h('p', { class: 'small muted' });
      const cancelBtn = h('button', { class: 'btn sm', hidden: true }, tr('Cancelar'));
      const est = () => {
        const zmax = +zmaxSel.value;
        let n = 0, bytes = 0;
        for (const l of layerSel) { const c = countTiles(bounds, ZMIN, Math.min(zmax, BASES[l].maxNativeZoom)); n += c; bytes += c * BASES[l].kbPerTile * 1024; }
        const over = n > MAX_AREA_TILES;
        info.className = 'small' + (over ? ' warn-text' : '');
        info.textContent = !layerSel.size ? tr('Elige al menos una capa.') : over
          ? tr('{0} teselas: demasiadas (máximo {1}). Acerca el mapa a tu zona de trabajo o baja el zoom máximo.', n.toLocaleString(LOCALE), MAX_AREA_TILES.toLocaleString(LOCALE))
          : tr('{0} teselas, unos {1}.', n.toLocaleString(LOCALE), mb(bytes));
        dlBtn.disabled = over || !layerSel.size || !!running;
        return n;
      };
      zmaxSel.addEventListener('change', est);
      const layerChecks = h('div', { class: 'chips' }, Object.entries(BASES).filter(([, d]) => d.download).map(([id, d]) => {
        const c = h('button', { type: 'button', class: 'chip' + (layerSel.has(id) ? ' on' : ''), onclick: () => { layerSel.has(id) ? layerSel.delete(id) : layerSel.add(id); c.classList.toggle('on'); est(); } }, d.name);
        return c;
      }));
      const showRun = r => {
        bar.hidden = false; cancelBtn.hidden = false;
        bar.firstChild.style.width = `${Math.round(r.done / Math.max(1, r.total) * 100)}%`;
        status.textContent = tr('Descargando "{0}": {1} de {2} teselas', r.name, r.done.toLocaleString(LOCALE), r.total.toLocaleString(LOCALE)) + (r.failed ? tr(' · {0} fallidas', r.failed) : '');
      };
      cancelBtn.onclick = () => running?.ctrl.abort();
      dlBtn.onclick = async () => {
        if (navigator.onLine === false) { toast(tr('Sin conexión: conéctate para descargar')); return; }
        const ctrl = new AbortController();
        running = { ctrl, name: name.value.trim() || tr('Zona'), done: 0, total: est(), failed: 0 };
        dlBtn.disabled = true;
        showRun(running);
        try {
          const area = await downloadArea({ name: running.name, layers: [...layerSel], bounds, zmin: ZMIN, zmax: +zmaxSel.value }, (d, t, a) => {
            running.done = d; running.total = t; running.failed = a.failed;
            if (root.isConnected) showRun(running);
          }, ctrl.signal);
          const n = v => v.toLocaleString(LOCALE);
          toast(area.offline && !area.tiles ? tr('Sin conexión: no se pudo descargar la zona. Conéctate y vuelve a intentarlo.')
            : area.offline ? tr('Se perdió la conexión: quedaron {0} de {1} teselas. Vuelve a descargar la zona con señal.', n(area.tiles), n(area.total))
            : area.partial ? tr('Descarga cancelada: {0} teselas guardadas', n(area.tiles))
            : area.failed ? tr('Zona "{0}" guardada, pero faltan {1} teselas. Descárgala de nuevo con buena señal.', area.name, n(area.failed))
            : tr('Zona "{0}" lista sin conexión ({1})', area.name, mb(area.bytes)), { ms: 7000 });
        } catch (e) { console.error(e); toast(tr('Error al descargar: ') + e.message); }
        running = null;
        onChange();
        if (root.isConnected) draw();
      };
      if (running) showRun(running);

      // --- Zonas guardadas ---
      const areas = await listAreas();
      const areaList = areas.length ? h('div', { class: 'list' }, areas.map(a => h('div', { class: 'row' },
        h('span', { class: 'row-main' }, h('b', null, a.name + (a.partial || a.failed ? ' (incompleta)' : '')),
          h('small', { class: 'muted' }, tr('{0} · zoom {1}–{2} · {3} teselas · {4} · {5}', a.layers.map(l => BASES[l]?.name || l).join(' + '), a.zmin, a.zmax, a.tiles.toLocaleString(LOCALE), mb(a.bytes), fmtShortDate(a.at)))),
        h('button', { class: 'btn sm', onclick: () => { api.close(); map.fitBounds(a.bounds); } }, tr('Ver')),
        h('button', { class: 'icon-btn sm', title: tr('Eliminar zona'), onclick: async () => {
          if (!confirm(tr('¿Eliminar la zona "{0}" ({1})? Las teselas que no use otra zona se borran.', a.name, mb(a.bytes)))) return;
          await deleteArea(a.id); onChange(); draw();
        } }, icon('trash', 16)))))
        : h('p', { class: 'muted small' }, tr('Aún no hay zonas descargadas.'));

      // --- Mapas propios ---
      const layers = await listCustomLayers();
      const tmsChk = h('input', { type: 'checkbox' });
      const impBar = h('div', { class: 'progress', hidden: true }, h('i'));
      const customList = layers.length ? h('div', { class: 'list' }, layers.map(l => {
        const op = h('input', { type: 'range', min: 0.2, max: 1, step: 0.05, value: l.opacity ?? 1, title: tr('Opacidad'), style: { width: '90px' } });
        op.addEventListener('change', async () => { l.opacity = +op.value; await saveCustomLayer(l); onChange(); });
        return h('div', { class: 'row' },
          h('span', { class: 'row-main' }, h('b', null, l.name), h('small', { class: 'muted' }, tr('zoom {0}–{1} · {2} teselas · {3}', l.minZoom, l.maxZoom, l.count.toLocaleString(LOCALE), mb(l.bytes)))),
          op,
          h('button', { class: 'btn sm', onclick: () => { api.close(); map.fitBounds(l.bounds); } }, tr('Ver')),
          h('button', { class: 'icon-btn sm', title: tr('Eliminar mapa'), onclick: async () => {
            if (!confirm(tr('¿Eliminar el mapa "{0}" ({1})?', l.name, mb(l.bytes)))) return;
            await deleteCustomLayer(l.id); onChange(); draw();
          } }, icon('trash', 16)));
      })) : null;
      const importBtn = h('button', { class: 'btn' }, icon('upload', 18), tr('Importar .zip de teselas'));
      importBtn.onclick = async () => {
        const [f] = await pickFiles({ accept: '.zip,application/zip' });
        if (!f) return;
        importBtn.disabled = true;
        try {
          toast(tr('Importando mapa…'));
          const meta = await importTilesZip(f, { tms: tmsChk.checked || null }, (i, n) => { impBar.hidden = false; impBar.firstChild.style.width = `${Math.round(i / n * 100)}%`; });
          toast(tr('Mapa "{0}" importado: {1} teselas, zoom {2}–{3}', meta.name, meta.count.toLocaleString(LOCALE), meta.minZoom, meta.maxZoom), { ms: 6000 });
          onChange();
          api.close();
          map.fitBounds(meta.bounds);
        } catch (e) { console.error(e); toast(tr('Error: ') + e.message, { ms: 8000 }); importBtn.disabled = false; impBar.hidden = true; }
      };

      const ps = await passiveStats();

      root.replaceChildren(
        h('div', { class: 'stack sheet-sec' },
          sectionHead(tr('Guardar la zona visible')),
          h('p', { class: 'muted small' }, tr('Encuadra en el mapa tu zona de trabajo y descárgala con señal antes de salir. Zona visible: {0} × {1} km (zoom actual {2}).', kw.toFixed(1), kh.toFixed(1), zoom)),
          field(tr('Nombre'), name),
          field(tr('Capas'), layerChecks),
          field(tr('Detalle'), zmaxSel, tr('Zoom 16 muestra caminos y quebradas; 17–18 sirve para ubicarse en el afloramiento, pero ocupa 4 a 16 veces más.')),
          info,
          h('div', { class: 'btn-row wrap' }, dlBtn, cancelBtn),
          bar, status,
          h('p', { class: 'muted small' }, tr('La capa Calles (OSM) no se puede descargar por zonas (sus servidores no lo permiten); guarda solo lo que ya viste.'))),
        h('div', { class: 'stack sheet-sec' }, sectionHead(tr('Zonas descargadas')), areaList),
        h('div', { class: 'stack sheet-sec' },
          sectionHead(tr('Mapas propios (QGIS)')),
          h('p', { class: 'muted small' }, tr('Tu ortofoto, mapa geológico o carta escaneada. En QGIS: Caja de herramientas › Herramientas ráster › "Generar teselas XYZ (Directorio)", formato PNG o JPG, zoom mínimo y máximo (p. ej. 12 a 17). Comprime la carpeta que genera en un .zip y cópialo al teléfono.')),
          customList,
          h('label', { class: 'check' }, tmsChk, tr('Eje Y invertido (TMS, p. ej. gdal2tiles)')),
          importBtn, impBar),
        h('div', { class: 'stack sheet-sec' },
          sectionHead(tr('Caché automática')),
          h('p', { class: 'muted small' }, tr('Lo que ves con señal también se guarda: {0} de un máximo de {1} teselas (se borran primero las más antiguas).', ps.count.toLocaleString(LOCALE), ps.max.toLocaleString(LOCALE))),
          h('button', { class: 'btn sm', disabled: !ps.count, onclick: async () => { if (!confirm(tr('¿Vaciar la caché automática? Las zonas descargadas y los mapas propios no se tocan.'))) return; await clearPassive(); draw(); } }, tr('Vaciar caché automática'))));
      est();
    };
    draw().catch(e => root.replaceChildren(h('p', { class: 'warn-text' }, tr('Error: ') + e.message)));
    return root;
  }, { wide: true });
}
