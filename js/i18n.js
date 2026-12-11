// Idioma de la interfaz. La app parte en inglés; el español se elige en Ajustes y se recuerda en cada dispositivo
// (como el modo de trabajo, no viaja en los respaldos).
// Las claves de tr() son los textos en español: en inglés se buscan en EN (lang-en.js) y en español se usan tal cual.
// tr() también traduce los valores de las listas que vienen con la app (tipos de estructura, de muestra, análisis…),
// que se guardan siempre en español para que los datos no cambien al cambiar de idioma.
// Al cambiar de idioma la app se recarga, así que los textos que se arman al cargar un módulo quedan en el idioma elegido.
import { EN } from './lang-en.js';

export const APP_NAME = 'GeoFieldbook';
const KEY = 'geolibreta.lang';
export const LANGS = [{ id: 'en', label: 'English' }, { id: 'es', label: 'Español' }];

function loadLang() {
  try { const l = localStorage.getItem(KEY); if (LANGS.some(x => x.id === l)) return l; } catch { /* sin almacenamiento */ }
  return 'en';
}
export const LANG = loadLang();
export const LOCALE = LANG;
export const isEN = LANG === 'en';

// Textos sin traducción (para revisar en la consola con __i18nMissing).
const missing = new Set();
if (typeof window !== 'undefined') window.__i18nMissing = missing;

// tr('Hola') o tr('{0} muestras', n): los {0}, {1}… se reemplazan por los argumentos.
export function tr(key, ...args) {
  let s = key;
  if (isEN && key != null && key !== '') {
    s = EN[key];
    if (s == null) { missing.add(key); s = key; }
  }
  return args.length ? String(s).replace(/\{(\d)\}/g, (m, i) => args[i] ?? '') : s;
}
// Igual que tr(), pero para nombres guardados que pueden ser de la usuaria (si no está en la lista, se deja tal cual).
export const trv = v => (isEN && v && EN[v] != null ? EN[v] : v);

// Plural simple: plural(n, 'muestra', 'muestras') → "1 sample" / "3 samples".
export const plural = (n, one, many) => `${n} ${n === 1 ? tr(one) : tr(many)}`;

export function setLang(l) {
  if (l === LANG || !LANGS.some(x => x.id === l)) return;
  try { localStorage.setItem(KEY, l); } catch { /* sin almacenamiento */ }
  location.reload();
}
