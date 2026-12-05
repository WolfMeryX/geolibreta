import { norm360, RAD, DEG } from './sg.js';

// Ejes del teléfono expresados en el marco terrestre [Este, Norte, Arriba] a partir de alpha/beta/gamma (W3C: R = Rz·Rx·Ry).
export const ori = { status: 'off', absolute: false };
const buf = [];
const subs = new Set();
let lastAbsTs = 0, iosOffset = null;

export const needsPermission = () => typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function';

let listening = false;
// Android (Chromium) solo avisa cuando la orientación cambia más de 0,1°: con el teléfono inmóvil, por ejemplo
// apoyado en el afloramiento, no llegan eventos nuevos y la última lectura sigue siendo la correcta. Por eso
// las lecturas no vencen por tiempo; solo se descartan si la app pasa a segundo plano (el teléfono pudo moverse).
document.addEventListener('visibilitychange', () => { if (document.hidden) buf.length = 0; });
export async function startOrientation() {
  if (ori.status === 'on') return ori.status;
  if (typeof DeviceOrientationEvent === 'undefined') return setStatus('unsupported');
  if (!listening) {
    window.addEventListener('deviceorientationabsolute', onAbs);
    window.addEventListener('deviceorientation', onRel);
    listening = true;
  }
  if (needsPermission()) {
    // iOS exige que se pida dentro de un toque del usuario; si falla se muestra el botón "Activar sensores"
    let granted = false;
    try { granted = await DeviceOrientationEvent.requestPermission() === 'granted'; } catch { granted = false; }
    if (!granted && ori.status !== 'on') return setStatus('need-permission');
  }
  if (ori.status !== 'on') {
    setStatus('waiting');
    setTimeout(() => { if (ori.status === 'waiting') setStatus('unsupported'); }, 3000);
  }
  return ori.status;
}
function setStatus(st) { ori.status = st; for (const f of [...subs]) f(ori); return st; }
export function onOrientationStatus(fn) { subs.add(fn); return () => subs.delete(fn); }

function onAbs(e) {
  if (e.alpha == null || e.beta == null) return;
  lastAbsTs = performance.now();
  push(e.alpha, e.beta, e.gamma, true);
}
function onRel(e) {
  if (e.beta == null || e.gamma == null) return;
  if (performance.now() - lastAbsTs < 1500) return;
  if (typeof e.webkitCompassHeading === 'number' && e.webkitCompassHeading >= 0 && e.alpha != null) {
    // iOS: la brújula solo es fiable con el teléfono cerca de horizontal; se calcula un desfase para alpha
    const target = norm360(360 - e.webkitCompassHeading);
    if (Math.abs(e.beta) < 40 && Math.abs(e.gamma) < 40) {
      const off = norm360(target - e.alpha);
      iosOffset = iosOffset == null ? off : norm360(iosOffset + ((((off - iosOffset) % 360) + 540) % 360 - 180) * 0.1);
    }
    // Hasta tener el desfase (teléfono horizontal al menos un momento) el azimut con el teléfono inclinado no es fiable.
    ori.ios = true;
    push(iosOffset == null ? target : norm360(e.alpha + iosOffset), e.beta, e.gamma, iosOffset != null);
  } else push(e.alpha ?? 0, e.beta, e.gamma, !!e.absolute && e.alpha != null);
}

function push(alpha, beta, gamma, absolute) {
  const a = alpha * RAD, b = beta * RAD, g = gamma * RAD;
  const cA = Math.cos(a), sA = Math.sin(a), cB = Math.cos(b), sB = Math.sin(b), cG = Math.cos(g), sG = Math.sin(g);
  const z = [cA * sG + sA * sB * cG, sA * sG - cA * sB * cG, cB * cG];
  const y = [-sA * cB, cA * cB, sB];
  const t = performance.now();
  buf.push({ t, z, y });
  while (buf.length && t - buf[0].t > 6000) buf.shift();
  ori.absolute = absolute;
  if (ori.status !== 'on') setStatus('on');
}

const unitSum = vs => {
  let x = 0, y = 0, z = 0;
  for (const v of vs) { x += v[0]; y += v[1]; z += v[2]; }
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const ang = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * DEG;

export function reading(windowMs = 1000) {
  if (!buf.length) return null;
  const t1 = buf[buf.length - 1].t;
  const win = buf.filter(r => t1 - r.t <= windowMs);
  const z = unitSum(win.map(r => r.z)), y = unitSum(win.map(r => r.y));
  let dev = 0;
  for (const r of win) dev = Math.max(dev, ang(r.z, z), ang(r.y, y));
  return { z, y, n: win.length, stability: dev, absolute: ori.absolute, age: performance.now() - t1 };
}

// Plano: dorso del teléfono apoyado sobre la superficie
export function planeFromZ(z, decl = 0) {
  let [e, n, u] = z;
  if (u < 0) { e = -e; n = -n; u = -u; }
  return { dipDir: norm360(Math.atan2(e, n) * DEG + decl), dip: Math.acos(Math.min(1, u)) * DEG };
}
// Línea: borde largo del teléfono (eje superior) a lo largo de la lineación
export function lineFromY(y, decl = 0) {
  let [e, n, u] = y;
  if (u > 0) { e = -e; n = -n; u = -u; }
  return { trend: norm360(Math.atan2(e, n) * DEG + decl), plunge: Math.asin(Math.min(1, -u)) * DEG };
}
// Rumbo del teléfono, para la brújula de referencia de Medir: el borde superior si está tendido y la cámara
// trasera si está parado; entre medio los dos apuntan al mismo lado y se suman, así que no hay saltos.
export function phoneHeading(y, z, decl = 0) {
  const e = y[0] - z[0], n = y[1] - z[1];
  if (Math.hypot(e, n) < 0.3) return null;
  return norm360(Math.atan2(e, n) * DEG + decl);
}
// Dirección a la que apunta la cámara trasera
export function cameraAzimuth(z, decl = 0) {
  const e = -z[0], n = -z[1];
  if (Math.hypot(e, n) < 0.25) return null;
  return norm360(Math.atan2(e, n) * DEG + decl);
}
export function headingTop(y, decl = 0) {
  if (Math.hypot(y[0], y[1]) < 0.25) return null;
  return norm360(Math.atan2(y[0], y[1]) * DEG + decl);
}
