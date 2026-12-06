import * as db from '../db.js';
import { TRASH_DAYS } from '../db.js';
import { S, saveSettings, saveProject, setProject, createProject, projectData, deleteStop, DEFAULT_TYPES, MODES, setMode } from '../state.js';
import { h, icon, field, segmented, sheet, toast, go, debounce, sectionHead } from '../ui.js';
import { PLANE_FORMATS } from '../fmt.js';
import { APP_VERSION } from '../version.js';
import { isNative } from '../native.js';

export async function viewSettings() {
  const st = S.settings;
  const saveS = debounce(saveSettings, 300);
  const p = S.project;
  const saveP = debounce(saveProject, 400);
  const bindP = (key, el, parse = v => v) => { el.value = p[key] ?? ''; el.addEventListener('input', () => { p[key] = parse(el.value); saveP(); }); return el; };

  const zoneSel = h('select', null, h('option', { value: 'auto' }, 'Automático según longitud'), Array.from({ length: 60 }, (_, i) => h('option', { value: String(i + 1) }, `Huso ${i + 1}`)));
  const projectBox = p && h('div', { class: 'card pad stack' },
    sectionHead('Proyecto actual'),
    field('Nombre', bindP('name', h('input'))),
    field('Descripción', bindP('description', h('textarea', { rows: 2 }))),
    h('div', { class: 'grid2' }, field('Prefijo de paradas', bindP('stopPrefix', h('input'))), field('Próximo n° de parada', bindP('nextStop', h('input', { type: 'number', min: 1 }), v => parseInt(v, 10) || 1))),
    h('div', { class: 'grid2' }, field('Prefijo de muestras', bindP('samplePrefix', h('input'))), field('Próximo n° de muestra', bindP('nextSample', h('input', { type: 'number', min: 1 }), v => parseInt(v, 10) || 1))),
    field('Declinación magnética (°, positiva al Este)', bindP('declination', h('input', { type: 'number', step: '0.1', inputmode: 'decimal' }), v => parseFloat(v) || 0),
      'Se suma a cada azimut medido con el sensor. Las mediciones ya guardadas no cambian.'),
    field('Huso UTM para mostrar y exportar', bindP('utmZone', zoneSel), 'Fíjalo si el área cruza dos husos y quieres todo en el mismo.'));

  const projList = h('div', { class: 'list' }, S.projects.map(pr => h('button', { class: 'row' + (pr.id === p?.id ? ' on' : ''), onclick: async () => { await setProject(pr); toast('Proyecto: ' + pr.name); go('#/'); } },
    h('span', { class: 'row-main' }, h('b', null, pr.name), pr.description && h('small', { class: 'muted' }, pr.description)), pr.id === p?.id && h('span', { class: 'badge accent' }, 'actual'))));

  const newProject = () => sheet('Nuevo proyecto', api => {
    const name = h('input', { placeholder: 'Nombre del proyecto' });
    const decl = h('input', { type: 'number', step: '0.1', value: p?.declination ?? 0 });
    return h('div', { class: 'stack' }, field('Nombre', name), field('Declinación magnética', decl),
      h('button', { class: 'btn primary', onclick: async () => { await createProject({ name: name.value.trim() || 'Proyecto', declination: parseFloat(decl.value) || 0 }); api.close(); toast('Proyecto creado'); go('#/'); } }, 'Crear'));
  });

  const deleteProject = async () => {
    const d = await projectData();
    if (!confirm(`¿Eliminar el proyecto "${p.name}" con ${d.stops.length} paradas, ${d.structures.length} estructuras, ${d.samples.length} muestras y ${d.photos.length} fotos? Quedará ${TRASH_DAYS} días en la papelera (Más › Respaldos) por si necesitas recuperarlo.`)) return;
    if (prompt('Escribe ELIMINAR para confirmar') !== 'ELIMINAR') return;
    const batch = db.uid();
    for (const s of d.stops) await deleteStop(s.id, batch);
    for (const x of d.structures) await db.del('structures', x.id, { batch });
    for (const x of d.samples) await db.del('samples', x.id, { batch });
    for (const x of d.photos) await db.del('photos', x.id, { batch });
    await db.del('projects', p.id, { batch });
    S.projects = S.projects.filter(x => x.id !== p.id);
    if (S.projects[0]) await setProject(S.projects[0]);
    else { S.project = null; S.activeStop = null; await db.setMeta('currentProject', null); }
    toast('Proyecto eliminado'); go('#/');
  };

  const typesBox = h('div', { class: 'list' });
  const drawTypes = () => typesBox.replaceChildren(...st.types.map((t, i) => h('div', { class: 'type-row' + (t.hidden ? ' off' : '') },
    h('input', { type: 'color', value: t.color, title: 'Color', oninput: e => { t.color = e.target.value; saveS(); } }),
    h('input', { class: 'abbr', value: t.abbr, title: 'Abreviatura', oninput: e => { t.abbr = e.target.value; saveS(); } }),
    h('input', { value: t.name, title: 'Nombre', oninput: e => { t.name = e.target.value; saveS(); } }),
    h('select', { value: t.geom, title: 'Geometría', onchange: e => { t.geom = e.target.value; saveS(); } },
      h('option', { value: 'plane' }, 'Plano'), h('option', { value: 'line' }, 'Línea'), h('option', { value: 'fault' }, 'Falla (plano + estría)')),
    h('input', { value: (t.fields || []).join(', '), placeholder: 'campos sugeridos, separados por coma', title: 'Campos sugeridos', oninput: e => { t.fields = e.target.value.split(',').map(x => x.trim()).filter(Boolean); saveS(); } }),
    h('label', { class: 'check', title: 'Mostrar en la pantalla Medir' }, h('input', { type: 'checkbox', checked: !t.hidden, onchange: e => { t.hidden = !e.target.checked; saveS(); drawTypes(); } }), 'visible'),
    h('div', { class: 'type-move' },
      h('button', { class: 'icon-btn sm', title: 'Subir', disabled: i === 0, onclick: () => { st.types.splice(i - 1, 0, st.types.splice(i, 1)[0]); saveS(); drawTypes(); } }, '↑'),
      h('button', { class: 'icon-btn sm', title: 'Bajar', disabled: i === st.types.length - 1, onclick: () => { st.types.splice(i + 1, 0, st.types.splice(i, 1)[0]); saveS(); drawTypes(); } }, '↓')))));
  drawTypes();

  const listEditor = (key, label) => {
    const ta = h('textarea', { rows: 4, value: st[key].join('\n') });
    ta.addEventListener('input', () => { st[key] = ta.value.split('\n').map(x => x.trim()).filter(Boolean); saveS(); });
    return field(label + ' (uno por línea)', ta);
  };
  const num = (key, attrs) => { const el = h('input', { type: 'number', ...attrs, value: st[key] }); el.addEventListener('input', () => { const v = parseFloat(el.value); if (!isNaN(v)) { st[key] = v; saveS(); } }); return el; };
  const chk = (key, label) => h('label', { class: 'check' }, h('input', { type: 'checkbox', checked: !!st[key], onchange: e => { st[key] = e.target.checked; saveS(); } }), label);

  return h('div', { class: 'page narrow' },
    h('h1', null, 'Ajustes'),
    projectBox,
    h('div', { class: 'card pad stack' }, sectionHead('Proyectos', h('button', { class: 'btn sm', onclick: newProject }, icon('plus', 16), 'Nuevo')), projList),
    h('div', { class: 'card pad stack' },
      sectionHead('Mediciones'),
      field('Notación de planos', segmented(Object.entries(PLANE_FORMATS).map(([value, label]) => ({ value, label })), st.planeFormat, v => { st.planeFormat = v; saveS(); })),
      field('Ventana de promedio del sensor (ms)', num('avgMs', { min: 200, max: 5000, step: 100 }), 'Más alto = lectura más estable pero más lenta.'),
      chk('autoCapture', 'Captura automática cuando la lectura está estable (≈1,5 s)'),
      chk('vibrate', 'Vibrar al capturar')),
    h('div', { class: 'card pad stack' },
      sectionHead('Tipos de estructura'),
      h('p', { class: 'muted small' }, 'Edita nombres, colores y campos sugeridos; oculta los que no uses en terreno. Cambiar la geometría de un tipo no modifica los datos ya medidos.'),
      typesBox,
      h('div', { class: 'btn-row' },
        h('button', { class: 'btn sm', onclick: () => { const id = 'T' + Date.now().toString(36); st.types.push({ id, name: 'Nuevo tipo', abbr: 'N', geom: 'plane', color: '#64748b', fields: [] }); saveS(); drawTypes(); } }, icon('plus', 16), 'Agregar tipo'),
        h('button', { class: 'btn sm', onclick: () => { const have = new Set(st.types.map(t => t.id)); const add = DEFAULT_TYPES.filter(t => !have.has(t.id)); st.types.push(...structuredClone(add)); saveS(); drawTypes(); toast(add.length ? `${add.length} tipo(s) restaurados` : 'Todos los tipos por defecto ya están'); } }, 'Restaurar tipos por defecto'))),
    h('div', { class: 'card pad stack' }, sectionHead('Muestras'), listEditor('sampleTypes', 'Tipos de muestra'), listEditor('analyses', 'Análisis disponibles')),
    h('div', { class: 'card pad stack' },
      sectionHead('Fotos y coordenadas'),
      chk('stamp', 'Agregar sello con fecha, coordenadas y parada (franja bajo la imagen)'),
      h('div', { class: 'grid2' },
        field('Tamaño máximo (px, lado mayor)', num('photoMax', { min: 800, max: 8000, step: 100 })),
        field('Calidad JPEG (0,5–1)', num('photoQuality', { min: 0.5, max: 1, step: 0.01 }))),
      field('Formato lat/lon', segmented([{ value: 'dd', label: 'Grados decimales' }, { value: 'dms', label: 'G° M\' S"' }], st.coordFormat, v => { st.coordFormat = v; saveS(); }))),
    h('div', { class: 'card pad stack' },
      sectionHead('Apariencia'),
      segmented([{ value: 'light', label: 'Claro (sol)' }, { value: 'dark', label: 'Oscuro' }], st.theme, v => { st.theme = v; saveSettings(); })),
    h('div', { class: 'card pad stack' },
      sectionHead('Aplicación'),
      !isNative && h('button', { class: 'btn sm', onclick: async () => { const reg = await navigator.serviceWorker?.getRegistration(); if (reg) { await reg.update(); toast('Buscando actualización… se aplicará al reabrir'); } else toast('Sin service worker registrado'); } }, 'Buscar actualización'),
      h('p', { class: 'muted small' }, `GeoLibreta ${APP_VERSION}${isNative ? ' (app Android)' : ''}. Guarda todo en este dispositivo; nada se envía a internet salvo las peticiones de mosaicos del mapa.`)),
    p && h('div', { class: 'danger-zone' }, h('button', { class: 'btn danger', onclick: deleteProject }, icon('trash', 18), 'Eliminar proyecto actual')));
}

export async function viewMore() {
  const item = (href, ic, label, desc) => h('a', { class: 'row big', href }, h('span', { class: 'row-icon' }, icon(ic)), h('span', { class: 'row-main' }, h('b', null, label), h('small', { class: 'muted' }, desc)));
  return h('div', { class: 'page narrow' },
    h('h1', null, 'Más'),
    h('div', { class: 'card pad stack-s' }, h('b', null, 'Modo de trabajo'),
      segmented(MODES.map(m => ({ value: m.id, label: m.label })), S.mode, v => { setMode(v); toast('Modo ' + MODES.find(m => m.id === v).label); go('#/more'); }),
      h('p', { class: 'muted small' }, MODES.find(m => m.id === S.mode).desc)),
    h('div', { class: 'card list' },
      S.mode === 'lab' && item('#/data', 'table', 'Datos', 'Tablas de paradas, estructuras, muestras y fotos; selección múltiple'),
      item('#/backups', 'shield', 'Respaldos y papelera', 'Respaldo automático, puntos de restauración, papelera, versiones anteriores'),
      item('#/io', 'download', 'Exportar / importar', 'Respaldo .zip, paquete QGIS, KML, CSV' + (S.mode === 'lab' ? ', resultados de laboratorio' : '')),
      item('#/settings', 'settings', 'Ajustes', 'Proyecto, declinación, formatos, tipos de estructura')));
}
