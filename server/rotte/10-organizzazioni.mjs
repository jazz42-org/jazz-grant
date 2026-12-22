import fs from 'node:fs';
import path from 'node:path';
import { db, schema, tutti, uno, esegui, json, daJson, slug, DATI } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { canaliDi, eliminaCanale } from '../canali.mjs';
import { collegamentiDi, scollega } from '../google.mjs';
import { pifDi } from '../brain/pif-ente.mjs';
import { authAttiva, orgDi, registra } from '../auth.mjs';

const tabelle = () => tutti("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").map(t => t.name);
const conOrg = () => tabelle().filter(t => tutti(`PRAGMA table_info(${t})`).some(c => c.name === 'org_id'));
const TABELLA_ORG = `CREATE TABLE IF NOT EXISTS organizzazioni (
  id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL,
  tipo TEXT, citta TEXT, regione TEXT, paese TEXT DEFAULT 'IT', sito TEXT,
  oid TEXT, pic TEXT, descrizione TEXT,
  settori TEXT, target TEXT, temi TEXT,      -- liste JSON
  profilo TEXT,                               -- JSON libero: numeri, esperienza, note
  creata TEXT DEFAULT (date('now')), aggiornata TEXT DEFAULT (date('now'))
)`;
// Migrazione 2026-12-18: id AUTOINCREMENT, così un'organizzazione nuova non riprende mai l'id di una cancellata
// (e con lui assegnazioni, inviti, progetti o scadenze rimasti indietro). Ricostruzione della tabella senza
// attivare i CASCADE, poi il contatore parte dall'id più alto mai visto in ogni tabella con org_id.
const sqlOrg = uno("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'organizzazioni'")?.sql;
if (sqlOrg && !/AUTOINCREMENT/i.test(sqlOrg)) {
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.exec('BEGIN');
    db.exec(sqlOrg.replace(/CREATE TABLE "?organizzazioni"?/, 'CREATE TABLE organizzazioni_nuova').replace(/id INTEGER PRIMARY KEY/, 'id INTEGER PRIMARY KEY AUTOINCREMENT'));
    db.exec('INSERT INTO organizzazioni_nuova SELECT * FROM organizzazioni; DROP TABLE organizzazioni; ALTER TABLE organizzazioni_nuova RENAME TO organizzazioni');
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; } finally { db.exec('PRAGMA foreign_keys = ON'); }
} else if (!sqlOrg) schema(TABELLA_ORG);
{
  const massimo = Math.max(0, uno('SELECT MAX(id) AS m FROM organizzazioni').m || 0, ...conOrg().map(t => uno(`SELECT MAX(org_id) AS m FROM ${t}`).m || 0));
  const seq = uno("SELECT seq FROM sqlite_sequence WHERE name = 'organizzazioni'")?.seq;
  if (seq == null) esegui("INSERT INTO sqlite_sequence (name, seq) VALUES ('organizzazioni', ?)", massimo);
  else if (seq < massimo) esegui("UPDATE sqlite_sequence SET seq = ? WHERE name = 'organizzazioni'", massimo);
}

if (!tutti('PRAGMA table_info(organizzazioni)').some(c => c.name === 'archiviata')) esegui('ALTER TABLE organizzazioni ADD COLUMN archiviata INTEGER NOT NULL DEFAULT 0');
if (!tutti('PRAGMA table_info(organizzazioni)').some(c => c.name === 'risposta_auto')) esegui('ALTER TABLE organizzazioni ADD COLUMN risposta_auto TEXT'); // JSON, vedi posta.mjs
if (!tutti('PRAGMA table_info(organizzazioni)').some(c => c.name === 'lingue_posta')) esegui('ALTER TABLE organizzazioni ADD COLUMN lingue_posta TEXT'); // JSON, la predefinita per prima

export const CAMPI_ORG = ['nome', 'tipo', 'citta', 'regione', 'paese', 'sito', 'oid', 'pic', 'descrizione'];
export const LISTE_ORG = ['settori', 'target', 'temi'];
export const cartellaOrg = s => path.join(DATI, 'org', s);

// Il sito si incolla come viene: senza https:// si aggiunge. Vale solo un indirizzo web, perché diventa un link.
export function pulisciSito(v) {
  v = String(v ?? '').trim();
  if (!v) return null;
  try { const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(v) ? v : 'https://' + v); if (/^https?:$/.test(u.protocol) && /[^.]\.[a-z0-9-]{2,}$/i.test(u.hostname)) return u.href; } catch {}
  throw new Errore(400, 'Il sito non è un indirizzo valido, per esempio www.associazione.it');
}

export const leggiOrg = row => row && {
  ...row, ...Object.fromEntries(LISTE_ORG.map(k => [k, daJson(row[k], [])])), profilo: daJson(row.profilo, {}),
};
export const orgDa = id => {
  if (id == null || id === '') throw new Errore(400, "Scegli prima un'organizzazione");
  const o = leggiOrg(uno('SELECT * FROM organizzazioni WHERE id = ? OR slug = ?', id, id));
  if (!o) throw new Errore(404, 'Organizzazione non trovata');
  return o;
};

// Ognuno vede solo le sue (l'admin tutte); le archiviate solo con ?archiviate=1.
r('GET', '/api/organizzazioni', ({ req, query }) => {
  const mie = orgDi(req.utente);
  return tutti(`SELECT * FROM organizzazioni ${query.archiviate ? '' : 'WHERE archiviata = 0'} ORDER BY nome`)
    .filter(o => !mie || mie.includes(o.id)).map(o => ({ ...leggiOrg(o), pif_anno: pifDi(o)[0]?.anno ?? null }));
});
r('GET', '/api/organizzazioni/:id', ({ params }) => orgDa(params.id));

r('POST', '/api/organizzazioni', async ({ req, corpo }) => {
  const b = await corpo();
  if (!b.nome?.trim()) throw new Errore(400, 'Il nome è obbligatorio');
  b.sito = pulisciSito(b.sito);
  let s = slug(b.nome), n = 2;
  while (uno('SELECT 1 FROM organizzazioni WHERE slug = ?', s)) s = slug(b.nome) + '-' + n++;
  esegui(`INSERT INTO organizzazioni (slug, ${CAMPI_ORG.join(',')}, ${LISTE_ORG.join(',')}, profilo) VALUES (?, ${CAMPI_ORG.map(() => '?').join(',')}, ?, ?, ?, ?)`,
    s, ...CAMPI_ORG.map(k => b[k] ?? null), ...LISTE_ORG.map(k => json(b[k] || [])), json(b.profilo || {}));
  fs.mkdirSync(path.join(cartellaOrg(s), 'brain'), { recursive: true });
  registra(req.utente, 'Organizzazione creata', b.nome.trim());
  return orgDa(s);
});

r('PATCH', '/api/organizzazioni/:id', async ({ req, params, corpo }) => {
  const o = orgDa(params.id), b = { ...await corpo() };
  if ('sito' in b) b.sito = pulisciSito(b.sito);
  if ('nome' in b && !String(b.nome || '').trim()) throw new Errore(400, 'Il nome è obbligatorio');
  if ('archiviata' in b) { // archiviare nasconde dal selettore, non cancella nulla
    if (authAttiva() && req.utente?.ruolo !== 'admin') throw new Errore(403, "Solo un amministratore archivia le organizzazioni");
    esegui('UPDATE organizzazioni SET archiviata = ? WHERE id = ?', b.archiviata ? 1 : 0, o.id);
    registra(req.utente, b.archiviata ? 'Organizzazione archiviata' : 'Organizzazione riattivata', o.nome);
  }
  const set = [], val = [];
  for (const k of CAMPI_ORG) if (k in b) { set.push(`${k} = ?`); val.push(b[k]); }
  for (const k of LISTE_ORG) if (k in b) { set.push(`${k} = ?`); val.push(json(b[k])); }
  if ('profilo' in b) { set.push('profilo = ?'); val.push(json({ ...o.profilo, ...b.profilo })); }
  if (set.length) esegui(`UPDATE organizzazioni SET ${set.join(', ')}, aggiornata = date('now') WHERE id = ?`, ...val, o.id);
  return orgDa(o.id);
});

// Eliminare toglie tutto: righe, chiavi dei collegamenti e documenti copiati qui. Gli originali su Drive e nelle cartelle del computer restano.
// Si conferma scrivendo il nome. Per nascondere senza perdere niente c'è l'archivio.
r('DELETE', '/api/organizzazioni/:id', async ({ req, params, corpo }) => {
  const o = orgDa(params.id);
  if (String((await corpo()).nome || '').trim() !== o.nome.trim()) throw new Errore(400, "Per eliminarla scrivi il nome dell'organizzazione, identico");
  for (const c of canaliDi(o.id)) eliminaCanale(c);
  for (const c of collegamentiDi(o.id, null)) await scollega(c);
  registra(req.utente, 'Organizzazione eliminata', o.nome);
  esegui('DELETE FROM utenti_org WHERE org_id = ?', o.id);
  // gli inviti ancora aperti perdono l'organizzazione cancellata (l'id comunque non torna: AUTOINCREMENT)
  for (const i of tutti('SELECT id, org FROM inviti WHERE usato IS NULL'))
    if (daJson(i.org, []).includes(o.id)) esegui('UPDATE inviti SET org = ? WHERE id = ?', json(daJson(i.org, []).filter(x => x !== o.id)), i.id);
  db.exec('BEGIN');
  try {
    // le tabelle figlie senza CASCADE, poi tutte quelle con org_id, infine l'organizzazione
    for (const [t, k, madre] of [['invii', 'ricerca_id', 'ricerche'], ['sezioni', 'progetto_id', 'progetti'], ['valutazioni', 'progetto_id', 'progetti']])
      if (tabelle().includes(t)) esegui(`DELETE FROM ${t} WHERE ${k} IN (SELECT id FROM ${madre} WHERE org_id = ?)`, o.id);
    for (const t of conOrg()) esegui(`DELETE FROM ${t} WHERE org_id = ?`, o.id);
    esegui('DELETE FROM organizzazioni WHERE id = ?', o.id);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  fs.rmSync(cartellaOrg(o.slug), { recursive: true, force: true });
  return { ok: true };
});
