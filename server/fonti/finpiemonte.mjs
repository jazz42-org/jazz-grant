// Finpiemonte, finanziaria della Regione Piemonte: elenco "Agevolazioni e incentivi" (Drupal, HTML). Tutte le schede (circa 230,
// quasi tutte chiuse) stanno in una pagina con codice, scadenza, stato (In attivazione, Aperto, In scadenza, Prorogato, Chiuso...),
// categoria, tipo di incentivo e sintesi. robots.txt vieta solo admin, search e user. 1 richiesta al giorno.
import { scarica, testo, dateIt, forme, nuovoBando } from './_comune.mjs';

export const nome = 'finpiemonte';
export const ogniOre = 24;
const BASE = 'https://www.finpiemonte.it';

const campo = (x, nome) => testo(x.match(new RegExp(`views-field-${nome}">[\\s\\S]*?<(?:div|span) class="field-content">([\\s\\S]*?)</(?:div|span)>\\s*</div>`))?.[1]);

export function elenco(html, oggi) {
  const bandi = [];
  for (const x of html.split('<li class="grid list-group-item">').slice(1)) {
    const t = x.match(/views-field-title">[\s\S]*?<a href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/);
    if (!t) continue;
    const stato = testo(x.match(/views-label-nothing">Stato: <\/span><span class="field-content">([\s\S]*?)<\/span>\s*<\/div>/)?.[1]);
    if (!/aperto|prorogato|in attivazione/i.test(stato)) continue;
    const scadenza = dateIt(campo(x, 'field-data-chiusura'))[0] || null;
    if (scadenza && scadenza < oggi) continue;
    const incentivo = campo(x, 'field-sintesi-incentivo');
    bandi.push(nuovoBando({
      id: nome + ':' + t[1].split('/').pop(), fonte: nome, programma: 'Regionale', titolo: testo(t[2]), ente: 'Finpiemonte',
      url: BASE + t[1], scadenza, stato: /in attivazione/i.test(stato) ? 'in-arrivo' : 'aperto', territorio: 'Piemonte',
      forma: incentivo || null, descrizione: campo(x, 'field-contenuto'),
      livello: 'regionale', ente_tipo: 'Regione', regioni: ['Piemonte'], forme: forme(incentivo),
      dati: { codice: campo(x, 'field-codice-univoco') || null, categoria: campo(x, 'field-categoria-bando') || null, stato_fonte: stato },
    }));
  }
  return bandi;
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const html = await scarica(BASE + '/agevolazioni');
  if (!html.includes('list-group-item')) throw new Error('Finpiemonte: elenco vuoto, controllare il formato');
  return elenco(html, oggi);
}
