import { S, projectData, typeById, saveSettings } from '../state.js';
import { h, icon, go, toast } from '../ui.js';
import { gps, onGPS } from '../gps.js';
import { fmtUTM, structValue, fmtPlane, fmtLine } from '../fmt.js';
import { norm360 } from '../sg.js';
import { BASES, baseLayer, customLayer, listCustomLayers, listAreas, migrateOldTileCache } from '../tiles.js';
import { openOfflineSheet } from './offline.js';
import { tr, trv } from '../i18n.js';

// Capas superpuestas visibles por defecto (lo que la usuaria cambia queda guardado en Ajustes)
const OVERLAY_DEFAULT = { Paradas: true, Estructuras: true, Muestras: true, Fotos: false, 'Zonas sin conexión': true };

function svgIcon(html, size, anchor) {
  return L.divIcon({ className: 'mk', html, iconSize: [size, size], iconAnchor: anchor || [size / 2, size / 2] });
}
// Símbolo de rumbo/manteo: línea de rumbo con tic hacia la dirección de manteo
function planeSymbol(st, color) {
  const rot = norm360(st.dipDir - 90);
  const dip = Math.round(st.dip);
  const el = document.createElement('div');
  el.className = 'mk-struct';
  el.innerHTML = `<svg width="44" height="44" viewBox="-22 -22 44 44"><g transform="rotate(${rot})" stroke="${color}" stroke-width="3" stroke-linecap="round"><line x1="0" y1="-13" x2="0" y2="13" stroke="#fff" stroke-width="6"/><line x1="0" y1="0" x2="8" y2="0" stroke="#fff" stroke-width="6"/><line x1="0" y1="-13" x2="0" y2="13"/><line x1="0" y1="0" x2="8" y2="0"/></g></svg><span style="color:${color}">${dip}</span>`;
  return L.divIcon({ className: 'mk', html: el, iconSize: [44, 44], iconAnchor: [22, 22] });
}
function lineSymbol(st, color) {
  const el = document.createElement('div');
  el.className = 'mk-struct';
  el.innerHTML = `<svg width="44" height="44" viewBox="-22 -22 44 44"><g transform="rotate(${norm360(st.trend)})" stroke-linecap="round"><line x1="0" y1="10" x2="0" y2="-12" stroke="#fff" stroke-width="6"/><line x1="0" y1="10" x2="0" y2="-12" stroke="${color}" stroke-width="3"/><path d="M0,-17 L-5,-8 L5,-8 Z" fill="${color}" stroke="#fff" stroke-width="1.5"/></g></svg><span style="color:${color}">${Math.round(st.plunge)}</span>`;
  return L.divIcon({ className: 'mk', html: el, iconSize: [44, 44], iconAnchor: [22, 22] });
}

function popup(title, lines, href) {
  return h('div', { class: 'pop' }, h('b', null, title), ...lines.filter(Boolean).map(l => h('div', { class: 'small' }, l)), href && h('a', { class: 'btn sm', href }, tr('Abrir')));
}

export async function viewMap({ query }) {
  const el = h('div', { class: 'map', id: 'map' });
  const crossBtn = h('button', { class: 'map-fab', title: tr('Crear parada en el centro del mapa') }, icon('plus'), h('span', null, tr('Parada aquí')));
  const meBtn = h('button', { class: 'map-fab round', title: tr('Centrar en mi posición'), 'aria-label': tr('Centrar en mi posición') }, icon('locate'));
  const fitBtn = h('button', { class: 'map-fab round', title: tr('Ver todos los datos'), 'aria-label': tr('Ver todos los datos') }, icon('layers'));
  const offBtn = h('button', { class: 'map-fab round', title: tr('Mapas sin conexión'), 'aria-label': tr('Mapas sin conexión') }, icon('cloudOff'));
  const cross = h('div', { class: 'map-cross', hidden: true });
  const coordBar = h('div', { class: 'map-coords mono' });
  const wrap = h('div', { class: 'map-wrap' }, el, cross, coordBar, h('div', { class: 'map-tools' }, offBtn, meBtn, fitBtn, crossBtn));
  const data = await projectData();
  await migrateOldTileCache().catch(e => console.warn('Migración de teselas', e));

  wrap._mount = () => {
    const map = L.map(el, { zoomControl: true, attributionControl: true, maxZoom: 19 });
    const bases = Object.fromEntries(Object.entries(BASES).map(([id, d]) => [d.name, baseLayer(id)]));
    // Antes se guardaba el nombre ('Satélite'…); ahora el id ('sat'), que no cambia con el idioma.
    const saved = S.settings.basemap;
    const baseId = BASES[saved] ? saved : Object.keys(BASES).find(id => BASES[id].name === trv(saved)) || 'sat';
    bases[BASES[baseId].name].addTo(map);
    map.on('baselayerchange', e => { const id = Object.keys(BASES).find(k => BASES[k].name === e.name); if (id) { S.settings.basemap = id; saveSettings(); } });
    const overlayOn = name => (S.settings.mapOverlays || {})[name] ?? OVERLAY_DEFAULT[name] ?? true;
    let leaving = false;   // al salir, Leaflet quita las capas: no hay que guardarlo como elección
    const setOverlay = (name, on) => { if (leaving) return; S.settings.mapOverlays = { ...(S.settings.mapOverlays || {}), [name]: on }; saveSettings(); };
    map.on('overlayadd', e => setOverlay(overlayId(e.name), true));
    map.on('overlayremove', e => setOverlay(overlayId(e.name), false));

    const stopsL = L.layerGroup(), structL = L.layerGroup(), samplesL = L.layerGroup(), photosL = L.layerGroup();
    const stopById = new Map(data.stops.map(s => [s.id, s]));
    const bounds = [];
    for (const s of data.stops) {
      if (s.lat == null) continue;
      bounds.push([s.lat, s.lon]);
      const ic = document.createElement('div');
      ic.className = 'mk-stop' + (S.activeStop?.id === s.id ? ' active' : '') + (s.kind === 'punto' ? ' pt' : '');
      ic.textContent = s.code;
      L.marker([s.lat, s.lon], { icon: L.divIcon({ className: 'mk', html: ic, iconSize: null, iconAnchor: [0, 0] }), zIndexOffset: 500 })
        .bindPopup(() => popup(s.code + (s.title ? ' · ' + s.title : ''), [fmtUTM(s.lat, s.lon), s.unit, s.kind === 'punto' && s.description], '#/stop/' + s.id))
        .addTo(stopsL);
    }
    for (const st of data.structures) {
      const stop = stopById.get(st.stopId);
      const lat = st.lat ?? stop?.lat, lon = st.lon ?? stop?.lon;
      if (lat == null) continue;
      if (st.lat != null) bounds.push([lat, lon]);
      const t = typeById(st.typeId);
      const iconS = st.geom === 'line' ? (st.trend != null && lineSymbol(st, t.color)) : (st.dipDir != null && planeSymbol(st, t.color));
      if (!iconS) continue;
      L.marker([lat, lon], { icon: iconS })
        .bindPopup(() => popup(`#${st.num} ${t.name}`, [structValue(st), stop && tr('Parada ') + stop.code, st.note], '#/structure/' + st.id))
        .addTo(structL);
    }
    for (const sm of data.samples) {
      const stop = stopById.get(sm.stopId);
      const lat = sm.lat ?? stop?.lat, lon = sm.lon ?? stop?.lon;
      if (lat == null) continue;
      if (sm.lat != null) bounds.push([lat, lon]);
      const ic = document.createElement('div');
      ic.className = 'mk-sample';
      ic.textContent = sm.code;
      L.marker([lat, lon], { icon: L.divIcon({ className: 'mk', html: ic, iconSize: null, iconAnchor: [-6, 18] }) })
        .bindPopup(() => popup(tr('Muestra ') + sm.code, [trv(sm.type), sm.lithology], '#/sample/' + sm.id))
        .addTo(samplesL);
    }
    for (const ph of data.photos) {
      if (ph.lat == null) continue;
      L.circleMarker([ph.lat, ph.lon], { radius: 4, color: '#fff', weight: 1.5, fillColor: '#0ea5e9', fillOpacity: 1 })
        .bindPopup(() => popup(tr('Foto'), [ph.caption, ph.heading != null ? tr('Az. {0}°', Math.round(ph.heading)) : ''], '#/photo/' + ph.id))
        .addTo(photosL);
    }
    const zonesL = L.layerGroup();
    const fixedIds = { Paradas: stopsL, Estructuras: structL, Muestras: samplesL, Fotos: photosL, 'Zonas sin conexión': zonesL };
    for (const [name, layer] of Object.entries(fixedIds)) if (overlayOn(name)) layer.addTo(map);
    const fixed = Object.fromEntries(Object.entries(fixedIds).map(([name, layer]) => [tr(name), layer]));
    const overlayId = label => Object.keys(fixedIds).find(k => tr(k) === label)
      ?? (label.startsWith(tr('Mapa: ')) ? 'Mapa: ' + label.slice(tr('Mapa: ').length) : label);
    const ctl = L.control.layers(bases, fixed, { collapsed: true }).addTo(map);
    L.control.scale({ imperial: false, position: 'topleft' }).addTo(map); // abajo la tapan los créditos en pantallas angostas

    // Mapas propios (QGIS) y contorno de las zonas descargadas; se rehacen al cambiar algo en "Mapas sin conexión".
    let customs = [];
    const refreshOffline = async () => {
      for (const c of customs) { ctl.removeLayer(c); map.removeLayer(c); }
      customs = [];
      for (const meta of await listCustomLayers()) {
        const layer = customLayer(meta);
        ctl.addOverlay(layer, tr('Mapa: ') + meta.name);
        if (overlayOn('Mapa: ' + meta.name)) layer.addTo(map);
        customs.push(layer);
      }
      zonesL.clearLayers();
      for (const a of await listAreas()) {
        L.rectangle(a.bounds, { color: '#9a3412', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(zonesL);
      }
    };
    refreshOffline().catch(e => console.warn(e));
    offBtn.onclick = () => openOfflineSheet(map, () => refreshOffline().catch(e => console.warn(e)));

    const toggleStructs = () => {
      const z = map.getZoom();
      el.classList.toggle('zoom-far', z < 14);   // muestras
      // Símbolos de estructura: más grandes al alejarse, para que se distingan sobre la imagen satelital.
      // Solo se ocultan a escala regional (zoom < 11, decenas de km en pantalla), donde se amontonarían.
      el.style.setProperty('--sym', z >= 16 ? 1 : z >= 15 ? 1.15 : z >= 14 ? 1.3 : 1.5);
      el.classList.toggle('sym-off', z < 11);
    };
    map.on('zoomend', toggleStructs);

    let meMarker = null, meCircle = null;
    const drawMe = g => {
      if (!g.fix) return;
      const ll = [g.fix.lat, g.fix.lon];
      if (!meMarker) {
        meCircle = L.circle(ll, { radius: g.fix.acc, color: '#2563eb', weight: 1, fillOpacity: 0.12, interactive: false }).addTo(map);
        meMarker = L.circleMarker(ll, { radius: 7, color: '#fff', weight: 2.5, fillColor: '#2563eb', fillOpacity: 1, interactive: false }).addTo(map);
      } else { meMarker.setLatLng(ll); meCircle.setLatLng(ll).setRadius(g.fix.acc); }
    };
    drawMe(gps);
    S.cleanup.push(onGPS(drawMe));

    const focus = query.focus && stopById.get(query.focus);
    if (focus?.lat != null) map.setView([focus.lat, focus.lon], 16);
    else if (bounds.length) map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
    else if (gps.fix) map.setView([gps.fix.lat, gps.fix.lon], 14);
    else map.setView([-23.6, -69.5], 6);
    toggleStructs();

    const showCoords = () => { const c = map.getCenter(); coordBar.textContent = fmtUTM(c.lat, c.lng); };
    map.on('move', () => { if (!cross.hidden) showCoords(); });

    meBtn.onclick = () => gps.fix ? map.setView([gps.fix.lat, gps.fix.lon], Math.max(map.getZoom(), 16)) : toast(gps.error || tr('Aún no hay posición GPS'));
    fitBtn.onclick = () => bounds.length ? map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 }) : toast(tr('No hay datos con coordenadas'));
    crossBtn.onclick = () => {
      if (cross.hidden) {
        cross.hidden = false; coordBar.hidden = false; showCoords();
        crossBtn.replaceChildren(icon('check'), h('span', null, tr('Confirmar ubicación')));
        crossBtn.classList.add('primary');
      } else {
        const c = map.getCenter();
        go(`#/stop/new?lat=${c.lat.toFixed(7)}&lon=${c.lng.toFixed(7)}`);
      }
    };
    coordBar.hidden = true;
    setTimeout(() => map.invalidateSize(), 50);
    S.cleanup.push(() => { leaving = true; map.remove(); });
  };
  return wrap;
}
