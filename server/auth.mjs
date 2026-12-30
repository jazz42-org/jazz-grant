// Accesso multiutente: utenti, sessioni con cookie, inviti monouso. Solo node:crypto, nessuna dipendenza.
import crypto from 'node:crypto';
import net from 'node:net';
import { db, schema, tutti, uno, esegui, json, daJson } from './db.mjs';
import { supabaseAttivo, accediAccount, creaAccount, cambiaPasswordAccount, idAccount } from './supabase.mjs';

schema(`CREATE TABLE IF NOT EXISTS utenti (
  id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ruolo TEXT NOT NULL DEFAULT 'membro',
  hash TEXT NOT NULL, attivo INTEGER NOT NULL DEFAULT 1, creato TEXT NOT NULL, ultimo_accesso TEXT);
CREATE TABLE IF NOT EXISTS sessioni (hash TEXT PRIMARY KEY, utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE, scade INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS inviti (
  id INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, email TEXT NOT NULL, ruolo TEXT NOT NULL,
  creato_da INTEGER REFERENCES utenti(id), creato TEXT NOT NULL, scade INTEGER NOT NULL, usato TEXT);`);

// Migrazione impostazioni (2026-12-18): colonne nuove e accesso per organizzazione.
const colonne = t => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);
const aggiungi = (t, c, tipo) => { if (!colonne(t).includes(c)) esegui(`ALTER TABLE ${t} ADD COLUMN ${c} ${tipo}`); };
aggiungi('sessioni', 'creata', 'TEXT'); aggiungi('sessioni', 'ultimo_uso', 'TEXT'); aggiungi('sessioni', 'dispositivo', 'TEXT');
aggiungi('utenti', 'account', 'TEXT'); // id in Supabase Auth: se c'è, la password sta solo lì
aggiungi('inviti', 'org', 'TEXT'); // JSON: id delle organizzazioni assegnate
const primaVolta = !uno("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'utenti_org'");
schema(`CREATE TABLE IF NOT EXISTS utenti_org (utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE, org_id INTEGER NOT NULL, PRIMARY KEY (utente_id, org_id));
CREATE TABLE IF NOT EXISTS preferenze (utente_id INTEGER PRIMARY KEY, dati TEXT NOT NULL); -- 0 = istanza locale senza login
CREATE TABLE IF NOT EXISTS registro (id INTEGER PRIMARY KEY, quando TEXT NOT NULL, chi TEXT, azione TEXT NOT NULL, dettaglio TEXT);`);
// Il giorno del deploy nessuno perde l'accesso: i membri esistenti ricevono tutte le organizzazioni.
if (primaVolta && uno("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'organizzazioni'")) {
  esegui("INSERT OR IGNORE INTO utenti_org (utente_id, org_id) SELECT u.id, o.id FROM utenti u, organizzazioni o WHERE u.ruolo != 'admin'");
  // anche gli inviti già mandati: chi li accetta dopo il deploy vede quello che avrebbe visto prima
  esegui("UPDATE inviti SET org = (SELECT json_group_array(id) FROM organizzazioni) WHERE org IS NULL AND usato IS NULL AND ruolo != 'admin'");
}

export const COOKIE = 'jg_sessione';
export const DURATA_SESSIONE = 30 * 864e5; // con "Resta connesso"
export const DURATA_BREVE = 12 * 36e5; // senza: finché il browser è aperto, al massimo 12 ore
export const DURATA_REIMPOSTA = 36e5;
export const DURATA_INVITO = 7 * 864e5;
export const PASSWORD_MIN = 12;
export const RUOLI = ['admin', 'membro', 'lettore'];

// In produzione il login è sempre attivo; in locale lo accende JG_AUTH=on.
export const authAttiva = () => process.argv.includes('--produzione') || process.env.JG_AUTH === 'on';

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
const ora = () => new Date().toISOString();
export const nuovoToken = () => crypto.randomBytes(32).toString('base64url');
export const normaEmail = e => String(e || '').trim().toLowerCase();
const emailValida = e => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e);

// --- Password: scrypt con sale casuale, formato "scrypt$sale$hash" ---
export function hashPassword(password) {
  const sale = crypto.randomBytes(16);
  return `scrypt$${sale.toString('hex')}$${crypto.scryptSync(password, sale, 64).toString('hex')}`;
}
export function verificaPassword(password, salvato) {
  const [tipo, sale, hash] = String(salvato || '').split('$');
  if (tipo !== 'scrypt' || !sale || !hash) return false;
  const atteso = Buffer.from(hash, 'hex');
  if (atteso.length !== 64) return false;
  return crypto.timingSafeEqual(crypto.scryptSync(String(password), Buffer.from(sale, 'hex'), 64), atteso);
}
const FINTO = hashPassword(nuovoToken()); // per rispondere con gli stessi tempi quando l'email non esiste

export function controllaPassword(p) {
  if (typeof p !== 'string' || p.length < PASSWORD_MIN) return `La password deve avere almeno ${PASSWORD_MIN} caratteri`;
  if (supabaseAttivo() && Buffer.byteLength(p) > 72) return 'La password è troppo lunga (massimo 72 caratteri)'; // limite di Supabase
  if (p.length > 200) return 'La password è troppo lunga (massimo 200 caratteri)';
  return null;
}

// --- Utenti ---
export const ciSonoUtenti = () => Boolean(uno('SELECT 1 FROM utenti LIMIT 1'));
export const pubblico = u => u && ({ id: u.id, email: u.email, nome: u.nome, ruolo: u.ruolo, attivo: Boolean(u.attivo), creato: u.creato, ultimo_accesso: u.ultimo_accesso });

export function creaUtente({ email, nome, ruolo, password }) {
  email = normaEmail(email); nome = String(nome || '').trim();
  if (!emailValida(email)) throw errore(400, 'Scrivi un indirizzo email valido');
  if (!nome) throw errore(400, 'Scrivi il nome');
  if (!RUOLI.includes(ruolo)) throw errore(400, 'Ruolo sconosciuto');
  const e = controllaPassword(password); if (e) throw errore(400, e);
  if (uno('SELECT 1 FROM utenti WHERE email = ?', email)) throw errore(409, 'Esiste già un utente con questa email');
  const { lastInsertRowid } = esegui('INSERT INTO utenti (email, nome, ruolo, hash, creato) VALUES (?, ?, ?, ?, ?)', email, nome, ruolo, hashPassword(password), ora());
  return uno('SELECT * FROM utenti WHERE id = ?', lastInsertRowid);
}

export function verificaCredenziali(email, password) {
  const u = uno('SELECT * FROM utenti WHERE email = ?', normaEmail(email));
  const ok = verificaPassword(password, u?.hash || FINTO);
  return ok && u?.attivo ? u : null;
}

// Da qui la password passa a Supabase e quella locale si cancella.
const collega = (u, account) => esegui("UPDATE utenti SET account = ?, hash = '' WHERE id = ?", account, u.id);

// Login con l'account Jazz. Chi ha ancora la password locale passa a Supabase al primo accesso, senza accorgersene.
export async function accedi(email, password) {
  if (!supabaseAttivo()) return verificaCredenziali(email, password);
  email = normaEmail(email);
  const u = uno('SELECT * FROM utenti WHERE email = ?', email);
  const account = await accediAccount(email, password);
  if (account) { // l'account esiste, ma in JazzGrant entra solo chi è stato invitato qui
    if (!u?.attivo || (u.account && u.account !== account)) return null;
    if (!u.account) collega(u, account);
    return u;
  }
  if (u?.account || !verificaCredenziali(email, password)) return null;
  const nuovo = await creaAccount(email, password, u.nome);
  if (!nuovo) return null; // ha già un account Jazz con un'altra password: vale quella
  collega(u, nuovo);
  return u;
}

// --- Sessioni: nel db solo l'hash del token ---
export function apriSessione(utenteId, adesso = Date.now(), dispositivo = null, resta = true) {
  const token = nuovoToken();
  esegui('DELETE FROM sessioni WHERE scade < ?', adesso);
  esegui('INSERT INTO sessioni (hash, utente_id, scade, creata, ultimo_uso, dispositivo) VALUES (?, ?, ?, ?, ?, ?)', sha(token), utenteId, adesso + (resta ? DURATA_SESSIONE : DURATA_BREVE), ora(), ora(), dispositivo);
  esegui('UPDATE utenti SET ultimo_accesso = ? WHERE id = ?', ora(), utenteId);
  return token;
}
export const chiudiSessione = token => token && esegui('DELETE FROM sessioni WHERE hash = ?', sha(token));
export const chiudiSessioniDi = (utenteId, tranneToken) => esegui('DELETE FROM sessioni WHERE utente_id = ? AND hash != ?', utenteId, tranneToken ? sha(tranneToken) : '');
// Chi amministra vede quelle di tutti, gli altri solo le proprie. L'ultimo uso si segna ogni 5 minuti: "ora" vuol dire negli ultimi 10.
export const sessioniPer = (utente, token) => tutti(`SELECT s.rowid AS id, s.hash, s.creata, s.ultimo_uso, s.dispositivo, s.utente_id, u.nome, u.email FROM sessioni s JOIN utenti u ON u.id = s.utente_id
  WHERE s.scade > ? AND u.attivo = 1 ${utente.ruolo === 'admin' ? '' : 'AND s.utente_id = ?'} ORDER BY s.ultimo_uso DESC`, Date.now(), ...(utente.ruolo === 'admin' ? [] : [utente.id]))
  .map(({ hash, utente_id, ...s }) => ({ ...s, mia: utente_id === utente.id, ora: Date.parse(s.ultimo_uso) > Date.now() - 10 * 60e3, questa: hash === sha(token || '') }));

// "Chrome su Windows": basta per riconoscere un dispositivo, niente librerie.
export function dispositivo(ua = '') {
  const b = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : /curl|node/i.test(ua) ? 'Programma' : 'Browser';
  const s = /Windows/.test(ua) ? 'Windows' : /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : '';
  return s ? `${b} su ${s}` : b;
}

export async function cambiaPassword(utente, vecchia, nuova, token) {
  const { hash, account } = uno('SELECT hash, account FROM utenti WHERE id = ?', utente.id);
  if (account && !supabaseAttivo()) throw errore(503, 'La password è nel servizio degli account, che non è configurato');
  const giusta = account ? await accediAccount(utente.email, String(vecchia || '')) === account : verificaPassword(vecchia, hash);
  if (!giusta) throw errore(400, 'La password attuale non è giusta');
  const e = controllaPassword(nuova); if (e) throw errore(400, e);
  if (account) await cambiaPasswordAccount(account, nuova);
  else esegui('UPDATE utenti SET hash = ? WHERE id = ?', hashPassword(nuova), utente.id);
  chiudiSessioniDi(utente.id, token); // le altre sessioni si chiudono, questa resta
}

// --- Password dimenticata: link monouso via email, un'ora. Nel db solo l'hash.
schema('CREATE TABLE IF NOT EXISTS reimposta (hash TEXT PRIMARY KEY, utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE, scade INTEGER NOT NULL)');
export function creaReimposta(email, adesso = Date.now()) { // null se l'email non è di un utente attivo
  const u = uno('SELECT * FROM utenti WHERE email = ? AND attivo = 1', normaEmail(email));
  if (!u) return null;
  const token = nuovoToken();
  esegui('DELETE FROM reimposta WHERE utente_id = ? OR scade < ?', u.id, adesso); // vale solo l'ultimo link
  esegui('INSERT INTO reimposta (hash, utente_id, scade) VALUES (?, ?, ?)', sha(token), u.id, adesso + DURATA_REIMPOSTA);
  return { token, utente: u };
}
export async function reimposta(token, nuova, adesso = Date.now()) {
  const u = uno('SELECT u.* FROM reimposta r JOIN utenti u ON u.id = r.utente_id WHERE r.hash = ? AND r.scade > ? AND u.attivo = 1', sha(String(token || '')), adesso);
  if (!u) throw errore(410, 'Questo link non vale più: è scaduto o è già stato usato. Chiedine uno nuovo.');
  const e = controllaPassword(nuova); if (e) throw errore(400, e);
  if (supabaseAttivo()) {
    const account = u.account || await creaAccount(u.email, nuova, u.nome) || await idAccount(u.email);
    if (!account) throw errore(503, 'Il servizio degli account non ha trovato il tuo account: riprova tra poco');
    await cambiaPasswordAccount(account, nuova);
    collega(u, account);
  } else if (u.account) throw errore(503, 'La password è nel servizio degli account, che non è configurato');
  else esegui('UPDATE utenti SET hash = ? WHERE id = ?', hashPassword(nuova), u.id);
  esegui('DELETE FROM reimposta WHERE utente_id = ?', u.id);
  chiudiSessioniDi(u.id);
  return u;
}

// --- Organizzazioni visibili: null = tutte (admin, o istanza senza login) ---
export const orgDi = u => (!authAttiva() || !u || u.ruolo === 'admin') ? null : tutti('SELECT org_id FROM utenti_org WHERE utente_id = ?', u.id).map(x => x.org_id);
export function assegnaOrg(utenteId, ids) {
  esegui('DELETE FROM utenti_org WHERE utente_id = ?', utenteId);
  for (const id of ids) esegui('INSERT OR IGNORE INTO utenti_org (utente_id, org_id) VALUES (?, ?)', utenteId, id);
}
export function idOrgValidi(lista) {
  if (!Array.isArray(lista)) throw errore(400, 'Le organizzazioni vanno date come elenco');
  const ids = [...new Set(lista.map(Number))];
  if (ids.some(id => !uno('SELECT 1 FROM organizzazioni WHERE id = ?', id))) throw errore(400, 'Organizzazione sconosciuta');
  return ids;
}

// --- Preferenze per utente (0 senza login) ---
export const PREFERENZE = { tema: null, org_predefinita: null, email_alert: true, email_scadenze: true, inbox_scadenze: true, primi_passi: true };
export const leggiPreferenze = id => ({ ...PREFERENZE, ...daJson(uno('SELECT dati FROM preferenze WHERE utente_id = ?', id ?? 0)?.dati, {}) });
export function salvaPreferenze(id, b) {
  const p = leggiPreferenze(id);
  if ('tema' in b) { if (!['chiaro', 'scuro', 'sistema'].includes(b.tema)) throw errore(400, 'Tema: chiaro, scuro o sistema'); p.tema = b.tema; }
  if ('org_predefinita' in b) p.org_predefinita = b.org_predefinita ? Number(b.org_predefinita) : null;
  if ('email_alert' in b) p.email_alert = Boolean(b.email_alert);
  if ('email_scadenze' in b) p.email_scadenze = Boolean(b.email_scadenze);
  if ('inbox_scadenze' in b) p.inbox_scadenze = Boolean(b.inbox_scadenze);
  if ('primi_passi' in b) p.primi_passi = Boolean(b.primi_passi);
  esegui('INSERT OR REPLACE INTO preferenze (utente_id, dati) VALUES (?, ?)', id ?? 0, json(p));
  return p;
}
// Chi ha spento gli alert email nelle preferenze: il giro delle ricerche salvate li salta.
export const emailSenzaAlert = () => new Set(tutti("SELECT u.email FROM preferenze p JOIN utenti u ON u.id = p.utente_id WHERE json_extract(p.dati, '$.email_alert') = 0").map(x => x.email));

// --- Registro attività: le ultime 500 voci di chi è entrato e le ultime 500 senza utente (accessi non riusciti compresi), contate a parte:
// chi sbaglia l'accesso tante volte non cancella il resto. ---
export function registra(utente, azione, dettaglio = null) {
  esegui('INSERT INTO registro (quando, chi, azione, dettaglio) VALUES (?, ?, ?, ?)', ora(), utente ? `${utente.nome} (${utente.email})` : null, azione, dettaglio);
  const gruppo = `chi IS ${utente ? 'NOT ' : ''}NULL`;
  esegui(`DELETE FROM registro WHERE ${gruppo} AND id <= (SELECT id FROM registro WHERE ${gruppo} ORDER BY id DESC LIMIT 1 OFFSET 500)`);
}

export function utenteDaToken(token, adesso = Date.now()) {
  if (!token) return null;
  const u = uno(`SELECT u.* FROM sessioni s JOIN utenti u ON u.id = s.utente_id WHERE s.hash = ? AND s.scade > ? AND u.attivo = 1`, sha(token), adesso) || null;
  if (u) esegui('UPDATE sessioni SET ultimo_uso = ? WHERE hash = ? AND (ultimo_uso IS NULL OR ultimo_uso < ?)', ora(), sha(token), new Date(adesso - 5 * 60e3).toISOString());
  return u;
}

export function leggiCookie(req) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? m[1] : null;
}
export const sitoHttps = () => /^https:/i.test(process.env.JG_URL || '');
const https = req => sitoHttps() || (req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https';
export function cookieSessione(req, token, resta = true) {
  const base = `${COOKIE}=${token || ''}; Path=/; HttpOnly; SameSite=Lax${https(req) ? '; Secure' : ''}`;
  if (!token) return `${base}; Max-Age=0`;
  return resta ? `${base}; Max-Age=${DURATA_SESSIONE / 1000}` : base; // senza scadenza il cookie finisce col browser
}

// --- Inviti: link monouso, 7 giorni ---
export function creaInvito({ email, ruolo, da, org = [] }, adesso = Date.now()) {
  email = normaEmail(email);
  if (!emailValida(email)) throw errore(400, 'Scrivi un indirizzo email valido');
  if (!RUOLI.includes(ruolo)) throw errore(400, 'Ruolo sconosciuto');
  if (uno('SELECT 1 FROM utenti WHERE email = ?', email)) throw errore(409, 'Questa persona ha già un account');
  org = ruolo === 'admin' ? [] : idOrgValidi(org);
  const token = nuovoToken();
  esegui('DELETE FROM inviti WHERE email = ? AND usato IS NULL', email); // un solo invito valido per email
  esegui('INSERT INTO inviti (hash, email, ruolo, creato_da, creato, scade, org) VALUES (?, ?, ?, ?, ?, ?, ?)', sha(token), email, ruolo, da ?? null, ora(), adesso + DURATA_INVITO, json(org));
  return token;
}
export function invitoValido(token, adesso = Date.now()) {
  if (!token) return null;
  return uno('SELECT * FROM inviti WHERE hash = ? AND usato IS NULL AND scade > ?', sha(token), adesso) || null;
}
export function accettaInvito(token, { nome, password }, adesso = Date.now()) {
  const inv = invitoValido(token, adesso);
  if (!inv) throw errore(410, 'Questo invito non vale più: è scaduto o è già stato usato. Chiedine uno nuovo all\'amministratore.');
  const u = creaUtente({ email: inv.email, nome, ruolo: inv.ruolo, password });
  esegui('UPDATE inviti SET usato = ? WHERE id = ?', ora(), inv.id);
  assegnaOrg(u.id, daJson(inv.org, []));
  return u;
}

// --- Primo amministratore, protetto da JG_SETUP_TOKEN ---
export function tokenSetupGiusto(dato) {
  const atteso = process.env.JG_SETUP_TOKEN || '';
  if (!atteso) throw errore(503, 'Manca JG_SETUP_TOKEN nel file .env (o nelle variabili del server): aggiungilo e riavvia');
  const a = Buffer.from(sha(atteso)), b = Buffer.from(sha(String(dato || '')));
  return crypto.timingSafeEqual(a, b);
}

// --- Limite ai tentativi di login ogni 15 minuti, nel db (resiste ai riavvii): 5 sbagliati per email+IP, 30 per IP, 50 per email ---
const FINESTRA = 15 * 60e3, MAX_TENTATIVI = 5, MAX_PER_IP = 30, MAX_PER_EMAIL = 50, RICORDO = 90 * 864e5;
schema('CREATE TABLE IF NOT EXISTS tentativi_login (chiave TEXT NOT NULL, quando INTEGER NOT NULL); CREATE INDEX IF NOT EXISTS tentativi_login_chiave ON tentativi_login (chiave)');
export function bloccato(chiave, adesso = Date.now(), max = MAX_TENTATIVI) {
  esegui('DELETE FROM tentativi_login WHERE quando <= ?', adesso - FINESTRA);
  return uno('SELECT COUNT(*) AS n FROM tentativi_login WHERE chiave = ? AND quando > ?', chiave, adesso - FINESTRA).n >= max;
}
export const segnaFallito = (chiave, adesso = Date.now()) => esegui('INSERT INTO tentativi_login (chiave, quando) VALUES (?, ?)', chiave, adesso);
export const azzeraTentativi = chiave => esegui('DELETE FROM tentativi_login WHERE chiave = ?', chiave);

// Da dove una persona è già entrata (solo l'impronta di email+IP, 90 giorni) valgono solo i suoi 5 tentativi:
// chi sbaglia apposta da altri indirizzi non le chiude l'account.
schema('CREATE TABLE IF NOT EXISTS accessi_noti (chiave TEXT PRIMARY KEY, quando INTEGER NOT NULL)');
const coppia = (email, ip) => normaEmail(email) + '|' + ip;
export function ricordaAccesso(email, ip, adesso = Date.now()) {
  esegui('DELETE FROM accessi_noti WHERE quando <= ?', adesso - RICORDO);
  esegui('INSERT OR REPLACE INTO accessi_noti (chiave, quando) VALUES (?, ?)', sha(coppia(email, ip)), adesso);
}
// Un tentativo di accesso: si conta prima di controllare la password, e si toglie se non era sbagliato. null = troppi tentativi.
export function tentativo(email, ip, adesso = Date.now()) {
  const chiave = coppia(email, ip), noto = uno('SELECT 1 FROM accessi_noti WHERE chiave = ? AND quando > ?', sha(chiave), adesso - RICORDO);
  const tetti = [[chiave, MAX_TENTATIVI], ...(noto ? [] : [['accesso-ip|' + ip, MAX_PER_IP], ['accesso-email|' + normaEmail(email), MAX_PER_EMAIL]])];
  if (tetti.some(([k, max]) => bloccato(k, adesso, max))) return null;
  const righe = tetti.map(([k]) => segnaFallito(k, adesso).lastInsertRowid);
  return { annulla: () => righe.forEach(id => esegui('DELETE FROM tentativi_login WHERE rowid = ?', id)), riuscito() { this.annulla(); azzeraTentativi(chiave); } };
}

// L'IP di chi chiama. Dietro un proxy è l'ultimo aggiunto in X-Forwarded-For, che però può scrivere chiunque: vale solo se la connessione
// arriva da un indirizzo locale o privato (Traefik in Docker, tunnel, stessa macchina). JG_PROXY=on si fida sempre, off mai.
const PRIVATO = /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|::1$|f[cd]|fe[89ab])/i;
export function ipDi(req) {
  const socket = (req.socket?.remoteAddress || '').replace(/^::ffff:/i, ''), scelta = process.env.JG_PROXY;
  const proxy = process.argv.includes('--produzione') && (scelta === 'on' || (scelta !== 'off' && PRIVATO.test(socket)));
  return rete((proxy && (req.headers['x-forwarded-for'] || '').split(',').map(s => s.trim()).filter(Boolean).at(-1)) || socket);
}
// In IPv6 una sola linea ha miliardi di indirizzi: conta la rete (/64).
function rete(ip) {
  if (!net.isIPv6(ip)) return ip;
  const [prima, dopo = ''] = ip.split('::').map(x => x.split(':').filter(Boolean));
  return [...prima, ...Array(Math.max(0, 8 - prima.length - dopo.length)).fill('0'), ...dopo].slice(0, 4).join(':');
}

// --- Chi può fare cosa: null = passa, altrimenti [stato, messaggio] ---
const LIBERI = /^\/api\/(auth\/.*|stato|ics\/[^/]+|drive\/callback|whatsapp\/\d+)\/?$/; // whatsapp: lo chiama Meta, vale la firma
const SOLO_ADMIN = /^\/api\/(utenti|inviti|registro|primi-passi)(\/|$)/;
const PROPRI = /^\/api\/(auth|io)\//; // il proprio account: anche il lettore ci scrive
const GESTIONE_ORG = /^\/api\/organizzazioni\/?$/;
const IMPORT_CATALOGO = /^\/api\/partner\/prp\/(importa|carica)\/?$/; // il catalogo pubblico dei partner lo aggiorna solo l'admin
export function negato(percorso, utente, { metodo = 'GET', query = {}, corpo = {} } = {}) {
  if (SOLO_ADMIN.test(percorso) && utente?.ruolo !== 'admin') return [403, 'Solo un amministratore gestisce utenti e inviti'];
  if (!authAttiva() || LIBERI.test(percorso)) return null;
  if (!utente) return [401, 'Accedi per continuare'];
  if (utente.ruolo === 'admin') return null;
  if (/^\/api\/integrazioni(\/|$)/.test(percorso)) return [403, 'Solo un amministratore vede le integrazioni'];
  if (metodo !== 'GET' && !PROPRI.test(percorso)) {
    if (utente.ruolo !== 'membro') return [403, 'Hai accesso in sola lettura: chiedi all\'amministratore di cambiarti ruolo'];
    if (IMPORT_CATALOGO.test(percorso)) return [403, 'Solo un amministratore aggiorna il catalogo pubblico dei partner'];
    if ((metodo === 'POST' && GESTIONE_ORG.test(percorso)) || (metodo === 'DELETE' && /^\/api\/organizzazioni\/[^/]+\/?$/.test(percorso)))
      return [403, 'Solo un amministratore crea o elimina le organizzazioni'];
  }
  const tocca = orgDellaRichiesta(percorso, query, corpo);
  if (tocca.length) { const mie = new Set(orgDi(utente)); if (tocca.some(id => !mie.has(id))) return [403, 'Non hai accesso a questa organizzazione']; }
  return null;
}

// Tutte le organizzazioni che una richiesta tocca: dal percorso, da ?org= e da "org" nel corpo JSON.
// Si cerca come fanno le rotte (id o slug, +id || 0) e anche come numero: in caso di dubbio si nega.
const PER_ID = [
  [/^\/api\/progetti\/([^/]+)/, 'SELECT org_id AS id FROM progetti WHERE id = ?'],
  [/^\/api\/rendiconti\/([^/]+)/, 'SELECT org_id AS id FROM rnd_rendiconti WHERE id = ?'],
  [/^\/api\/ricerche\/([^/]+)/, 'SELECT org_id AS id FROM ricerche WHERE id = ?'],
  [/^\/api\/partner\/([^/]+)/, 'SELECT org_id AS id FROM partner WHERE id = ?'], // catalogo pubblico: org_id NULL, passa
];
const cerca = (sql, ...p) => { try { return uno(sql, ...p)?.id; } catch { return undefined; } }; // la tabella può non esserci ancora
const orgDaValore = v => (v == null || v === '' || typeof v === 'object') ? [] : [cerca('SELECT id FROM organizzazioni WHERE id = ? OR slug = ?', v, v), Number.isFinite(Number(v)) ? cerca('SELECT id FROM organizzazioni WHERE id = ?', Number(v)) : undefined];
export function orgDellaRichiesta(percorso, query = {}, corpo = {}) {
  const ids = [...orgDaValore(query.org), ...orgDaValore(corpo?.org)];
  const m = percorso.match(/^\/api\/organizzazioni\/([^/]+)/);
  if (m) ids.push(...orgDaValore(decodeURIComponent(m[1])));
  for (const [re, sql] of PER_ID) {
    const x = percorso.match(re);
    if (x) { const v = decodeURIComponent(x[1]); ids.push(cerca(sql, v), cerca(sql, +v || 0)); }
  }
  return [...new Set(ids.filter(id => id != null))];
}

function errore(stato, msg) { return Object.assign(new Error(msg), { stato }); }
