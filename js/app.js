import { S, loadState, loadMode, setMode, MODES, modeInfo } from './state.js';
import { h, icon, revokeURLs, sheet, toast, go, segmented } from './ui.js';
import { utmOf, fmtDMS } from './fmt.js';
import { startGPS, onGPS, gps } from './gps.js';
import { viewNotebook } from './views/notebook.js';
import { viewNewStop, viewStop } from './views/stop.js';
import { viewMeasure } from './views/measure.js';
import { viewStructure, viewSample, viewPhoto } from './views/records.js';
import { viewMap } from './views/mapview.js';
import { viewAnalysis } from './views/analysis.js';
import { viewData } from './views/data.js';
import { viewIO } from './views/io.js';
import { viewSettings, viewMore } from './views/settings.js';
import { viewBackups } from './views/backups.js';
import { initBackups } from './backup.js';
import { isNative } from './native.js';
import { tr, APP_NAME, LANG, LOCALE } from './i18n.js';

const ROUTES = [
  [/^#\/$/, viewNotebook],
  [/^#\/stop\/new$/, viewNewStop],
  [/^#\/stop\/([^/]+)$/, viewStop],
  [/^#\/measure$/, viewMeasure],
  [/^#\/structure\/([^/]+)$/, viewStructure],
  [/^#\/sample\/([^/]+)$/, viewSample],
  [/^#\/photo\/([^/]+)$/, viewPhoto],
  [/^#\/map$/, viewMap],
  [/^#\/analysis$/, viewAnalysis],
  [/^#\/data$/, viewData],
  [/^#\/io$/, viewIO],
  [/^#\/settings$/, viewSettings],
  [/^#\/more$/, viewMore],
  [/^#\/backups$/, viewBackups],
];
const NO_PROJECT_OK = ['#/settings', '#/io', '#/more', '#/backups'];

// `modes`: en qué modos aparece en la navegación (sin `modes`, en todos). Las rutas siguen abiertas en cualquier modo.
const NAV = [
  { hash: '#/', match: ['#/', '#/stop', '#/structure', '#/sample', '#/photo'], label: tr('Libreta'), icon: 'book', fieldLabel: tr('Terreno'), fieldIcon: 'bolt' },
  { hash: '#/map', label: tr('Mapa'), icon: 'map' },
  { hash: '#/measure', label: tr('Medir'), icon: 'compass', primary: true },
  { hash: '#/analysis', label: tr('Análisis'), icon: 'stereo', modes: ['full', 'lab'] },
  { hash: '#/data', label: tr('Datos'), icon: 'table', desktop: true, modes: ['lab'] },
  { hash: '#/io', label: tr('Exportar'), icon: 'download', desktop: true },
  { hash: '#/backups', label: tr('Respaldos'), icon: 'shield', desktop: true },
  { hash: '#/settings', label: tr('Ajustes'), icon: 'settings', desktop: true },
  { hash: '#/more', match: ['#/more', '#/data', '#/io', '#/settings', '#/backups'], label: tr('Más'), icon: 'more', mobile: true },
];
const navFor = () => NAV.filter(n => !n.modes || n.modes.includes(S.mode));

function buildNav() {
  const field = S.mode === 'field';
  document.getElementById('nav').replaceChildren(
    h('a', { class: 'brand', href: '#/' }, h('img', { src: 'icons/icon.svg', alt: '', width: 28, height: 28 }), h('span', null, APP_NAME)),
    ...navFor().map(n => h('a', {
      href: n.hash, dataset: { hash: n.hash },
      class: 'nav-item' + (n.primary ? ' primary' : '') + (n.desktop ? ' desktop-only' : '') + (n.mobile ? ' mobile-only' : ''),
    }, icon(field && n.fieldIcon || n.icon, 22), h('span', null, field && n.fieldLabel || n.label))));
}
function updateNav(path) {
  for (const a of document.querySelectorAll('.nav-item')) {
    const n = NAV.find(x => x.hash === a.dataset.hash);
    const isDesktop = matchMedia('(min-width: 900px)').matches;
    let on = n.match ? n.match.some(m => m === '#/' ? path === '#/' || /^#\/(stop|structure|sample|photo)/.test(path) : path.startsWith(m)) : path.startsWith(n.hash);
    if (isDesktop && n.mobile) on = false;
    a.classList.toggle('on', on);
  }
}

const gpsChip = h('button', { class: 'gps-chip', type: 'button', onclick: () => positionSheet() });
function drawGps() {
  const f = gps.fix && Date.now() - gps.fix.time < 60000 ? gps.fix : null;
  const q = !f ? 'off' : f.acc <= 8 ? 'ok' : f.acc <= 25 ? 'mid' : 'bad';
  gpsChip.className = 'gps-chip ' + q;
  gpsChip.title = f ? `GPS ±${Math.round(f.acc)} m` : (gps.error || tr('Buscando GPS…'));
  gpsChip.replaceChildren(h('i'), f ? `±${Math.round(f.acc)} m` : 'GPS');
}
// Posición actual en grande, en vivo: lat/lon en grados-minutos-segundos y decimales, y UTM.
function positionSheet() {
  const body = h('div', { class: 'pos-panel' });
  let text = '';
  // Portapapeles moderno; si el navegador o el WebView de Android no lo permite, el método clásico.
  const copy = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; } catch {
      const ta = h('textarea', { readonly: true, style: 'position:fixed;top:0;left:0;opacity:0' });
      ta.value = text;
      document.body.append(ta);
      ta.select();
      try { ok = document.execCommand('copy'); } catch { ok = false; }
      ta.remove();
    }
    toast(ok ? tr('Coordenadas copiadas') : tr('No se pudo copiar'));
  };
  const draw = () => {
    const f = gps.fix && Date.now() - gps.fix.time < 60000 ? gps.fix : null;
    if (!f) { body.replaceChildren(h('p', { class: 'muted' }, gps.error || tr('Esperando señal GPS…'))); return; }
    const u = utmOf(f.lat, f.lon), zone = `${u.zone}${u.south ? 'S' : 'N'}`;
    const lat = fmtDMS(f.lat, 'N', 'S'), lon = fmtDMS(f.lon, 'E', 'W'), dd = `${f.lat.toFixed(6)}, ${f.lon.toFixed(6)}`;
    const E = `${Math.round(u.E)} E`, N = `${Math.round(u.N)} N`;
    text = `${lat}, ${lon}\n${dd}\nUTM ${zone} ${E} ${N}\nWGS84`;
    body.replaceChildren(
      h('div', { class: 'pos-box' }, h('small', null, tr('Posición: Lat/Lon (WGS84)')), h('b', null, lat), h('b', null, lon), h('span', { class: 'pos-dd' }, dd)),
      h('div', { class: 'pos-box' }, h('small', null, tr('Posición: UTM (WGS84)')), h('b', null, zone), h('b', null, E), h('b', null, N)),
      h('p', { class: 'muted small' }, [tr('Precisión ±{0} m', Math.round(f.acc)), f.alt != null && tr('Altitud {0} m', Math.round(f.alt)), new Date(f.time).toLocaleTimeString(LOCALE)].filter(Boolean).join('  ·  ')),
      h('div', { class: 'btn-row' }, h('button', { class: 'btn sm', type: 'button', onclick: copy }, icon('copy', 16), tr('Copiar coordenadas'))),
      S.settings.coordFormat !== 'dms' && h('p', { class: 'muted small' }, tr('Para ver grados, minutos y segundos también en paradas y fotos: Más › Ajustes › Fotos y coordenadas › Formato lat/lon.')));
  };
  const off = onGPS(draw);
  sheet(tr('Posición GPS'), body, { onClose: off });
  draw();
}
// Interruptor de modo: en el computador, los tres botones a la vista; en el teléfono, un botón que abre la lista.
function modeSheet() {
  sheet(tr('Modo de trabajo'), api => h('div', { class: 'list mode-list' },
    h('p', { class: 'muted small' }, tr('Los tres modos usan el mismo proyecto y los mismos datos; solo cambia lo que se muestra.')),
    MODES.map(m => h('button', { class: 'row big mode-row m-' + m.id + (m.id === S.mode ? ' on' : ''), onclick: () => { api.close(); changeMode(m.id); } },
      h('span', { class: 'row-icon' }, icon(m.icon)),
      h('span', { class: 'row-main' }, h('b', null, m.label), h('small', { class: 'muted' }, m.desc)),
      m.id === S.mode && icon('check', 20)))));
}
function changeMode(m) {
  if (m === S.mode) return;
  setMode(m);
  toast(tr('Modo {0}', modeInfo().label));
}
function modeSwitch() {
  const info = modeInfo();
  return [
    h('button', { class: 'tb-mode mobile-only m-' + S.mode, onclick: modeSheet, title: tr('Cambiar modo de trabajo') }, icon(info.icon, 16), h('span', null, info.label)),
    h('div', { class: 'tb-modes desktop-only' }, segmented(MODES.map(m => ({ value: m.id, label: m.label })), S.mode, changeMode)),
  ];
}
function updateTopbar() {
  const tb = document.getElementById('topbar');
  const st = S.activeStop;
  tb.replaceChildren(
    h('a', { class: 'tb-project', href: '#/settings', title: tr('Proyecto (cambiar en Ajustes)') }, icon('folder', 18), h('span', { class: 'ellipsis' }, S.project ? S.project.name : APP_NAME)),
    ...(S.project ? modeSwitch() : []),
    h('div', { class: 'tb-right' },
      S.project && h('a', { class: 'tb-stop' + (st ? '' : ' none'), href: st ? '#/stop/' + st.id : '#/stop/new', title: tr('Parada activa') }, icon('pin', 16), st ? st.code : tr('Sin parada')),
      gpsChip));
  drawGps();
}
// Al cambiar de modo se rehace la navegación; si la pantalla actual no se usa en el nuevo modo, se vuelve al inicio.
function onModeChange() {
  buildNav();
  updateTopbar();
  const path = (location.hash || '#/').split('?')[0];
  const hiddenNow = NAV.some(n => n.modes && !n.modes.includes(S.mode) && path.startsWith(n.hash));
  if (hiddenNow && path !== '#/') go('#/'); else render();
}

let token = 0;
async function render() {
  const my = ++token;
  for (const fn of S.cleanup.splice(0)) { try { fn(); } catch (e) { console.error(e); } }
  revokeURLs();
  document.getElementById('sheet-root').replaceChildren();
  let hash = location.hash || '#/';
  if (hash === '#') hash = '#/';
  const [path, qs] = hash.split('?');
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  let fn = viewNotebook, id;
  for (const [re, f] of ROUTES) { const m = path.match(re); if (m) { fn = f; id = m[1] && decodeURIComponent(m[1]); break; } }
  if (!S.project && !NO_PROJECT_OK.includes(path)) fn = viewNotebook;
  document.body.dataset.route = (path.split('/')[1] || 'home');
  updateNav(path);
  const view = document.getElementById('view');
  try {
    const el = await fn({ id, query });
    if (my !== token) return;
    view.replaceChildren(el);
    window.scrollTo(0, 0);
    if (el && el._mount) el._mount();
  } catch (e) {
    console.error(e);
    if (my === token) view.replaceChildren(h('div', { class: 'page' }, h('h2', null, tr('Ocurrió un error')), h('pre', { class: 'err' }, String(e?.stack || e)), h('a', { class: 'btn', href: '#/' }, tr('Volver a la libreta'))));
  }
}

// Con el teclado abierto se oculta la barra inferior: en el APK la ventana se achica y la barra
// quedaba encima del teclado, tapando el formulario. Se detecta por la altura visible y el foco.
function watchKeyboard() {
  const vv = window.visualViewport;
  if (!vv) return;
  const root = document.documentElement;
  let base = vv.height, width = vv.width;
  const typing = () => {
    const el = document.activeElement;
    return !!el && (el.isContentEditable || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' ||
      (el.tagName === 'INPUT' && !/^(checkbox|radio|range|button|submit|file|color)$/.test(el.type)));
  };
  const update = () => {
    if (Math.abs(vv.width - width) > 40) { width = vv.width; base = vv.height; } // giro de pantalla
    if (vv.height > base) base = vv.height;
    root.classList.toggle('kb', base - vv.height > 150 && typing());
  };
  vv.addEventListener('resize', update);
  document.addEventListener('focusin', () => setTimeout(update, 50));
  document.addEventListener('focusout', () => setTimeout(update, 50));
}

async function boot() {
  document.documentElement.lang = LANG;
  document.title = APP_NAME;
  document.getElementById('nav')?.setAttribute('aria-label', tr('Navegación principal'));
  try {
    await loadState();
  } catch (e) {
    document.getElementById('view').replaceChildren(h('div', { class: 'page' }, h('h2', null, tr('No se pudo abrir la base de datos')), h('p', null, tr('Revisa que el navegador permita almacenamiento local (no uses modo incógnito).')), h('pre', { class: 'err' }, String(e))));
    return;
  }
  if (isNative) document.documentElement.classList.add('native');
  loadMode();
  buildNav();
  watchKeyboard();
  updateTopbar();
  window.addEventListener('hashchange', render);
  window.addEventListener('statechange', updateTopbar);
  window.addEventListener('modechange', onModeChange);
  onGPS(drawGps);
  setInterval(drawGps, 15000);
  startGPS();
  if (navigator.storage?.persist) navigator.storage.persisted().then(p => p || navigator.storage.persist()).catch(() => {});
  // En el APK los archivos ya vienen dentro de la app: el service worker solo hace falta en el navegador.
  if (!isNative && 'serviceWorker' in navigator && !location.search.includes('nosw')) navigator.serviceWorker.register('sw.js').catch(e => console.warn('SW', e));
  await initBackups();
  render();
}
boot();
