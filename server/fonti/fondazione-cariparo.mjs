// Fondazione Cariparo (Padova e Rovigo): bandi e progetti "In corso" (fondazionecariparo.it/iniziative/, WordPress senza tipo
// "iniziative" nell'API REST). L'elenco HTML non dà le date: per ogni scheda in corso (circa 8) si legge la pagina e la scadenza
// dalla fase "Presentazione ... dal 02/11/2026 al 29/01/2027". Senza fase di presentazione è un progetto, non un bando: si scarta.
// robots.txt permette tutto (vieta solo gli upload dei moduli). Circa 9 richieste al giorno.
import { scarica, testo, dateIt, nuovoBando } from './_comune.mjs';

export const nome = 'fondazione-cariparo';
export const ogniOre = 24;
const ELENCO = 'https://fondazionecariparo.it/iniziative/';

// Elenco "In corso" (la prima scheda del filtro, già aperta nell'HTML) -> [{ url, titolo }]
export const elenco = html => [...html.matchAll(/<h3 class="activity-card-title">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/g)]
  .map(m => ({ url: m[1], titolo: testo(m[2]) }));

export function converti(voce, html, oggi) {
  const corpo = testo(html.replace(/<(header|nav|footer)[\s\S]*?<\/\1>/gi, ''));
  const fase = corpo.match(/Presentazione[^\n]*\n\s*(?:dal [^\n]*?)?al ([\d/]+)/i);
  const scadenza = fase && dateIt(fase[1])[0];
  if (!scadenza || scadenza < oggi) return null;
  const apertura = dateIt(fase[0].match(/dal ([\d/]+)/)?.[1] || '')[0] || null;
  return nuovoBando({
    id: nome + ':' + voce.url.replace(/\/+$/, '').split('/').pop(), fonte: nome, programma: 'Fondazioni', titolo: voce.titolo,
    ente: 'Fondazione Cariparo', url: voce.url, apertura, scadenza, stato: apertura && apertura > oggi ? 'in-arrivo' : 'aperto',
    territorio: 'Veneto', forma: 'contributo',
    // solo il testo della scheda: i referenti (nomi di persona) restano fuori
    descrizione: testo(html.match(/<div class="activity-single-content[^"]*">([\s\S]*?)<section class="activity-single-section/)?.[1]).slice(0, 4000),
    livello: 'provinciale', ente_tipo: 'Fondazione', regioni: ['Veneto'], province: ['Padova', 'Rovigo'],
    natura: ['Associazione/ETS', 'Ente pubblico'], forme: ['Fondo perduto'],
  });
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const voci = elenco(await scarica(ELENCO));
  if (!voci.length) throw new Error('Fondazione Cariparo: elenco vuoto, controllare il formato');
  const bandi = [];
  for (const v of voci.slice(0, 20)) {
    const b = converti(v, await scarica(v.url), oggi);
    if (b) bandi.push(b);
  }
  return bandi;
}
