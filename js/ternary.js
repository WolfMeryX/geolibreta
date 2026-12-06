// Diagramas ternarios (y el rombo QAPF): dibujo, campo que contiene un punto y selección tocando el diagrama.
// Coordenadas baricéntricas en %: [arriba, izquierda, derecha]. En el rombo, `lower: true` usa el vértice de abajo.
import { s } from './ui.js';

const SIDE = 200, H = SIDE * Math.sqrt(3) / 2;
const TOP = [SIDE / 2, 0], LEFT = [0, H], RIGHT = [SIDE, H], BOTTOM = [SIDE / 2, 2 * H];
const f2 = n => Math.round(n * 100) / 100;

export function toXY(b, lower = false) {
  const A = lower ? BOTTOM : TOP;
  return [(b[0] * A[0] + b[1] * LEFT[0] + b[2] * RIGHT[0]) / 100, (b[0] * A[1] + b[1] * LEFT[1] + b[2] * RIGHT[1]) / 100];
}

// Punto del plano → baricéntricas (en %), recortadas al triángulo. En el rombo, abajo del eje A–P es el triángulo inferior.
export function fromXY(x, y, diamond = false) {
  let lower = false, t = 1 - y / H;
  if (diamond && t < 0) { lower = true; t = y / H - 1; }
  let r = (x - SIDE / 2 * t) / SIDE, l = 1 - t - r;
  let b = [t, l, r].map(v => Math.max(0, v));
  const sum = b[0] + b[1] + b[2] || 1;
  b = b.map(v => v / sum * 100);
  return { b, lower };
}

// Redondea a enteros que suman 100 (mayor resto)
export function round100(b) {
  const fl = b.map(Math.floor);
  let rest = 100 - fl.reduce((a, c) => a + c, 0);
  const order = b.map((v, i) => [v - fl[i], i]).sort((a, c) => c[0] - a[0]);
  for (const [, i] of order) { if (rest <= 0) break; fl[i]++; rest--; }
  return fl;
}

// Campo en coordenadas (t, r): t entre t1 y t2 (vértice de arriba), r = derecha / (izquierda + derecha) entre r1 y r2.
export function box(t1, t2, r1, r2) {
  const v = (t, r) => [t, (100 - t) * (1 - r), (100 - t) * r];
  return t2 >= 100 ? [[100, 0, 0], v(t1, r1), v(t1, r2)] : [v(t2, r1), v(t1, r1), v(t1, r2), v(t2, r2)];
}

function inside(pt, poly) {
  // polígono convexo; incluye el borde
  let sign = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], c = poly[(i + 1) % poly.length];
    const cr = (c[0] - a[0]) * (pt[1] - a[1]) - (c[1] - a[1]) * (pt[0] - a[0]);
    if (Math.abs(cr) < 1e-6) continue;
    const sg = Math.sign(cr);
    if (sign && sg !== sign) return false;
    sign = sg;
  }
  return true;
}

// Índice del campo que contiene el punto (o -1)
export function findField(fields, b, lower = false) {
  const p = toXY(b, lower);
  return fields.findIndex(f => !!f.lower === !!lower && inside(p, f.poly.map(v => toXY(v, lower))));
}

function centroid(pts) {
  let x = 0, y = 0;
  for (const p of pts) { x += p[0]; y += p[1]; }
  return [x / pts.length, y / pts.length];
}

// def: { apices: [arriba, izquierda, derecha], lowerApex, fields: [{ code, poly, lower, at, fs }], lines: [{ pts, lower, dash }], refs: [{ b, label, lower }] }
export function ternaryPlot(def, { title, size = 420 } = {}) {
  const diamond = !!def.lowerApex;
  const pts = [TOP, LEFT, RIGHT];
  if (diamond) pts.push(BOTTOM);
  for (const f of def.fields) for (const v of f.poly) pts.push(toXY(v, f.lower));
  for (const l of def.lines || []) for (const v of l.pts) pts.push(toXY(v, l.lower));
  for (const r of def.refs || []) pts.push(toXY(r.b, r.lower));
  const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
  const padT = title ? 30 : 16, pad = 22;
  const x0 = Math.min(...xs) - pad, x1 = Math.max(...xs) + pad, y0 = Math.min(...ys) - padT, y1 = Math.max(...ys) + 20;
  const vw = x1 - x0, vh = y1 - y0;
  const svg = s('svg', {
    xmlns: 'http://www.w3.org/2000/svg', viewBox: `${f2(x0)} ${f2(y0)} ${f2(vw)} ${f2(vh)}`,
    width: size, height: Math.round(size * vh / vw), class: 'ternary', 'font-family': 'system-ui, sans-serif',
  });
  const path = (vs, lower) => 'M' + vs.map(v => toXY(v, lower).map(f2).join(',')).join('L') + 'Z';
  const outline = [TOP, LEFT, ...(diamond ? [BOTTOM] : []), RIGHT].map(p => p.map(f2).join(',')).join('L');
  svg.append(s('path', { d: `M${outline}Z`, fill: '#fff' }));
  const hiLayer = s('g');
  svg.append(hiLayer);
  const g = s('g', { fill: 'none', stroke: '#111827', 'stroke-width': 0.6, 'stroke-linejoin': 'round' });
  for (const f of def.fields) g.append(s('path', { d: path(f.poly, f.lower) }));
  for (const l of def.lines || []) g.append(s('path', { d: 'M' + l.pts.map(v => toXY(v, l.lower).map(f2).join(',')).join('L'), 'stroke-dasharray': l.dash || null, stroke: l.color || null }));
  svg.append(g);
  // contorno
  svg.append(s('path', { d: `M${outline}Z` + (diamond ? `M${LEFT.map(f2)}L${RIGHT.map(f2)}` : ''), fill: 'none', stroke: '#111827', 'stroke-width': 1.2, 'stroke-linejoin': 'round' }));
  const labels = s('g', { fill: '#374151', 'text-anchor': 'middle' });
  def.fields.forEach(f => {
    if (f.code == null || f.code === '') return;
    const [x, y] = f.at ? toXY(f.at, f.lower) : centroid(f.poly.map(v => toXY(v, f.lower)));
    labels.append(s('text', { x: f2(x), y: f2(y + (f.fs || 6) * 0.35), 'font-size': f.fs || 6 }, f.code));
  });
  svg.append(labels);
  const refs = s('g', { 'font-size': 5.5, fill: '#1e3a8a' });
  for (const r of def.refs || []) {
    const [x, y] = toXY(r.b, r.lower);
    refs.append(s('rect', { x: f2(x - 1.6), y: f2(y - 1.6), width: 3.2, height: 3.2, fill: '#1e3a8a' }));
    refs.append(s('text', { x: f2(x + (r.dx ?? 3)), y: f2(y + (r.dy ?? -2.5)), 'text-anchor': r.anchor || 'start' }, r.label));
  }
  svg.append(refs);
  const ap = s('g', { 'font-size': 8.5, 'font-weight': 700, fill: '#111827' });
  const [aT, aL, aR] = def.apices;
  ap.append(s('text', { x: TOP[0], y: TOP[1] - 6, 'text-anchor': 'middle' }, aT));
  ap.append(s('text', { x: LEFT[0] - 4, y: LEFT[1] + (diamond ? 3 : 12), 'text-anchor': diamond ? 'end' : 'start' }, aL));
  ap.append(s('text', { x: RIGHT[0] + 4, y: RIGHT[1] + (diamond ? 3 : 12), 'text-anchor': diamond ? 'start' : 'end' }, aR));
  if (diamond) ap.append(s('text', { x: BOTTOM[0], y: BOTTOM[1] + 12, 'text-anchor': 'middle' }, def.lowerApex));
  svg.append(ap);
  if (title) svg.append(s('text', { x: f2(x0 + 6), y: f2(y0 + 12), 'font-size': 8, 'font-weight': 600, fill: '#111827' }, title));
  const dot = s('circle', { r: 3.4, fill: '#dc2626', stroke: '#fff', 'stroke-width': 1.3, visibility: 'hidden' });
  svg.append(dot);

  let cur = null;
  return {
    svg, diamond,
    update(p) {
      cur = p;
      hiLayer.replaceChildren();
      if (!p) { dot.setAttribute('visibility', 'hidden'); return; }
      const f = def.fields[p.field];
      if (f) hiLayer.append(s('path', { d: path(f.poly, f.lower), fill: '#fde68a', stroke: 'none' }));
      const [x, y] = toXY(p.b, p.lower);
      dot.setAttribute('cx', f2(x)); dot.setAttribute('cy', f2(y));
      dot.setAttribute('visibility', 'visible');
    },
    current: () => cur,
  };
}

// Tocar el diagrama pone el punto ahí; arrastrar el punto lo mueve. Lejos del punto, el dedo desplaza la página.
export function enablePick(plot, onPick) {
  const { svg, diamond } = plot;
  let dragging = false, skipClick = false;
  const local = (cx, cy) => { const m = svg.getScreenCTM(); if (!m) return null; const p = new DOMPoint(cx, cy).matrixTransform(m.inverse()); return [p.x, p.y]; };
  const near = (cx, cy) => {
    const c = plot.current(); if (!c) return false;
    const m = svg.getScreenCTM(); if (!m) return false;
    const [x, y] = toXY(c.b, c.lower);
    const p = new DOMPoint(x, y).matrixTransform(m);
    return Math.hypot(p.x - cx, p.y - cy) < 26;
  };
  const pick = (cx, cy) => { const p = local(cx, cy); if (p) onPick(fromXY(p[0], p[1], diamond)); };
  svg.style.cursor = 'crosshair';
  svg.addEventListener('touchstart', e => { const t = e.touches[0]; if (e.touches.length === 1 && near(t.clientX, t.clientY)) e.preventDefault(); }, { passive: false });
  svg.addEventListener('pointerdown', e => { if (near(e.clientX, e.clientY)) { dragging = true; svg.setPointerCapture(e.pointerId); e.preventDefault(); } });
  svg.addEventListener('pointermove', e => { if (dragging) pick(e.clientX, e.clientY); });
  const end = e => { if (!dragging) return; dragging = false; skipClick = true; pick(e.clientX, e.clientY); setTimeout(() => { skipClick = false; }, 50); };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', () => { dragging = false; });
  svg.addEventListener('click', e => { if (skipClick) return; pick(e.clientX, e.clientY); });
}
