// Google Drive in sola lettura: import senza copie su disco e rilettura periodica delle cartelle scelte.
// Account e permessi stanno in ../google.mjs; ogni ente può avere più Drive collegati.
import { schema, tutti, uno, esegui, json, daJson } from '../db.mjs';
import { collegamentiDi, collegamento, gapi as chiama, migraDrive } from '../google.mjs';
import { lavoro } from '../lavori.mjs';
import { registra, sveglia } from './ingest.mjs';

const CARTELLA = 'application/vnd.google-apps.folder', SCORCIATOIA = 'application/vnd.google-apps.shortcut';
// I file Google si esportano nel formato Office equivalente.
const ESPORTA = {
  'application/vnd.google-apps.document': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'docx'],
  'application/vnd.google-apps.spreadsheet': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'xlsx'],
  'application/vnd.google-apps.presentation': ['application/vnd.openxmlformats-officedocument.presentationml.presentation', 'pptx'],
};
// Le cartelle da rileggere da sole. rif = id della cartella; 'root' = tutto il Drive dell'account.
schema(`CREATE TABLE IF NOT EXISTS drive_fonti (
  id INTEGER PRIMARY KEY, collegamento_id INTEGER NOT NULL REFERENCES collegamenti(id) ON DELETE CASCADE,
  rif TEXT NOT NULL, nome TEXT, ultima TEXT, esito TEXT, UNIQUE (collegamento_id, rif))`);

const errore = (stato, msg) => Object.assign(new Error(msg), { stato });
const gapi = (c, percorso, params, grezzo) => chiama(c, 'drive/v3/' + percorso, { params, grezzo });

// Dal link di una cartella (o dal solo ID) all'ID.
export function idCartella(link) {
  const s = String(link || '').trim();
  const m = s.match(/\/folders\/([\w-]{10,})/) || s.match(/[?&]id=([\w-]{10,})/) || s.match(/^([\w-]{10,})$/);
  return m?.[1] || null;
}

const CAMPI = 'id,name,mimeType,size,modifiedTime,webViewLink,shortcutDetails';
async function elenca(c, q) {
  const out = [];
  let pageToken;
  do {
    const d = await gapi(c, 'files', { q, fields: `nextPageToken,files(${CAMPI})`, pageSize: 1000, supportsAllDrives: true, includeItemsFromAllDrives: true, ...(pageToken ? { pageToken } : {}) });
    out.push(...d.files);
    pageToken = d.nextPageToken;
  } while (pageToken);
  return out;
}

// Visita ricorsiva: le cartelle si aprono, le scorciatoie si seguono fino al file o alla cartella di destinazione.
async function visita(c, file, base, avanz, visti = new Set()) {
  const out = [];
  for (let f of file) {
    if (f.mimeType === SCORCIATOIA) {
      const t = await gapi(c, 'files/' + f.shortcutDetails.targetId, { fields: CAMPI, supportsAllDrives: true }).catch(() => null);
      if (!t) continue;
      f = { ...t, name: f.name };
    }
    if (visti.has(f.id)) continue;
    visti.add(f.id);
    if (f.mimeType === CARTELLA) {
      avanz.cartelle++;
      out.push(...await visita(c, await elenca(c, `'${f.id}' in parents and trashed = false`), base + f.name + '/', avanz, visti));
    } else { out.push({ f, percorso: base + f.name }); avanz.trovati++; }
  }
  return out;
}

const avanzamenti = new Map(); // slug org -> stato dell'ultimo import
export const avanzamento = slugOrg => avanzamenti.get(slugOrg) || null;

function registraTutti(org, elenco, avanz) {
  for (const { f, percorso } of elenco) {
    const esp = ESPORTA[f.mimeType];
    // I file Google senza formato Office (moduli, disegni) prendono un'estensione che il brain registra senza leggerla.
    const nome = esp ? (percorso.toLowerCase().endsWith('.' + esp[1]) ? percorso : percorso + '.' + esp[1])
      : f.mimeType.startsWith('application/vnd.google-apps.') ? percorso + '.google' : percorso;
    const esito = registra(org, { fonte: 'drive', rif: f.id, link: f.webViewLink, mime: f.mimeType,
      dimensione: Number(f.size) || 0, modificato: f.modifiedTime, percorso: 'Google Drive/' + nome });
    avanz[{ nuovo: 'nuovi', modificato: 'modificati', invariato: 'invariati' }[esito]]++;
  }
}

// Avvia un import in sottofondo; l'interfaccia segue l'avanzamento. Restituisce anche la promessa, per il giro periodico.
function avvia(org, descrizione, lavoro) {
  if (avanzamenti.get(org.slug)?.fase === 'elenco') throw errore(409, 'C\'è già un import da Drive in corso per questa organizzazione');
  const avanz = { fase: 'elenco', descrizione, cartelle: 0, trovati: 0, nuovi: 0, modificati: 0, invariati: 0, errore: null, inizio: new Date().toISOString() };
  avanzamenti.set(org.slug, avanz);
  const fine = lavoro(avanz).then(elenco => { registraTutti(org, elenco, avanz); avanz.fase = 'fatto'; sveglia(); })
    .catch(e => { avanz.fase = 'errore'; avanz.errore = e.message; });
  return { avanz, fine };
}

const driveDi = (org, id) => {
  const c = id ? [collegamento(org.id, id)].filter(x => x.servizio === 'drive') : collegamentiDi(org.id, 'drive');
  if (!c.length) throw errore(401, 'Nessun Google Drive collegato a questa organizzazione');
  return c;
};
// Prova i Drive collegati uno dopo l'altro: vince il primo che vede il file.
async function conIlPrimo(lista, fn) {
  let ultimo;
  for (const c of lista) try { return await fn(c); } catch (e) { ultimo = e; }
  throw ultimo;
}

// Legge una cartella (o tutto il Drive con rif = 'root') e la ricorda: il giro periodico la rilegge.
function leggiFonte(org, lista, rif, descrizione) {
  return avvia(org, descrizione, async avanz => {
    const { c, cartella } = await conIlPrimo(lista, async c => ({ c, cartella: await gapi(c, 'files/' + rif, { fields: CAMPI, supportsAllDrives: true }) }));
    esegui('INSERT OR IGNORE INTO drive_fonti (collegamento_id, rif, nome) VALUES (?, ?, ?)', c.id, rif, rif === 'root' ? 'Tutto il Drive' : cartella.name);
    const elenco = await visita(c, [cartella], '', avanz);
    esegui('UPDATE drive_fonti SET ultima = ?, esito = ? WHERE collegamento_id = ? AND rif = ?', new Date().toISOString(), json({ file: elenco.length }), c.id, rif);
    return elenco;
  });
}
export function importaCartella(org, { link, tutto, collegamento: id }) {
  const rif = tutto ? 'root' : idCartella(link);
  if (!rif) throw errore(400, 'Link non riconosciuto: incolla il link di una cartella di Drive (…/folders/…)');
  if (tutto && !id) throw errore(400, 'Scegli quale Drive leggere');
  return leggiFonte(org, driveDi(org, id), rif, tutto ? 'tutto il Drive' : 'cartella').avanz;
}

export function importaCondivisi(org, email) {
  email = String(email || '').trim().toLowerCase();
  if (!/^[^\s@'\\]+@[^\s@'\\]+\.[a-z]{2,}$/.test(email)) throw errore(400, 'Scrivi un indirizzo email valido');
  const lista = driveDi(org);
  return avvia(org, 'condivisi da ' + email, async avanz => {
    const tutti = [];
    for (const c of lista) tutti.push(...await visita(c, await elenca(c, `sharedWithMe and '${email}' in owners and trashed = false`), 'condivisi da ' + email + '/', avanz));
    return tutti;
  }).avanz;
}

export const fontiDi = orgId => tutti(`SELECT f.*, c.email FROM drive_fonti f JOIN collegamenti c ON c.id = f.collegamento_id WHERE c.org_id = ? ORDER BY f.nome`, orgId)
  .map(f => ({ ...f, esito: daJson(f.esito, {}) }));
export function togliFonte(orgId, id) {
  if (!esegui('DELETE FROM drive_fonti WHERE id = ? AND collegamento_id IN (SELECT id FROM collegamenti WHERE org_id = ?)', Number(id) || 0, orgId).changes) throw errore(404, 'Cartella non trovata');
}

// Scarica (o esporta) un file in memoria: niente su disco.
export async function scaricaDrive(orgId, id, mime) {
  const esp = ESPORTA[mime];
  const r = await conIlPrimo(driveDi({ id: orgId }), c => esp ? gapi(c, `files/${id}/export`, { mimeType: esp[0] }, true) : gapi(c, 'files/' + id, { alt: 'media', supportsAllDrives: true }, true));
  if (Number(r.headers.get('content-length')) > 50 * 1024 * 1024) throw new Error('File oltre i 50 MB');
  return Buffer.from(await r.arrayBuffer());
}

// Dopo un ricollegamento, i documenti fermi per l'accesso scaduto tornano in coda.
export function riprendi(orgId) {
  esegui(`UPDATE documenti SET stato = 'in-coda', errore = NULL WHERE org_id = ? AND fonte = 'drive' AND stato = 'errore' AND (errore LIKE '%ricollega%' OR errore LIKE 'Nessun Google Drive%')`, orgId);
  sveglia();
}

// Ogni 6 ore si rileggono le cartelle scelte: entrano solo i file nuovi o modificati, uno alla volta nella coda.
lavoro('drive', 6 * 60, async () => {
  for (const f of tutti('SELECT f.rif, f.nome, f.collegamento_id, o.id AS org_id, o.slug, o.nome AS org FROM drive_fonti f JOIN collegamenti c ON c.id = f.collegamento_id JOIN organizzazioni o ON o.id = c.org_id ORDER BY f.id')) {
    const org = { id: f.org_id, slug: f.slug, nome: f.org };
    try { const { avanz, fine } = leggiFonte(org, driveDi(org, f.collegamento_id), f.rif, f.nome || 'cartella'); await fine; if (avanz.errore) console.error('[drive]', f.slug, avanz.errore); }
    catch (e) { console.error('[drive]', f.slug, e.message); }
  }
});
export { migraDrive };
