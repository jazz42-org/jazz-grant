// Fondazione Banco di Napoli: avvisi e bandi per il terzo settore del Mezzogiorno continentale (contributi, progetti ad alto
// impatto, borse di studio). WordPress: gli avvisi sono pagine, senza un tipo dedicato. Si leggono le 50 pagine modificate
// più di recente dall'API REST e si tengono quelle con slug avviso/bando/borsa/call e una scadenza futura nel testo.
// robots.txt vieta solo /wp-admin/. 1 richiesta al giorno.
import { scarica, bandoWp } from './_comune.mjs';

export const nome = 'fondazione-banco-napoli';
export const ogniOre = 24;
const API = 'https://www.fondazionebanconapoli.it/wp-json/wp/v2/pages?per_page=50&orderby=modified&order=desc&_fields=id,slug,link,title,content,date';
const MEZZOGIORNO = ['Abruzzo', 'Basilicata', 'Calabria', 'Campania', 'Molise', 'Puglia'];

export const converti = (x, oggi) => /^(avviso|bando|borsa|call|contributi)/.test(x.slug || '') && !/manifestazione-interesse-(vendita|la-locazione)/.test(x.slug)
  ? bandoWp(x, oggi, { fonte: nome, ente: 'Fondazione Banco di Napoli', regioni: MEZZOGIORNO }) : null;

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const lista = await scarica(API, { json: true });
  if (!Array.isArray(lista)) throw new Error('Fondazione Banco di Napoli: formato inatteso');
  return lista.map(x => converti(x, oggi)).filter(Boolean);
}
