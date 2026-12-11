import { tr } from './i18n.js';
export const gps = { fix: null, error: null, on: false };
const subs = new Set();
let wid = null;

export function startGPS() {
  if (wid !== null) return;
  if (!('geolocation' in navigator)) { gps.error = tr('GPS no disponible en este navegador'); emit(); return; }
  gps.on = true;
  wid = navigator.geolocation.watchPosition(pos => {
    const c = pos.coords;
    gps.fix = { lat: c.latitude, lon: c.longitude, alt: c.altitude, acc: c.accuracy, altAcc: c.altitudeAccuracy, time: pos.timestamp || Date.now() };
    gps.error = null;
    emit();
  }, err => {
    // Tras un error de tiempo, watchPosition sigue buscando: el mensaje no debe sugerir que se rindió.
    gps.error = err.code === 1 ? tr('Permiso de ubicación denegado') : tr('Buscando satélites… Al aire libre y sin datos móviles, la primera posición puede tardar unos minutos.');
    emit();
  }, { enableHighAccuracy: true, maximumAge: 1000, timeout: 60000 });
}

export function onGPS(fn) { subs.add(fn); return () => subs.delete(fn); }
function emit() { for (const f of [...subs]) { try { f(gps); } catch (e) { console.error(e); } } }

export function freshFix(maxAge = 120000) {
  return gps.fix && Date.now() - gps.fix.time < maxAge ? gps.fix : null;
}

// Promedio ponderado (1/precisión²) de las posiciones recibidas mientras está activo
export function createAverager() {
  const pts = [];
  const take = g => { if (g.fix && (!pts.length || pts[pts.length - 1].time !== g.fix.time)) pts.push(g.fix); };
  if (freshFix(15000)) pts.push(gps.fix);
  const off = onGPS(take);
  return {
    pts,
    stop: off,
    reset() { pts.length = 0; },
    result() {
      if (!pts.length) return null;
      const sorted = [...pts].sort((a, b) => a.acc - b.acc);
      const use = sorted.slice(0, Math.max(1, Math.ceil(sorted.length * 0.7)));
      let sw = 0, la = 0, lo = 0, aw = 0, al = 0;
      for (const p of use) {
        const w = 1 / Math.max(1, p.acc) ** 2;
        sw += w; la += w * p.lat; lo += w * p.lon;
        if (p.alt != null) { aw += w; al += w * p.alt; }
      }
      return { lat: la / sw, lon: lo / sw, alt: aw ? al / aw : null, acc: sorted[0].acc, nFix: pts.length };
    },
  };
}
