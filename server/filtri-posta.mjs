// Chi non entra in Posta: un elenco già pronto di servizi che mandano notifiche e promozioni, più ciò che ogni ente aggiunge o toglie.
// Nel database ci sono solo le differenze dall'elenco. Ciò che non entra finisce tra le Scartate, con il motivo.
import { schema, tutti, esegui } from './db.mjs';

schema(`CREATE TABLE IF NOT EXISTS posta_filtri (
  org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL,   -- blocca | ammetti | spento (un gruppo dell'elenco che l'ente vuole ricevere)
  valore TEXT NOT NULL, -- indirizzo, dominio o parola dell'oggetto; per "spento" il nome del gruppo
  PRIMARY KEY (org_id, tipo, valore))`);

// Vince il primo gruppo che corrisponde: i documenti condivisi stanno prima di Google, così si possono riaccendere da soli.
export const GRUPPI = [
  ['Google Drive, documenti condivisi', ['drive-shares-dm-noreply@google.com', 'drive-shares-noreply@google.com', 'docs.google.com']],
  ['Google', ['google.com', 'youtube.com']],
  ['Microsoft', ['microsoft.com', 'microsoftonline.com', 'office.com', 'office365.com', 'skype.com']],
  ['Apple', ['apple.com', 'itunes.com']],
  ['Amazon', ['amazon.it', 'amazon.com', 'amazon.de', 'amazon.fr', 'amazon.es', 'amazon.co.uk', 'primevideo.com', 'audible.it']],
  ['Facebook e Instagram', ['facebookmail.com', 'facebook.com', 'instagram.com', 'meta.com']],
  ['LinkedIn', ['linkedin.com']],
  ['TikTok, X e Pinterest', ['tiktok.com', 'x.com', 'twitter.com', 'pinterest.com']],
  ['Booking', ['booking.com']],
  ['Airbnb', ['airbnb.com', 'airbnb.it']],
  ['eDreams, Kiwi e Volagratis', ['edreams.com', 'edreams.it', 'kiwi.com', 'volagratis.com', 'lastminute.com']],
  ['FlixBus e Uber', ['flixbus.com', 'flixbus.it', 'uber.com']],
  ['eBay, Temu, Shein e Zalando', ['ebay.it', 'ebay.com', 'temu.com', 'temuemail.com', 'shein.com', 'sheinemail.com', 'zalando.it', 'zalando.com']],
  ['Netflix e Spotify', ['netflix.com', 'spotify.com']],
  ['Adobe e Canva', ['adobe.com', 'canva.com']],
  ['Indeed e InfoJobs', ['indeed.com', 'infojobs.it']],
];

export const indirizzoDi = da => (String(da || '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).at(-1)?.toLowerCase() || '';
const eDominio = v => /^[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}$/.test(v), eIndirizzo = v => /^[^\s@]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(v);
function corrisponde(v, indirizzo, oggetto) {
  if (eIndirizzo(v)) return indirizzo === v;
  const d = indirizzo.split('@')[1] || '';
  if (eDominio(v)) return d === v || d.endsWith('.' + v);
  return new RegExp('(?<![\\p{L}\\d])' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(?![\\p{L}\\d])', 'iu').test(oggetto || '');
}

export const pulisci = v => { v = String(v || '').trim().toLowerCase().replace(/^@/, ''); return v.length >= 2 && v.length <= 200 ? v : null; };
export const regoleDi = orgId => { const r = { blocca: [], ammetti: [], spento: [] }; for (const x of tutti('SELECT tipo, valore FROM posta_filtri WHERE org_id = ? ORDER BY valore', orgId)) r[x.tipo]?.push(x.valore); return r; };
export const togliRegola = (orgId, tipo, valore) => esegui('DELETE FROM posta_filtri WHERE org_id = ? AND tipo = ? AND valore = ?', orgId, tipo, valore);
export function aggiungiRegola(orgId, tipo, valore) {
  if (tipo !== 'spento') togliRegola(orgId, tipo === 'blocca' ? 'ammetti' : 'blocca', valore);
  esegui('INSERT OR IGNORE INTO posta_filtri (org_id, tipo, valore) VALUES (?, ?, ?)', orgId, tipo, valore);
}

// 'ammessa' (scelta da una persona), 'mittente' o 'parola' (non entra), null (decide il resto).
export function filtra({ da, oggetto }, orgId) {
  const r = regoleDi(orgId), indirizzo = indirizzoDi(da), vale = v => corrisponde(v, indirizzo, oggetto);
  const parola = v => !eIndirizzo(v) && !eDominio(v);
  if (r.blocca.some(v => parola(v) && vale(v))) return 'parola';
  if (r.ammetti.some(vale)) return 'ammessa';
  if (r.blocca.some(vale)) return 'mittente';
  const gruppo = GRUPPI.find(([, domini]) => domini.some(vale));
  return gruppo && !r.spento.includes(gruppo[0]) ? 'mittente' : null;
}

// Una regola nuova vale anche per le email già arrivate e ancora senza risposta.
export function applicaFiltri(orgId) {
  let n = 0;
  for (const p of tutti("SELECT id, da, oggetto FROM posta WHERE org_id = ? AND stato IN ('attesa', 'bozza', 'nessuna')", orgId)) {
    const f = filtra(p, orgId);
    if (f === 'mittente' || f === 'parola') { esegui("UPDATE posta SET stato = 'scartata', motivo = ?, controllata = 0 WHERE id = ?", f, p.id); n++; }
  }
  return n;
}
