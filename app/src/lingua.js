// La lingua dell'interfaccia: italiano nel codice, le altre in /lingue. Si carica prima dell'app; per cambiarla si ricarica la pagina.
// t() la mette la build da sola intorno ai testi (lingue/testi.mjs). A mano si usa solo tr(), per ciò che arriva dal server.
const LINGUE = { en: () => import('../../lingue/en.json'), fr: () => import('../../lingue/fr.json'), es: () => import('../../lingue/es.json'), pt: () => import('../../lingue/pt.json'), de: () => import('../../lingue/de.json') };
export const LINGUE_APP = [['it', 'Italiano'], ['en', 'English'], ['fr', 'Français'], ['es', 'Español'], ['pt', 'Português'], ['de', 'Deutsch']];
const LOCALI = { it: 'it-IT', en: 'en-GB', fr: 'fr-FR', es: 'es-ES', pt: 'pt-PT', de: 'de-DE' };
let testi = null, modelli = null;
const salvata = () => { try { return localStorage.getItem('jazz-lingua'); } catch { return null; } };
const chiesta = new URLSearchParams(location.search).get('lingua');
export const lingua = [chiesta, salvata(), navigator.language?.slice(0, 2)].find(l => Object.hasOwn(LOCALI, l || '')) || 'en';
export const locale = LOCALI[lingua];
export async function caricaLingua() {
  document.documentElement.lang = lingua;
  if (LINGUE[lingua]) testi = (await LINGUE[lingua]()).default;
}
export function scegliLingua(l) { localStorage.setItem('jazz-lingua', l); const u = new URL(location.href); u.searchParams.delete('lingua'); location.replace(u); }

const riempi = (s, v) => v.length ? s.replace(/\{(\d)\}/g, (_, n) => v[n]) : s;
export const t = (chiave, ...v) => riempi(testi?.[chiave] ?? chiave, v);

// Un testo già composto dal server: si cerca uguale, poi tra le frasi con parti variabili.
export function tr(s) {
  if (!testi || typeof s !== 'string' || !s) return s;
  if (Object.hasOwn(testi, s)) return testi[s];
  modelli ||= Object.keys(testi).filter(k => /\{\d\}/.test(k) && k.replace(/\{\d\}/g, '').trim().length > 5).sort((a, b) => b.length - a.length)
    .map(k => { const ordine = []; return [new RegExp('^' + k.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{(\d)\}/g, (_, n) => { ordine.push(n); return '([^]*?)'; }) + '$'), k, ordine]; });
  for (const [re, k, ordine] of modelli) { const m = s.match(re); if (m) { const v = []; ordine.forEach((n, i) => { v[n] = m[i + 1]; }); return riempi(testi[k], v); } }
  return s;
}
