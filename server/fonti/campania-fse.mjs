// Regione Campania, avvisi del PR FSE+ 2021-2027 (fse.regione.campania.it). Nessuna API né feed (REST WordPress chiusa, feed 403):
// si legge la pagina Avvisi e poi la scheda di ogni avviso, che ha sezioni fisse (OGGETTO, BENEFICIARI, DATA DI SCADENZA...).
import { scarica, testo, dateIt, natura } from './_comune.mjs';

export const nome = 'campania-fse';
export const ogniOre = 24;
const ELENCO = 'https://fse.regione.campania.it/avvisi/';
const CATEGORIE = { 'cittadini-7': 'Persona', 'imprese-7': 'Impresa', 'enti-istituzioni-3': 'Ente pubblico' };

// Pagina Avvisi -> [{ url, titolo, nature }]
export function elenco(html) {
  const out = [];
  for (const m of html.matchAll(/<a href="([^"]+)"[^>]*class='av-masonry-entry([^']*)'[\s\S]*?<h3[^>]*>([\s\S]*?)<\/h3>/g))
    out.push({ url: m[1], titolo: testo(m[3]), nature: [...m[2].matchAll(/category-([a-z0-9-]+)/g)].map(c => CATEGORIE[c[1]]).filter(Boolean) });
  return out;
}

// Scheda: { 'OGGETTO': testo, 'DATA DI SCADENZA': testo, ... }
export function sezioni(html) {
  const s = {};
  const parti = html.split(/<h2 class='av-special-heading-tag'[^>]*>/).slice(1);
  for (const p of parti) {
    const fine = p.indexOf('</h2>');
    s[testo(p.slice(0, fine)).toUpperCase()] = testo(p.slice(fine + 5).split(/<h2 /)[0]);
  }
  return s;
}

export const euroDa = t => {
  const m = String(t || '').match(/€\s*([\d.]+(?:,\d{1,2})?)/);
  return m ? Number(m[1].replace(/\./g, '').replace(',', '.')) || null : null;
};

export function converti(voce, html, oggi) {
  const s = sezioni(html);
  const date = dateIt(s['DATA DI SCADENZA'] || '').sort();
  const scadenza = date.at(-1) || null;
  if (scadenza && scadenza < oggi) return null;
  const ben = [s.BENEFICIARI, s.DESTINATARI].filter(Boolean);
  return {
    id: nome + ':' + voce.url.replace(/\/+$/, '').split('/').pop(), fonte: nome, programma: 'Regionale', azione: null, settore: null,
    titolo: voce.titolo, ente: 'Regione Campania', url: voce.url, apertura: null, scadenza, scadenza_ora: null, stato: 'aperto',
    territorio: 'Campania', beneficiari: ben.map(b => b.slice(0, 300)),
    importo_min: null, importo_max: null, dotazione: euroDa(s['RISORSE DISPONIBILI']), forma: null,
    descrizione: [s.OGGETTO, s.OBIETTIVO, s['IMPORTO MASSIMO FINANZIABILE'] && 'Importo: ' + s['IMPORTO MASSIMO FINANZIABILE']].filter(Boolean).join('\n\n'),
    livello: 'regionale', ente_tipo: 'Regione', regioni: ['Campania'],
    natura: [...new Set([...voce.nature, ...natura(ben)])],
    dati: { programma_ue: 'PR Campania FSE+ 2021-2027', scadenze: date, note_scadenza: s['DATA DI SCADENZA'] || null },
  };
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const voci = elenco(await scarica(ELENCO));
  if (!voci.length) throw new Error('Campania FSE+: la pagina Avvisi non ha voci, controllare il formato');
  const bandi = [];
  for (const v of voci) {
    try { const b = converti(v, await scarica(v.url), oggi); if (b) bandi.push(b); }
    catch (e) { console.warn(`[fonte ${nome}] ${v.url}: ${e.message}`); }
  }
  return bandi;
}
