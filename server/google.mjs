// Collegamenti a Google e a Microsoft (Outlook) per organizzazione: ogni ente collega i suoi account, anche più di uno, un servizio alla volta.
// Nel db c'è solo chi è collegato; il refresh token sta in dati/google/<id>.json, leggibile solo dal server (anche per Microsoft: la cartella ha il nome storico).
import { messaggioJazz } from './avvisi.mjs';
import { L } from './lingua.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { schema, tutti, uno, esegui, json, daJson, DATI } from './db.mjs';

const S = 'https://www.googleapis.com/auth/';
export const SERVIZI = {
  drive: { nome: 'Google Drive', scope: [S + 'drive.readonly'] },
  calendario: { nome: 'Google Calendar', scope: [S + 'calendar.events.readonly', S + 'calendar.app.created'] }, // legge gli eventi, scrive solo nel calendario che crea
  posta: { nome: 'Gmail', scope: [S + 'gmail.readonly', S + 'gmail.compose'] }, // gmail.compose: bozze, e invio solo dopo "Approva e invia"
  // Mail.ReadWrite: leggere e mettere le bozze; Mail.Send: invio solo dopo "Approva e invia". Vale per Outlook.com e Microsoft 365.
  outlook: { nome: 'Outlook', scope: ['Mail.ReadWrite', 'Mail.Send'], fornitore: 'microsoft' },
  // La PEC non ha OAuth: si collega con indirizzo e password (pec.mjs), che stanno dove stanno i token.
  pec: { nome: 'PEC', scope: [], fornitore: 'pec' },
};
const FORNITORI = {
  google: { nome: 'Google', auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', api: 'https://www.googleapis.com/',
    id: 'GOOGLE_CLIENT_ID', segreto: 'GOOGLE_CLIENT_SECRET', scope: ['openid', 'email'], extra: { access_type: 'offline', prompt: 'consent select_account' } },
  microsoft: { nome: 'Microsoft', auth: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize', token: 'https://login.microsoftonline.com/common/oauth2/v2.0/token',
    api: 'https://graph.microsoft.com/v1.0/', id: 'MICROSOFT_CLIENT_ID', segreto: 'MICROSOFT_CLIENT_SECRET', scope: ['openid', 'email', 'profile', 'offline_access', 'User.Read'], extra: { prompt: 'select_account' } },
};
export const fornitore = servizio => SERVIZI[servizio]?.fornitore || 'google';
// Microsoft scrive i permessi dati a volte per esteso (https://graph.microsoft.com/Mail.Send), a volte no, e senza badare alle maiuscole.
const permesso = s => s.replace('https://graph.microsoft.com/', '').toLowerCase();

schema(`CREATE TABLE IF NOT EXISTS collegamenti (
  id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  servizio TEXT NOT NULL, email TEXT NOT NULL, dati TEXT, errore TEXT, creato TEXT DEFAULT (date('now')),
  UNIQUE (org_id, servizio, email))`);

const errore = (stato, msg, altro) => Object.assign(new Error(msg), { stato, ...altro });
const CARTELLA = path.join(DATI, 'google');
const fileDi = id => path.join(CARTELLA, id + '.json');
// Il segreto di un collegamento: il refresh token (Google, Microsoft) o la password (PEC). Il campo si chiama refresh_token per tutti.
export const leggiToken = id => { try { return JSON.parse(fs.readFileSync(fileDi(id), 'utf8')).refresh_token; } catch { return null; } };
export function scriviToken(id, refresh_token) {
  fs.mkdirSync(CARTELLA, { recursive: true, mode: 0o700 });
  fs.writeFileSync(fileDi(id), JSON.stringify({ refresh_token }), { mode: 0o600 });
}

const riga = c => c && { ...c, dati: daJson(c.dati, {}) };
export const collegamentiDi = (orgId, servizio) => tutti('SELECT * FROM collegamenti WHERE org_id = ? AND (? IS NULL OR servizio = ?) ORDER BY servizio, id', orgId, servizio ?? null, servizio ?? null).map(riga);
export const collegamentiTutti = servizio => tutti('SELECT * FROM collegamenti WHERE servizio = ? ORDER BY id', servizio).map(riga);
export function collegamento(orgId, id) {
  const c = riga(uno('SELECT * FROM collegamenti WHERE id = ? AND org_id = ?', Number(id) || 0, orgId));
  if (!c) throw errore(404, 'Collegamento non trovato');
  return c;
}
export const salvaDati = (c, dati) => { c.dati = { ...c.dati, ...dati }; esegui('UPDATE collegamenti SET dati = ? WHERE id = ?', json(c.dati), c.id); };
export function segnaErrore(c, msg) {
  const daRifare = x => String(x || '').includes(RICOLLEGA), prima = uno('SELECT errore FROM collegamenti WHERE id = ?', c.id)?.errore;
  esegui('UPDATE collegamenti SET errore = ? WHERE id = ?', msg ? String(msg).slice(0, 300) : null, c.id);
  if (daRifare(msg) && !daRifare(prima)) messaggioJazz({ org_id: c.org_id, tipo: 'collegamento', titolo: L`${SERVIZI[c.servizio].nome} va ricollegato`, testo: L`${c.email}: l'accesso è scaduto o è stato revocato. Finché non si ricollega, JazzGrant non lo legge.`, link: '/impostazioni?sezione=collegamenti' });
}

export const configurato = (f = 'google') => Boolean(process.env[FORNITORI[f].id] && process.env[FORNITORI[f].segreto]);
// Il percorso si chiama ancora "drive" perché è già registrato nel client Google: vale per tutti i servizi.
export const redirect = () => (process.env.JG_URL || `http://localhost:${process.env.PORT || 5190}`).replace(/\/$/, '') + '/api/drive/callback';

const stati = new Map(); // state OAuth -> chi ha chiesto cosa
// orgs: gli enti a cui servirà l'account. Un solo consenso su Google vale per tutti.
export function urlAutorizzazione(orgs, servizio, utenteId = null) {
  if (!SERVIZI[servizio]) throw errore(404, 'Servizio sconosciuto');
  const f = FORNITORI[fornitore(servizio)];
  if (!configurato(fornitore(servizio))) throw errore(503, `${f.nome} non configurato: aggiungi il client OAuth in Impostazioni, Integrazioni`);
  for (const [k, v] of stati) if (v.scade < Date.now()) stati.delete(k);
  const s = crypto.randomBytes(16).toString('hex');
  stati.set(s, { orgs: [orgs].flat(), servizio, utenteId, scade: Date.now() + 15 * 60e3 });
  return f.auth + '?' + new URLSearchParams({
    client_id: process.env[f.id], redirect_uri: redirect(), response_type: 'code',
    scope: [...f.scope, ...SERVIZI[servizio].scope].join(' '), ...f.extra, state: s,
  });
}

async function token(params, nomeF = 'google') {
  const f = FORNITORI[nomeF];
  const r = await fetch(f.token, { method: 'POST', signal: AbortSignal.timeout(20_000), body: new URLSearchParams({
    client_id: process.env[f.id], client_secret: process.env[f.segreto], ...params }) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw errore(502, `${f.nome}: ` + (d.error_description || d.error || r.status), { google: d.error });
  return d;
}

// Ritorno da Google. utenteId: chi sta usando il browser ora, deve essere chi ha premuto "Collega".
export async function callback({ code, state, error }, utenteId = null) {
  const da = stati.get(state); stati.delete(state);
  if (!da || da.scade < Date.now() || da.utenteId !== utenteId) throw errore(400, 'Richiesta di collegamento scaduta: riprova da JazzGrant');
  const nomeF = fornitore(da.servizio), f = FORNITORI[nomeF];
  if (error) throw errore(400, error === 'access_denied' ? `Accesso negato su ${f.nome}` : `${f.nome}: ` + error);
  const d = await token({ grant_type: 'authorization_code', code, redirect_uri: redirect() }, nomeF);
  const dati = new Set(String(d.scope || '').split(' ').map(permesso));
  if (SERVIZI[da.servizio].scope.some(s => !dati.has(permesso(s)))) throw errore(400, `Manca un permesso: ricollega e lascia spuntate tutte le caselle che ${f.nome} mostra`);
  if (!d.refresh_token) throw errore(502, nomeF === 'google' ? 'Google non ha dato un accesso duraturo: togli JazzGrant da myaccount.google.com/permissions e ricollega' : 'Microsoft non ha dato un accesso duraturo: ricollega');
  // L'id_token arriva direttamente dal fornitore in HTTPS: basta leggerlo. Microsoft a volte non dà email, ma sempre il nome di accesso.
  const io = JSON.parse(Buffer.from(String(d.id_token).split('.')[1], 'base64url').toString());
  const email = String(io.email || io.preferred_username || '').toLowerCase();
  if (!email.includes('@')) throw errore(502, `${f.nome} non ha detto l'indirizzo dell'account: ricollega`);
  // Solo gli enti scelti da chi collega: un account con la stessa email in un altro ente non si tocca (l'email di Microsoft non è sempre verificata).
  const scelti = c => c.email === email && da.orgs.map(Number).includes(Number(c.org_id));
  const tutta = collegamentiTutti(da.servizio).some(c => scelti(c) && c.dati?.tutta);
  for (const o of da.orgs) esegui('INSERT OR IGNORE INTO collegamenti (org_id, servizio, email, dati) VALUES (?, ?, ?, ?)', o, da.servizio, email, tutta ? json({ tutta }) : null);
  for (const c of collegamentiTutti(da.servizio).filter(scelti)) {
    scriviToken(c.id, d.refresh_token); segnaErrore(c, null);
    accessi.set(c.id, { token: d.access_token, scade: Date.now() + d.expires_in * 1000 });
  }
  return { ...da, email };
}

// Lo stesso account per un altro ente, senza ripassare da Google.
// Quali righe sono la stessa casella. Google verifica l'email, quindi basta quella; per Outlook e PEC l'email è solo un'etichetta:
// conta anche il segreto, così chi scrive l'indirizzo di un altro ente non si unisce alla sua casella.
export const gruppo = c => [c.servizio, c.email, fornitore(c.servizio) === 'google' ? '' : crypto.createHash('sha256').update(leggiToken(c.id) || String(c.id)).digest('hex')].join(' ');

export function estendi(c, orgId) {
  const t = leggiToken(c.id);
  if (!t || c.errore === RICOLLEGA) throw errore(409, `${c.email}: ${RICOLLEGA}`);
  const dati = { ...(c.dati?.tutta ? { tutta: true } : {}), ...(c.dati?.pec ? { pec: c.dati.pec } : {}) }; // la PEC si porta dietro i server
  esegui('INSERT OR IGNORE INTO collegamenti (org_id, servizio, email, dati) VALUES (?, ?, ?, ?)', orgId, c.servizio, c.email, Object.keys(dati).length ? json(dati) : null);
  scriviToken(uno('SELECT id FROM collegamenti WHERE org_id = ? AND servizio = ? AND email = ?', orgId, c.servizio, c.email).id, t);
}

export async function scollega(c) {
  const t = leggiToken(c.id);
  esegui('DELETE FROM collegamenti WHERE id = ?', c.id);
  fs.rmSync(fileDi(c.id), { force: true }); accessi.delete(c.id);
  // Google revoca tutto l'account in una volta: si fa solo se nessun altro ente o servizio lo usa ancora.
  // Microsoft non ha un indirizzo per revocare: il permesso si toglie da account.microsoft.com, e il token qui è già cancellato.
  if (t && fornitore(c.servizio) === 'google' && !tutti('SELECT servizio FROM collegamenti WHERE email = ?', c.email).some(x => fornitore(x.servizio) === 'google'))
    await fetch('https://oauth2.googleapis.com/revoke', { method: 'POST', body: new URLSearchParams({ token: t }), signal: AbortSignal.timeout(10_000) }).catch(() => {});
}

const accessi = new Map(); // id collegamento -> token di accesso in memoria
const RICOLLEGA = 'Collegamento scaduto o revocato: ricollega';
async function tokenAccesso(c) {
  const a = accessi.get(c.id);
  if (a && Date.now() < a.scade - 60_000) return a.token;
  const refresh_token = leggiToken(c.id);
  if (!refresh_token) { segnaErrore(c, RICOLLEGA); throw errore(401, `${SERVIZI[c.servizio].nome} (${c.email}). ${RICOLLEGA}`); }
  try {
    const d = await token({ grant_type: 'refresh_token', refresh_token }, fornitore(c.servizio));
    // Microsoft lo cambia a ogni rinnovo: passa a tutte le righe che avevano lo stesso, così restano la stessa casella (gruppo).
    if (d.refresh_token && d.refresh_token !== refresh_token) for (const x of collegamentiTutti(c.servizio).filter(x => x.email === c.email && leggiToken(x.id) === refresh_token)) scriviToken(x.id, d.refresh_token);
    accessi.set(c.id, { token: d.access_token, scade: Date.now() + d.expires_in * 1000 });
    return d.access_token;
  } catch (e) {
    if (e.google !== 'invalid_grant') throw e; // Google irraggiungibile: il collegamento resta buono
    segnaErrore(c, RICOLLEGA);
    throw errore(401, `${SERVIZI[c.servizio].nome} (${c.email}). ${RICOLLEGA}`);
  }
}

// Una chiamata alle API di Google (o di Microsoft Graph, per Outlook) con l'account collegato. e.google = codice HTTP dato dal fornitore.
// testo: un corpo già pronto che non è JSON (Outlook: l'email in MIME, in base64).
export async function gapi(c, url, { params = {}, metodo = 'GET', dati, testo, grezzo = false } = {}) {
  const q = new URLSearchParams(params).toString(), ms = fornitore(c.servizio) === 'microsoft';
  const r = await fetch(`${FORNITORI[fornitore(c.servizio)].api}${url}${q ? '?' + q : ''}`, { method: metodo, signal: AbortSignal.timeout(120_000),
    headers: { authorization: 'Bearer ' + await tokenAccesso(c), ...(dati ? { 'content-type': 'application/json' } : testo ? { 'content-type': 'text/plain' } : {}),
      ...(ms ? { prefer: 'IdType="ImmutableId"' } : {}) }, // codici che non cambiano quando l'email si sposta di cartella
    body: dati ? JSON.stringify(dati) : testo });
  if (!r.ok) {
    const d = await r.json().catch(() => ({}));
    throw errore(r.status === 404 ? 404 : 502, `${SERVIZI[c.servizio].nome}: ${d.error?.message || r.status}`, { google: r.status });
  }
  return grezzo ? r : [202, 204].includes(r.status) ? null : r.json(); // 202: Outlook ha preso l'email da inviare, senza risposta
}

// Migrazione 2026-12-19: il collegamento unico a Drive (dati/drive-token.json) diventa uno per ogni ente che ha documenti da Drive.
const VECCHIO = path.join(DATI, 'drive-token.json');
export function migraDrive() {
  if (!fs.existsSync(VECCHIO)) return;
  fs.mkdirSync(CARTELLA, { recursive: true, mode: 0o700 });
  const t = JSON.parse(fs.readFileSync(VECCHIO, 'utf8'));
  if (t.refresh_token) for (const { org_id } of tutti("SELECT DISTINCT org_id FROM documenti WHERE fonte = 'drive'")) {
    esegui("INSERT OR IGNORE INTO collegamenti (org_id, servizio, email) VALUES (?, 'drive', ?)", org_id, t.email || 'account Google');
    scriviToken(uno("SELECT id FROM collegamenti WHERE org_id = ? AND servizio = 'drive' AND email = ?", org_id, t.email || 'account Google').id, t.refresh_token);
  }
  fs.renameSync(VECCHIO, path.join(CARTELLA, 'prima-della-migrazione.json'));
}
