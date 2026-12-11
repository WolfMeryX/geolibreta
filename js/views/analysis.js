import { S, projectData, typeById, saveSettings, setActiveStop } from '../state.js';
import { h, s, icon, field, chipGroup, segmented, download, dayKey, emptyState, backLink } from '../ui.js';
import { fmtPlane, fmtLine, structValue, p3 } from '../fmt.js';
import { faultKinematics, meanMechanism, principal, poleVec, lineVec, vecLine, planeFromNormal, norm360, SENSES } from '../sg.js';
import { stereoPlot, rosePlot, beachball, densityFn, dihedraFn, diverging, DENSITY_LEGEND, svgToString, svgToPng, R } from '../stereonet.js';
import { structureLayers } from '../components.js';
import { structureRows, toCSV } from '../exporter.js';
import { rocksPanel } from './rocks.js';
import { tr } from '../i18n.js';

function appendLegend(svg, items) {
  if (!items.length) return svg;
  const vb = svg.viewBox.baseVal;
  const cols = 2, rowH = 12, rows = Math.ceil(items.length / cols);
  const y0 = vb.y + vb.height + 2;
  const g = s('g', { 'font-size': 8, fill: '#111827' });
  items.forEach((it, i) => {
    const x = vb.x + 8 + (i % cols) * (vb.width - 16) / cols, y = y0 + Math.floor(i / cols) * rowH;
    if (it.shape === 'line') g.append(s('path', { d: `M${x},${y + 4}h12`, stroke: it.color, 'stroke-width': 2, 'stroke-dasharray': it.dash || null }));
    else if (it.shape === 'square') g.append(s('rect', { x: x + 3, y: y + 1, width: 6, height: 6, fill: it.color, stroke: '#111', 'stroke-width': 0.5 }));
    else g.append(s('circle', { cx: x + 6, cy: y + 4, r: 3.2, fill: it.color, stroke: '#111', 'stroke-width': 0.5 }));
    g.append(s('text', { x: x + 16, y: y + 7 }, it.label));
  });
  svg.append(g);
  const newH = vb.height + rows * rowH + 6;
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${newH}`);
  svg.setAttribute('height', Math.round(svg.getAttribute('width') * newH / vb.width));
  return svg;
}

function gradientLegend(svg, label) {
  const vb = svg.viewBox.baseVal;
  const y = vb.y + vb.height + 4, x0 = vb.x + 20, w = vb.width - 40;
  const g = s('g', { 'font-size': 8, fill: '#111827' });
  for (let i = 0; i < 10; i++) {
    const c = diverging(i / 9);
    g.append(s('rect', { x: x0 + i * w / 10, y, width: w / 10 + 0.3, height: 7, fill: `rgb(${c[0]},${c[1]},${c[2]})` }));
  }
  g.append(s('rect', { x: x0, y, width: w, height: 7, fill: 'none', stroke: '#111', 'stroke-width': 0.4 }));
  g.append(s('text', { x: x0, y: y + 17 }, tr('0% (extensión, T)')));
  g.append(s('text', { x: x0 + w, y: y + 17, 'text-anchor': 'end' }, tr('100% (compresión, P)')));
  g.append(s('text', { x: x0 + w / 2, y: y + 27, 'text-anchor': 'middle' }, label));
  svg.append(g);
  svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${vb.height + 34}`);
  svg.setAttribute('height', Math.round(svg.getAttribute('width') * (vb.height + 34) / vb.width));
  return svg;
}

function plotCard(title, svg, name, ...extra) {
  return h('div', { class: 'card pad plot-card' },
    h('div', { class: 'sec-head' }, h('h3', null, title),
      h('div', { class: 'sec-actions' },
        h('button', { class: 'btn sm', onclick: () => download(new Blob([svgToString(svg)], { type: 'image/svg+xml' }), name + '.svg') }, 'SVG'),
        h('button', { class: 'btn sm', onclick: async () => download(await svgToPng(svg), name + '.png') }, 'PNG'))),
    h('div', { class: 'plot-box' }, svg), ...extra);
}

function regime(m) {
  const pP = vecLine(m.P).plunge, pT = vecLine(m.T).plunge, pB = vecLine(m.B).plunge;
  if (pP >= 52 && pT <= 35) return tr('Extensional (falla normal)');
  if (pT >= 52 && pP <= 35) return tr('Compresional (falla inversa)');
  if (pB >= 52 && pP <= 35 && pT <= 35) return tr('De rumbo (transcurrente)');
  if (pP > pT && pP > pB) return tr('Transtensional / oblicuo');
  if (pT > pP && pT > pB) return tr('Transpresional / oblicuo');
  return tr('Oblicuo');
}

export async function viewAnalysis({ query }) {
  const data = await projectData();
  const stopById = new Map(data.stops.map(x => [x.id, x]));
  const st = {
    tab: query.tab || 'stereo',
    stops: query.stops ? query.stops.split(',') : [],
    types: query.types ? query.types.split(',') : [],
    ids: query.ids ? query.ids.split(',') : null,
    planesAs: 'gc', grid: false, density: false, mean: true, pi: false, bin: 10, roseMode: 'strike',
  };
  const out = h('div', { class: 'an-out' });
  const name = () => {
    const base = (S.project.name || tr('proyecto')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').slice(0, 24);
    const sp = st.stops.length && st.stops.length <= 3 ? '_' + st.stops.map(id => stopById.get(id)?.code).join('-') : '';
    return base + sp;
  };
  const selection = () => data.structures.filter(x =>
    (!st.ids || st.ids.includes(x.id)) &&
    (!st.stops.length || st.stops.includes(x.stopId)) &&
    (!st.types.length || st.types.includes(x.typeId)));

  // --- filtros ---
  const stopsWithData = data.stops.filter(x => data.structures.some(y => y.stopId === x.id)).reverse();
  const stopList = h('div', { class: 'checklist' });
  const stopSearch = h('input', { type: 'search', placeholder: tr('Filtrar paradas…'), class: 'search sm' });
  const drawStops = () => {
    const q = stopSearch.value.trim().toLowerCase();
    stopList.replaceChildren(...stopsWithData.filter(x => !q || `${x.code} ${x.title || ''} ${x.unit || ''}`.toLowerCase().includes(q)).map(x => {
      const n = data.structures.filter(y => y.stopId === x.id).length;
      return h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st.stops.includes(x.id), onchange: e => { e.target.checked ? st.stops.push(x.id) : st.stops.splice(st.stops.indexOf(x.id), 1); st.ids = null; render(); } }),
        h('b', null, x.code), h('span', { class: 'muted ellipsis' }, x.title || ''), h('span', { class: 'muted small' }, n));
    }));
  };
  stopSearch.addEventListener('input', drawStops);
  const setStops = ids => { st.stops = ids; st.ids = null; drawStops(); render(); };
  const usedTypes = [...new Set(data.structures.map(x => x.typeId))].map(typeById);
  const typeChips = chipGroup(usedTypes.map(t => ({ value: t.id, label: t.abbr, color: t.color, title: t.name })), st.types, v => { st.types = v; render(); }, { multi: true });
  const opt = (label, key) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: st[key], onchange: e => { st[key] = e.target.checked; render(); } }), label);
  const optsBox = h('div', { class: 'stack-s' });
  const drawOpts = () => {
    if (st.tab === 'stereo') optsBox.replaceChildren(
      field(tr('Planos como'), segmented([{ value: 'gc', label: tr('Círculos') }, { value: 'pole', label: tr('Polos') }, { value: 'both', label: tr('Ambos') }], st.planesAs, v => { st.planesAs = v; render(); })),
      opt(tr('Densidad de polos (Kamb)'), 'density'), opt(tr('Planos / líneas medias por tipo'), 'mean'), opt(tr('Eje π (ajuste de guirnalda)'), 'pi'), opt(tr('Red de referencia'), 'grid'));
    else if (st.tab === 'rose') optsBox.replaceChildren(
      field(tr('Datos de planos'), segmented([{ value: 'strike', label: tr('Rumbos') }, { value: 'dipdir', label: tr('Dir. manteo') }], st.roseMode, v => { st.roseMode = v; render(); })),
      field(tr('Intervalo'), segmented([5, 10, 15, 20].map(b => ({ value: b, label: b + '°' })), st.bin, v => { st.bin = v; render(); })));
    else optsBox.replaceChildren(opt(tr('Red de referencia'), 'grid'));
  };
  const netSel = segmented([{ value: 'schmidt', label: tr('Schmidt (igual área)') }, { value: 'wulff', label: tr('Wulff (igual ángulo)') }], S.settings.net, v => { S.settings.net = v; saveSettings(); render(); });
  const today = dayKey(Date.now());

  const filters = h('div', { class: 'card pad an-filters stack' },
    field(tr('Proyección'), netSel),
    h('div', { class: 'field' }, h('span', { class: 'field-label' }, tr('Paradas')),
      h('div', { class: 'btn-row wrap' },
        h('button', { class: 'btn sm', onclick: () => setStops([]) }, tr('Todas')),
        S.activeStop && h('button', { class: 'btn sm', onclick: () => setStops([S.activeStop.id]) }, tr('Activa')),
        h('button', { class: 'btn sm', onclick: () => setStops(data.stops.filter(x => dayKey(x.datetime) === today).map(x => x.id)) }, tr('Hoy'))),
      stopSearch, stopList),
    field(tr('Tipos (ninguno = todos)'), typeChips),
    optsBox,
    h('button', { class: 'btn sm', onclick: () => {
      const rows = structureRows({ ...data, structures: selection() });
      download(new Blob([toCSV(rows)], { type: 'text/csv;charset=utf-8' }), name() + '_seleccion.csv');
    } }, icon('download', 16), tr('CSV de la selección')));

  const tabs = segmented([{ value: 'stereo', label: tr('Estereograma') }, { value: 'focal', label: tr('Mecanismo focal') }, { value: 'rose', label: tr('Rosetas') }, { value: 'rocks', label: tr('Rocas') }], st.tab, v => { st.tab = v; render(); });
  const layout = h('div', { class: 'an-layout' }, filters, out);
  let rocks = null;

  function render() {
    const isRocks = st.tab === 'rocks';
    filters.hidden = isRocks;
    layout.classList.toggle('single', isRocks);
    if (isRocks) {
      rocks ||= rocksPanel({ stops: data.stops.filter(x => x.kind !== 'punto'), stopId: st.stops.length === 1 ? st.stops[0] : null, pick: query.rock });
      out.replaceChildren(rocks);
      return;
    }
    drawOpts();
    const sel = selection();
    const summary = h('p', { class: 'muted small' }, tr('{0} estructura(s) en {1} parada(s)', sel.length, new Set(sel.map(x => x.stopId)).size) + (st.ids ? tr(' · selección desde la tabla de datos') : ''));
    if (!sel.length) { out.replaceChildren(summary, emptyState(tr('No hay estructuras con estos filtros.'))); return; }
    const parts = st.tab === 'stereo' ? stereoTab(sel) : st.tab === 'focal' ? focalTab(sel) : roseTab(sel);
    out.replaceChildren(summary, ...parts.filter(Boolean));
  }

  function stereoTab(sel) {
    const net = S.settings.net;
    const planes = sel.filter(x => x.geom !== 'line' && x.dipDir != null);
    const lines = sel.filter(x => x.geom === 'line' && x.trend != null);
    const layers = [];
    if (st.density && planes.length >= 3) layers.push({ type: 'raster', fn: densityFn(planes.map(x => poleVec(x.dipDir, x.dip))), res: 220 });
    layers.push(...structureLayers(sel, { planesAs: st.planesAs }));
    const stats = [];
    const byType = new Map();
    for (const x of sel) { if (!byType.has(x.typeId)) byType.set(x.typeId, []); byType.get(x.typeId).push(x); }
    for (const [tid, arr] of byType) {
      const t = typeById(tid);
      const pl = arr.filter(x => x.geom !== 'line' && x.dipDir != null), ln = arr.filter(x => x.geom === 'line' && x.trend != null);
      if (pl.length) {
        const e = principal(pl.map(x => poleVec(x.dipDir, x.dip)));
        const mp = planeFromNormal(e.vectors[0]);
        stats.push({ t, n: pl.length, kind: tr('plano medio'), val: fmtPlane(mp.dipDir, mp.dip), conc: e.values[0] });
        if (st.mean && pl.length >= 2) {
          layers.push({ type: 'gc', dipDir: mp.dipDir, dip: mp.dip, color: t.color, width: 2.6, dash: '6 3' });
          layers.push({ type: 'point', v: e.vectors[0], shape: 'circle', color: t.color, r: 4.5, stroke: '#111', strokeWidth: 1.2, label: t.abbr });
        }
      }
      if (ln.length) {
        const e = principal(ln.map(x => lineVec(x.trend, x.plunge)));
        const ml = vecLine(e.vectors[0]);
        stats.push({ t, n: ln.length, kind: tr('línea media'), val: fmtLine(ml.trend, ml.plunge), conc: e.values[0] });
        if (st.mean && ln.length >= 2) layers.push({ type: 'point', v: e.vectors[0], shape: 'square', color: t.color, r: 4.5, stroke: '#111', strokeWidth: 1.2, label: t.abbr });
      }
    }
    let piInfo = null;
    const piPlanes = planes.some(x => x.typeId === 'S0') ? planes.filter(x => x.typeId === 'S0') : planes;
    if (st.pi && piPlanes.length >= 3) {
      const e = principal(piPlanes.map(x => poleVec(x.dipDir, x.dip)));
      const axis = vecLine(e.vectors[2]);
      const girdle = planeFromNormal(e.vectors[2]);
      layers.push({ type: 'gc', dipDir: girdle.dipDir, dip: girdle.dip, color: '#111827', width: 1.4, dash: '2 2' });
      layers.push({ type: 'point', v: e.vectors[2], shape: 'triangle', color: '#111827', r: 5, label: 'π' });
      piInfo = tr('Eje π (eje de pliegue estimado{0}): {1} · guirnalda {2} · n={3}', piPlanes === planes ? tr(', con todos los planos seleccionados') : tr(', con S0'), fmtLine(axis.trend, axis.plunge), fmtPlane(girdle.dipDir, girdle.dip), piPlanes.length);
    }
    const svg = stereoPlot(layers, { net, grid: st.grid, size: 420, title: tr('{0} · {1}, hemisferio inferior', S.project.name, net === 'wulff' ? 'Wulff' : 'Schmidt') });
    const leg = [...byType.keys()].map(tid => { const t = typeById(tid); const arr = byType.get(tid); return { color: t.color, label: `${t.name} (${arr.length})`, shape: t.geom === 'line' ? 'square' : 'line' }; });
    if (st.density && planes.length >= 3) leg.push(...DENSITY_LEGEND.map(d => ({ color: d.color, label: tr('Densidad ') + d.label })));
    appendLegend(svg, leg);
    return [
      plotCard(tr('Estereograma'), svg, name() + '_estereograma',
        piInfo && h('p', { class: 'small' }, piInfo),
        h('table', { class: 'tbl compact' },
          h('thead', null, h('tr', null, h('th', null, tr('Tipo')), h('th', null, 'n'), h('th', null, tr('Orientación media')), h('th', { title: tr('Mayor valor propio del tensor de orientación (1 = todos paralelos)') }, tr('Concentración')))),
          h('tbody', null, stats.map(r => h('tr', null, h('td', null, h('i', { class: 'dot', style: { '--c': r.t.color } }), ' ', r.t.name), h('td', null, r.n), h('td', { class: 'mono' }, `${r.val} (${r.kind})`), h('td', null, r.conc.toFixed(2))))))),
    ];
  }

  function focalTab(sel) {
    const net = S.settings.net;
    const faults = sel.filter(x => x.geom === 'fault');
    const kins = [], bad = [];
    for (const f of faults) { const k = faultKinematics(f); if (k && !k.error) kins.push({ f, ...k }); else bad.push({ f, why: k?.error || (!f.sense ? tr('falta sentido') : tr('falta estría o pitch')) }); }
    const badList = bad.length ? h('details', { class: 'more' }, h('summary', null, tr('{0} falla(s) sin datos cinemáticos completos', bad.length)),
      h('div', { class: 'list' }, bad.map(b => h('a', { class: 'row', href: '#/structure/' + b.f.id }, h('span', { class: 'row-main' }, h('span', null, `#${b.f.num} ${structValue(b.f)}`), h('small', { class: 'muted' }, b.why)))))) : null;
    if (!kins.length) return [emptyState(tr('Para el mecanismo focal se necesitan fallas con plano, estría (o pitch) y sentido de movimiento.')), badList];
    const m = meanMechanism(kins);
    const P = vecLine(m.P), T = vecLine(m.T), B = vecLine(m.B);

    const angLayers = [...structureLayers(kins.map(k => k.f))];
    for (const k of kins) {
      angLayers.push({ type: 'point', v: k.P, shape: 'circle', color: '#fff', stroke: '#111', r: 2.6, strokeWidth: 0.9 });
      angLayers.push({ type: 'point', v: k.T, shape: 'circle', color: '#111', stroke: '#111', r: 2.6 });
    }
    const ang = appendLegend(stereoPlot(angLayers, { net, grid: st.grid, size: 360, title: tr('Fallas, estrías y ejes P/T') }),
      [{ color: '#fff', label: tr('Eje P (compresión)') }, { color: '#111', label: tr('Eje T (extensión)') }, { color: '#dc2626', label: tr('Flecha: movimiento del bloque colgante'), shape: 'line' }]);

    const dihLayers = [
      { type: 'raster', fn: dihedraFn(kins), res: 200 },
      { type: 'gc', dipDir: m.planes[0].dipDir, dip: m.planes[0].dip, color: '#111', width: 1.2, dash: '4 2' },
      { type: 'gc', dipDir: m.planes[1].dipDir, dip: m.planes[1].dip, color: '#111', width: 1.2, dash: '4 2' },
      { type: 'point', v: m.P, shape: 'circle', color: '#fff', stroke: '#111', r: 5, strokeWidth: 1.4, label: 'σ1' },
      { type: 'point', v: m.T, shape: 'circle', color: '#111', stroke: '#fff', r: 5, strokeWidth: 1.4, label: 'σ3' },
    ];
    const dih = gradientLegend(stereoPlot(dihLayers, { net, grid: st.grid, size: 360, title: tr('Diedros rectos (n={0})', kins.length) }), tr('Fracción de fallas compatibles con compresión'));
    const ball = beachball(m, { size: 260, net, title: tr('Mecanismo focal medio') });

    const singles = h('div', { class: 'balls' }, kins.map(k => h('a', { class: 'ball', href: '#/structure/' + k.f.id },
      beachball(k, { size: 92, net, labels: true }), h('small', null, `#${k.f.num} ${stopById.get(k.f.stopId)?.code || ''}`))));

    return [
      h('div', { class: 'grid-plots' },
        plotCard(tr('Mecanismo focal medio'), ball, name() + '_mecanismo_focal',
          h('table', { class: 'tbl compact' }, h('tbody', null,
            h('tr', null, h('th', null, tr('Régimen')), h('td', null, regime(m))),
            h('tr', null, h('th', null, tr('Eje P (σ1 aprox.)')), h('td', { class: 'mono' }, fmtLine(P.trend, P.plunge))),
            h('tr', null, h('th', null, tr('Eje T (σ3 aprox.)')), h('td', { class: 'mono' }, fmtLine(T.trend, T.plunge))),
            h('tr', null, h('th', null, tr('Eje B (σ2 aprox.)')), h('td', { class: 'mono' }, fmtLine(B.trend, B.plunge))),
            h('tr', null, h('th', null, tr('Planos nodales')), h('td', { class: 'mono' }, `${fmtPlane(m.planes[0].dipDir, m.planes[0].dip)}  ·  ${fmtPlane(m.planes[1].dipDir, m.planes[1].dip)}`)),
            h('tr', null, h('th', null, tr('Concentración P / T')), h('td', null, `${m.concentrationP.toFixed(2)} / ${m.concentrationT.toFixed(2)}`)))),
          h('p', { class: 'muted small' }, tr('Cuadrantes negros = compresión (contienen T); blancos = dilatación (contienen P). Ejes medios por tensor de orientación de los ejes P y T individuales.'))),
        plotCard(tr('Diedros rectos'), dih, name() + '_diedros_rectos'),
        plotCard(tr('Fallas y estrías'), ang, name() + '_fallas_estrias')),
      h('div', { class: 'card pad' }, h('h3', null, tr('Mecanismos individuales')), singles),
      h('div', { class: 'card pad table-wrap' },
        h('table', { class: 'tbl compact' },
          h('thead', null, h('tr', null, ['#', tr('Parada'), tr('Plano'), tr('Estría'), tr('Sentido'), tr('Cinemática'), 'P', 'T'].map(x => h('th', null, x)))),
          h('tbody', null, kins.map(k => {
            const p = vecLine(k.P), t = vecLine(k.T);
            return h('tr', null, h('td', null, h('a', { href: '#/structure/' + k.f.id }, k.f.num)), h('td', null, stopById.get(k.f.stopId)?.code || ''),
              h('td', { class: 'mono' }, fmtPlane(k.f.dipDir, k.f.dip)), h('td', { class: 'mono' }, k.f.striaTrend != null ? fmtLine(k.f.striaTrend, k.f.striaPlunge) : `pitch ${Math.round(k.f.rake)}`),
              h('td', null, SENSES[k.f.sense]), h('td', null, k.label), h('td', { class: 'mono' }, fmtLine(p.trend, p.plunge)), h('td', { class: 'mono' }, fmtLine(t.trend, t.plunge)));
          })))),
      badList,
    ];
  }

  function roseTab(sel) {
    const planes = sel.filter(x => x.geom !== 'line' && x.dipDir != null);
    const lines = sel.filter(x => x.geom === 'line' && x.trend != null);
    const cards = [];
    if (planes.length) {
      const strike = st.roseMode === 'strike';
      const vals = planes.map(x => strike ? norm360(x.dipDir - 90) : x.dipDir);
      cards.push(plotCard(strike ? tr('Rumbos de planos') : tr('Direcciones de manteo'), rosePlot(vals, { bidirectional: strike, bin: st.bin, size: 360, title: `${strike ? tr('Rumbos') : tr('Dir. de manteo')} (n=${planes.length})` }), name() + (strike ? '_roseta_rumbos' : '_roseta_dir_manteo')));
    }
    if (lines.length) cards.push(plotCard(tr('Azimut de líneas'), rosePlot(lines.map(x => x.trend), { bidirectional: false, bin: st.bin, size: 360, color: '#0f766e', title: tr('Azimut de lineaciones (n={0})', lines.length) }), name() + '_roseta_lineas'));
    return [h('div', { class: 'grid-plots' }, cards)];
  }

  drawStops();
  render();
  // En Terreno se llega solo a clasificar la roca, desde el inicio: sin pestañas de estructuras.
  if (S.mode === 'field' && st.tab === 'rocks') return h('div', { class: 'page wide' },
    backLink('#/', tr('Terreno')),
    h('div', { class: 'page-head' }, h('h1', null, tr('Clasificar roca'))),
    layout);
  return h('div', { class: 'page wide' },
    h('div', { class: 'page-head' }, h('h1', null, tr('Análisis')), tabs),
    layout);
}
