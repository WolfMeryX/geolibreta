import * as db from '../db.js';
import { TRASH_DAYS } from '../db.js';
import { S, saveSettings, saveProject, setProject, createProject, projectData, deleteStop, DEFAULT_TYPES, DEFAULT_SETTINGS, MODES, setMode, typeAbbr } from '../state.js';
import { h, icon, field, segmented, sheet, toast, go, debounce, sectionHead } from '../ui.js';
import { PLANE_FORMATS } from '../fmt.js';
import { APP_VERSION } from '../version.js';
import { isNative } from '../native.js';
import { tr, trv, APP_NAME, LANGS, LANG, setLang } from '../i18n.js';

export async function viewSettings() {
  const st = S.settings;
  const saveS = debounce(saveSettings, 300);
  const p = S.project;
  const saveP = debounce(saveProject, 400);
  const bindP = (key, el, parse = v => v) => { el.value = p[key] ?? ''; el.addEventListener('input', () => { p[key] = parse(el.value); saveP(); }); return el; };

  const zoneSel = h('select', null, h('option', { value: 'auto' }, tr('Automático según longitud')), Array.from({ length: 60 }, (_, i) => h('option', { value: String(i + 1) }, tr('Huso {0}', i + 1))));
  const projectBox = p && h('div', { class: 'card pad stack' },
    sectionHead(tr('Proyecto actual')),
    field(tr('Nombre'), bindP('name', h('input'))),
    field(tr('Descripción'), bindP('description', h('textarea', { rows: 2 }))),
    h('div', { class: 'grid2' }, field(tr('Prefijo de paradas'), bindP('stopPrefix', h('input'))), field(tr('Próximo n° de parada'), bindP('nextStop', h('input', { type: 'number', min: 1 }), v => parseInt(v, 10) || 1))),
    h('div', { class: 'grid2' }, field(tr('Prefijo de muestras'), bindP('samplePrefix', h('input'))), field(tr('Próximo n° de muestra'), bindP('nextSample', h('input', { type: 'number', min: 1 }), v => parseInt(v, 10) || 1))),
    field(tr('Declinación magnética (°, positiva al Este)'), bindP('declination', h('input', { type: 'number', step: '0.1', inputmode: 'decimal' }), v => parseFloat(v) || 0),
      tr('Se suma a cada azimut medido con el sensor. Las mediciones ya guardadas no cambian.')),
    field(tr('Huso UTM para mostrar y exportar'), bindP('utmZone', zoneSel), tr('Fíjalo si el área cruza dos husos y quieres todo en el mismo.')));

  const projList = h('div', { class: 'list' }, S.projects.map(pr => h('button', { class: 'row' + (pr.id === p?.id ? ' on' : ''), onclick: async () => { await setProject(pr); toast(tr('Proyecto: ') + pr.name); go('#/'); } },
    h('span', { class: 'row-main' }, h('b', null, pr.name), pr.description && h('small', { class: 'muted' }, pr.description)), pr.id === p?.id && h('span', { class: 'badge accent' }, 'actual'))));

  const newProject = () => sheet(tr('Nuevo proyecto'), api => {
    const name = h('input', { placeholder: tr('Nombre del proyecto') });
    const decl = h('input', { type: 'number', step: '0.1', value: p?.declination ?? 0 });
    return h('div', { class: 'stack' }, field(tr('Nombre'), name), field(tr('Declinación magnética'), decl),
      h('button', { class: 'btn primary', onclick: async () => { await createProject({ name: name.value.trim() || tr('Proyecto'), declination: parseFloat(decl.value) || 0 }); api.close(); toast(tr('Proyecto creado')); go('#/'); } }, tr('Crear')));
  });

  const deleteProject = async () => {
    const d = await projectData();
    if (!confirm(tr('¿Eliminar el proyecto "{0}" con {1} paradas, {2} estructuras, {3} muestras y {4} fotos? Quedará {5} días en la papelera (Más › Respaldos) por si necesitas recuperarlo.', p.name, d.stops.length, d.structures.length, d.samples.length, d.photos.length, TRASH_DAYS))) return;
    if (prompt(tr('Escribe ELIMINAR para confirmar')) !== tr('ELIMINAR')) return;
    const batch = db.uid();
    for (const s of d.stops) await deleteStop(s.id, batch);
    for (const x of d.structures) await db.del('structures', x.id, { batch });
    for (const x of d.samples) await db.del('samples', x.id, { batch });
    for (const x of d.photos) await db.del('photos', x.id, { batch });
    await db.del('projects', p.id, { batch });
    S.projects = S.projects.filter(x => x.id !== p.id);
    if (S.projects[0]) await setProject(S.projects[0]);
    else { S.project = null; S.activeStop = null; await db.setMeta('currentProject', null); }
    toast(tr('Proyecto eliminado')); go('#/');
  };

  // Los nombres que vienen con la app se guardan en español y se muestran traducidos: lo que la usuaria
  // no cambia vuelve a su valor guardado, para que los datos no dependan del idioma.
  const keep = (typed, saved, show = trv) => (typed === show(typeof saved === 'string' ? saved : '') ? saved : typed);
  const backMap = (items, known) => {
    const m = new Map((known || []).map(v => [trv(v), v]));
    return items.map(x => x.trim()).filter(Boolean).map(x => m.get(x) ?? x);
  };
  const typesBox = h('div', { class: 'list' });
  const drawTypes = () => typesBox.replaceChildren(...st.types.map((t, i) => h('div', { class: 'type-row' + (t.hidden ? ' off' : '') },
    h('input', { type: 'color', value: t.color, title: tr('Color'), oninput: e => { t.color = e.target.value; saveS(); } }),
    h('input', { class: 'abbr', value: typeAbbr(t), title: tr('Abreviatura'), oninput: e => { t.abbr = keep(e.target.value, t.abbr, typeAbbr); saveS(); } }),
    h('input', { value: trv(t.name), title: tr('Nombre'), oninput: e => { t.name = keep(e.target.value, t.name); saveS(); } }),
    h('select', { value: t.geom, title: tr('Geometría'), onchange: e => { t.geom = e.target.value; saveS(); } },
      h('option', { value: 'plane' }, tr('Plano')), h('option', { value: 'line' }, tr('Línea')), h('option', { value: 'fault' }, tr('Falla (plano + estría)'))),
    h('input', { value: (t.fields || []).map(trv).join(', '), placeholder: tr('campos sugeridos, separados por coma'), title: tr('Campos sugeridos'), oninput: e => { t.fields = backMap(e.target.value.split(','), t.fields); saveS(); } }),
    h('label', { class: 'check', title: tr('Mostrar en la pantalla Medir') }, h('input', { type: 'checkbox', checked: !t.hidden, onchange: e => { t.hidden = !e.target.checked; saveS(); drawTypes(); } }), 'visible'),
    h('div', { class: 'type-move' },
      h('button', { class: 'icon-btn sm', title: tr('Subir'), disabled: i === 0, onclick: () => { st.types.splice(i - 1, 0, st.types.splice(i, 1)[0]); saveS(); drawTypes(); } }, '↑'),
      h('button', { class: 'icon-btn sm', title: tr('Bajar'), disabled: i === st.types.length - 1, onclick: () => { st.types.splice(i + 1, 0, st.types.splice(i, 1)[0]); saveS(); drawTypes(); } }, '↓')))));
  drawTypes();

  const listEditor = (key, label) => {
    const ta = h('textarea', { rows: 4, value: st[key].map(trv).join('\n') });
    ta.addEventListener('input', () => { st[key] = backMap(ta.value.split('\n'), [...st[key], ...DEFAULT_SETTINGS[key]]); saveS(); });
    return field(label + tr(' (uno por línea)'), ta);
  };
  const num = (key, attrs) => { const el = h('input', { type: 'number', ...attrs, value: st[key] }); el.addEventListener('input', () => { const v = parseFloat(el.value); if (!isNaN(v)) { st[key] = v; saveS(); } }); return el; };
  const chk = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st[key], onchange: e => { st[key] = e.target.checked; saveS(); } }), label);

  return h('div', { class: 'page narrow' },
    h('h1', null, tr('Ajustes')),
    h('div', { class: 'card pad stack-s' },
      sectionHead('Language · Idioma'),
      segmented(LANGS.map(l => ({ value: l.id, label: l.label })), LANG, setLang),
      h('p', { class: 'muted small' }, tr('El idioma se guarda en este dispositivo. Tus notas y los nombres que escribiste no se traducen.'))),
    projectBox,
    h('div', { class: 'card pad stack' }, sectionHead(tr('Proyectos'), h('button', { class: 'btn sm', onclick: newProject }, icon('plus', 16), tr('Nuevo'))), projList),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Mediciones')),
      field(tr('Notación de planos'), segmented(Object.entries(PLANE_FORMATS).map(([value, label]) => ({ value, label })), st.planeFormat, v => { st.planeFormat = v; saveS(); })),
      field(tr('Ventana de promedio del sensor (ms)'), num('avgMs', { min: 200, max: 5000, step: 100 }), tr('Más alto = lectura más estable pero más lenta.')),
      chk('autoCapture', tr('Captura automática cuando la lectura está estable (≈1,5 s)')),
      chk('vibrate', tr('Vibrar al capturar'))),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Tipos de estructura')),
      h('p', { class: 'muted small' }, tr('Edita nombres, colores y campos sugeridos; oculta los que no uses en terreno. Cambiar la geometría de un tipo no modifica los datos ya medidos.')),
      typesBox,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn sm', onclick: () => { const id = 'T' + Date.now().toString(36); st.types.push({ id, name: tr('Nuevo tipo'), abbr: 'N', geom: 'plane', color: '#64748b', fields: [] }); saveS(); drawTypes(); } }, icon('plus', 16), tr('Agregar tipo')),
        h('button', { class: 'btn sm', onclick: () => { const have = new Set(st.types.map(t => t.id)); const add = DEFAULT_TYPES.filter(t => !have.has(t.id)); st.types.push(...structuredClone(add)); saveS(); drawTypes(); toast(add.length ? tr('{0} tipo(s) restaurados', add.length) : tr('Todos los tipos por defecto ya están')); } }, tr('Restaurar tipos por defecto')))),
    h('div', { class: 'card pad stack' }, sectionHead(tr('Muestras')), listEditor('sampleTypes', tr('Tipos de muestra')), listEditor('analyses', tr('Análisis disponibles'))),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Fotos y coordenadas')),
      chk('stamp', tr('Agregar sello con fecha, coordenadas y parada (franja bajo la imagen)')),
      h('div', { class: 'grid2' },
        field(tr('Tamaño máximo (px, lado mayor)'), num('photoMax', { min: 800, max: 8000, step: 100 })),
        field(tr('Calidad JPEG (0,5–1)'), num('photoQuality', { min: 0.5, max: 1, step: 0.01 }))),
      field(tr('Formato lat/lon'), segmented([{ value: 'dd', label: tr('Grados decimales') }, { value: 'dms', label: tr('G° M\' S"') }], st.coordFormat, v => { st.coordFormat = v; saveS(); }))),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Apariencia')),
      segmented([{ value: 'light', label: tr('Claro (sol)') }, { value: 'dark', label: tr('Oscuro') }], st.theme, v => { st.theme = v; saveSettings(); })),
    h('div', { class: 'card pad stack' },
      sectionHead(tr('Aplicación')),
      !isNative && h('button', { class: 'btn sm', onclick: async () => { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) { await reg.update(); toast(tr('Buscando actualización… se aplicará al reabrir')); } else toast(tr('Sin service worker registrado')); } }, tr('Buscar actualización')),
      h('p', { class: 'muted small' }, tr('{0} {1}{2}. Guarda todo en este dispositivo; nada se envía a internet salvo las peticiones de mosaicos del mapa.', APP_NAME, APP_VERSION, isNative ? tr(' (app Android)') : ''))),
    p && h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: deleteProject }, icon('trash', 18), tr('Eliminar proyecto actual'))));
}

export async function viewMore() {
  const item = (href, ic, label, desc) => h('a', { class: 'row big', href }, h('span', { class: 'row-icon' }, icon(ic)), h('span', { class: 'row-main' }, h('b', null, label), h('small', { class: 'muted' }, desc)));
  return h('div', { class: 'page narrow' },
    h('h1', null, tr('Más')),
    h('div', { class: 'card pad stack-s' }, h('b', null, tr('Modo de trabajo')),
      segmented(MODES.map(m => ({ value: m.id, label: m.label })), S.mode, v => { setMode(v); toast(tr('Modo {0}', MODES.find(m => m.id === v).label)); go('#/more'); }),
      h('p', { class: 'muted small' }, MODES.find(m => m.id === S.mode).desc)),
    h('div', { class: 'card list' },
      S.mode === 'lab' && item('#/data', 'table', tr('Datos'), tr('Tablas de paradas, estructuras, muestras y fotos; selección múltiple')),
      item('#/backups', 'shield', tr('Respaldos y papelera'), tr('Respaldo automático, puntos de restauración, papelera, versiones anteriores')),
      item('#/io', 'download', tr('Exportar / importar'), tr('Respaldo .zip, paquete QGIS, KML, CSV') + (S.mode === 'lab' ? tr(', resultados de laboratorio') : '')),
      item('#/settings', 'settings', tr('Ajustes'), tr('Idioma, proyecto, declinación, formatos, tipos de estructura'))));
}
