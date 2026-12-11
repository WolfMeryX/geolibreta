import { isNative, saveAndShare, saveFile, haptic } from './native.js';
import { tr, trv, LOCALE } from './i18n.js';

const SVGNS = 'http://www.w3.org/2000/svg';

function applyAttrs(el, attrs, isSvg) {
  let value;
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') isSvg ? el.setAttribute('class', v) : (el.className = v);
    else if (k === 'style' && typeof v === 'object') {
      for (const [sk, sv] of Object.entries(v)) {
        if (sv == null) continue;
        sk.startsWith('--') ? el.style.setProperty(sk, sv) : (el.style[sk] = sv);
      }
    }
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'value') value = v;
    else if (!isSvg && ['checked', 'disabled', 'multiple', 'hidden', 'selected', 'open', 'muted', 'autoplay'].includes(k)) el[k] = !!v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  return value;
}
function append(el, kids) {
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false || c === true) continue;
    el.append(c instanceof Node ? c : String(c));
  }
}
export function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  const value = applyAttrs(el, attrs, false);
  append(el, kids);
  if (value !== undefined) el.value = value;
  return el;
}
export function s(tag, attrs, ...kids) {
  const el = document.createElementNS(SVGNS, tag);
  applyAttrs(el, attrs, true);
  append(el, kids);
  return el;
}

const ICONS = {
  book: 'M4 4h11a3 3 0 0 1 3 3v14H7a3 3 0 0 1-3-3z|M4 18a3 3 0 0 1 3-3h11',
  map: 'M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2z|M9 4v14|M15 6v14',
  compass: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z|M15.5 8.5l-2 5-5 2 2-5z',
  stereo: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z|M4.5 8c5 0 11 3 13 12|M12 3v18',
  more: 'M5 12h.01|M12 12h.01|M19 12h.01',
  table: 'M3 5h18v14H3z|M3 10h18|M3 15h18|M9 5v14',
  download: 'M12 3v12|M7 10l5 5 5-5|M4 21h16',
  upload: 'M12 21V9|M7 14l5-5 5 5|M4 3h16',
  settings: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z|M12 2v3|M12 19v3|M2 12h3|M19 12h3|M4.9 4.9 7 7|M17 17l2.1 2.1|M4.9 19.1 7 17|M17 7l2.1-2.1',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4z|M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  image: 'M4 5h16v14H4z|M4 15l4-4 5 5|M13 13l2-2 5 5|M15.5 8.5h.01',
  plus: 'M12 5v14|M5 12h14',
  pin: 'M12 21s-7-6.5-7-12a7 7 0 0 1 14 0c0 5.5-7 12-7 12z|M12 11.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  rock: 'M3 17l3-8 6-4 6 4 3 9-8 3z|M6 9l6 3 6-3|M12 12v8',
  locate: 'M12 2v4|M12 18v4|M2 12h4|M18 12h4|M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z',
  trash: 'M4 7h16|M9 7V4h6v3|M6 7l1 13h10l1-13',
  back: 'M15 5l-7 7 7 7',
  x: 'M6 6l12 12|M18 6 6 18',
  edit: 'M4 20h4L19 9l-4-4L4 16z',
  layers: 'M12 3 2 8l10 5 10-5z|M2 13l10 5 10-5',
  check: 'M5 12l5 5 9-11',
  pause: 'M8 5v14|M16 5v14',
  play: 'M7 4l12 8-12 8z',
  keyboard: 'M3 6h18v12H3z|M7 10h.01|M11 10h.01|M15 10h.01|M7 14h10',
  share: 'M12 3v13|M7 8l5-5 5 5|M5 12v8h14v-8',
  link: 'M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1|M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1',
  search: 'M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14z|M20 20l-4-4',
  target: 'M12 3a9 9 0 1 0 0 18 9 9 0 1 0 0-18z|M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z|M12 12h.01',
  folder: 'M3 6h6l2 2h10v11H3z',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z|M9 12l2 2 4-4',
  cloudOff: 'M3 3l18 18|M8 7a6 6 0 0 1 10.5 3.5A4 4 0 0 1 20 18|M6.5 8.5A5 5 0 0 0 7 18h10',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  flask: 'M9 3h6|M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3|M7.5 15h9',
  flag: 'M5 21V4|M5 4h12l-2.5 4L17 12H5',
  note: 'M5 3h10l4 4v14H5z|M9 11h6|M9 15h6|M14 3v5h5',
  next: 'M5 12h14|M13 6l6 6-6 6',
  copy: 'M9 9h11v11H9z|M5 15H4V4h11v1',
};
export function icon(name, size = 22) {
  const el = s('svg', { viewBox: '0 0 24 24', width: size, height: size, fill: 'none', stroke: 'currentColor', 'stroke-width': name === 'more' ? 3.2 : 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: 'ic', 'aria-hidden': 'true' });
  for (const d of (ICONS[name] || '').split('|')) el.append(s('path', { d }));
  return el;
}

let toastTimer;
export function toast(msg, { action, onAction, ms } = {}) {
  const root = document.getElementById('toast');
  root.replaceChildren(h('span', null, msg));
  if (action) root.append(h('button', { class: 'toast-btn', onclick: () => { root.classList.remove('show'); onAction(); } }, action));
  root.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => root.classList.remove('show'), ms || (action ? 6000 : 2600));
}

export function sheet(title, body, { onClose, wide } = {}) {
  const root = document.getElementById('sheet-root');
  let wrap;
  const esc = e => { if (e.key === 'Escape') api.close(); };
  const api = {
    close() {
      if (!wrap.isConnected) return;
      wrap.remove();
      document.removeEventListener('keydown', esc);
      onClose && onClose();
    },
  };
  const content = typeof body === 'function' ? body(api) : body;
  wrap = h('div', { class: 'sheet-wrap', onclick: e => { if (e.target === wrap) api.close(); } },
    h('div', { class: 'sheet' + (wide ? ' wide' : ''), role: 'dialog', 'aria-label': title },
      h('div', { class: 'sheet-head' }, h('h3', null, title),
        h('button', { class: 'icon-btn', type: 'button', onclick: () => api.close(), 'aria-label': tr('Cerrar') }, icon('x'))),
      h('div', { class: 'sheet-body' }, content)));
  root.append(wrap);
  document.addEventListener('keydown', esc);
  return api;
}

export function field(label, input, hint) {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), input, hint && h('small', { class: 'hint' }, hint));
}

export function chipGroup(options, value, onChange, { multi = false, className = '' } = {}) {
  const sel = new Set(multi ? (value || []) : [value]);
  const wrap = h('div', { class: 'chips ' + className });
  const draw = () => wrap.replaceChildren(...options.map(o => h('button', {
    type: 'button',
    class: 'chip' + (sel.has(o.value) ? ' on' : ''),
    style: o.color ? { '--c': o.color } : null,
    title: o.title || null,
    onclick: () => {
      if (multi) { sel.has(o.value) ? sel.delete(o.value) : sel.add(o.value); onChange([...sel]); }
      else { sel.clear(); sel.add(o.value); onChange(o.value); }
      draw();
    },
  }, o.color && h('i', { class: 'dot' }), o.label)));
  draw();
  wrap.set = v => { sel.clear(); (multi ? v : [v]).forEach(x => sel.add(x)); draw(); };
  return wrap;
}

export function segmented(options, value, onChange) {
  const wrap = h('div', { class: 'seg' });
  const draw = () => wrap.replaceChildren(...options.map(o => h('button', {
    type: 'button', class: o.value === value ? 'on' : '',
    onclick: () => { value = o.value; draw(); onChange(o.value); },
  }, o.label)));
  draw();
  return wrap;
}

export function debounce(fn, ms = 400) {
  let t = null;
  const d = (...args) => { clearTimeout(t); t = setTimeout(() => { t = null; fn(...args); }, ms); };
  d.flush = () => { if (t) { clearTimeout(t); t = null; fn(); } };
  return d;
}

const p2 = n => String(n).padStart(2, '0');
export function isoLocal(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())}`;
}
export const dayKey = ts => isoLocal(ts || 0).slice(0, 10);
export const fmtDate = ts => new Date(ts).toLocaleDateString(LOCALE, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
export const fmtShortDate = ts => new Date(ts).toLocaleDateString(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' });
export const fmtTime = ts => new Date(ts).toLocaleTimeString(LOCALE, { hour: '2-digit', minute: '2-digit' });

export function download(blob, name) {
  if (isNative) {
    saveFile(blob, name).then(where => toast(tr('Guardado en ') + where, { ms: 5000 })).catch(e => toast(tr('No se pudo guardar: ') + e.message));
    return;
  }
  const a = h('a', { href: URL.createObjectURL(blob), download: name, style: { display: 'none' } });
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
}
export const isTouch = () => matchMedia('(pointer: coarse)').matches;

// iPhone/iPad abriendo la app en una pestaña de Safari (no instalada en la pantalla de inicio).
// Ahí los datos quedan separados de la app instalada y Safari puede borrarlos si pasa días sin uso.
const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export function iosInstallHint() {
  if (!isIOS() || navigator.standalone) return null;
  return h('div', { class: 'banner warn' }, icon('download', 18),
    h('span', null, h('b', null, tr('Instala GeoFieldbook antes de usarla. ')),
      tr('En Safari toca Compartir y luego "Agregar a pantalla de inicio", y abre la app desde ese ícono. '),
      tr('Lo que anotes en esta pestaña de Safari no pasa a la app instalada, y Safari lo puede borrar si no la usas por unos días.')));
}
export async function shareOrDownload(blob, name) {
  if (isNative) return saveAndShare(blob, name);
  if (isTouch() && navigator.canShare) {
    const file = new File([blob], name, { type: blob.type || 'application/octet-stream' });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: name }); return 'shared'; }
      catch (e) { if (e.name === 'AbortError') return 'cancelled'; }
    }
  }
  download(blob, name);
  return 'downloaded';
}

// URLs de blobs de la vista actual; se liberan al cambiar de vista
const urls = new Set();
export function objURL(blob) { const u = URL.createObjectURL(blob); urls.add(u); return u; }
export function revokeURLs() { for (const u of urls) URL.revokeObjectURL(u); urls.clear(); }

export function go(hash) {
  if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange'));
  else location.hash = hash;
}

export function attrsEditor(attrs, suggested, onChange) {
  const wrap = h('div', { class: 'attrs' });
  const draw = () => {
    const keys = [...new Set([...(suggested || []), ...Object.keys(attrs)])];
    const newKey = h('input', { placeholder: tr('Nuevo campo (ej. color, textura, ley…)'), 'aria-label': tr('Nombre del nuevo campo') });
    const addKey = () => {
      const k = newKey.value.trim();
      if (!k) return;
      if (!(k in attrs)) attrs[k] = '';
      onChange(); draw();
      wrap.querySelector(`[data-k="${CSS.escape(k)}"]`)?.focus();
    };
    newKey.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); addKey(); } });
    wrap.replaceChildren(
      ...keys.map(k => h('div', { class: 'attr-row' },
        h('span', { class: 'attr-k' }, trv(k)),
        h('input', { value: attrs[k] ?? '', dataset: { k }, oninput: e => { attrs[k] = e.target.value; onChange(); } }),
        h('button', { class: 'icon-btn sm', type: 'button', title: tr('Quitar campo'), onclick: () => { delete attrs[k]; if (suggested) { const i = suggested.indexOf(k); if (i >= 0) suggested.splice(i, 1); } onChange(); draw(); } }, icon('x', 16)))),
      h('div', { class: 'attr-add' }, newKey, h('button', { type: 'button', class: 'btn sm', onclick: addKey }, tr('+ Campo'))));
  };
  draw();
  return wrap;
}

export function tagsInput(tags, onChange) {
  return h('input', {
    value: (tags || []).join(', '), placeholder: tr('etiquetas separadas por coma'),
    oninput: e => onChange(e.target.value.split(',').map(t => t.trim()).filter(Boolean)),
  });
}

export function emptyState(text, ...extra) { return h('div', { class: 'empty' }, h('p', null, text), ...extra); }
export function sectionHead(title, ...actions) { return h('div', { class: 'sec-head' }, h('h3', null, title), h('div', { class: 'sec-actions' }, ...actions)); }
export function backLink(href, label = tr('Volver')) { return h('a', { class: 'back', href }, icon('back', 18), label); }
export const escapeXml = t => String(t ?? '').replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
export const vibrate = ms => { if (isNative) return haptic(ms); try { navigator.vibrate && navigator.vibrate(ms); } catch { /* sin soporte */ } };
