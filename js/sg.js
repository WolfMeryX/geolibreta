import { tr } from './i18n.js';
// Geología estructural. Vectores en marco [Este, Norte, Abajo]; las líneas se reducen al hemisferio inferior.
export const RAD = Math.PI / 180, DEG = 180 / Math.PI;
export const norm360 = a => ((a % 360) + 360) % 360;
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const neg = a => [-a[0], -a[1], -a[2]];
export const unit = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * DEG;

export function lineVec(trend, plunge) {
  const t = trend * RAD, p = plunge * RAD;
  return [Math.cos(p) * Math.sin(t), Math.cos(p) * Math.cos(t), Math.sin(p)];
}
export function vecLine(v) {
  let [x, y, z] = unit(v);
  if (z < 0) { x = -x; y = -y; z = -z; }
  return { trend: norm360(Math.atan2(x, y) * DEG), plunge: Math.asin(Math.min(1, z)) * DEG };
}
export const poleVec = (dipDir, dip) => lineVec(dipDir + 180, 90 - dip);
export function planeFromNormal(v) {
  const { trend, plunge } = vecLine(v);
  return { dipDir: norm360(trend + 180), dip: 90 - plunge };
}
export function upNormal(dipDir, dip) {
  const d = dip * RAD, a = dipDir * RAD;
  return [Math.sin(d) * Math.sin(a), Math.sin(d) * Math.cos(a), -Math.cos(d)];
}
export function strikeVec(dipDir) {
  const a = (dipDir - 90) * RAD;
  return [Math.sin(a), Math.cos(a), 0];
}
export const dipVec = (dipDir, dip) => lineVec(dipDir, dip);

// pitch/rake medido desde el rumbo (regla mano derecha) hacia abajo, 0–180°
export function rakeToLine(dipDir, dip, rake) {
  const s = strikeVec(dipDir), d = dipVec(dipDir, dip), r = rake * RAD;
  return vecLine(add(scale(s, Math.cos(r)), scale(d, Math.sin(r))));
}
export function lineRake(dipDir, dip, trend, plunge) {
  const n = upNormal(dipDir, dip);
  let L = lineVec(trend, plunge);
  L = unit(sub(L, scale(n, dot(L, n))));
  let r = Math.atan2(dot(L, dipVec(dipDir, dip)), dot(L, strikeVec(dipDir))) * DEG;
  if (r < 0) r += 180;
  return r;
}
// ángulo de la línea fuera del plano (control de calidad de estrías)
export function lineOffPlane(dipDir, dip, trend, plunge) {
  return Math.asin(Math.min(1, Math.abs(dot(lineVec(trend, plunge), upNormal(dipDir, dip))))) * DEG;
}

export const SENSES = { normal: tr('Normal'), inversa: tr('Inversa'), dextral: tr('Dextral'), sinestral: tr('Sinestral') };

export function striaVec(st) {
  if (st.striaTrend != null && st.striaPlunge != null) return lineVec(st.striaTrend, st.striaPlunge);
  if (st.rake != null && st.dipDir != null) { const l = rakeToLine(st.dipDir, st.dip, st.rake); return lineVec(l.trend, l.plunge); }
  return null;
}

// Cinemática de una falla: n = normal hacia el bloque colgante, u = movimiento del bloque colgante.
export function faultKinematics(st) {
  if (st.dipDir == null || st.dip == null || !st.sense) return null;
  let L = striaVec(st);
  if (!L) return null;
  const n = upNormal(st.dipDir, st.dip);
  L = unit(sub(L, scale(n, dot(L, n))));
  const s = strikeVec(st.dipDir), dv = dipVec(st.dipDir, st.dip);
  const cd = dot(L, dv), cs = dot(L, s);
  let u;
  if (st.sense === 'normal' || st.sense === 'inversa') {
    if (Math.abs(cd) < 0.03) return { error: tr('Estría horizontal: indica dextral o sinestral') };
    u = (st.sense === 'normal') === (cd > 0) ? L : neg(L);
  } else {
    if (Math.abs(cs) < 0.03) return { error: tr('Estría en la línea de máxima pendiente: indica normal o inversa') };
    u = (st.sense === 'dextral') === (cs < 0) ? L : neg(L);
  }
  const P = unit(sub(n, u)), T = unit(add(n, u)), B = unit(cross(n, u));
  const ud = dot(u, dv), us = dot(u, s);
  const dipSlip = Math.abs(ud) > 0.17 ? (ud > 0 ? 'normal' : 'inversa') : null;
  const strikeSlip = Math.abs(us) > 0.17 ? (us < 0 ? 'dextral' : 'sinestral') : null;
  const parts = Math.abs(ud) >= Math.abs(us) ? [dipSlip, strikeSlip] : [strikeSlip, dipSlip];
  const label = parts.filter(Boolean).map(p => tr(p)).map((p, i) => i === 0 ? p[0].toUpperCase() + p.slice(1) : p).join('-');
  return { n, u, P, T, B, label, rake: lineRake(st.dipDir, st.dip, vecLine(L).trend, vecLine(L).plunge) };
}

// Jacobi para matriz simétrica 3x3: valores propios descendentes y vectores asociados
export function eigSym3(M) {
  const a = M.map(r => r.slice());
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 60; sweep++) {
    const off = a[0][1] ** 2 + a[0][2] ** 2 + a[1][2] ** 2;
    if (off < 1e-22) break;
    for (let p = 0; p < 2; p++) for (let q = p + 1; q < 3; q++) {
      if (Math.abs(a[p][q]) < 1e-30) continue;
      const theta = (a[q][q] - a[p][p]) / (2 * a[p][q]);
      const t = (theta >= 0 ? 1 : -1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
      const c = 1 / Math.sqrt(t * t + 1), s = t * c;
      for (let k = 0; k < 3; k++) { const kp = a[k][p], kq = a[k][q]; a[k][p] = c * kp - s * kq; a[k][q] = s * kp + c * kq; }
      for (let k = 0; k < 3; k++) { const pk = a[p][k], qk = a[q][k]; a[p][k] = c * pk - s * qk; a[q][k] = s * pk + c * qk; }
      for (let k = 0; k < 3; k++) { const kp = V[k][p], kq = V[k][q]; V[k][p] = c * kp - s * kq; V[k][q] = s * kp + c * kq; }
    }
  }
  const vals = [a[0][0], a[1][1], a[2][2]];
  const idx = [0, 1, 2].sort((i, j) => vals[j] - vals[i]);
  return { values: idx.map(i => vals[i]), vectors: idx.map(i => [V[0][i], V[1][i], V[2][i]]) };
}

export function orientationTensor(vs) {
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  for (const v of vs) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += v[i] * v[j] / vs.length;
  return M;
}
export const principal = vs => eigSym3(orientationTensor(vs));

// Mecanismo medio a partir de los ejes P y T de varias fallas
export function meanMechanism(kins) {
  if (!kins.length) return null;
  const eP = principal(kins.map(k => k.P)), eT = principal(kins.map(k => k.T));
  const P = unit(eP.vectors[0]);
  let T = eT.vectors[0];
  T = unit(sub(T, scale(P, dot(T, P))));
  const n = unit(add(T, P)), u = unit(sub(T, P));
  return {
    P, T, B: unit(cross(P, T)), n, u,
    planes: [planeFromNormal(n), planeFromNormal(u)],
    concentrationP: eP.values[0], concentrationT: eT.values[0],
  };
}

// Diedros rectos (Angelier & Mechler 1977): fracción de fallas para las que v cae en el diedro de compresión
export function dihedraFraction(v, kins) {
  let c = 0;
  for (const k of kins) if (dot(v, k.n) * dot(v, k.u) < 0) c++;
  return c / kins.length;
}
