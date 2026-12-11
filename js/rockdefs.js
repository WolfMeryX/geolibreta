// Diagramas de clasificación de rocas: campos (coordenadas baricéntricas en %), nombres y reglas.
// Fuentes: Streckeisen (1976) y Le Maitre et al. (2002, IUGS) para ígneas; Folk (1954, 1974); Pettijohn et al. (1987);
// Schmid (1981) para piroclásticas; Dunham (1962) y Embry y Klovan (1971); IUGS-SCMR (Fettes y Desmons 2007) para metamórficas.
import { box } from './ternary.js';
import { tr, isEN } from './i18n.js';

const cap = t => t.charAt(0).toUpperCase() + t.slice(1);
const lc = t => t.charAt(0).toLowerCase() + t.slice(1);
// "Monzonita con feldespatoides" en español; "Foid-bearing monzonite" en inglés.
const withFoids = (name, yes = true) => !yes ? name : isEN ? 'Foid-bearing ' + lc(name) : name + ' con feldespatoides';
const num = v => (v === '' || v == null || isNaN(+v)) ? null : +v;

// ---------- QAPF ----------
function qapfFields(volc) {
  const F = [];
  const up = (code, t1, t2, r1, r2, name, fs) => F.push({ code, poly: box(t1, t2, r1, r2), name, fs });
  const lo = (code, t1, t2, r1, r2, name, fs) => F.push({ code, poly: box(t1, t2, r1, r2), lower: true, name, fs });
  // nombres que dependen de la plagioclasa (An) o del % de máficos
  const dg = (dio, gab) => c => c.an === 'lo' ? cap(tr(dio)) : c.an === 'hi' ? cap(tr(gab)) : `${cap(tr(dio))} / ${tr(gab)}`;
  const ab = foids => c => withFoids(c.M == null ? tr('Andesita / basalto') : c.M < 35 ? tr('Andesita') : tr('Basalto'), foids);
  const tb = (t, b) => c => c.ol === 'no' ? cap(t) : c.ol === 'si' ? cap(b) : `${cap(t)} / ${b}`;
  const R = [[0, .1], [.1, .35], [.35, .65], [.65, .9], [.9, 1]];
  if (!volc) {
    up('1a', 90, 100, 0, 1, tr('Cuarzolita (silexita)'), 5.5);
    up('1b', 60, 90, 0, 1, tr('Granitoide rico en cuarzo'));
    up('2', 20, 60, ...R[0], tr('Granito de feldespato alcalino'));
    up('3a', 20, 60, ...R[1], tr('Sienogranito'));
    up('3b', 20, 60, ...R[2], tr('Monzogranito'));
    up('4', 20, 60, ...R[3], tr('Granodiorita'));
    up('5', 20, 60, ...R[4], tr('Tonalita'));
    up('6*', 5, 20, ...R[0], tr('Cuarzosienita de feldespato alcalino'), 5);
    up('7*', 5, 20, ...R[1], tr('Cuarzosienita'), 5.5);
    up('8*', 5, 20, ...R[2], tr('Cuarzomonzonita'), 5.5);
    up('9*', 5, 20, ...R[3], dg('cuarzomonzodiorita', 'cuarzomonzogabro'), 5.5);
    up('10*', 5, 20, ...R[4], c => c.M != null && c.M < 10 ? tr('Cuarzoanortosita') : dg('cuarzodiorita', 'cuarzogabro')(c), 4.5);
    up('6', 0, 5, ...R[0], tr('Sienita de feldespato alcalino'), 4);
    up('7', 0, 5, ...R[1], tr('Sienita'), 4);
    up('8', 0, 5, ...R[2], tr('Monzonita'), 4);
    up('9', 0, 5, ...R[3], dg('monzodiorita', 'monzogabro'), 4);
    up('10', 0, 5, ...R[4], c => c.M != null && c.M < 10 ? tr('Anortosita') : dg('diorita', 'gabro')(c), 3.5);
    lo("6'", 0, 10, ...R[0], tr('Sienita de feldespato alcalino con feldespatoides'), 4.5);
    lo("7'", 0, 10, ...R[1], tr('Sienita con feldespatoides'), 5);
    lo("8'", 0, 10, ...R[2], tr('Monzonita con feldespatoides'), 5);
    lo("9'", 0, 10, ...R[3], c => withFoids(dg('monzodiorita', 'monzogabro')(c)), 5);
    lo("10'", 0, 10, ...R[4], c => withFoids(dg('diorita', 'gabro')(c)), 4);
    lo('11', 10, 60, 0, .1, tr('Foidsienita'), 5.5);
    lo('12', 10, 60, .1, .5, tr('Foidmonzosienita'));
    lo('13', 10, 60, .5, .9, dg('foidmonzodiorita', 'foidmonzogabro'));
    lo('14', 10, 60, .9, 1, dg('foiddiorita', 'foidgabro'), 5.5);
    lo('15', 60, 100, 0, 1, tr('Foidolita'));
  } else {
    up('', 60, 100, 0, 1, tr('Sin nombre volcánico (Q > 60 %)'));
    up('2', 20, 60, ...R[0], tr('Riolita de feldespato alcalino'));
    up('3', 20, 60, .1, .65, tr('Riolita'));
    up('4', 20, 60, ...R[3], tr('Dacita'));
    up('5', 20, 60, ...R[4], tr('Dacita'));
    up('6*', 5, 20, ...R[0], tr('Cuarzotraquita de feldespato alcalino'), 5);
    up('7*', 5, 20, ...R[1], tr('Cuarzotraquita'), 5.5);
    up('8*', 5, 20, ...R[2], tr('Cuarzolatita'), 5.5);
    up('9*', 5, 20, ...R[3], ab(false), 5.5);
    up('10*', 5, 20, ...R[4], ab(false), 4.5);
    up('6', 0, 5, ...R[0], tr('Traquita de feldespato alcalino'), 4);
    up('7', 0, 5, ...R[1], tr('Traquita'), 4);
    up('8', 0, 5, ...R[2], tr('Latita'), 4);
    up('9', 0, 5, ...R[3], ab(false), 4);
    up('10', 0, 5, ...R[4], ab(false), 3.5);
    lo("6'", 0, 10, ...R[0], tr('Traquita de feldespato alcalino con feldespatoides'), 4.5);
    lo("7'", 0, 10, ...R[1], tr('Traquita con feldespatoides'), 5);
    lo("8'", 0, 10, ...R[2], tr('Latita con feldespatoides'), 5);
    lo("9'", 0, 10, ...R[3], ab(true), 5);
    lo("10'", 0, 10, ...R[4], ab(true), 4);
    lo('11', 10, 60, 0, .1, tr('Fonolita'), 5.5);
    lo('12', 10, 60, .1, .5, tr('Fonolita tefrítica'));
    lo('13', 10, 60, .5, .9, tb(tr('tefrita fonolítica'), tr('basanita fonolítica')));
    lo('14', 10, 60, .9, 1, tb(tr('tefrita'), tr('basanita')), 5.5);
    lo('15a', 60, 90, 0, .5, tr('Foidita fonolítica'), 5);
    lo('15b', 60, 90, .5, 1, tr('Foidita tefrítica'), 5);
    lo('15c', 90, 100, 0, 1, tr('Foidita'), 4.5);
  }
  return F;
}

// QAPF: Q y F no coexisten; el punto va arriba (Q) o abajo (F) del eje A–P.
function qapfPoint(v) {
  const Q = num(v.Q) || 0, A = num(v.A) || 0, P = num(v.P) || 0, Fd = num(v.F) || 0;
  const warn = Q > 0 && Fd > 0 ? tr('El cuarzo y los feldespatoides no coexisten en equilibrio: revisa la moda. Se usa el que tiene más %.') : null;
  const lower = Fd > Q;
  const top = lower ? Fd : Q, sum = top + A + P;
  if (!sum) return null;
  return { b: [top, A, P].map(x => x / sum * 100), lower, warn };
}
const qapfFromPick = ({ b, lower }, v) => ({ ...v, Q: lower ? 0 : b[0], F: lower ? b[0] : 0, A: b[1], P: b[2] });
const QAPF_INPUTS = [
  { key: 'Q', label: 'Q', title: tr('Cuarzo') },
  { key: 'A', label: 'A', title: tr('Feldespato alcalino') },
  { key: 'P', label: 'P', title: tr('Plagioclasa') },
  { key: 'F', label: 'F', title: tr('Feldespatoides') },
];
const QAPF_HELP = tr('Q cuarzo · A feldespato alcalino (ortoclasa, microclina, pertita, sanidina, albita An0–5) · P plagioclasa (An5–100) · F feldespatoides (nefelina, leucita…). Se normalizan a 100; los máficos (M) no entran en el diagrama.');

function ultramaficPre(v, c) {
  return c.M != null && c.M >= 90 ? { name: tr('Roca ultramáfica'), note: tr('Con M ≥ 90 % no se usa el QAPF: usa el diagrama de ultramáficas.') } : null;
}

// ---------- definiciones ----------
export const DIAGRAMS = [
  {
    id: 'qapf-p', group: 'ig', label: tr('QAPF plutónico'), title: tr('Streckeisen QAPF — rocas plutónicas'),
    source: tr('Streckeisen (1976); Le Maitre et al. (2002)'),
    apices: ['Q', 'A', 'P'], lowerApex: 'F', inputs: QAPF_INPUTS, help: QAPF_HELP,
    extras: [
      { key: 'M', type: 'num', label: tr('Máficos M (%)'), hint: tr('Opcional. M < 10 en el campo 10 = anortosita; M ≥ 90 = ultramáfica.') },
      { key: 'an', type: 'seg', label: tr('Plagioclasa'), options: [['', tr('No sé')], ['lo', 'An < 50'], ['hi', 'An > 50']], hint: tr('Separa diorita (An < 50) de gabro (An > 50).') },
    ],
    fields: () => qapfFields(false), point: qapfPoint, fromPick: qapfFromPick, pre: ultramaficPre,
  },
  {
    id: 'qapf-v', group: 'ig', label: tr('QAPF volcánico'), title: tr('Streckeisen QAPF — rocas volcánicas'),
    source: tr('Streckeisen (1979); Le Maitre et al. (2002)'),
    apices: ['Q', 'A', 'P'], lowerApex: 'F', inputs: QAPF_INPUTS,
    help: QAPF_HELP + tr(' En volcánicas la moda es difícil de estimar: si hay análisis químico, el diagrama TAS es más confiable.'),
    extras: [
      { key: 'M', type: 'num', label: tr('Máficos M (%)'), hint: tr('Opcional. En los campos 9 y 10: andesita si M < 35, basalto si M ≥ 35.') },
      { key: 'ol', type: 'seg', label: tr('Olivino'), options: [['', tr('No sé')], ['no', '< 10 %'], ['si', '> 10 %']], hint: tr('Separa tefrita (< 10 %) de basanita (> 10 %).') },
    ],
    fields: () => qapfFields(true), point: qapfPoint, fromPick: qapfFromPick,
  },
  {
    id: 'ultra', group: 'ig', label: tr('Ultramáficas'), title: tr('Rocas ultramáficas (Ol–Opx–Cpx)'),
    source: tr('Streckeisen (1976); Le Maitre et al. (2002)'),
    apices: ['Ol', 'Opx', 'Cpx'],
    inputs: [{ key: 'Ol', label: 'Ol', title: tr('Olivino') }, { key: 'Opx', label: 'Opx', title: tr('Ortopiroxeno') }, { key: 'Cpx', label: 'Cpx', title: tr('Clinopiroxeno') }],
    help: tr('Para rocas con máficos ≥ 90 %. Peridotitas: olivino ≥ 40 %; piroxenitas: olivino < 40 %. Si hay más de 5 % de hornblenda se agrega "con hornblenda".'),
    fields: () => [
      { code: 'Du', poly: [[100, 0, 0], [90, 10, 0], [90, 0, 10]], name: tr('Dunita'), fs: 5 },
      { code: 'Hz', poly: [[90, 10, 0], [40, 60, 0], [40, 55, 5], [90, 5, 5]], name: tr('Harzburgita'), at: [65, 32.5, 2.5], fs: 5 },
      { code: 'Lz', poly: [[90, 5, 5], [40, 55, 5], [40, 5, 55]], name: tr('Lherzolita') },
      { code: 'We', poly: [[90, 5, 5], [40, 5, 55], [40, 0, 60], [90, 0, 10]], name: tr('Wehrlita'), at: [65, 2.5, 32.5], fs: 5 },
      { code: 'OOpx', poly: [[40, 60, 0], [10, 90, 0], [10, 85, 5], [40, 55, 5]], name: tr('Ortopiroxenita olivínica'), at: [25, 72.5, 2.5], fs: 4 },
      { code: 'OWs', poly: [[40, 55, 5], [10, 85, 5], [10, 5, 85], [40, 5, 55]], name: tr('Websterita olivínica') },
      { code: 'OCpx', poly: [[40, 5, 55], [10, 5, 85], [10, 0, 90], [40, 0, 60]], name: tr('Clinopiroxenita olivínica'), at: [25, 2.5, 72.5], fs: 4 },
      { code: 'Opx', poly: [[10, 90, 0], [0, 100, 0], [0, 90, 10]], name: tr('Ortopiroxenita'), fs: 4 },
      { code: 'Ws', poly: [[10, 90, 0], [0, 90, 10], [0, 10, 90], [10, 0, 90]], name: tr('Websterita'), fs: 5 },
      { code: 'Cpx', poly: [[10, 0, 90], [0, 10, 90], [0, 0, 100]], name: tr('Clinopiroxenita'), fs: 4 },
    ],
  },
  {
    id: 'gabbro', group: 'ig', label: tr('Gabroicas Pl–Px–Ol'), title: tr('Rocas gabroicas (Pl–Px–Ol)'),
    source: tr('Streckeisen (1976); Le Maitre et al. (2002)'),
    apices: ['Pl', 'Px', 'Ol'],
    inputs: [{ key: 'Pl', label: 'Pl', title: tr('Plagioclasa') }, { key: 'Px', label: 'Px', title: tr('Piroxeno') }, { key: 'Ol', label: 'Ol', title: tr('Olivino') }],
    help: tr('Para rocas de los campos 10 del QAPF con plagioclasa An > 50 (con An < 50 son dioritas). Si el piroxeno es sobre todo ortopiroxeno, usa el diagrama Pl–Opx–Cpx.'),
    fields: () => [
      { code: 'An', poly: [[100, 0, 0], [90, 10, 0], [90, 0, 10]], name: tr('Anortosita'), fs: 5 },
      { code: 'Gb', poly: [[90, 10, 0], [10, 90, 0], [10, 85, 5], [90, 5, 5]], name: tr('Gabro'), at: [50, 47.5, 2.5], fs: 5 },
      { code: 'OGb', poly: [[90, 5, 5], [10, 85, 5], [10, 5, 85]], name: tr('Gabro olivínico') },
      { code: 'Tr', poly: [[90, 5, 5], [10, 5, 85], [10, 0, 90], [90, 0, 10]], name: tr('Troctolita'), at: [50, 2.5, 47.5], fs: 5 },
      { code: 'UM', poly: [[10, 90, 0], [0, 100, 0], [0, 0, 100], [10, 0, 90]], name: tr('Roca ultramáfica con plagioclasa'), fs: 5, note: tr('Con menos de 10 % de plagioclasa usa el diagrama de ultramáficas y agrega "con plagioclasa".') },
    ],
  },
  {
    id: 'norite', group: 'ig', label: tr('Gabroicas Pl–Opx–Cpx'), title: tr('Rocas gabroicas (Pl–Opx–Cpx)'),
    source: tr('Streckeisen (1976); Le Maitre et al. (2002)'),
    apices: ['Pl', 'Opx', 'Cpx'],
    inputs: [{ key: 'Pl', label: 'Pl', title: tr('Plagioclasa') }, { key: 'Opx', label: 'Opx', title: tr('Ortopiroxeno') }, { key: 'Cpx', label: 'Cpx', title: tr('Clinopiroxeno') }],
    help: tr('Para gabros con poco olivino (< 5 %). Gabro: el piroxeno es clinopiroxeno; norita: ortopiroxeno; gabronorita: ambos.'),
    fields: () => [
      { code: 'An', poly: [[100, 0, 0], [90, 10, 0], [90, 0, 10]], name: tr('Anortosita'), fs: 5 },
      { code: 'No', poly: [[90, 10, 0], [10, 90, 0], [10, 85, 5], [90, 5, 5]], name: tr('Norita'), at: [50, 47.5, 2.5], fs: 5 },
      { code: 'GbNo', poly: [[90, 5, 5], [10, 85, 5], [10, 5, 85]], name: tr('Gabronorita') },
      { code: 'Gb', poly: [[90, 5, 5], [10, 5, 85], [10, 0, 90], [90, 0, 10]], name: tr('Gabro'), at: [50, 2.5, 47.5], fs: 5 },
      { code: 'UM', poly: [[10, 90, 0], [0, 100, 0], [0, 0, 100], [10, 0, 90]], name: tr('Roca ultramáfica con plagioclasa'), fs: 5, note: tr('Con menos de 10 % de plagioclasa usa el diagrama de ultramáficas y agrega "con plagioclasa".') },
    ],
  },

  // ---------- sedimentarias ----------
  {
    id: 'folk-gsm', group: 'sed', label: tr('Grava–arena–fango'), title: tr('Folk (1954) — grava, arena y fango'),
    source: tr('Folk (1954)'),
    apices: [tr('Grava'), tr('Fango'), tr('Arena')],
    inputs: [{ key: 'G', label: tr('Grava'), title: tr('Grava (> 2 mm)') }, { key: 'M', label: tr('Fango'), title: tr('Fango: limo + arcilla (< 1/16 mm)') }, { key: 'S', label: tr('Arena'), title: tr('Arena (1/16–2 mm)') }],
    help: tr('Porcentajes en peso (o volumen estimado). Sin grava, usa el diagrama arena–limo–arcilla para separar limo de arcilla.'),
    extras: [{ key: 'mode', type: 'seg', label: tr('Nombre para'), options: [['sed', tr('Sedimento')], ['roca', tr('Roca')]] }],
    fields: () => {
      const N = {
        G: [tr('Grava'), tr('Conglomerado')], mG: [tr('Grava fangosa'), tr('Conglomerado fangoso')], msG: [tr('Grava fango-arenosa'), tr('Conglomerado fango-arenoso')], sG: [tr('Grava arenosa'), tr('Conglomerado arenoso')],
        gM: [tr('Fango gravoso'), tr('Fangolita conglomerádica')], gmS: [tr('Arena fangosa gravosa'), tr('Arenisca fangosa conglomerádica')], gS: [tr('Arena gravosa'), tr('Arenisca conglomerádica')],
        '(g)M': [tr('Fango ligeramente gravoso'), tr('Fangolita ligeramente conglomerádica')], '(g)sM': [tr('Fango arenoso ligeramente gravoso'), tr('Fangolita arenosa ligeramente conglomerádica')],
        '(g)mS': [tr('Arena fangosa ligeramente gravosa'), tr('Arenisca fangosa ligeramente conglomerádica')], '(g)S': [tr('Arena ligeramente gravosa'), tr('Arenisca ligeramente conglomerádica')],
        M: [tr('Fango'), tr('Fangolita')], sM: [tr('Fango arenoso'), tr('Fangolita arenosa')], mS: [tr('Arena fangosa'), tr('Arenisca fangosa')], S: [tr('Arena'), tr('Arenisca')],
      };
      const nm = code => (c, v) => {
        let k = code;
        if (k.startsWith('(g)') && (num(v.G) || 0) < 0.01) k = k.slice(3); // sin grava ni trazas
        return N[k][c.mode === 'roca' ? 1 : 0];
      };
      const f = (code, t1, t2, r1, r2, fs) => ({ code, poly: box(t1, t2, r1, r2), name: nm(code), fs });
      return [
        f('G', 80, 100, 0, 1),
        f('mG', 30, 80, 0, .5), f('msG', 30, 80, .5, .9, 5), f('sG', 30, 80, .9, 1, 4.5),
        f('gM', 5, 30, 0, .5), f('gmS', 5, 30, .5, .9, 5), f('gS', 5, 30, .9, 1, 4),
        f('(g)M', 0, 5, 0, .1, 3), f('(g)sM', 0, 5, .1, .5, 3.5), f('(g)mS', 0, 5, .5, .9, 3.5), f('(g)S', 0, 5, .9, 1, 2.8),
      ];
    },
  },
  {
    id: 'folk-szc', group: 'sed', label: tr('Arena–limo–arcilla'), title: tr('Folk (1954) — arena, limo y arcilla'),
    source: tr('Folk (1954)'),
    apices: [tr('Arena'), tr('Arcilla'), tr('Limo')],
    inputs: [{ key: 'S', label: tr('Arena'), title: tr('Arena (1/16–2 mm)') }, { key: 'C', label: tr('Arcilla'), title: tr('Arcilla (< 1/256 mm)') }, { key: 'Z', label: tr('Limo'), title: tr('Limo (1/256–1/16 mm)') }],
    help: tr('Para sedimentos sin grava. En terreno: el limo se siente áspero entre los dientes; la arcilla, suave.'),
    extras: [{ key: 'mode', type: 'seg', label: tr('Nombre para'), options: [['sed', tr('Sedimento')], ['roca', tr('Roca')]] }],
    fields: () => {
      const N = {
        S: [tr('Arena'), tr('Arenisca')], cS: [tr('Arena arcillosa'), tr('Arenisca arcillosa')], mS: [tr('Arena fangosa'), tr('Arenisca fangosa')], zS: [tr('Arena limosa'), tr('Arenisca limosa')],
        sC: [tr('Arcilla arenosa'), tr('Arcillolita arenosa')], sM: [tr('Fango arenoso'), tr('Fangolita arenosa')], sZ: [tr('Limo arenoso'), tr('Limolita arenosa')],
        C: [tr('Arcilla'), tr('Arcillolita')], M: [tr('Fango'), tr('Fangolita')], Z: [tr('Limo'), tr('Limolita')],
      };
      const f = (code, t1, t2, r1, r2) => ({ code, poly: box(t1, t2, r1, r2), name: c => N[code][c.mode === 'roca' ? 1 : 0] });
      return [f('S', 90, 100, 0, 1), f('cS', 50, 90, 0, 1 / 3), f('mS', 50, 90, 1 / 3, 2 / 3), f('zS', 50, 90, 2 / 3, 1),
        f('sC', 10, 50, 0, 1 / 3), f('sM', 10, 50, 1 / 3, 2 / 3), f('sZ', 10, 50, 2 / 3, 1), f('C', 0, 10, 0, 1 / 3), f('M', 0, 10, 1 / 3, 2 / 3), f('Z', 0, 10, 2 / 3, 1)];
    },
  },
  {
    id: 'folk-qfr', group: 'sed', label: tr('Areniscas (Folk)'), title: tr('Folk (1974) — areniscas Q–F–R'),
    source: tr('Folk (1974)'),
    apices: ['Q', 'F', 'R'],
    inputs: [{ key: 'Q', label: 'Q', title: tr('Cuarzo (mono y policristalino, incluye cuarcita)') }, { key: 'F', label: 'F', title: tr('Feldespatos (y fragmentos de granito o gneis)') }, { key: 'R', label: 'R', title: tr('Fragmentos de roca (incluye chert)') }],
    help: tr('Solo la fracción de clastos tamaño arena; la matriz y el cemento no se cuentan.'),
    fields: () => {
      const f = (code, t1, t2, r1, r2, name, fs) => ({ code, poly: box(t1, t2, r1, r2), name, fs });
      return [f('Qa', 95, 100, 0, 1, tr('Cuarzoarenita'), 4), f('Sa', 75, 95, 0, .5, tr('Subarcosa'), 5), f('Sl', 75, 95, .5, 1, tr('Sublitarenita'), 5),
        f('A', 0, 75, 0, .25, tr('Arcosa')), f('La', 0, 75, .25, .5, tr('Arcosa lítica')), f('Fl', 0, 75, .5, .75, tr('Litarenita feldespática')), f('L', 0, 75, .75, 1, tr('Litarenita'))];
    },
  },
  {
    id: 'pettijohn', group: 'sed', label: tr('Areniscas (Pettijohn)'), title: tr('Pettijohn — arenitas y wackas Q–F–L'),
    source: tr('Pettijohn, Potter y Siever (1987)'),
    apices: ['Q', 'F', 'L'],
    inputs: [{ key: 'Q', label: 'Q', title: tr('Cuarzo') }, { key: 'F', label: 'F', title: tr('Feldespatos') }, { key: 'L', label: 'L', title: tr('Fragmentos líticos') }],
    help: tr('Q, F y L de los clastos; la matriz (< 30 µm) se indica aparte y define arenita (< 15 %), wacka (15–75 %) o fangolita (> 75 %).'),
    extras: [{ key: 'mx', type: 'num', label: tr('Matriz (%)'), hint: tr('Arenita < 15 % · wacka 15–75 % · fangolita > 75 %') }],
    fields: c => {
      const f = (code, t1, t2, r1, r2, name, fs) => ({ code, poly: box(t1, t2, r1, r2), name, fs });
      if (c.mx != null && c.mx >= 15) return [f('Qw', 95, 100, 0, 1, tr('Cuarzovaca'), 4), f('Fw', 0, 95, 0, .5, tr('Grauvaca feldespática')), f('Lw', 0, 95, .5, 1, tr('Grauvaca lítica'))];
      return [f('Qa', 95, 100, 0, 1, tr('Cuarzoarenita'), 4), f('Sa', 75, 95, 0, .5, tr('Subarcosa'), 5), f('Sl', 75, 95, .5, 1, tr('Sublitarenita'), 5),
        f('Aa', 0, 75, 0, .5, tr('Arenita arcósica')), f('La', 0, 75, .5, 1, tr('Arenita lítica'))];
    },
    pre: (v, c) => c.mx != null && c.mx > 75 ? { name: tr('Fangolita'), note: tr('Con más de 75 % de matriz la roca es una fangolita (lutita): usa el diagrama arena–limo–arcilla.') } : null,
    titleFor: c => c.mx != null && c.mx >= 15 ? tr('Pettijohn — wackas (matriz 15–75 %)') : tr('Pettijohn — arenitas (matriz < 15 %)'),
  },
  {
    id: 'pyro', group: 'sed', label: tr('Piroclásticas'), title: tr('Rocas piroclásticas (Schmid 1981)'),
    source: tr('Schmid (1981); Le Maitre et al. (2002)'),
    apices: [tr('Bloques y bombas'), tr('Lapilli'), tr('Ceniza')],
    inputs: [{ key: 'B', label: tr('Bloq.'), title: tr('Bloques y bombas (> 64 mm)') }, { key: 'L', label: tr('Lapilli'), title: tr('Lapilli (2–64 mm)') }, { key: 'A', label: tr('Ceniza'), title: tr('Ceniza (< 2 mm)') }],
    help: tr('Fragmentos piroclásticos por tamaño. Aglomerado si predominan bombas (fragmentos fluidales); brecha piroclástica si predominan bloques (angulosos).'),
    fields: () => [
      { code: 'Bx', poly: box(75, 100, 0, 1), name: tr('Brecha piroclástica / aglomerado'), fs: 5.5 },
      { code: 'BT', poly: box(25, 75, 0, 1), name: tr('Brecha tobácea') },
      { code: 'Lp', poly: [[0, 100, 0], [0, 75, 25], [25, 75, 0]], name: tr('Lapillita'), fs: 5.5 },
      { code: 'TL', poly: [[0, 75, 25], [0, 25, 75], [25, 0, 75], [25, 75, 0]], name: tr('Toba de lapilli') },
      { code: 'T', poly: [[0, 25, 75], [0, 0, 100], [25, 0, 75]], name: tr('Toba (de ceniza)'), fs: 5.5 },
    ],
  },
];

export const GROUPS = [
  { id: 'ig', label: tr('Ígneas') },
  { id: 'sed', label: tr('Sedimentarias') },
  { id: 'met', label: tr('Metamórficas') },
];
// Diagramas que no son ternarios simples (se dibujan aparte en views/rocks.js)
export const SPECIAL = [
  { id: 'dunham', group: 'sed', label: tr('Carbonatos (Dunham)') },
  { id: 'meta', group: 'met', label: tr('Nombre y facies') },
  { id: 'chem', group: 'met', label: tr('ACF · AKF · AFM') },
];

export function defaultPoint(def, v) {
  const [a, b, c] = def.inputs.map(i => num(v[i.key]) || 0);
  const sum = a + b + c;
  return sum ? { b: [a, b, c].map(x => x / sum * 100), lower: false } : null;
}
export { num, cap };

// ---------- Dunham (1962) + Embry y Klovan (1971) ----------
export const DUNHAM = [
  { id: 'mud', name: tr('Mudstone'), desc: tr('Con barro, soportada por barro, < 10 % de granos') },
  { id: 'wack', name: tr('Wackestone'), desc: tr('Con barro, soportada por barro, > 10 % de granos') },
  { id: 'pack', name: tr('Packstone'), desc: tr('Con barro, soportada por granos') },
  { id: 'grain', name: tr('Grainstone'), desc: tr('Sin barro, soportada por granos') },
  { id: 'bound', name: tr('Boundstone'), desc: tr('Componentes ligados durante el depósito') },
  { id: 'cryst', name: tr('Caliza cristalina'), desc: tr('Textura depositacional no reconocible') },
];
export function dunham(c) {
  if (c.bound === 'si') return { id: 'bound', name: tr('Boundstone'), note: tr('Embry y Klovan: framestone (armazón de organismos), bafflestone (organismos que atrapan sedimento) o bindstone (organismos incrustantes).') };
  if (c.texture === 'no') return { id: 'cryst', name: tr('Caliza cristalina'), note: tr('Si es dolomita, "dolomía cristalina".') };
  if (c.coarse === 'si') {
    return c.support === 'granos'
      ? { id: 'grain', name: tr('Rudstone'), note: tr('Embry y Klovan: más de 10 % de granos > 2 mm, soportada por esos granos.') }
      : { id: 'wack', name: tr('Floatstone'), note: tr('Embry y Klovan: más de 10 % de granos > 2 mm, flotando en matriz.') };
  }
  if (c.mud === 'no') return { id: 'grain', name: tr('Grainstone') };
  if (c.support === 'granos') return { id: 'pack', name: tr('Packstone') };
  const g = num(c.grains);
  if (g == null) return { id: null, name: tr('Mudstone o wackestone'), note: tr('Indica el % de granos: < 10 % mudstone, ≥ 10 % wackestone.') };
  return g < 10 ? { id: 'mud', name: tr('Mudstone') } : { id: 'wack', name: tr('Wackestone') };
}

// ---------- metamórficas ----------
// Minerales: abreviatura (Whitney y Evans 2010), nombre y facies en que aparecen (para metabasitas y metapelitas).
// facies: zeo zeolitas · pp prehnita-pumpellyita · gs esquistos verdes · bs esquistos azules · am anfibolita · gr granulita ·
// ecl eclogita · aeh corneanas de albita-epidota · hh corneanas de hornblenda · ph corneanas de piroxeno · san sanidinita
export const MINERALS = [
  { key: 'qz', ab: 'Qz', name: tr('cuarzo'), common: true },
  { key: 'pl', ab: 'Pl', name: tr('plagioclasa'), common: true },
  { key: 'kfs', ab: 'Kfs', name: tr('feldespato K'), common: true },
  { key: 'ms', ab: 'Ms', name: tr('moscovita'), common: true, fac: ['pp', 'gs', 'bs', 'am', 'ecl', 'aeh', 'hh'] },
  { key: 'bt', ab: 'Bt', name: tr('biotita'), common: true, fac: ['gs', 'am', 'gr', 'aeh', 'hh', 'ph'] },
  { key: 'chl', ab: 'Chl', name: tr('clorita'), common: true, fac: ['zeo', 'pp', 'gs', 'bs', 'aeh'] },
  { key: 'grt', ab: 'Grt', name: tr('granate'), common: true, fac: ['gs', 'bs', 'am', 'gr', 'ecl'] },
  { key: 'hbl', ab: 'Hbl', name: tr('hornblenda'), common: true, fac: ['am', 'gr', 'hh'] },
  { key: 'ep', ab: 'Ep', name: tr('epidota'), common: true, fac: ['pp', 'gs', 'bs', 'am', 'ecl', 'aeh'] },
  { key: 'cb', ab: 'Cb', name: tr('carbonatos'), common: true },
  { key: 'act', ab: 'Act', name: tr('actinolita'), fac: ['pp', 'gs', 'bs', 'aeh'] },
  { key: 'st', ab: 'St', name: tr('estaurolita'), fac: ['am'] },
  { key: 'ky', ab: 'Ky', name: tr('cianita'), fac: ['am', 'gr', 'ecl'] },
  { key: 'sil', ab: 'Sil', name: tr('sillimanita'), fac: ['am', 'gr', 'ph', 'san'] },
  { key: 'and', ab: 'And', name: tr('andalucita'), fac: ['gs', 'am', 'aeh', 'hh', 'ph'] },
  { key: 'crd', ab: 'Crd', name: tr('cordierita'), fac: ['am', 'gr', 'hh', 'ph', 'san'] },
  { key: 'cld', ab: 'Cld', name: tr('cloritoide'), fac: ['gs', 'bs', 'am'] },
  { key: 'cpx', ab: 'Cpx', name: tr('clinopiroxeno'), fac: ['am', 'gr', 'hh', 'ph', 'san'] },
  { key: 'opx', ab: 'Opx', name: tr('ortopiroxeno'), fac: ['gr', 'ph', 'san'] },
  { key: 'gln', ab: 'Gln', name: tr('glaucofano'), fac: ['bs', 'ecl'] },
  { key: 'lws', ab: 'Lws', name: tr('lawsonita'), fac: ['bs'] },
  { key: 'omp', ab: 'Omp', name: tr('onfacita'), label: tr('onfacita / jadeíta'), fac: ['bs', 'ecl'] },
  { key: 'wo', ab: 'Wo', name: tr('wollastonita'), fac: ['hh', 'ph', 'san', 'gr'] },
  { key: 'srp', ab: 'Srp', name: tr('serpentina'), fac: ['zeo', 'pp', 'gs', 'bs'] },
  { key: 'tlc', ab: 'Tlc', name: tr('talco'), fac: ['gs', 'bs', 'am'] },
  { key: 'ol', ab: 'Ol', name: tr('olivino'), fac: ['am', 'gr', 'ecl', 'hh', 'ph', 'san'] },
  { key: 'prh', ab: 'Prh', name: tr('prehnita'), fac: ['zeo', 'pp'] },
  { key: 'pmp', ab: 'Pmp', name: tr('pumpellyita'), fac: ['pp', 'bs'] },
  { key: 'zeol', ab: 'Zeo', name: tr('zeolitas'), fac: ['zeo'] },
  { key: 'gr', ab: 'Gr', name: tr('grafito') },
];
export const FABRICS = [
  { id: 'pizarra', name: tr('Pizarra'), desc: tr('Grano muy fino, clivaje pizarroso perfecto') },
  { id: 'filita', name: tr('Filita'), desc: tr('Grano fino, brillo satinado, esquistosidad') },
  { id: 'esquisto', name: tr('Esquisto'), desc: tr('Esquistosidad bien desarrollada') },
  { id: 'gneis', name: tr('Gneis'), desc: tr('Esquistosidad débil o bandeado (> 1 cm)') },
  { id: 'granofel', name: tr('Granofel'), desc: tr('Sin esquistosidad') },
  { id: 'corneana', name: tr('Corneana'), desc: tr('Grano fino, sin foliación, de contacto') },
  { id: 'milonita', name: tr('Milonita'), desc: tr('Roca de falla dúctil, grano reducido') },
  { id: 'migmatita', name: tr('Migmatita'), desc: tr('Con partes fundidas (leucosoma)') },
];
export const FACIES = [
  { id: 'zeo', name: tr('Zeolitas'), color: '#f3f4f6', poly: [[100, 0], [250, 0], [250, 2], [200, 5], [100, 4.5]] },
  { id: 'pp', name: tr('Prehnita-pumpellyita'), short: 'Prh-Pmp', color: '#e5e7eb', poly: [[250, 2], [320, 2], [320, 7], [200, 5]] },
  { id: 'gs', name: tr('Esquistos verdes'), color: '#d1fae5', poly: [[320, 2], [500, 2], [520, 11], [320, 7]] },
  { id: 'bs', name: tr('Esquistos azules'), color: '#dbeafe', poly: [[100, 4.5], [200, 5], [320, 7], [520, 11], [500, 18], [100, 18]] },
  { id: 'am', name: tr('Anfibolita'), color: '#fef3c7', poly: [[500, 2], [700, 2], [770, 13.6], [520, 11]] },
  { id: 'gr', name: tr('Granulita'), color: '#fee2e2', poly: [[700, 2], [1000, 2], [1000, 16], [770, 13.6]] },
  { id: 'ecl', name: tr('Eclogita'), color: '#ede9fe', poly: [[520, 11], [1000, 16], [1000, 18], [500, 18]] },
  { id: 'aeh', name: tr('Corneanas de albita-epidota'), short: tr('Corneana Ab-Ep'), color: '#f5f5f4', poly: [[250, 0], [480, 0], [480, 2], [250, 2]] },
  { id: 'hh', name: tr('Corneanas de hornblenda'), short: tr('Corneana Hbl'), color: '#fafaf9', poly: [[480, 0], [650, 0], [650, 2], [480, 2]] },
  { id: 'ph', name: tr('Corneanas de piroxeno'), short: tr('Corneana Px'), color: '#f5f5f4', poly: [[650, 0], [850, 0], [850, 2], [650, 2]] },
  { id: 'san', name: tr('Sanidinita'), short: tr('Sanidinita'), color: '#fafaf9', poly: [[850, 0], [1000, 0], [1000, 2], [850, 2]] },
];

// Nombre según IUGS-SCMR: nombre específico si la composición lo define; si no, la fábrica con los minerales ≥ 5 % (de más a menos).
export function metaName(fabric, v) {
  const p = k => num(v[k]) || 0;
  const ms = MINERALS.filter(m => p(m.key) > 0).sort((a, b) => p(b.key) - p(a.key));
  const fab = FABRICS.find(f => f.id === fabric);
  const list = (excl = []) => ms.filter(m => p(m.key) >= 5 && !excl.includes(m.key)).slice(0, 4).map(m => m.name);
  const joinY = a => a.length <= 1 ? a.join('') : tr('{0} y {1}', a.slice(0, -1).join(', '), a[a.length - 1]);
  // En español la fábrica va primero ("Esquisto de granate-biotita"); en inglés, al final ("Garnet-biotite schist").
  const structural = fab ? (list().length ? (isEN ? `${cap(list().join('-'))} ${lc(fab.name)}` : `${fab.name} de ${list().join('-')}`) : fab.name) : null;
  const mafics = ['bt', 'hbl', 'act', 'chl', 'cpx', 'opx', 'grt', 'ol', 'gln'].reduce((a, k) => a + p(k), 0);
  const calcsil = p('cpx') + p('wo') + p('ep') + (p('cb') ? p('grt') : 0);
  let specific = null, implied = [];
  if (p('cb') >= 50) { specific = tr('Mármol'); implied = ['cb']; }
  else if (p('qz') >= 75) { specific = tr('Cuarcita'); implied = ['qz']; }
  else if (p('srp') >= 50) { specific = tr('Serpentinita'); implied = ['srp']; }
  else if (p('grt') > 0 && p('omp') > 0 && p('grt') + p('omp') >= 70 && p('pl') < 5) { specific = tr('Eclogita'); implied = ['grt', 'omp']; }
  else if (p('hbl') + p('pl') >= 75 && p('hbl') >= 30 && p('hbl') >= mafics / 2) { specific = tr('Anfibolita'); implied = ['hbl', 'pl']; }
  else if (calcsil >= 50 && p('cb') < 50) { specific = tr('Roca calcosilicatada'); implied = ['cpx', 'wo', 'ep', 'grt']; }
  const notes = [];
  if (!specific && fabric === 'esquisto' && p('chl') + p('act') + p('ep') >= 50) notes.push(tr('Por la clorita, actinolita y epidota también se le dice "esquisto verde".'));
  if (!specific && fabric === 'esquisto' && p('gln') >= 10) notes.push(tr('Por el glaucofano también se le dice "esquisto azul".'));
  if (p('opx') > 0 && !p('ms') && ['gneis', 'granofel'].includes(fabric)) notes.push(tr('Con ortopiroxeno y sin moscovita puede llamarse granulita (facies granulita).'));
  if (fabric === 'milonita' || fabric === 'migmatita') notes.push(tr('Milonita y migmatita son nombres de estructura: conviene agregar la composición (p. ej. "milonita granítica").'));
  let name;
  if (specific) { const extra = list(implied); name = extra.length ? tr('{0} con {1}', specific, joinY(extra)) : specific; }
  else name = structural;
  if (!name) return { name: null, notes: [tr('Elige la fábrica o indica minerales que definan la roca.')] };
  return { name, structural: specific && structural ? structural : null, notes };
}

// Facies compatibles con todos los minerales marcados; si ninguna, las que reúnen más.
// Algunas facies exigen su mineral diagnóstico (p. ej. esquistos azules: glaucofano, lawsonita u onfacita).
const FACIES_GATE = {
  zeo: (has) => has('zeol'),
  pp: (has) => has('prh') || has('pmp'),
  bs: (has) => has('gln') || has('lws') || has('omp'),
  ecl: (has) => has('omp'),
  gr: (has) => has('opx') || (has('sil') && has('kfs') && !has('ms')),
  aeh: (has, fab) => fab === 'corneana' || fab === 'granofel',
  hh: (has, fab) => fab === 'corneana' || fab === 'granofel',
  ph: (has, fab) => fab === 'corneana' || fab === 'granofel',
  san: (has, fab) => fab === 'corneana' || fab === 'granofel',
};
const ZONE_ART = { grt: 'del', st: 'de la', ky: 'de la', sil: 'de la', bt: 'de la', chl: 'de la', and: 'de la', crd: 'de la' };
export function metaFacies(v, fabric) {
  const has = k => (num(v[k]) || 0) > 0;
  const present = MINERALS.filter(m => m.fac && has(m.key));
  if (!present.length) return null;
  const score = new Map(FACIES.map(f => [f.id, 0]));
  for (const m of present) for (const f of m.fac) score.set(f, score.get(f) + 1);
  const best = Math.max(...score.values());
  let ids = FACIES.filter(f => score.get(f.id) === best).map(f => f.id);
  const gated = ids.filter(id => !FACIES_GATE[id] || FACIES_GATE[id](has, fabric));
  if (gated.length) ids = gated;
  const all = best === present.length;
  const misfit = all ? [] : present.filter(m => !ids.some(id => m.fac.includes(id))).map(m => m.name);
  // zona y serie en metapelitas
  const lowP = (has('and') || has('crd')) && !has('ky');
  // las zonas (Barrow, Buchan) son de metapelitas: solo si hay algún mineral pelítico
  const pelite = ['ms', 'bt', 'st', 'ky', 'sil', 'and', 'crd', 'cld'].some(has) && !(has('gln') || has('lws') || has('omp'));
  let zone = null;
  if (!pelite) zone = null;
  else if (has('sil') && has('kfs') && !has('ms')) zone = tr('Zona de sillimanita–feldespato K (cerca de la fusión parcial)');
  else {
    const z = (lowP ? ['sil', 'and', 'crd', 'bt', 'chl'] : ['sil', 'ky', 'st', 'grt', 'bt', 'chl']).find(has);
    if (z) zone = isEN ? `${cap(MINERALS.find(m => m.key === z).name)} zone` : `Zona ${ZONE_ART[z]} ${MINERALS.find(m => m.key === z).name}`;
  }
  let series = null;
  if (has('gln') || has('lws') || has('omp')) series = tr('Serie de alta presión y baja temperatura (subducción).');
  else if (lowP) series = tr('Serie de baja presión (tipo Buchan o metamorfismo de contacto).');
  else if (has('ky') || has('st')) series = tr('Serie de presión intermedia (barroviana).');
  return { ids, all, misfit, zone, series, n: present.length };
}

// ---------- ACF · AKF · AFM ----------
export const OXIDES = [
  { key: 'Al2O3', label: 'Al₂O₃', mw: 101.961 }, { key: 'Fe2O3', label: 'Fe₂O₃', mw: 159.688 }, { key: 'FeO', label: 'FeO', mw: 71.844 },
  { key: 'MnO', label: 'MnO', mw: 70.937 }, { key: 'MgO', label: 'MgO', mw: 40.304 }, { key: 'CaO', label: 'CaO', mw: 56.077 },
  { key: 'Na2O', label: 'Na₂O', mw: 61.979 }, { key: 'K2O', label: 'K₂O', mw: 94.196 }, { key: 'P2O5', label: 'P₂O₅', mw: 141.945 },
];
// Proporciones moleculares. ACF y AKF según Eskola; AFM proyectado desde moscovita (Thompson 1957).
export function chemCalc(v, feTotal) {
  const m = {};
  for (const o of OXIDES) m[o.key] = (num(v[o.key]) || 0) / o.mw;
  if (feTotal) { m.FeO += m.Fe2O3 * 2; m.Fe2O3 = 0; } // Fe2O3T → FeO*
  const Ca = Math.max(0, m.CaO - 10 / 3 * m.P2O5); // apatito
  const Fm = m.FeO + m.MgO + m.MnO;
  const out = {}, warn = [];
  const norm = (a, b, c) => { const s = a + b + c; return s > 0 ? [a, b, c].map(x => x / s * 100) : null; };
  const A1 = m.Al2O3 + m.Fe2O3 - m.Na2O - m.K2O;
  if (A1 < 0) warn.push(tr('ACF: hay más álcalis que aluminio; A se toma como 0.'));
  out.acf = norm(Math.max(0, A1), Ca, Fm);
  const A2 = A1 - Ca;
  if (A2 < 0) warn.push(tr('AKF: la roca es muy cálcica (A < 0); se toma A = 0 y el punto cae en el lado K–F.'));
  out.akf = norm(Math.max(0, A2), m.K2O, Fm);
  const A3 = m.Al2O3 - 3 * m.K2O, F3 = m.FeO + m.MnO, M3 = m.MgO;
  const s3 = A3 + F3 + M3;
  if (s3 > 0 && F3 + M3 > 0) {
    const a = A3 / s3, mm = M3 / (F3 + M3);
    out.afm = [a * 100, (1 - a) * (1 - mm) * 100, (1 - a) * mm * 100];
    out.afmA = a; out.afmM = mm;
    if (a < -0.6) warn.push(tr('AFM: mucho potasio respecto del aluminio; el punto cae muy abajo (hacia el feldespato K).'));
  } else out.afm = null;
  return { ...out, warn };
}
export const CHEM_DEFS = {
  acf: {
    title: 'ACF (Eskola)', apices: ['A', 'C', 'F'],
    note: tr('A = Al₂O₃ + Fe₂O₃ − Na₂O − K₂O · C = CaO − 3,33 P₂O₅ · F = FeO + MgO + MnO (moles). Si hay calcita, resta también su CaO.'),
    refs: [
      { b: [100, 0, 0], label: 'Al₂SiO₅, Ms' }, { b: [50, 50, 0], label: 'An', dx: -3, anchor: 'end' }, { b: [42.9, 57.1, 0], label: 'Ep', dx: -3, anchor: 'end' },
      { b: [25, 75, 0], label: 'Grs', dx: -3, anchor: 'end' }, { b: [0, 100, 0], label: 'Cal, Wo', dy: 8, dx: 0, anchor: 'middle' }, { b: [0, 50, 50], label: 'Di', dy: 8, dx: 0, anchor: 'middle' },
      { b: [0, 28.6, 71.4], label: 'Tr', dy: 8, dx: 0, anchor: 'middle' }, { b: [0, 0, 100], label: 'Opx, Tlc', dy: 8, dx: 0, anchor: 'middle' }, { b: [16.7, 0, 83.3], label: 'Chl' },
      { b: [25, 0, 75], label: 'Grt' }, { b: [50, 0, 50], label: 'Crd' }, { b: [69, 0, 31], label: 'St' },
    ],
  },
  akf: {
    title: 'AKF (Eskola)', apices: ['A', 'K', 'F'],
    note: tr('A = Al₂O₃ + Fe₂O₃ − Na₂O − K₂O − CaO · K = K₂O · F = FeO + MgO + MnO (moles).'),
    refs: [
      { b: [100, 0, 0], label: 'Al₂SiO₅' }, { b: [66.7, 33.3, 0], label: 'Ms', dx: -3, anchor: 'end' }, { b: [0, 100, 0], label: 'Kfs', dy: 8, dx: 0, anchor: 'middle' },
      { b: [0, 14.3, 85.7], label: 'Bt', dy: 8, dx: 0, anchor: 'middle' }, { b: [0, 0, 100], label: 'Opx', dy: 8, dx: 0, anchor: 'middle' }, { b: [16.7, 0, 83.3], label: 'Chl' },
      { b: [25, 0, 75], label: 'Grt' }, { b: [50, 0, 50], label: 'Crd' }, { b: [69, 0, 31], label: 'St' },
    ],
  },
  afm: {
    title: tr('AFM (Thompson, desde Ms)'), apices: ['A', 'F', 'M'],
    note: tr('A = Al₂O₃ − 3 K₂O · F = FeO (+ MnO) · M = MgO (moles), proyectado desde moscovita, cuarzo y H₂O. Bajo la línea F–M quedan las rocas con biotita; el feldespato K se proyecta al infinito hacia abajo.'),
    lines: [{ pts: [[0, 100, 0], [-60, 160, 0]], dash: '3 2' }, { pts: [[0, 0, 100], [-60, 0, 160]], dash: '3 2' }],
    refs: [
      { b: [100, 0, 0], label: 'Al₂SiO₅' }, { b: [69, 26.4, 4.6], label: 'St' }, { b: [50, 45, 5], label: 'Cld', dx: -3, anchor: 'end' },
      { b: [50, 15, 35], label: 'Crd' }, { b: [25, 63.75, 11.25], label: 'Grt', dx: -3, anchor: 'end' }, { b: [17, 37.4, 45.6], label: 'Chl' },
      { b: [0, 40, 60], label: 'Opx', dy: 8, dx: 0, anchor: 'middle' }, { b: [-40, 70, 70], label: 'Bt', dy: 8, dx: 0, anchor: 'middle' },
    ],
  },
};
