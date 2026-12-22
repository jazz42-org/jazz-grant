// Otto per mille della Chiesa Valdese: un bando ordinario all'anno (gennaio) per enti senza scopo di lucro, progetti sociali,
// sanitari, culturali e ambientali in Italia e all'estero. Le date stanno negli articoli che annunciano il bando: si leggono
// gli ultimi 5 articoli con "bando" dall'API REST di WordPress. robots.txt vieta solo /wp-admin/. 1 richiesta al giorno.
import { scarica, bandoWp, dateIt } from './_comune.mjs';

export const nome = 'otto-per-mille-valdese';
export const ogniOre = 24;
const API = 'https://www.ottopermillevaldese.org/wp-json/wp/v2/posts?search=bando&per_page=5&_fields=id,link,title,content,date';

export function converti(x, oggi) {
  const b = bandoWp(x, oggi, { fonte: nome, ente: 'Chiesa Evangelica Valdese, Otto per mille' });
  if (!b) return null;
  // "Il bando sarà aperto dal 7 gennaio 2027": prima di quella data è in arrivo
  const apre = dateIt(b.descrizione.match(/aperto dal [^.;]{0,40}/i)?.[0] || '')[0];
  return apre && apre > oggi ? { ...b, apertura: apre, stato: 'in-arrivo' } : b;
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const lista = await scarica(API, { json: true });
  if (!Array.isArray(lista)) throw new Error('Otto per mille valdese: formato inatteso');
  return lista.map(x => converti(x, oggi)).filter(Boolean);
}
