// Fondazione con il Sud: bandi e iniziative per il terzo settore nelle regioni del Sud. WordPress con l'API REST pubblica
// (/wp-json/wp/v2/bando, tassonomia territorio); la tassonomia stato_bando è vuota, quindi la scadenza si legge nel testo
// ("entro il 28 maggio 2026", "fino al 30 settembre 2026"). Una richiesta al giorno.
import { scarica, testo, entita, scadenzaDa, REGIONI } from './_comune.mjs';

export const nome = 'fondazione-con-il-sud';
export const ogniOre = 24;
const API = 'https://www.fondazioneconilsud.it/wp-json/wp/v2/bando?per_page=30&_fields=id,link,title,content,excerpt,date,class_list';

export { scadenzaDa };

export function converti(x, oggi) {
  const corpo = testo(x.content?.rendered);
  const scadenza = scadenzaDa(corpo);
  if (!scadenza || scadenza < oggi) return null;   // senza un termine leggibile non si può dire che sia aperto
  const classi = Object.values(x.class_list || {});
  const regioni = REGIONI.filter(r => classi.includes('territorio-' + r.toLowerCase().replace(/[^a-z]+/g, '-')));
  return {
    id: nome + ':' + x.id, fonte: nome, programma: 'Fondazioni', azione: null, settore: null, titolo: entita(x.title?.rendered).trim(),
    ente: 'Fondazione con il Sud', url: x.link, apertura: x.date?.slice(0, 10) || null, scadenza, scadenza_ora: null, stato: 'aperto',
    territorio: regioni.length === 1 ? regioni[0] : 'IT', beneficiari: ['Enti del terzo settore'],
    importo_min: null, importo_max: null, dotazione: null, forma: 'contributo', descrizione: corpo.slice(0, 4000),
    livello: regioni.length === 1 ? 'regionale' : 'nazionale', ente_tipo: 'Fondazione', regioni,
    natura: ['Associazione/ETS'], forme: ['Fondo perduto'], dati: {},
  };
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const lista = await scarica(API, { json: true });
  if (!Array.isArray(lista)) throw new Error('Fondazione con il Sud: formato inatteso');
  return lista.map(x => converti(x, oggi)).filter(Boolean);
}
