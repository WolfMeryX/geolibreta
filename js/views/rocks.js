// Análisis › Rocas: clasificación rápida con diagramas (QAPF, ultramáficas, gabroicas, Folk, Pettijohn, piroclásticas,
// Dunham, nombre y facies metamórficas, ACF/AKF/AFM). El resultado se puede guardar en una parada.
import { S, setActiveStop } from '../state.js';
import * as db from '../db.js';
import { h, s, icon, field, segmented, chipGroup, sheet, toast, download, go } from '../ui.js';
import { ternaryPlot, enablePick, findField, round100 } from '../ternary.js';
import { svgToString, svgToPng } from '../stereonet.js';
import {
  DIAGRAMS, GROUPS, SPECIAL, defaultPoint, num, DUNHAM, dunham, MINERALS, FABRICS, FACIES,
  metaName, metaFacies, OXIDES, chemCalc, CHEM_DEFS,
} from '../rockdefs.js';
import { tr, LOCALE } from '../i18n.js';

// Lo escrito se mantiene mientras la app esté abierta (al cambiar de diagrama o de pestaña no se pierde)
const memo = {
  group: 'ig', pick: { ig: 'qapf-p', sed: 'folk-gsm', met: 'meta' },
  values: {}, extras: {},
  dun: { bound: 'no', texture: 'si', coarse: 'no', mud: 'si', support: 'barro', grains: '' },
  meta: { fabric: null, v: {} },
  chem: { v: {}, feT: false },
};
const fmt = n => (Math.round(n * 10) / 10).toLocaleString(LOCALE);
const resolve = (x, c, v) => typeof x === 'function' ? x(c, v) : x;

// `pick`: abrir directamente un diagrama (p. ej. 'chem' desde el inicio de Gabinete).
// ACF · AKF · AFM usa análisis químicos: solo aparece en modo Gabinete.
export function rocksPanel({ stops, stopId, pick }) {
  let target = stopId || S.activeStop?.id || null;
  const chipsBox = h('div');
  const body = h('div', { class: 'rk-body' });
  const allowed = d => d.id !== 'chem' || S.mode === 'lab';
  const items = g => [...DIAGRAMS.filter(d => d.group === g), ...SPECIAL.filter(d => d.group === g)].filter(allowed);
  const want = [...DIAGRAMS, ...SPECIAL].find(d => d.id === pick && allowed(d));
  if (want) { memo.group = want.group; memo.pick[want.group] = want.id; }
  for (const g of Object.keys(memo.pick)) if (!items(g).some(d => d.id === memo.pick[g])) memo.pick[g] = items(g)[0].id;
  const drawChips = () => {
    chipsBox.replaceChildren(chipGroup(items(memo.group).map(d => ({ value: d.id, label: d.label })), memo.pick[memo.group], v => { memo.pick[memo.group] = v; drawBody(); }));
  };
  const drawBody = () => {
    const id = memo.pick[memo.group];
    const def = DIAGRAMS.find(d => d.id === id);
    body.replaceChildren(def ? ternaryPanel(def, save) : id === 'dunham' ? dunhamPanel(save) : id === 'meta' ? metaPanel(save) : chemPanel(save));
  };

  // Guardar en una parada: nombre en "Unidad / litología" (opcional) y una línea en la descripción
  function save({ name, detail }) {
    if (!stops.length) { toast(tr('Este proyecto todavía no tiene paradas')); return; }
    const recent = [...stops].sort((a, b) => (b.datetime || 0) - (a.datetime || 0));
    if (!target || !stops.some(x => x.id === target)) target = recent[0].id;
    const sel = h('select', null, recent.map(x => h('option', { value: x.id, selected: x.id === target }, `${x.code}${x.title ? ' · ' + x.title : ''}`)));
    const nameIn = h('input', { value: name || '', placeholder: tr('Nombre de la roca') });
    const unitChk = h('input', { type: 'checkbox' });
    const unitInfo = h('small', { class: 'hint' });
    const lineIn = h('textarea', { rows: 3 });
    const refresh = () => {
      const st = stops.find(x => x.id === sel.value);
      unitChk.checked = !st?.unit && !!nameIn.value.trim();
      unitInfo.textContent = st?.unit ? tr('Ahora dice «{0}». Se reemplaza solo si marcas la casilla.', st.unit) : tr('La unidad de esta parada está vacía.');
    };
    const compose = () => { const n = nameIn.value.trim(); lineIn.value = detail + (n ? ` → ${n}.` : '.'); };
    sel.addEventListener('change', refresh);
    nameIn.addEventListener('input', () => { compose(); refresh(); });
    compose(); refresh();
    sheet(tr('Guardar en la parada'), api => h('div', { class: 'stack' },
      field(tr('Parada'), sel),
      field(tr('Nombre de la roca'), nameIn),
      h('label', { class: 'check' }, unitChk, tr('Poner este nombre en "Unidad / litología"')), unitInfo,
      field(tr('Se agrega a la descripción'), lineIn),
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn', onclick: () => api.close() }, tr('Cancelar')),
        h('button', { class: 'btn primary', onclick: async () => {
          const st = await db.get('stops', sel.value);
          if (!st) { toast(tr('No se encontró la parada')); return; }
          if (unitChk.checked && nameIn.value.trim()) st.unit = nameIn.value.trim();
          const line = lineIn.value.trim();
          if (line) st.description = (st.description ? st.description.trimEnd() + '\n' : '') + line;
          await db.put('stops', st);
          const i = stops.findIndex(x => x.id === st.id); if (i >= 0) stops[i] = st;
          if (S.activeStop?.id === st.id) await setActiveStop(st);
          target = st.id;
          api.close();
          toast(tr('Guardado en {0}', st.code), { action: tr('Ver parada'), onAction: () => go('#/stop/' + st.id) });
        } }, icon('check', 18), tr('Guardar')))));
  }

  drawChips(); drawBody();
  return h('div', { class: 'rocks stack' },
    h('div', { class: 'card pad stack-s' },
      segmented(GROUPS.map(g => ({ value: g.id, label: g.label })), memo.group, v => { memo.group = v; drawChips(); drawBody(); }),
      chipsBox),
    body);
}

// ---------- piezas comunes ----------
function plotCard(title, svg, fileName, legend, ...extra) {
  const exportSvg = () => { const items = legend && legend(); return items?.length ? withLegend(svg, items) : svg; };
  return h('div', { class: 'card pad plot-card' },
    h('div', { class: 'sec-head' }, h('h3', null, title),
      h('div', { class: 'sec-actions' },
        h('button', { class: 'btn sm', onclick: () => download(new Blob([svgToString(exportSvg())], { type: 'image/svg+xml' }), fileName + '.svg') }, 'SVG'),
        h('button', { class: 'btn sm', onclick: async () => download(await svgToPng(exportSvg()), fileName + '.png') }, 'PNG'))),
    h('div', { class: 'plot-box' }, svg), ...extra);
}

// Copia del diagrama con la lista de campos abajo (para exportar)
function withLegend(svg, items) {
  const c = svg.cloneNode(true);
  const vb = svg.viewBox.baseVal, cols = 2, rowH = 8, rows = Math.ceil(items.length / cols);
  const g = s('g', { 'font-size': 5.6, fill: '#111827' });
  items.forEach((it, i) => {
    const x = vb.x + 6 + (i % cols) * (vb.width - 12) / cols, y = vb.y + vb.height + 4 + Math.floor(i / cols) * rowH;
    g.append(s('text', { x, y }, s('tspan', { 'font-weight': 700 }, it.code + ' '), it.name));
  });
  c.append(g);
  const nh = vb.height + rows * rowH + 6;
  c.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.width} ${nh}`);
  c.setAttribute('height', Math.round(c.getAttribute('width') * nh / vb.width));
  return c;
}

const fileBase = t => (S.project?.name || tr('proyecto')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '_').slice(0, 24) + '_' + t;
const saveBtn = (onclick, disabled) => h('button', { class: 'btn primary', disabled, onclick }, icon('pin', 18), tr('Guardar en la parada'));
const notesList = notes => notes.filter(Boolean).map(n => h('p', { class: 'small rk-note' }, n));

function numInput(value, oninput, attrs = {}) {
  return h('input', { type: 'number', inputmode: 'decimal', min: 0, step: 'any', placeholder: '0', value: value ?? '', oninput, ...attrs });
}
function extraControl(e, ex, onChange) {
  if (e.type === 'num') return field(e.label, numInput(ex[e.key], ev => { ex[e.key] = ev.target.value; onChange(); }, { max: 100 }), e.hint);
  return field(e.label, segmented(e.options.map(([value, label]) => ({ value, label })), ex[e.key], v => { ex[e.key] = v; onChange(); }), e.hint);
}

// ---------- diagramas ternarios ----------
function ternaryPanel(def, save) {
  const vals = memo.values[def.id] ||= {};
  const ex = memo.extras[def.id] ||= Object.fromEntries((def.extras || []).map(e => [e.key, e.type === 'seg' ? e.options[0][0] : '']));
  const ctx = () => ({ ...ex, M: num(ex.M), mx: num(ex.mx) });
  const inputs = {};
  const inRow = h('div', { class: 'rk-inputs' }, def.inputs.map(i => {
    const el = numInput(vals[i.key], () => { vals[i.key] = el.value; update(); }, { 'aria-label': i.title });
    inputs[i.key] = el;
    return h('label', { class: 'rk-in', title: i.title }, h('span', null, i.label), el);
  }));
  const sumTxt = h('small', { class: 'muted' });
  const result = h('div', { class: 'card pad rk-result' });
  const legend = h('div', { class: 'rk-legend' });
  const plotSlot = h('div');
  let fields = [], plot = null, plotKey = '', last = null;

  function buildPlot(c) {
    const title = def.titleFor ? def.titleFor(c) : def.title;
    plot = ternaryPlot({ ...def, fields }, { title, size: 440 });
    enablePick(plot, ({ b, lower }) => {
      const r = round100(b);
      if (def.fromPick) Object.assign(vals, def.fromPick({ b: r, lower }, vals));
      else def.inputs.forEach((i, k) => { vals[i.key] = r[k]; });
      for (const i of def.inputs) inputs[i.key].value = vals[i.key] ?? '';
      update();
    });
    plotSlot.replaceChildren(plotCard(tr('Diagrama'), plot.svg, fileBase(def.id),
      () => fields.filter(f => f.code).map(f => ({ code: f.code, name: resolve(f.name, ctx(), vals) })),
      h('details', { class: 'more' }, h('summary', null, tr('Nombres de los campos')), legend),
      h('p', { class: 'muted small' }, tr('Toca el diagrama para poner el punto, o arrástralo. '), def.source)));
  }

  function update() {
    const c = ctx();
    fields = def.fields(c);
    const key = fields.map(f => f.code).join('|');
    if (key !== plotKey) { plotKey = key; buildPlot(c); }
    const raw = def.inputs.map(i => num(vals[i.key]) || 0);
    const total = raw.reduce((a, b) => a + b, 0);
    sumTxt.textContent = total ? tr('Suma {0} %{1}', fmt(total), Math.abs(total - 100) > 0.5 ? tr(' → se normaliza a 100') : '') : tr('Escribe los porcentajes o toca el diagrama.');
    const p = def.point ? def.point(vals) : defaultPoint(def, vals);
    const idx = p ? findField(fields, p.b, p.lower) : -1;
    plot.update(p ? { b: p.b, lower: p.lower, field: idx } : null);
    legend.replaceChildren(...fields.filter(f => f.code).map((f, i) => h('div', { class: fields.indexOf(f) === idx ? 'on' : '' }, h('b', null, f.code), ' ', resolve(f.name, c, vals))));
    if (!p) { last = null; result.replaceChildren(h('p', { class: 'muted' }, tr('Sin datos todavía.'))); return; }
    const f = fields[idx];
    const pre = def.pre && def.pre(vals, c);
    const name = pre?.name || (f ? resolve(f.name, c, vals) : tr('Fuera de los campos'));
    const labels = p.lower ? ['F', def.inputs[1].label, def.inputs[2].label] : def.inputs.map(i => i.label).slice(0, 3);
    const valsTxt = labels.map((l, i) => `${l} ${fmt(p.b[i])}`).join(' · ');
    const extrasTxt = (def.extras || []).filter(e => e.type === 'num' && num(ex[e.key]) != null).map(e => `${e.label.replace(' (%)', '')} ${fmt(num(ex[e.key]))} %`);
    const fieldTxt = f?.code ? tr('campo {0}', f.code) : null;
    last = { name, detail: `${def.title}: ${valsTxt}${extrasTxt.length ? ' (' + extrasTxt.join(', ') + ')' : ''}${fieldTxt ? ', ' + fieldTxt : ''}` };
    result.replaceChildren(
      h('div', { class: 'rk-name' }, name),
      h('div', { class: 'muted small mono' }, [fieldTxt && cap1(fieldTxt), valsTxt].filter(Boolean).join(' · ')),
      ...notesList([pre?.note, f?.note, p.warn]),
      saveBtn(() => save(last)));
  }

  const exBox = (def.extras || []).map(e => extraControl(e, ex, update));
  update();
  // En el teléfono: números → nombre → diagrama → opciones. En pantalla ancha, el diagrama va a la derecha.
  return h('div', { class: 'rk-layout rk-3' },
    h('div', { class: 'stack' }, h('div', { class: 'card pad stack-s' }, h('h3', null, def.title), inRow, sumTxt), result),
    plotSlot,
    h('div', { class: 'card pad stack-s' }, ...exBox, h('p', { class: 'muted small' }, def.help)));
}
const cap1 = t => t.charAt(0).toUpperCase() + t.slice(1);

// ---------- Dunham ----------
function dunhamPanel(save) {
  const c = memo.dun;
  const ctrlBox = h('div', { class: 'stack-s' });
  const result = h('div', { class: 'card pad rk-result' });
  const table = h('div', { class: 'dun-grid' });
  const yn = [{ value: 'si', label: tr('Sí') }, { value: 'no', label: tr('No') }];
  function draw() {
    const rows = [field(tr('Componentes ligados durante el depósito (arrecife, estromatolito)'), segmented(yn, c.bound, v => { c.bound = v; draw(); }))];
    if (c.bound === 'no') {
      rows.push(field(tr('Textura depositacional reconocible'), segmented(yn, c.texture, v => { c.texture = v; draw(); })));
      if (c.texture === 'si') {
        rows.push(field(tr('Más de 10 % de granos mayores de 2 mm'), segmented(yn, c.coarse, v => { c.coarse = v; draw(); })));
        if (c.coarse === 'si') rows.push(field(tr('Soportada por'), segmented([{ value: 'barro', label: tr('Matriz') }, { value: 'granos', label: tr('Granos') }], c.support, v => { c.support = v; draw(); })));
        else {
          rows.push(field(tr('Contiene barro (micrita)'), segmented(yn, c.mud, v => { c.mud = v; draw(); })));
          if (c.mud === 'si') {
            rows.push(field(tr('Soportada por'), segmented([{ value: 'barro', label: tr('Barro') }, { value: 'granos', label: tr('Granos') }], c.support, v => { c.support = v; draw(); })));
            if (c.support === 'barro') rows.push(field(tr('Granos (%)'), numInput(c.grains, e => { c.grains = e.target.value; drawResult(); }, { max: 100 }), tr('Mudstone < 10 % · wackestone ≥ 10 %')));
          }
        }
      }
    }
    ctrlBox.replaceChildren(...rows);
    drawResult();
  }
  function drawResult() {
    const r = dunham(c);
    table.replaceChildren(...DUNHAM.map(d => h('div', { class: 'dun-cell' + (d.id === r.id ? ' on' : '') }, h('b', null, d.name), h('small', null, d.desc))));
    const desc = [c.bound === 'si' ? tr('componentes ligados') : null,
      c.bound === 'no' && c.texture === 'no' ? tr('sin textura depositacional') : null,
      c.bound === 'no' && c.texture === 'si' && c.coarse === 'si' ? tr('> 10 % de granos > 2 mm, soportada por {0}', tr(c.support === 'granos' ? 'granos' : 'matriz')) : null,
      c.bound === 'no' && c.texture === 'si' && c.coarse === 'no' ? (c.mud === 'si' ? tr('con barro, soportada por {0}{1}', tr(c.support), c.support === 'barro' && num(c.grains) != null ? tr(', {0} % de granos', fmt(num(c.grains))) : '') : tr('sin barro, soportada por granos')) : null,
    ].filter(Boolean).join('; ');
    const last = { name: r.name, detail: tr('Carbonato (Dunham 1962): {0}', desc) };
    result.replaceChildren(h('div', { class: 'rk-name' }, r.name), ...notesList([r.note]), saveBtn(() => save(last)));
  }
  draw();
  return h('div', { class: 'rk-layout' },
    h('div', { class: 'stack' }, h('div', { class: 'card pad stack-s' }, h('h3', null, tr('Carbonatos — Dunham (1962)')), ctrlBox), result),
    h('div', { class: 'card pad' }, h('h3', null, tr('Clases')), table,
      h('p', { class: 'muted small' }, tr('Dunham (1962), con floatstone y rudstone de Embry y Klovan (1971). Barro = micrita (< 20 µm).'))));
}

// ---------- metamórficas: nombre y facies ----------
function metaPanel(save) {
  const m = memo.meta;
  const result = h('div', { class: 'card pad rk-result' });
  const facBox = h('div');
  const fabDesc = h('small', { class: 'hint' });
  const fabChips = chipGroup(FABRICS.map(f => ({ value: f.id, label: f.name, title: f.desc })), m.fabric, v => { m.fabric = m.fabric === v ? null : v; fabChips.set(m.fabric); update(); });
  const minIn = mi => h('label', { class: 'min-in', title: mi.ab }, h('span', null, mi.label || mi.name), numInput(m.v[mi.key], e => { m.v[mi.key] = e.target.value; update(); }, { 'aria-label': mi.name + ' %' }));
  const others = MINERALS.filter(x => !x.common);
  const otherOpen = others.some(x => num(m.v[x.key]));
  const minBox = h('div', { class: 'stack-s' },
    h('div', { class: 'min-grid' }, MINERALS.filter(x => x.common).map(minIn)),
    h('details', { class: 'more', open: otherOpen }, h('summary', null, tr('Más minerales')), h('div', { class: 'min-grid' }, others.map(minIn))));

  function update() {
    fabDesc.textContent = FABRICS.find(f => f.id === m.fabric)?.desc || tr('Elige la fábrica que ves en la roca.');
    const nm = metaName(m.fabric, m.v);
    const fc = metaFacies(m.v, m.fabric);
    const present = MINERALS.filter(x => (num(m.v[x.key]) || 0) > 0).sort((a, b) => num(m.v[b.key]) - num(m.v[a.key]));
    const minTxt = present.map(x => `${x.ab} ${fmt(num(m.v[x.key]))}`).join(' · ');
    const facNames = fc ? fc.ids.map(id => FACIES.find(f => f.id === id).name.toLowerCase()) : [];
    const facTxt = fc ? (fc.all ? tr('Facies: ') : tr('Facies más probable: ')) + facNames.join(', ') : null;
    const fab = FABRICS.find(f => f.id === m.fabric);
    const detail = tr('Metamórfica (IUGS-SCMR): {0}', [fab ? tr('fábrica ') + fab.name.toLowerCase() : null, minTxt].filter(Boolean).join('; '));
    const suffix = [facTxt && facTxt.toLowerCase(), fc?.zone && fc.zone.toLowerCase()].filter(Boolean).join('; ');
    result.replaceChildren(...[
      h('div', { class: 'rk-name' }, nm.name || '—'),
      nm.structural && h('div', { class: 'muted small' }, tr('Nombre estructural: '), nm.structural),
      ...notesList(nm.notes),
      fc && h('div', { class: 'rk-facies' },
        h('div', null, h('b', null, facTxt)),
        fc.zone && h('div', { class: 'small' }, fc.zone),
        fc.series && h('div', { class: 'small' }, fc.series),
        fc.misfit.length ? h('p', { class: 'small rk-note' }, tr('No calzan en la misma facies: {0}. Puede haber minerales retrógrados o de otro evento.', fc.misfit.join(', '))) : null),
      saveBtn(() => save({ name: nm.name, detail: detail + (suffix ? ` (${suffix})` : '') }), !nm.name && !fc)].filter(Boolean));
    facBox.replaceChildren(plotCard(tr('Facies metamórficas'), faciesPlot(fc ? fc.ids : []), fileBase('facies'), null,
      h('p', { class: 'muted small' }, tr('Esquema aproximado: los límites entre facies son graduales. Se marcan las facies donde aparecen todos los minerales indicados (los de cuarzo, feldespatos, carbonatos y grafito no cuentan). Líneas punteadas: Al₂SiO₅ según Holdaway (1971). 1 kbar ≈ 3,5 km de profundidad.'))));
  }
  update();
  return h('div', { class: 'rk-layout' },
    h('div', { class: 'stack' },
      h('div', { class: 'card pad stack-s' }, h('h3', null, tr('Fábrica')), fabChips, fabDesc),
      h('div', { class: 'card pad stack-s' }, h('h3', null, tr('Minerales (%)')), minBox,
        h('p', { class: 'muted small' }, tr('Basta un número mayor que 0 para marcar un mineral presente. El nombre usa los minerales con 5 % o más, de más a menos abundante.'))),
      result),
    facBox);
}

// Diagrama P–T con las facies
function faciesPlot(on) {
  const W = 300, Hh = 200, ml = 30, mt = 14, mr = 10, mb = 26;
  const x = T => ml + T / 1000 * W, y = P => mt + Hh - P / 18 * Hh;
  const svg = s('svg', { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 0 ${ml + W + mr} ${mt + Hh + mb}`, width: 440, height: Math.round(440 * (mt + Hh + mb) / (ml + W + mr)), class: 'ptdiag', 'font-family': 'system-ui, sans-serif' });
  svg.append(s('rect', { x: ml, y: mt, width: W, height: Hh, fill: '#fff' }));
  const sel = new Set(on);
  for (const f of FACIES) {
    const d = 'M' + f.poly.map(([T, P]) => `${x(T).toFixed(1)},${y(P).toFixed(1)}`).join('L') + 'Z';
    svg.append(s('path', { d, fill: sel.has(f.id) ? '#fbbf24' : f.color, 'fill-opacity': sel.has(f.id) ? 0.75 : 1, stroke: '#6b7280', 'stroke-width': 0.6 }));
  }
  // Al2SiO5 (Holdaway 1971): punto triple ≈ 500 °C, 3,8 kbar
  const al = s('g', { stroke: '#111827', 'stroke-width': 0.7, 'stroke-dasharray': '3 2', fill: 'none' });
  al.append(s('path', { d: `M${x(500)},${y(3.8)}L${x(200)},${y(0.65)}M${x(500)},${y(3.8)}L${x(900)},${y(11.8)}M${x(500)},${y(3.8)}L${x(760)},${y(0)}` }));
  svg.append(al);
  const t = (X, Y, txt, o = {}) => s('text', { x: X, y: Y, 'text-anchor': 'middle', 'font-size': o.fs || 6.5, 'font-weight': o.bold ? 700 : 400, fill: o.fill || '#111827' }, txt);
  const lab = { zeo: [170, 2.6], pp: [262, 4.2], gs: [405, 4.1], bs: [300, 13], am: [620, 7.5], gr: [870, 9], ecl: [780, 16.6], aeh: [365, 0.9], hh: [565, 0.9], ph: [750, 0.9], san: [925, 0.9] };
  for (const f of FACIES) {
    const [T, P] = lab[f.id];
    const thin = ['aeh', 'hh', 'ph', 'san', 'pp'].includes(f.id);
    svg.append(t(x(T), y(P) + 2, thin ? f.short : f.name, { fs: thin ? 5 : 7.6, bold: sel.has(f.id) }));
  }
  svg.append(t(x(470), y(7.2), 'Ky', { fs: 6, fill: '#374151' }), t(x(425), y(2.5), 'And', { fs: 6, fill: '#374151' }), t(x(630), y(3.4), 'Sil', { fs: 6, fill: '#374151' }));
  // ejes
  const ax = s('g', { stroke: '#111827', 'stroke-width': 0.8, fill: 'none' });
  ax.append(s('rect', { x: ml, y: mt, width: W, height: Hh }));
  svg.append(ax);
  for (let T = 0; T <= 1000; T += 200) svg.append(s('path', { d: `M${x(T)},${mt + Hh}v3`, stroke: '#111827', 'stroke-width': 0.8 }), t(x(T), mt + Hh + 10, String(T), { fs: 6 }));
  for (let P = 0; P <= 18; P += 3) svg.append(s('path', { d: `M${ml},${y(P)}h-3`, stroke: '#111827', 'stroke-width': 0.8 }), s('text', { x: ml - 5, y: y(P) + 2, 'text-anchor': 'end', 'font-size': 6, fill: '#111827' }, String(P)));
  svg.append(t(ml + W / 2, mt + Hh + 21, tr('Temperatura (°C)'), { fs: 6.5 }));
  svg.append(s('text', { x: 9, y: mt + Hh / 2, 'text-anchor': 'middle', 'font-size': 6.5, fill: '#111827', transform: `rotate(-90 9 ${mt + Hh / 2})` }, tr('Presión (kbar)')));
  return svg;
}

// ---------- química: ACF · AKF · AFM ----------
function chemPanel(save) {
  const c = memo.chem;
  const plots = h('div', { class: 'grid-plots' });
  const result = h('div', { class: 'card pad rk-result' });
  const feChk = h('input', { type: 'checkbox', checked: c.feT, onchange: e => { c.feT = e.target.checked; update(); } });
  const grid = h('div', { class: 'min-grid' }, OXIDES.map(o => h('label', { class: 'min-in' }, h('span', null, o.label), numInput(c.v[o.key], e => { c.v[o.key] = e.target.value; update(); }, { 'aria-label': o.label + tr(' % en peso') }))));
  const P = {};
  for (const k of ['acf', 'akf', 'afm']) P[k] = ternaryPlot({ ...CHEM_DEFS[k], fields: [] }, { title: CHEM_DEFS[k].title, size: 360 });
  plots.replaceChildren(...['acf', 'akf', 'afm'].map(k => plotCard(CHEM_DEFS[k].title, P[k].svg, fileBase(k), null, h('p', { class: 'muted small' }, CHEM_DEFS[k].note))));

  function update() {
    const has = OXIDES.some(o => num(c.v[o.key]));
    if (!has) {
      for (const k in P) P[k].update(null);
      result.replaceChildren(h('p', { class: 'muted' }, tr('Escribe el análisis químico (% en peso de óxidos).')));
      return;
    }
    const r = chemCalc(c.v, c.feT);
    for (const k of ['acf', 'akf', 'afm']) P[k].update(r[k] ? { b: r[k], lower: false, field: -1 } : null);
    const tx = (k, l) => r[k] ? `${CHEM_DEFS[k].title.split(' ')[0]}: ${l.map((x, i) => `${x} ${fmt(r[k][i])}`).join(' · ')}` : null;
    const lines = [tx('acf', ['A', 'C', 'F']), tx('akf', ['A', 'K', 'F']), r.afm ? tr('AFM: A {0} · M/(F+M) {1}', fmt(r.afmA * 100), fmt(r.afmM * 100)) : null].filter(Boolean);
    result.replaceChildren(
      h('h3', null, tr('Proporciones (moles, %)')),
      ...lines.map(l => h('div', { class: 'mono small' }, l)),
      ...notesList(r.warn),
      saveBtn(() => save({ name: '', detail: tr('Química (ACF, AKF, AFM en moles): ') + lines.join('; ') })));
  }
  update();
  return h('div', { class: 'stack' },
    h('div', { class: 'rk-layout' },
      h('div', { class: 'card pad stack-s' }, h('h3', null, tr('Análisis químico (% en peso)')), grid,
        h('label', { class: 'check' }, feChk, tr('El hierro está como Fe₂O₃ total (Fe₂O₃T)')),
        h('p', { class: 'muted small' }, tr('Diagramas composicionales de metamorfismo: se calculan en proporciones moleculares. Los cuadrados azules son minerales de referencia.'))),
      result),
    plots);
}
