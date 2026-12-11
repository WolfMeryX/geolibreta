import { s } from './ui.js';
import { RAD, DEG, unit, dot, lineVec, strikeVec, dipVec, norm360 } from './sg.js';
import { tr } from './i18n.js';

export const R = 100;

// Proyección hemisferio inferior. Coordenadas SVG: x = Este, y = -Norte.
export function project(v, net = 'schmidt') {
  let [x, y, z] = unit(v);
  if (z < -1e-9) { x = -x; y = -y; z = -z; }
  const theta = Math.acos(Math.min(1, Math.max(0, z)));
  const r = net === 'wulff' ? Math.tan(theta / 2) : Math.SQRT2 * Math.sin(theta / 2);
  const hl = Math.hypot(x, y);
  if (hl < 1e-12) return [0, 0];
  return [R * r * x / hl, -R * r * y / hl];
}
export function unproject(px, py, net = 'schmidt') {
  const r = Math.hypot(px, py) / R;
  if (r > 1) return null;
  const theta = net === 'wulff' ? 2 * Math.atan(r) : 2 * Math.asin(r / Math.SQRT2);
  const az = Math.atan2(px, -py);
  return [Math.sin(theta) * Math.sin(az), Math.sin(theta) * Math.cos(az), Math.cos(theta)];
}

const f2 = n => n.toFixed(2);
const pathOf = pts => pts.map((p, i) => (i ? 'L' : 'M') + f2(p[0]) + ',' + f2(p[1])).join('');

export function greatCirclePts(dipDir, dip, net, step = 2) {
  const sv = strikeVec(dipDir), dv = dipVec(dipDir, dip), pts = [];
  for (let a = 0; a <= 180; a += step) {
    const c = Math.cos(a * RAD), sn = Math.sin(a * RAD);
    pts.push(project([sv[0] * c + dv[0] * sn, sv[1] * c + dv[1] * sn, sv[2] * c + dv[2] * sn], net));
  }
  return pts;
}

function netGrid(net) {
  const g = s('g', { fill: 'none', stroke: '#9ca3af', 'stroke-width': 0.35 });
  for (let d = 10; d < 90; d += 10) {
    g.append(s('path', { d: pathOf(greatCirclePts(90, d, net, 3)) }));
    g.append(s('path', { d: pathOf(greatCirclePts(270, d, net, 3)) }));
  }
  g.append(s('path', { d: pathOf(greatCirclePts(90, 90, net, 10)) }));
  g.append(s('path', { d: pathOf(greatCirclePts(0, 90, net, 10)) }));
  for (let c = 10; c < 90; c += 10) {
    const cc = Math.cos(c * RAD), sc = Math.sin(c * RAD);
    for (const sign of [1, -1]) {
      const pts = [];
      for (let f = 0; f <= 180; f += 3) pts.push(project([sc * Math.cos(f * RAD), sign * cc, sc * Math.sin(f * RAD)], net));
      g.append(s('path', { d: pathOf(pts) }));
    }
  }
  return g;
}

export function rasterLayer(fn, net, res = 260) {
  const c = document.createElement('canvas');
  c.width = c.height = res;
  const ctx = c.getContext('2d');
  const img = ctx.createImageData(res, res);
  for (let j = 0; j < res; j++) for (let i = 0; i < res; i++) {
    const v = unproject(((i + 0.5) / res * 2 - 1) * R, ((j + 0.5) / res * 2 - 1) * R, net);
    if (!v) continue;
    const col = fn(v);
    if (!col) continue;
    const k = (j * res + i) * 4;
    img.data[k] = col[0]; img.data[k + 1] = col[1]; img.data[k + 2] = col[2]; img.data[k + 3] = col[3] ?? 255;
  }
  ctx.putImageData(img, 0, 0);
  return s('image', { href: c.toDataURL('image/png'), x: -R, y: -R, width: 2 * R, height: 2 * R, preserveAspectRatio: 'none' });
}

function marker(shape, x, y, r, attrs) {
  if (shape === 'square') return s('rect', { x: f2(x - r), y: f2(y - r), width: f2(2 * r), height: f2(2 * r), ...attrs });
  if (shape === 'triangle') return s('path', { d: `M${f2(x)},${f2(y - r * 1.3)}L${f2(x + r * 1.15)},${f2(y + r * 0.75)}L${f2(x - r * 1.15)},${f2(y + r * 0.75)}Z`, ...attrs });
  if (shape === 'diamond') return s('path', { d: `M${f2(x)},${f2(y - r * 1.3)}L${f2(x + r)},${f2(y)}L${f2(x)},${f2(y + r * 1.3)}L${f2(x - r)},${f2(y)}Z`, ...attrs });
  return s('circle', { cx: f2(x), cy: f2(y), r: f2(r), ...attrs });
}

function drawLayer(L, body, top, net) {
  if (L.type === 'raster') { body.append(rasterLayer(L.fn, net, L.res)); return; }
  if (L.type === 'gc') {
    body.append(s('path', {
      d: pathOf(greatCirclePts(L.dipDir, L.dip, net)), fill: 'none', stroke: L.color || '#111',
      'stroke-width': L.width || 1, 'stroke-dasharray': L.dash || null, opacity: L.opacity ?? 1,
    }));
    return;
  }
  const v = L.v || lineVec(L.trend, L.plunge);
  const [x, y] = project(v, net);
  if (L.type === 'point') {
    const filled = L.fill !== false;
    top.append(marker(L.shape || 'circle', x, y, L.r || 3, {
      fill: filled ? (L.color || '#111') : '#fff', stroke: L.stroke || (filled ? '#111' : L.color || '#111'),
      'stroke-width': L.strokeWidth || 0.6, opacity: L.opacity ?? 1,
    }));
    if (L.label) top.append(s('text', { x: f2(x + (L.r || 3) + 2), y: f2(y - (L.r || 3) - 1), 'font-size': L.fontSize || 8, 'font-weight': 700, fill: L.labelColor || '#111', stroke: '#fff', 'stroke-width': 2.2, 'paint-order': 'stroke' }, L.label));
    return;
  }
  if (L.type === 'arrow') {
    const hx = L.u[0], hy = -L.u[1], l = Math.hypot(hx, hy);
    if (l < 0.08) return;
    const dx = hx / l, dy = hy / l, len = L.len || 13;
    const x2 = x + dx * len, y2 = y + dy * len;
    top.append(s('path', { d: `M${f2(x)},${f2(y)}L${f2(x2)},${f2(y2)}`, stroke: L.color || '#111', 'stroke-width': 1.2 }));
    const hw = 3, hl = 5;
    top.append(s('path', {
      d: `M${f2(x2 + dx * 1.5)},${f2(y2 + dy * 1.5)}L${f2(x2 - dx * hl - dy * hw)},${f2(y2 - dy * hl + dx * hw)}L${f2(x2 - dx * hl + dy * hw)},${f2(y2 - dy * hl - dx * hw)}Z`,
      fill: L.color || '#111',
    }));
  }
}

export function stereoPlot(layers, { net = 'schmidt', grid = false, size = 320, ticks = true, title } = {}) {
  const pad = title ? 34 : 16;
  const svg = s('svg', {
    xmlns: 'http://www.w3.org/2000/svg', viewBox: `${-R - 16} ${-R - pad} ${2 * R + 32} ${2 * R + pad + 16}`,
    width: size, height: Math.round(size * (2 * R + pad + 16) / (2 * R + 32)), class: 'stereonet', 'font-family': 'system-ui, sans-serif',
  });
  const clipId = 'clip' + Math.random().toString(36).slice(2, 9);
  svg.append(s('defs', null, s('clipPath', { id: clipId }, s('circle', { cx: 0, cy: 0, r: R }))));
  svg.append(s('circle', { cx: 0, cy: 0, r: R, fill: '#fff' }));
  const body = s('g', { 'clip-path': `url(#${clipId})` });
  const top = s('g');
  svg.append(body);
  for (const L of layers.filter(l => l.type === 'raster')) drawLayer(L, body, top, net);
  if (grid) body.append(netGrid(net));
  for (const L of layers.filter(l => l.type !== 'raster')) drawLayer(L, body, top, net);
  svg.append(s('circle', { cx: 0, cy: 0, r: R, fill: 'none', stroke: '#111827', 'stroke-width': 1.2 }));
  if (ticks) {
    const tk = s('g', { stroke: '#111827', 'stroke-width': 0.8 });
    for (let a = 0; a < 360; a += 10) {
      const l = a % 90 === 0 ? 6 : 3, sa = Math.sin(a * RAD), ca = Math.cos(a * RAD);
      tk.append(s('path', { d: `M${f2(R * sa)},${f2(-R * ca)}L${f2((R + l) * sa)},${f2(-(R + l) * ca)}` }));
    }
    svg.append(tk);
    svg.append(s('text', { x: 0, y: -R - 8, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#111827' }, 'N'));
  }
  svg.append(s('path', { d: 'M-3,0H3M0,-3V3', stroke: '#111827', 'stroke-width': 0.8 }));
  svg.append(top);
  if (title) svg.append(s('text', { x: -R - 12, y: -R - 22, 'font-size': 8.5, 'font-weight': 600, fill: '#111827' }, title));
  return svg;
}

// Densidad de polos: Kamb exponencial (Vollmer 1995), en múltiplos de sigma
const DENS = [[255, 255, 255, 0], [254, 240, 138, 200], [253, 186, 116, 215], [249, 115, 22, 225], [220, 38, 38, 230], [153, 27, 27, 235], [69, 10, 10, 240]];
export function densityFn(vs) {
  const N = vs.length, f = 2 * (1 + N / 9), units = Math.sqrt(N * (f / 2 - 1) / (f * f));
  return v => {
    let c = 0;
    for (const x of vs) c += Math.exp(f * (Math.abs(dot(v, x)) - 1));
    const sig = (c - 0.5) / units;
    return DENS[Math.max(0, Math.min(DENS.length - 1, Math.floor(sig / 2)))];
  };
}
export const DENSITY_LEGEND = DENS.slice(1).map((c, i) => ({ color: `rgb(${c[0]},${c[1]},${c[2]})`, label: i === DENS.length - 2 ? `≥${(i + 1) * 2}σ` : `${(i + 1) * 2}–${(i + 2) * 2}σ` }));

// Pelota de playa: cuadrantes de compresión (contienen T) en negro
export function beachFn(n, u, dark = [17, 24, 39]) {
  return v => (dot(v, n) * dot(v, u) > 0 ? [...dark, 255] : [255, 255, 255, 255]);
}
export function dihedraFn(kins) {
  return v => {
    let c = 0;
    for (const k of kins) if (dot(v, k.n) * dot(v, k.u) < 0) c++;
    return diverging(Math.round(c / kins.length * 10) / 10);
  };
}
export function diverging(f) {
  const lo = [37, 99, 235], mid = [255, 255, 255], hi = [220, 38, 38];
  const [a, b, t] = f < 0.5 ? [lo, mid, f / 0.5] : [mid, hi, (f - 0.5) / 0.5];
  return [0, 1, 2].map(i => Math.round(a[i] + (b[i] - a[i]) * t)).concat(255);
}

export function beachball(mech, { size = 120, net = 'schmidt', title, labels = true } = {}) {
  const layers = [{ type: 'raster', fn: beachFn(mech.n, mech.u), res: 200 }];
  if (labels) {
    layers.push({ type: 'point', v: mech.P, shape: 'circle', color: '#fff', stroke: '#111', r: 6, label: '', strokeWidth: 1 });
    layers.push({ type: 'point', v: mech.T, shape: 'circle', color: '#111', stroke: '#fff', r: 6, strokeWidth: 1 });
  }
  const svg = stereoPlot(layers, { net, size, ticks: false, title });
  if (labels) {
    for (const [v, txt, col] of [[mech.P, 'P', '#111'], [mech.T, 'T', '#fff']]) {
      const [x, y] = project(v, net);
      svg.append(s('text', { x: f2(x), y: f2(y + 3.5), 'text-anchor': 'middle', 'font-size': 9, 'font-weight': 800, fill: col }, txt));
    }
  }
  return svg;
}

export function rosePlot(azimuths, { bidirectional = true, bin = 10, size = 260, color = '#9a3412', title } = {}) {
  const nb = Math.round(360 / bin), counts = new Array(nb).fill(0);
  for (const a of azimuths) {
    counts[Math.floor(norm360(a) / bin) % nb]++;
    if (bidirectional) counts[Math.floor(norm360(a + 180) / bin) % nb]++;
  }
  const max = Math.max(1, ...counts);
  const pad = title ? 34 : 16;
  const svg = s('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `${-R - 16} ${-R - pad} ${2 * R + 32} ${2 * R + pad + 16}`, width: size, height: Math.round(size * (2 * R + pad + 16) / (2 * R + 32)), class: 'stereonet', 'font-family': 'system-ui, sans-serif' });
  svg.append(s('circle', { cx: 0, cy: 0, r: R, fill: '#fff', stroke: '#111827', 'stroke-width': 1.2 }));
  for (const q of [0.25, 0.5, 0.75]) svg.append(s('circle', { cx: 0, cy: 0, r: R * Math.sqrt(q), fill: 'none', stroke: '#d1d5db', 'stroke-width': 0.6 }));
  for (let a = 0; a < 180; a += 30) svg.append(s('path', { d: `M${f2(R * Math.sin(a * RAD))},${f2(-R * Math.cos(a * RAD))}L${f2(-R * Math.sin(a * RAD))},${f2(R * Math.cos(a * RAD))}`, stroke: '#e5e7eb', 'stroke-width': 0.6 }));
  counts.forEach((c, i) => {
    if (!c) return;
    const r = R * Math.sqrt(c / max), a0 = i * bin * RAD, a1 = (i + 1) * bin * RAD;
    svg.append(s('path', { d: `M0,0L${f2(r * Math.sin(a0))},${f2(-r * Math.cos(a0))}A${f2(r)},${f2(r)} 0 0 1 ${f2(r * Math.sin(a1))},${f2(-r * Math.cos(a1))}Z`, fill: color, 'fill-opacity': 0.75, stroke: color, 'stroke-width': 0.6 }));
  });
  if (azimuths.length) {
    const k = bidirectional ? 2 : 1;
    let sx = 0, sy = 0;
    for (const a of azimuths) { sx += Math.sin(k * a * RAD); sy += Math.cos(k * a * RAD); }
    const mean = norm360(Math.atan2(sx, sy) * DEG / k);
    const m = mean * RAD;
    svg.append(s('path', { d: `M${bidirectional ? f2(-R * Math.sin(m)) : 0},${bidirectional ? f2(R * Math.cos(m)) : 0}L${f2(R * Math.sin(m))},${f2(-R * Math.cos(m))}`, stroke: '#111827', 'stroke-width': 1.2, 'stroke-dasharray': '4 3' }));
    svg.append(s('text', { x: R + 12, y: R + 12, 'text-anchor': 'end', 'font-size': 9, fill: '#374151' }, tr('n={0} · media {1}° · máx {2}', azimuths.length, String(Math.round(mean)).padStart(3, '0'), max)));
  }
  svg.append(s('text', { x: 0, y: -R - 6, 'text-anchor': 'middle', 'font-size': 11, 'font-weight': 700, fill: '#111827' }, 'N'));
  if (title) svg.append(s('text', { x: -R - 12, y: -R - 22, 'font-size': 8.5, 'font-weight': 600, fill: '#111827' }, title));
  return svg;
}

export function svgToString(svg) {
  const clone = svg.cloneNode(true);
  clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  return '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
}
export async function svgToPng(svg, scale = 4) {
  const str = svgToString(svg);
  const vb = svg.viewBox.baseVal;
  const img = new Image();
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(str);
  await img.decode();
  const c = document.createElement('canvas');
  c.width = Math.round(vb.width * scale); c.height = Math.round(vb.height * scale);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
  return new Promise(r => c.toBlob(r, 'image/png'));
}
