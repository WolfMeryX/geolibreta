import { S } from './state.js';
import { toUTM } from './geo.js';
import { norm360, faultKinematics, SENSES } from './sg.js';
import { tr } from './i18n.js';

export const p3 = a => String(Math.round(norm360(a)) % 360).padStart(3, '0');
export const p2 = a => String(Math.round(a)).padStart(2, '0');

function quadStrike(strike) {
  const s = Math.round(norm360(strike)) % 180;
  if (s === 0) return 'NS';
  if (s === 90) return 'EW';
  return s < 90 ? `N${s}E` : `N${180 - s}W`;
}
function quadDir(az) {
  const a = Math.round(norm360(az)) % 360;
  if (a === 0) return 'N'; if (a === 90) return 'E'; if (a === 180) return 'S'; if (a === 270) return 'W';
  return a < 90 ? 'NE' : a < 180 ? 'SE' : a < 270 ? 'SW' : 'NW';
}

export const PLANE_FORMATS = {
  dd: tr('Dir. manteo / manteo (120/45)'),
  rhr: tr('Rumbo RHR / manteo (030/45)'),
  quad: tr('Cuadrante (N30E/45SE)'),
};

export function fmtPlane(dd, dip, fmt = S.settings.planeFormat) {
  if (dd == null || dip == null || isNaN(dd)) return '—';
  if (fmt === 'rhr') return `${p3(dd - 90)}/${p2(dip)}`;
  if (fmt === 'quad') return `${quadStrike(dd - 90)}/${p2(dip)}${quadDir(dd)}`;
  return `${p3(dd)}/${p2(dip)}`;
}
export function fmtPlaneAlt(dd, dip) {
  const f = S.settings.planeFormat;
  return Object.keys(PLANE_FORMATS).filter(k => k !== f).map(k => fmtPlane(dd, dip, k)).join('  ·  ');
}
export const fmtLine = (t, p) => (t == null || p == null || isNaN(t)) ? '—' : `${p3(t)}/${p2(p)}`;

function withQuadrant(strike, dip, q) {
  const target = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 }[q];
  if (target == null || dip > 90) return null;
  const c1 = norm360(strike + 90), c2 = norm360(strike - 90);
  const diff = a => Math.abs(((a - target + 540) % 360) - 180);
  return { dipDir: diff(c1) <= diff(c2) ? c1 : c2, dip };
}
const clean = t => String(t).trim().toUpperCase().replace(/,/g, '.').replace(/(\d)\s+(\d)/g, '$1/$2').replace(/\s+/g, '').replace(/O/g, 'W');

// Acepta 120/45 (según formato activo), N30E/45SE, NS/60E, EW/30N
export function parsePlane(text, fmt = S.settings.planeFormat) {
  const t = clean(text);
  let m = t.match(/^N(\d{1,2}(?:\.\d+)?)([EW])\/?(\d{1,2}(?:\.\d+)?)([NSEW]{1,2})$/);
  if (m) return withQuadrant(m[2] === 'E' ? +m[1] : 360 - +m[1], +m[3], m[4]);
  m = t.match(/^(NS|SN|EW|WE)\/?(\d{1,2}(?:\.\d+)?)([NSEW]{1,2})$/);
  if (m) return withQuadrant(m[1] === 'NS' || m[1] === 'SN' ? 0 : 90, +m[2], m[3]);
  m = t.match(/^(\d{1,3}(?:\.\d+)?)[/\-;:](\d{1,2}(?:\.\d+)?)$/);
  if (m) {
    const az = +m[1], d = +m[2];
    if (az > 360 || d > 90) return null;
    return { dipDir: fmt === 'rhr' ? norm360(az + 90) : norm360(az), dip: d };
  }
  return null;
}
export function parseLine(text) {
  const m = clean(text).match(/^(\d{1,3}(?:\.\d+)?)[/\-;:](\d{1,2}(?:\.\d+)?)$/);
  if (!m || +m[1] > 360 || +m[2] > 90) return null;
  return { trend: norm360(+m[1]), plunge: +m[2] };
}

export const SENSE_LABEL = SENSES;

export function structValue(st) {
  if (st.geom === 'line') return fmtLine(st.trend, st.plunge);
  let v = fmtPlane(st.dipDir, st.dip);
  if (st.geom === 'fault') {
    if (st.striaTrend != null) v += tr(' · estría {0}', fmtLine(st.striaTrend, st.striaPlunge));
    else if (st.rake != null) v += tr(' · pitch {0}°', Math.round(st.rake));
    const k = faultKinematics(st);
    if (k && !k.error) v += ` · ${k.label}`;
    else if (st.sense) v += ` · ${SENSES[st.sense]}`;
  }
  return v;
}

export function utmOf(lat, lon) {
  const z = S.project && S.project.utmZone && S.project.utmZone !== 'auto' ? +S.project.utmZone : undefined;
  return toUTM(lat, lon, z);
}
export function fmtUTM(lat, lon) {
  if (lat == null || lon == null) return '—';
  const u = utmOf(lat, lon);
  return `${u.zone}${u.south ? 'S' : 'N'} ${Math.round(u.E)} E  ${Math.round(u.N)} N`;
}
// 22°29'34.168" N (3 decimales de segundo ≈ 3 cm, como los 6 decimales de grado)
export const fmtDMS = (v, pos, neg) => {
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.floor((a - d) * 60), s = Math.round(((a - d) * 60 - m) * 60 * 1000) / 1000;
  if (s >= 60) { s -= 60; m++; }
  if (m >= 60) { m -= 60; d++; }
  return `${d}°${String(m).padStart(2, '0')}'${s.toFixed(3).padStart(6, '0')}" ${v < 0 ? neg : pos}`;
};
export function fmtLatLon(lat, lon) {
  if (lat == null || lon == null) return '—';
  if (S.settings.coordFormat === 'dms') return `${fmtDMS(lat, 'N', 'S')}, ${fmtDMS(lon, 'E', 'W')}`;
  return `${lat.toFixed(6)}, ${lon.toFixed(6)}`;
}
// Lee una latitud o longitud escrita a mano: -23.58 · 23.58 S · 23 34 48.0 S · 23°34'48.0" S · 23 34.8 S.
// Con letra de hemisferio manda la letra; sin letra, el signo. En longitud se acepta O (oeste) como W.
export function parseDeg(text, pos, neg) {
  const t = String(text ?? '').trim().toUpperCase().replace(/,/g, '.');
  if (!t) return null;
  const negs = neg === 'W' ? 'WO' : neg;
  const letters = t.match(/[A-Z]/g) || [];
  let sign = t.startsWith('-') ? -1 : 1;
  if (letters.length) {
    if (letters.length > 1 || (letters[0] !== pos && !negs.includes(letters[0]))) return null;
    sign = negs.includes(letters[0]) ? -1 : 1;
  }
  const nums = t.match(/\d+(?:\.\d+)?/g);
  if (!nums || nums.length > 3) return null;
  const [d, m = 0, s = 0] = nums.map(Number);
  if (m >= 60 || s >= 60 || (nums.length > 1 && !Number.isInteger(d)) || (nums.length > 2 && !Number.isInteger(m))) return null;
  return sign * (d + m / 60 + s / 3600);
}
export const fmtAlt = alt => alt == null ? '' : `${Math.round(alt)} m`;
