// Invitalia, incentivi nazionali gestiti dall'Agenzia (Resto al Sud 2.0, Smart&Start Italia, ON, Contratti di sviluppo, Cultura Cresce,
// Imprenditoria femminile, Nuova Sabatini...). Nessuna API né open data: si leggono le schede degli elenchi "per le imprese" e
// "per chi vuole fare impresa" (Drupal, HTML, ?page=N). Ogni scheda ha stato (Attivo, In apertura, Chiuso) e a volte le date.
// robots.txt vieta solo /admin, /search, /user...; circa 13 richieste al giorno. Il filtro di stato dell'elenco non funziona.
import { scarica, entita, dateIt, nuovoBando } from './_comune.mjs';

export const nome = 'invitalia';
export const ogniOre = 24;
const BASE = 'https://www.invitalia.it';
const ELENCHI = { 'per-le-imprese': ['Impresa'], 'per-chi-vuole-fare-impresa': ['Persona', 'Impresa'] };

const pulito = s => entita(String(s || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

// Una pagina di elenco -> { schede, pagine }
export function pagina(html, oggi, natura = ['Impresa']) {
  const pagine = Math.max(0, ...[...html.matchAll(/href="\?(?:[^"]*&amp;)?page=(\d+)/g)].map(m => +m[1])) + 1;
  const schede = [];
  for (const x of html.replace(/<!--[\s\S]*?-->/g, '').split('card--incentivi"').slice(1)) {
    const t = x.match(/class="card-unified__title[^"]*" href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!t) continue;
    const stato = pulito(x.match(/class="text-decoration-none fw-semibold category">([^<]*)/)?.[1]).toLowerCase();
    const apertura = dateIt(pulito(x.match(/class="apertura">([\s\S]*?)<\/span><\/span>/)?.[1]))[0] || null;
    const scadenza = dateIt(pulito(x.match(/class="chiusura">([\s\S]*?)<\/span><\/span>/)?.[1]))[0] || null;
    if (stato === 'chiuso' || (scadenza && scadenza < oggi)) continue;
    const percorso = t[1].replace(/[?#].*$/, '');   // alcune schede hanno ?from=...
    const slug = percorso.split('/').pop();
    schede.push(nuovoBando({
      id: nome + ':' + slug, fonte: nome, programma: 'Nazionale', titolo: pulito(t[2]), ente: 'Invitalia', url: BASE + percorso,
      apertura, scadenza, stato: stato === 'in apertura' || (apertura && apertura > oggi) ? 'in-arrivo' : 'aperto',
      descrizione: pulito(x.match(/<p class=" fw-normal">([\s\S]*?)<\/p>/)?.[1]),
      livello: 'nazionale', ente_tipo: 'Amministrazione centrale', regioni: [], natura, dati: { stato_fonte: stato },
    }));
  }
  return { schede, pagine };
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const tutte = new Map();
  for (const [elenco, natura] of Object.entries(ELENCHI)) {
    for (let n = 0, pagine = 1; n < pagine && n < 15; n++) {
      const p = pagina(await scarica(`${BASE}/${elenco}/incentivi-e-strumenti${n ? '?page=' + n : ''}`), oggi, natura);
      if (n === 0 && !p.schede.length) throw new Error('Invitalia: nessuna scheda nell\'elenco, controllare il formato');
      for (const b of p.schede) tutte.set(b.id, tutte.has(b.id) ? { ...b, natura: [...new Set([...tutte.get(b.id).natura, ...natura])] } : b);
      pagine = p.pagine;
    }
  }
  return [...tutte.values()];
}
