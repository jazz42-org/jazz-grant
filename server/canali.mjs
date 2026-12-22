// Canali di un ente: Telegram, WhatsApp, Slack. Avvisano di messaggi da approvare e scadenze vicine. Su Telegram e WhatsApp i messaggi
// che le persone scrivono al bot o al numero arrivano anche in Inbox (messaggi.mjs).
// Nel db c'è solo cosa è collegato; token e indirizzi segreti stanno in dati/canali/<id>.json, leggibili solo dal server.
import { messaggioJazz } from './avvisi.mjs';
import { L } from './lingua.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { schema, tutti, uno, esegui, json, daJson, oggi, DATI } from './db.mjs';
import { lavoro } from './lavori.mjs';
import { baseUrl } from './alert/email.mjs';
import './scadenze.mjs';

schema(`CREATE TABLE IF NOT EXISTS canali (id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, nome TEXT NOT NULL, dati TEXT, pronto INTEGER NOT NULL DEFAULT 0, errore TEXT, creato TEXT DEFAULT (date('now')));
CREATE TABLE IF NOT EXISTS avvisi_mandati (chiave TEXT PRIMARY KEY, quando TEXT DEFAULT (date('now')))`);

const errore = (stato, msg) => Object.assign(new Error(msg), { stato });
const fileDi = id => path.join(DATI, 'canali', id + '.json');
const segreti = id => JSON.parse(fs.readFileSync(fileDi(id), 'utf8'));
const riga = c => c && { ...c, dati: daJson(c.dati, {}), pronto: Boolean(c.pronto) };
export const canaliDi = orgId => tutti('SELECT * FROM canali WHERE org_id = ? ORDER BY tipo, id', orgId).map(riga);
export function canale(orgId, id) { const c = riga(uno('SELECT * FROM canali WHERE id = ? AND org_id = ?', Number(id) || 0, orgId)); if (!c) throw errore(404, 'Canale non trovato'); return c; }

async function chiama(nome, url, dati, headers = {}) {
  let r;
  try { r = await fetch(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(20_000), headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(dati) }); }
  catch { throw errore(502, nome + ' non risponde: riprova tra poco'); } // il messaggio originale può contenere l'indirizzo con il token
  const t = await r.text(), d = (() => { try { return JSON.parse(t); } catch { return {}; } })();
  if (!r.ok) throw errore(502, `${nome}: ${d.description || d.error?.message || t.slice(0, 120) || r.status}`);
  return d;
}
const telegram = (token, metodo, dati = {}) => chiama('Telegram', `https://api.telegram.org/bot${token}/${metodo}`, dati).then(d => d.result);

const TIPI = {
  telegram: {
    async crea({ token }) {
      if (!/^\d+:[\w-]{30,}$/.test(token || '')) throw errore(400, 'Il token di BotFather ha questa forma: numeri, due punti, lettere');
      const bot = await telegram(token, 'getMe');
      return { nome: '@' + bot.username, segreti: { token }, dati: { bot: bot.username, codice: crypto.randomBytes(8).toString('hex') } };
    },
    // Vale solo la chat che ha aperto il link con il codice: chi trova il bot per caso non riceve niente.
    async conferma(c, s) {
      const m = (await telegram(s.token, 'getUpdates', { allowed_updates: ['message'] })).map(u => u.message).filter(m => m?.text?.trim() === '/start ' + c.dati.codice || m?.text?.trim() === `/start@${c.dati.bot} ${c.dati.codice}`).at(-1);
      if (!m) throw errore(409, 'Non vedo ancora il messaggio: apri il link, premi Avvia su Telegram e riprova');
      return { chat: m.chat.id, con: m.chat.title || m.chat.first_name || '' };
    },
    // I messaggi nuovi scritti al bot. offset: ciò che è già stato letto, Telegram non lo ridà.
    novita: (c, s) => telegram(s.token, 'getUpdates', { allowed_updates: ['message'], ...(c.dati.offset ? { offset: c.dati.offset } : {}) }),
    risponde: (c, s, a, testo) => telegram(s.token, 'sendMessage', { chat_id: a, text: testo }),
    manda: (c, s, testo) => telegram(s.token, 'sendMessage', { chat_id: c.dati.chat, text: testo, link_preview_options: { is_disabled: true } }),
  },
  // WhatsApp Business (Cloud API di Meta): fuori dalle conversazioni aperte si possono mandare solo modelli approvati, con un testo variabile.
  whatsapp: {
    async crea({ token, telefono_id, numero, modello, lingua, segreto }) {
      numero = String(numero || '').replace(/[^\d]/g, '');
      if (!token?.trim() || !/^\d{5,20}$/.test(telefono_id || '')) throw errore(400, "Servono il token e l'ID del numero, dalla pagina WhatsApp della tua app Meta");
      if (!/^\d{8,15}$/.test(numero)) throw errore(400, 'Scrivi il numero con il prefisso internazionale, per esempio 39333…');
      if (!/^[a-z0-9_]{1,512}$/.test(modello || '') || !/^[a-z]{2}(_[A-Z]{2})?$/.test(lingua || '')) throw errore(400, 'Servono il nome del modello approvato e la sua lingua, per esempio it');
      return { nome: '+' + numero, segreti: { token: token.trim(), ...(segreto?.trim() ? { segreto: segreto.trim() } : {}) },
        dati: { telefono_id, numero, modello, lingua, ...(segreto?.trim() ? { verifica: crypto.randomBytes(16).toString('hex') } : {}) }, pronto: true };
    },
    // Testo libero: Meta lo accetta solo entro 24 ore dall'ultimo messaggio di quella persona.
    risponde: (c, s, a, testo) => chiama('WhatsApp', `https://graph.facebook.com/v26.0/${c.dati.telefono_id}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: a, type: 'text', text: { body: testo } }, { authorization: 'Bearer ' + s.token }),
    manda: (c, s, testo) => chiama('WhatsApp', `https://graph.facebook.com/v26.0/${c.dati.telefono_id}/messages`, { messaging_product: 'whatsapp', recipient_type: 'individual', to: c.dati.numero, type: 'template',
      template: { name: c.dati.modello, language: { code: c.dati.lingua }, components: [{ type: 'body', parameters: [{ type: 'text', text: testo.replace(/\s*\n\s*/g, '. ').slice(0, 900) }] }] } }, { authorization: 'Bearer ' + s.token }),
  },
  slack: {
    async crea({ webhook, nome }) {
      if (!/^https:\/\/hooks\.slack\.com\/services\/[\w/]+$/.test(webhook || '')) throw errore(400, "L'indirizzo del webhook comincia con https://hooks.slack.com/services/");
      return { nome: String(nome || '').trim().slice(0, 80) || 'Slack', segreti: { webhook }, dati: {}, pronto: true };
    },
    manda: (c, s, testo) => chiama('Slack', s.webhook, { text: testo.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;') }),
  },
};

// messaggi: ciò che le persone scrivono lì arriva in Inbox
const AVVISI = ['posta', 'scadenze', 'messaggi'];
export const canaliInbox = () => tutti('SELECT * FROM canali WHERE pronto = 1').map(riga).filter(c => TIPI[c.tipo].risponde && c.dati.avvisi?.includes('messaggi') && (c.tipo !== 'whatsapp' || c.dati.verifica));
export const novita = c => TIPI[c.tipo].novita(c, segreti(c.id));
export const segnaLetti = (c, offset) => esegui("UPDATE canali SET dati = json_set(dati, '$.offset', ?), errore = NULL WHERE id = ?", offset, c.id);
export const segnaErroreCanale = (c, msg) => esegui('UPDATE canali SET errore = ? WHERE id = ?', String(msg).slice(0, 300), c.id);
export const rispondiCanale = (c, a, testo) => TIPI[c.tipo].risponde(c, segreti(c.id), a, testo);
// La firma di Meta sul messaggio così com'è arrivato.
export function firmaValida(c, grezzo, firma) {
  const chiave = segreti(c.id).segreto; if (!chiave) return false;
  const attesa = Buffer.from('sha256=' + crypto.createHmac('sha256', chiave).update(grezzo).digest('hex')), data = Buffer.from(String(firma || ''));
  return attesa.length === data.length && crypto.timingSafeEqual(attesa, data);
}

export async function creaCanale(orgId, b) {
  if (!Object.hasOwn(TIPI, b.tipo)) throw errore(400, 'Canale sconosciuto');
  const x = await TIPI[b.tipo].crea(b);
  const id = Number(esegui('INSERT INTO canali (org_id, tipo, nome, dati, pronto) VALUES (?, ?, ?, ?, ?)', orgId, b.tipo, x.nome, json({ ...x.dati, avvisi: b.tipo === 'slack' ? ['posta', 'scadenze'] : AVVISI }), x.pronto ? 1 : 0).lastInsertRowid);
  fs.mkdirSync(path.join(DATI, 'canali'), { recursive: true, mode: 0o700 });
  fs.writeFileSync(fileDi(id), JSON.stringify(x.segreti), { mode: 0o600 });
  return canale(orgId, id);
}
export async function confermaCanale(c) {
  if (c.pronto) return c;
  const nuovi = await TIPI[c.tipo].conferma(c, segreti(c.id));
  esegui('UPDATE canali SET dati = ?, pronto = 1, errore = NULL WHERE id = ?', json({ ...c.dati, ...nuovi }), c.id);
  return canale(c.org_id, c.id);
}
export const scegliAvvisi = (c, avvisi) => esegui('UPDATE canali SET dati = ? WHERE id = ?', json({ ...c.dati, avvisi: AVVISI.filter(a => avvisi.includes(a)) }), c.id);
export function eliminaCanale(c) { esegui('DELETE FROM canali WHERE id = ?', c.id); fs.rmSync(fileDi(c.id), { force: true }); }
export async function manda(c, testo) {
  if (!c.pronto) throw errore(409, 'Finisci prima il collegamento');
  try { await TIPI[c.tipo].manda(c, segreti(c.id), testo.slice(0, 3500)); esegui('UPDATE canali SET errore = NULL WHERE id = ?', c.id); }
  catch (e) { esegui('UPDATE canali SET errore = ? WHERE id = ?', String(e.message).slice(0, 300), c.id); throw e; }
}
// Un avviso che non parte non ferma il lavoro che lo ha generato: l'errore si legge nei Collegamenti.
export async function avvisa(orgId, tipo, testo) {
  for (const c of canaliDi(orgId)) if (c.pronto && c.dati.avvisi?.includes(tipo)) await manda(c, testo).catch(e => console.error('[canali]', c.id, e.message));
}

// Scadenze: un avviso a 7 giorni, uno il giorno prima e uno il giorno stesso, dalle 8 ora di Roma.
export async function giroScadenze(adesso = new Date()) {
  if (Number(adesso.toLocaleString('en-GB', { timeZone: 'Europe/Rome', hour: '2-digit', hour12: false })) < 8) return;
  for (const s of tutti(`SELECT s.id, s.org_id, s.titolo, s.data, s.ora, o.nome AS org, julianday(s.data) - julianday(?) AS giorni FROM scadenze s JOIN organizzazioni o ON o.id = s.org_id
    WHERE s.fatta = 0 AND o.archiviata = 0 AND s.data IN (?, date(?, '+1 day'), date(?, '+7 days')) `, oggi(), oggi(), oggi(), oggi())) {
    if (!esegui('INSERT OR IGNORE INTO avvisi_mandati (chiave) VALUES (?)', `scadenza:${s.id}:${s.data}:${s.giorni}`).changes) continue;
    const quando = (s.giorni === 0 ? L('oggi') : s.giorni === 1 ? L('domani') : L('tra 7 giorni')) + (s.ora ? L` alle ${s.ora}` : '');
    messaggioJazz({ org_id: s.org_id, tipo: 'scadenza', titolo: L`Scade ${quando}: ${s.titolo}`, link: '/scadenze?vista=elenco' });
    await avvisa(s.org_id, 'scadenze', `${L`${s.org}, scade ${quando}: ${s.titolo}`}\n${baseUrl()}/scadenze?vista=elenco`);
  }
}
lavoro('Avvisi sulle scadenze', 30, giroScadenze);
