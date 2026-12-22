// Regione Lombardia, portale Bandi e Servizi (bandi.regione.lombardia.it, gestito da ARIA). Nessuna API pubblica né open data
// dei bandi (dati.lombardia.it ha solo customer satisfaction): si usa la ricerca del portale, che restituisce HTML a schede.
// robots.txt permette tutto; 100 schede per pagina, circa 3 richieste.
import { scarica, entita, natura } from './_comune.mjs';

export const nome = 'lombardia';
export const ogniOre = 24;
const BASE = 'https://www.bandi.regione.lombardia.it';
const RICERCA = BASE + '/servizi/servizio/bandi/ricerca';
const ICONE = { 'it-aria-factory': 'Impresa', 'it-aria-citizen': 'Persona', 'it-aria-ente': 'Ente pubblico' };
const PUBBLICO = { 'it-aria-factory': 'Imprese', 'it-aria-citizen': 'Cittadini', 'it-aria-ente': 'Enti e operatori' };

const attr = (x, re) => { const m = x.match(re); return m ? entita(m[1]).trim() : null; };

// Una pagina di risultati -> { bandi, pagine }
export function pagina(html, oggi) {
  const pagine = Number(html.match(/data-max-page-num="(\d+)"/)?.[1]) || 1;
  const bandi = [];
  for (const x of html.split('class="card card-bg card-big"').slice(1)) {
    const codice = attr(x, /class="code">([^<]+)/);
    const titolo = attr(x, /<h4 class="card-title[^"]*"[^>]*data-content="([^"]*)"/);
    if (!codice || !titolo) continue;
    const chiude = attr(x, /class="checkCloseDate" type="hidden" value="([^"]*)"/);
    const scadenza = chiude?.slice(0, 10) || null;
    if (scadenza && scadenza < oggi) continue;
    const icone = [...x.matchAll(/<span class="categoria"\s*>\s*<svg[^>]*>\s*<use xlink:href="[^"#]*#([a-z-]+)"/g)].map(m => m[1]);
    const sintesi = attr(x, /<p class="card-text">[\s\S]*?<svg[^>]*data-content="([^"]*)"/) || '';
    const accedere = sintesi.match(/possono accedere:?\s*([^]*)/i)?.[1] || '';
    // la scheda del portale, o la pagina esterna a cui rimanda (a volte generica, condivisa da più bandi)
    const link = attr(x, /<a class="text-decoration-none" href="([^"]+)"/);
    const tipo = attr(x, /<p class="mt-1"\s*>([^<]+)/);
    const pubblico = icone.map(i => PUBBLICO[i]).filter(Boolean);
    bandi.push({
      id: nome + ':' + codice, fonte: nome, programma: 'Regionale', azione: null, settore: null, titolo,
      ente: 'Regione Lombardia', url: link && (link.startsWith('/') ? BASE + link : link),
      apertura: null, scadenza, scadenza_ora: chiude?.slice(11, 16) || null, stato: 'aperto', territorio: 'Lombardia',
      beneficiari: [...pubblico, ...(accedere ? [accedere.slice(0, 300)] : [])],
      importo_min: null, importo_max: null, dotazione: null, forma: null, descrizione: sintesi,
      livello: 'regionale', ente_tipo: 'Regione', regioni: ['Lombardia'],
      // "Enti e operatori" comprende enti pubblici e terzo settore: si aggiunge la natura letta nel testo
      natura: [...new Set([...icone.map(i => ICONE[i]).filter(Boolean), ...natura(accedere)])],
      // il codice contiene l'anno di pubblicazione (RLM12026058105 = 2026): basta per la regola delle misure vecchie;
      // fine anno per prudenza, così una misura resta finché non è certo che abbia più di 2 anni
      dati: { codice, tipologia: tipo, pubblicato: codice.match(/(20\d\d)\d{6}$/)?.[1]?.concat('-12-31') || null },
    });
  }
  return { bandi, pagine };
}

const corpo = n => new URLSearchParams({ titolo: '', descrizione: '', ricercaAvanzata: 'true', pageNum: String(n), targetStr: 'ALL', 'stato[0]': 'APERTO', pageSize: '100', tableView: 'false' }).toString();

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const tutti = [];
  for (let n = 1, pagine = 1; n <= pagine && n <= 20; n++) {
    const html = await scarica(RICERCA, { metodo: 'POST', corpo: corpo(n), intestazioni: { 'Content-Type': 'application/x-www-form-urlencoded' } });
    const p = pagina(html, oggi);
    if (n === 1 && !p.bandi.length) throw new Error('Lombardia: nessuna scheda nella ricerca, controllare il formato');
    tutti.push(...p.bandi); pagine = p.pagine;
  }
  return [...new Map(tutti.map(b => [b.id, b])).values()];
}
