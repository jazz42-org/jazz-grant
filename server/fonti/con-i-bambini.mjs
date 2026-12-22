// Con i Bambini, Fondo per il contrasto della povertà educativa minorile: bandi per enti del terzo settore e scuole.
// WordPress con l'API REST pubblica (tipo "bando"), senza un campo stato né scadenza: la scadenza si legge nel testo
// ("entro e non oltre le ore 13 del ..."). robots.txt permette tutto. 1 richiesta al giorno.
import { scarica, bandoWp } from './_comune.mjs';

export const nome = 'con-i-bambini';
export const ogniOre = 24;
const API = 'https://www.conibambini.org/wp-json/wp/v2/bando?per_page=20&_fields=id,link,title,content,date';

export const converti = (x, oggi) => bandoWp(x, oggi, { fonte: nome, ente: 'Con i Bambini', natura: ['Associazione/ETS', 'Scuola'] });

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const lista = await scarica(API, { json: true });
  if (!Array.isArray(lista)) throw new Error('Con i Bambini: formato inatteso');
  return lista.map(x => converti(x, oggi)).filter(Boolean);
}
