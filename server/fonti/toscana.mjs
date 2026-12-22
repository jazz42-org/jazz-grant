// Regione Toscana, elenco "Bandi aperti" (regione.toscana.it/bandi-aperti, Liferay). Nessuna API né open data dei bandi:
// l'elenco HTML a schede dà titolo, sintesi, date di pubblicazione (sito e BURT), stato e, quando c'è, la scadenza con l'ora.
// ?delta=300 mette tutte le schede in una pagina: 1 richiesta al giorno. robots.txt vieta solo ricerca e asset_publisher.
import { scarica, testo, dateIt, natura, nuovoBando } from './_comune.mjs';

export const nome = 'toscana';
export const ogniOre = 24;
const ELENCO = 'https://www.regione.toscana.it/bandi-aperti?delta=300';

export function elenco(html, oggi) {
  const bandi = [];
  for (const x of html.split('rtds-card--information-02').slice(1)) {
    const t = x.match(/<h3 class="rtds-card__title">\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!t) continue;
    if (!/rtds-chip--status is-open/.test(x)) continue;   // solo "Aperto"
    // "2027-01-26 12:00" oppure "2027.12.31" (senza ora)
    const quando = x.match(/<time datetime="(\d{4})[.-](\d\d)[.-](\d\d)(?: (\d\d:\d\d))?"/);
    const scadenza = quando ? quando.slice(1, 4).join('-') : null;
    if (scadenza && scadenza < oggi) continue;
    const sintesi = testo(x.match(/rtds-card__description">([\s\S]*?)<div class="rtds-card__publication-details"/)?.[1]);
    const sito = dateIt(x.match(/Pubblicato il ([\d.]+)/)?.[1] || '')[0] || null;
    const burt = dateIt(x.match(/Pubblicato su BURT il ([\d.]+)/)?.[1] || '')[0] || null;
    const slug = t[1].replace(/[?#].*$/, '').split('/').pop();
    bandi.push(nuovoBando({
      id: nome + ':' + slug, fonte: nome, programma: 'Regionale', titolo: testo(t[2]), ente: 'Regione Toscana', url: t[1],
      scadenza, scadenza_ora: quando?.[4] || null, territorio: 'Toscana', descrizione: sintesi,
      livello: 'regionale', ente_tipo: 'Regione', regioni: ['Toscana'], natura: natura(sintesi),
      // la data "Pubblicato il" cambia a ogni aggiornamento della pagina: per l'età della misura vale il BURT, se c'è
      dati: { pubblicato: burt || sito, aggiornato_il: sito },
    }));
  }
  return bandi;
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const bandi = elenco(await scarica(ELENCO), oggi);
  if (!bandi.length) throw new Error('Toscana: nessuna scheda nell\'elenco, controllare il formato');
  return bandi;
}
