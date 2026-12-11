import * as db from './db.js';
import { S } from './state.js';
import { freshFix } from './gps.js';
import { reading, cameraAzimuth, startOrientation } from './sensors.js';
import { h, icon, toast, isoLocal, vibrate } from './ui.js';
import { fmtUTM, fmtLatLon } from './fmt.js';
import { statusBarDark } from './native.js';
import { tr } from './i18n.js';

export function stampLines({ fix, time, stopCode, extra, heading }) {
  const L = [[isoLocal(time), S.project?.name, stopCode].filter(Boolean).join('  ·  ')];
  const az = heading != null ? tr('  ·  Az. cámara {0}°', String(Math.round(heading)).padStart(3, '0')) : '';
  if (fix) {
    L.push(tr('UTM {0}{1}  ·  ±{2} m', fmtUTM(fix.lat, fix.lon), fix.alt != null ? tr('  ·  {0} m', Math.round(fix.alt)) : '', Math.round(fix.acc)));
    L.push(`${fmtLatLon(fix.lat, fix.lon)} WGS84${az}`);
  } else L.push(tr('Sin posición GPS') + az);
  if (extra) L.push(extra);
  return L;
}

async function toBitmap(src) {
  if (!(src instanceof Blob)) return src;
  try { return await createImageBitmap(src); }
  catch {
    const img = new Image();
    img.src = URL.createObjectURL(src);
    await img.decode();
    URL.revokeObjectURL(img.src);
    return img;
  }
}
const canvasBlob = (c, q) => new Promise(r => c.toBlob(r, 'image/jpeg', q));

// Miniatura de 400 px para fotos importadas sin ella (p. ej. desde la carpeta de respaldo).
export async function makeThumb(blob) {
  try {
    const bmp = await toBitmap(blob);
    const w = bmp.width || bmp.naturalWidth, hh = bmp.height || bmp.naturalHeight;
    const k = Math.min(1, 400 / Math.max(w, hh));
    const c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(hh * k);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    if (bmp.close) bmp.close();
    return await canvasBlob(c, 0.75);
  } catch { return null; }
}

// Reescala y agrega una franja inferior con el sello (no tapa la imagen).
export async function processImage(src, stamp) {
  const bmp = await toBitmap(src);
  const w0 = bmp.width || bmp.naturalWidth, h0 = bmp.height || bmp.naturalHeight;
  const k = Math.min(1, (S.settings.photoMax || 2560) / Math.max(w0, h0));
  const W = Math.round(w0 * k), H = Math.round(h0 * k);
  let fs = 0, band = 0;
  if (stamp && stamp.length) { fs = Math.max(14, Math.round(W / 48)); band = Math.round(fs * 1.45 * stamp.length + fs * 0.9); }
  const c = document.createElement('canvas');
  c.width = W; c.height = H + band;
  const ctx = c.getContext('2d');
  ctx.drawImage(bmp, 0, 0, W, H);
  if (band) {
    ctx.fillStyle = '#111';
    ctx.fillRect(0, H, W, band);
    ctx.fillStyle = '#fff';
    ctx.textBaseline = 'top';
    stamp.forEach((line, i) => {
      ctx.font = `${i === 0 ? '600 ' : ''}${fs}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
      ctx.fillText(line, Math.round(fs * 0.6), H + Math.round(fs * 0.45) + i * Math.round(fs * 1.45), W - fs * 1.2);
    });
  }
  const blob = await canvasBlob(c, S.settings.photoQuality || 0.85);
  const tk = Math.min(1, 400 / Math.max(W, H + band));
  const t = document.createElement('canvas');
  t.width = Math.round(W * tk); t.height = Math.round((H + band) * tk);
  t.getContext('2d').drawImage(c, 0, 0, t.width, t.height);
  const thumb = await canvasBlob(t, 0.75);
  if (bmp.close) bmp.close();
  return { blob, thumb, w: W, h: H + band };
}

function currentMeta() {
  const fix = freshFix(60000);
  const r = reading(600);
  const heading = r && r.absolute ? cameraAzimuth(r.z, +S.project?.declination || 0) : null;
  return { fix, heading, time: Date.now() };
}

async function savePhoto(img, meta, ctx, stamped) {
  return db.put('photos', {
    projectId: S.project.id, stopId: ctx.stopId || null, parentType: ctx.parentType || null, parentId: ctx.parentId || null,
    blob: img.blob, thumb: img.thumb, w: img.w, h: img.h, mime: 'image/jpeg',
    takenAt: meta.time, lat: meta.fix?.lat ?? null, lon: meta.fix?.lon ?? null, alt: meta.fix?.alt ?? null, acc: meta.fix?.acc ?? null,
    heading: meta.heading ?? null, stamped, caption: '', source: meta.source || 'camera',
  });
}

export function pickFiles({ capture = false, multiple = false, accept = 'image/*' } = {}) {
  return new Promise(resolve => {
    const inp = h('input', { type: 'file', accept, style: { display: 'none' } });
    if (multiple) inp.multiple = true;
    if (capture) inp.setAttribute('capture', 'environment');
    let done = false;
    const finish = files => { if (done) return; done = true; inp.remove(); resolve(files); };
    inp.addEventListener('change', () => finish([...inp.files]));
    inp.addEventListener('cancel', () => finish([]));
    document.body.append(inp);
    inp.click();
  });
}

// ctx: { stopId, stopCode, parentType, parentId, extra, onSaved }
export async function importFromGallery(ctx) {
  const files = await pickFiles({ multiple: true });
  if (!files.length) return 0;
  toast(tr('Importando {0} imagen(es)…', files.length));
  let n = 0;
  for (const f of files) {
    try {
      const img = await processImage(f, null);
      const rec = await savePhoto(img, { time: f.lastModified || Date.now(), fix: null, heading: null, source: 'galeria' }, ctx, false);
      n++;
      ctx.onSaved && ctx.onSaved(rec);
    } catch (e) { console.error(e); toast(tr('No se pudo leer ') + f.name); }
  }
  toast(tr('{0} imagen(es) agregadas', n));
  return n;
}

async function systemCamera(ctx) {
  const files = await pickFiles({ capture: true });
  for (const f of files) {
    const meta = currentMeta();
    const img = await processImage(f, S.settings.stamp ? stampLines({ ...meta, stopCode: ctx.stopCode, extra: ctx.extra }) : null);
    const rec = await savePhoto(img, { ...meta, source: 'camara-sistema' }, ctx, !!S.settings.stamp);
    ctx.onSaved && ctx.onSaved(rec);
    toast(tr('Foto guardada'));
  }
}

export async function openCamera(ctx) {
  if (!navigator.mediaDevices?.getUserMedia) return systemCamera(ctx);
  startOrientation();
  let stream = null, track = null, closed = false, count = 0, busy = false;
  const video = h('video', { class: 'cam-video', playsinline: true, autoplay: true, muted: true });
  video.setAttribute('playsinline', '');
  const info = h('div', { class: 'cam-info' });
  const counter = h('span', { class: 'cam-count' });
  const flash = h('div', { class: 'cam-flash' });
  const shutter = h('button', { class: 'cam-shutter', 'aria-label': tr('Tomar foto') });
  const ov = h('div', { class: 'cam' }, video, flash,
    h('div', { class: 'cam-top' }, h('span', { class: 'cam-title' }, ctx.title || tr('Foto')), counter),
    info,
    h('div', { class: 'cam-bar' },
      h('button', { class: 'cam-btn', 'aria-label': tr('Cerrar cámara'), onclick: close }, icon('check', 28)),
      shutter,
      h('button', { class: 'cam-btn', title: tr('Usar la cámara del sistema'), 'aria-label': tr('Cámara del sistema'), onclick: () => { close(); systemCamera(ctx); } }, icon('camera', 26))));
  document.body.append(ov);
  statusBarDark(true);
  const tick = setInterval(updateInfo, 500);
  updateInfo();
  window.addEventListener('hashchange', close, { once: true });

  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 4032 }, height: { ideal: 3024 } } });
  } catch (e) {
    close();
    toast(tr('No se pudo abrir la cámara integrada; usando la del sistema'));
    return systemCamera(ctx);
  }
  if (closed) { stream.getTracks().forEach(t => t.stop()); return; }
  video.srcObject = stream;
  track = stream.getVideoTracks()[0];
  video.play().catch(() => {});
  shutter.addEventListener('click', shoot);

  function updateInfo() {
    const lines = stampLines({ ...currentMeta(), stopCode: ctx.stopCode, extra: ctx.extra });
    info.replaceChildren(...lines.map(l => h('div', null, l)));
    counter.textContent = count ? `${count} guardada${count > 1 ? 's' : ''}` : '';
  }
  async function shoot() {
    if (!track || busy) return;
    busy = true;
    shutter.classList.add('busy');
    flash.classList.remove('go'); void flash.offsetWidth; flash.classList.add('go');
    vibrate(30);
    const meta = currentMeta();
    try {
      let src = null;
      if ('ImageCapture' in window) { try { src = await new ImageCapture(track).takePhoto(); } catch { src = null; } }
      if (!src) {
        const c = document.createElement('canvas');
        c.width = video.videoWidth; c.height = video.videoHeight;
        c.getContext('2d').drawImage(video, 0, 0);
        src = c;
      }
      const img = await processImage(src, S.settings.stamp ? stampLines({ ...meta, stopCode: ctx.stopCode, extra: ctx.extra }) : null);
      const rec = await savePhoto(img, meta, ctx, !!S.settings.stamp);
      count++;
      updateInfo();
      ctx.onSaved && ctx.onSaved(rec);
    } catch (e) {
      console.error(e);
      toast(tr('Error al guardar la foto'));
    } finally {
      busy = false;
      shutter.classList.remove('busy');
    }
  }
  function close() {
    if (closed) return;
    closed = true;
    clearInterval(tick);
    if (stream) stream.getTracks().forEach(t => t.stop());
    ov.remove();
    statusBarDark(S.settings.theme === 'dark');
    ctx.onClose && ctx.onClose(count);
  }
}
