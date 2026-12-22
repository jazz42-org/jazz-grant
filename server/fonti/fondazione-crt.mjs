// Fondazione CRT (Torino): bandi e progetti per Piemonte e Valle d'Aosta. WordPress con l'API REST pubblica (tipo "bandi-progetti",
// misto di bandi e progetti propri, senza stato): si tengono solo le schede con una scadenza futura scritta nel testo.
// robots.txt vieta solo /wp-admin/. 1 richiesta al giorno.
import { scarica, bandoWp } from './_comune.mjs';

export const nome = 'fondazione-crt';
export const ogniOre = 24;
const API = 'https://www.fondazionecrt.it/wp-json/wp/v2/bandi-progetti?per_page=50&_fields=id,link,title,content,date';

export const converti = (x, oggi) => bandoWp(x, oggi, { fonte: nome, ente: 'Fondazione CRT', regioni: ['Piemonte', "Valle d'Aosta"],
  natura: ['Associazione/ETS', 'Ente pubblico'] });

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const lista = await scarica(API, { json: true });
  if (!Array.isArray(lista)) throw new Error('Fondazione CRT: formato inatteso');
  return lista.map(x => converti(x, oggi)).filter(Boolean);
}
