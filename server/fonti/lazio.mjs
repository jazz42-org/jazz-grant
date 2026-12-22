// Regione Lazio, portale Lazio Europa (lazioeuropa.it, fondi FESR, FSE+, FEASR). È WordPress con l'API REST pubblica
// (/wp-json/wp/v2/bandi, tassonomie destinatari, enti, tipologie-agevolazioni) ma lo stato "aperto" sta solo nell'elenco HTML:
// si leggono gli slug da /bandi/?stati=1 (aperti) e ?stati=2 (prossima apertura), poi i dettagli dall'API.
import { scarica, testo, dateIt, natura, forme, tipoEnte } from './_comune.mjs';

export const nome = 'lazio';
export const ogniOre = 24;
const BASE = 'https://www.lazioeuropa.it';

// Pagina elenco -> { slug: 'aperto' | 'in-arrivo' }, numero di pagine
export function elenco(html) {
  const stati = {};
  for (const m of html.matchAll(/<article class="box-bandi">[\s\S]*?<div class="box-bandi-titolo">\s*<a href="[^"]*\/bandi\/([^/"]+)\/?"[\s\S]*?box-bandi-status-(\d)/g))
    stati[m[1]] = m[2] === '2' ? 'in-arrivo' : m[2] === '1' ? 'aperto' : 'chiuso';
  const pagine = Math.max(1, ...[...html.matchAll(/\/bandi\/page\/(\d+)\//g)].map(m => +m[1]));
  return { stati, pagine };
}

export function converti(x, stato, oggi) {
  const termini = Object.groupBy((x._embedded?.['wp:term'] || []).flat(), t => t.taxonomy);
  const nomi = k => (termini[k] || []).map(t => testo(t.name));
  const sintesi = testo(x.excerpt?.rendered);
  const scadenza = dateIt(sintesi).sort().at(-1) || null;
  if (stato === 'chiuso' || (scadenza && scadenza < oggi)) return null;
  const ente = nomi('enti')[0] || 'Regione Lazio';
  const ben = nomi('destinatari');
  return {
    id: nome + ':' + x.id, fonte: nome, programma: 'Regionale', azione: null, settore: null, titolo: testo(x.title?.rendered),
    ente, url: x.link, apertura: null, scadenza, scadenza_ora: null, stato, territorio: 'Lazio', beneficiari: ben,
    importo_min: null, importo_max: null, dotazione: null, forma: nomi('tipologie-agevolazioni').join(', ') || null, descrizione: sintesi,
    livello: 'regionale', ente_tipo: tipoEnte(ente) === 'Altro ente' ? 'Regione' : tipoEnte(ente), regioni: ['Lazio'],
    natura: natura(ben), forme: forme(nomi('tipologie-agevolazioni')),
    dati: { fondi: nomi('fondi'), aree: nomi('aree') },
  };
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const stati = {};
  for (const s of [1, 2]) {
    for (let n = 1, pagine = 1; n <= pagine && n <= 15; n++) {
      const p = elenco(await scarica(`${BASE}/bandi/${n > 1 ? `page/${n}/` : ''}?stati=${s}`));
      Object.assign(stati, p.stati); pagine = p.pagine;
    }
  }
  const slug = Object.keys(stati);
  if (!slug.length) throw new Error('Lazio: elenco bandi vuoto, controllare il formato');
  const bandi = [];
  for (let i = 0; i < slug.length; i += 50) {
    const q = new URLSearchParams({ slug: slug.slice(i, i + 50).join(','), per_page: '100', _embed: 'wp:term', _fields: 'id,slug,link,title,excerpt,_links,_embedded' });
    for (const x of await scarica(`${BASE}/wp-json/wp/v2/bandi?${q}`, { json: true })) {
      const b = converti(x, stati[x.slug], oggi);
      if (b) bandi.push(b);
    }
  }
  return bandi;
}
