// Documenti dell'ente da allegare alle risposte. L'AI ne propone solo tra quelli chiesti e mai personali o amministrativi; una persona può allegarne altri.
import fs from 'node:fs';
import path from 'node:path';
import { schema, tutti, uno, esegui, json, daJson } from './db.mjs';
import { collegamentiDi } from './google.mjs';
import { byteDi, cartellaBrain } from './brain/ingest.mjs';
import { radici } from './brain/cerca.mjs';
import { pifDi, nomeFile } from './brain/pif-ente.mjs';

export const MAX_ALLEGATI = 10 * 1024 * 1024;
// Gli allegati presi dal computer restano con l'email, fuori dai documenti dell'ente. Tra gli allegati il loro id è "c" e il numero.
schema(`CREATE TABLE IF NOT EXISTS posta_file (id INTEGER PRIMARY KEY, posta_id INTEGER NOT NULL REFERENCES posta(id) ON DELETE CASCADE, nome TEXT NOT NULL, dati BLOB NOT NULL)`);
const RISERVATI = /password|credenzial|iban|passaport|passport|carta d.identit|identity card|codice fiscale|curriculum|\bcv\b/i;
// Parole che stanno in ogni email: da sole non dicono quale documento serve.
const COMUNI = /^(you|our|yo|with|from|this|that|have|plea|send|could|would|project|progett|create|crea|how|and|the|for|per|con|del|dell|nostr|vostr|docum|allegat|attach|email|europ|erasmus|partner)/;
const CAMPI = 'id, org_id, titolo, percorso, categoria, fonte, rif, mime, modificato, dimensione, pif_nome';

const brainDi = d => cartellaBrain(uno('SELECT slug FROM organizzazioni WHERE id = ?', d.org_id).slug);
// Alcuni documenti sono solo testo: il file è rimasto sul computer da cui si è importato.
export const conFile = d => d.fonte === 'drive' ? collegamentiDi(d.org_id, 'drive').length > 0 : fs.existsSync(d.fonte === 'locale' ? d.rif : path.join(brainDi(d), 'originali', d.percorso));
const pulito = d => ({ id: d.id, nome: nomeFile(d), titolo: d.titolo, disponibile: conFile(d) && (d.dimensione || 0) <= MAX_ALLEGATI });

// Quelli che l'AI può proporre: il PIF attuale dell'ente (mai uno vecchio o di un partner) e i documenti il cui titolo ha parole dell'email.
export function allegabili(org, testo) {
  const cercate = radici(testo).filter(w => !COMUNI.test(w)), pif = pifDi(org), suoi = new Set(pif.map(d => d.id));
  const altri = tutti(`SELECT ${CAMPI} FROM documenti WHERE org_id = ? AND stato = 'letto' AND doppione_di IS NULL AND categoria NOT IN ('persone', 'amministrazione', 'partner')`, org.id)
    .filter(d => !RISERVATI.test(d.titolo + ' ' + d.percorso))
    .filter(d => !suoi.has(d.id) && !/\bpif\b/i.test(d.titolo + ' ' + nomeFile(d)))
    .map(d => ({ d, punti: cercate.filter(w => (d.titolo || '').toLowerCase().includes(w)).length })).filter(x => x.punti > 0)
    .sort((a, b) => b.punti - a.punti || String(b.d.modificato).localeCompare(String(a.d.modificato)))
    .slice(0, 40).map(x => x.d);
  // L'anno scelto da una persona vale come conferma: solo allora il nome non si controlla.
  return [...pif.slice(0, 1).filter(d => d.pif_anno || !RISERVATI.test(d.titolo + ' ' + d.percorso)), ...altri].filter(d => pulito(d).disponibile).slice(0, 15);
}
export const elencoAllegabili = lista => lista.map((d, i) => `${i + 1}. ${d.attuale ? `PIF attuale dell'ente, ${d.anno}: ` : ''}${d.titolo} (file ${nomeFile(d)}${d.modificato ? ', del ' + d.modificato.slice(0, 10) : ''})`).join('\n');

// Ricerca a mano: tutti i documenti dell'ente, anche quelli che l'AI non propone.
export function cercaAllegabili(org, q) {
  const w = [...new Set([...radici(q), ...(q.toLowerCase().match(/[\p{L}\d]+/gu) || []).filter(x => x.length > 1 && x.length < 4)])]; if (!w.length) return []; // anche le sigle: PIF, CV
  const attuale = pifDi(org)[0]?.id ?? 0;
  const t = "(coalesce(titolo, '') || ' ' || percorso)";
  return tutti(`SELECT ${CAMPI}, ${w.map(() => `(${t} LIKE ?)`).join(' + ')} AS punti FROM documenti WHERE org_id = ? AND stato != 'sparito' AND doppione_di IS NULL AND punti > 0 ORDER BY id = ? DESC, punti DESC, modificato DESC LIMIT 12`, ...w.map(x => `%${x}%`), org.id, attuale).map(d => ({ ...pulito(d), attuale: d.id === attuale }));
}
// Cambia il PIF attuale: le bozze non ancora inviate che avevano quello di prima passano al nuovo.
export function aggiornaPifNelleBozze(org, prima) {
  const ora = pifDi(org)[0];
  if (!prima || !ora || ora.id === prima || !pulito(ora).disponibile) return 0;
  const bozze = tutti("SELECT id, file FROM posta WHERE org_id = ? AND stato = 'bozza' AND file IS NOT NULL", org.id).filter(p => fileDi(p).some(f => f.id === prima));
  for (const p of bozze) esegui('UPDATE posta SET file = ? WHERE id = ?', json(fileDi(p).filter(f => f.id !== ora.id).map(f => f.id === prima ? { id: ora.id, nome: nomeFile(ora) } : f)), p.id);
  return bozze.length;
}
const DAL_COMPUTER = /^c(\d+)$/;
export const documento = (orgId, id) => DAL_COMPUTER.test(id) ? uno(`SELECT 'c' || f.id AS id, p.org_id, f.id AS rif, f.nome AS titolo, f.nome AS percorso, 'computer' AS fonte, length(f.dati) AS dimensione FROM posta_file f JOIN posta p ON p.id = f.posta_id WHERE f.id = ? AND p.org_id = ?`, Number(id.slice(1)), orgId) : uno(`SELECT ${CAMPI} FROM documenti WHERE id = ? AND org_id = ?`, Number(id) || 0, orgId);
export const fileDi = p => Array.isArray(p.file) ? p.file : daJson(p.file, []);

const errore = (stato, msg) => Object.assign(new Error(msg), { stato });
export const bytes = async d => Buffer.from(d.fonte === 'computer' ? uno('SELECT dati FROM posta_file WHERE id = ?', d.rif).dati : await byteDi(d, brainDi(d)));
export function allegaDalComputer(p, nome, buf) {
  const pulita = String(nome || '').replace(/[\u0000-\u001f"\\/<>]/g, ' ').trim().slice(-150);
  if (!pulita || !Buffer.isBuffer(buf) || !buf.length) throw errore(400, 'Il file è vuoto o senza nome');
  const lista = fileDi(p), pesi = lista.reduce((n, f) => n + (documento(p.org_id, f.id)?.dimensione || 0), buf.length);
  if (lista.length >= 10) throw errore(409, 'Al massimo 10 allegati');
  if (pesi > MAX_ALLEGATI) throw errore(413, 'Gli allegati superano i 10 MB in tutto');
  const id = 'c' + esegui('INSERT INTO posta_file (posta_id, nome, dati) VALUES (?, ?, ?)', p.id, pulita, buf).lastInsertRowid;
  esegui('UPDATE posta SET file = ? WHERE id = ?', json([...lista, { id, nome: pulita }]), p.id);
}
// I file che nessuna email allega più si eliminano.
export const pulisciFile = () => esegui("DELETE FROM posta_file WHERE NOT EXISTS (SELECT 1 FROM posta p, json_each(p.file) j WHERE p.id = posta_file.posta_id AND json_extract(j.value, '$.id') = 'c' || posta_file.id)");
// Se un allegato non si legge, l'email non parte: meglio fermarsi che mandarla senza.
export async function leggiAllegati(p) {
  const lista = [];
  for (const { id, nome } of fileDi(p)) {
    const d = documento(p.org_id, id);
    if (!d) throw errore(409, `L'allegato ${nome} non c'è più: toglilo e riprova`);
    try { lista.push({ filename: nome, content: await bytes(d) }); }
    catch (e) { console.error('[posta] allegato', id, e.message); throw errore(409, `Non riesco ad aprire l'allegato ${nome}: toglilo o ricarica il documento`); }
  }
  if (lista.reduce((n, a) => n + a.content.length, 0) > MAX_ALLEGATI) throw errore(413, 'Gli allegati superano i 10 MB in tutto');
  return lista;
}
