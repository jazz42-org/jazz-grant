// Matching bando-organizzazione, ricerche salvate e digest email (immediato, giornaliero, settimanale).
import { schema, tutti, uno, esegui, json, daJson, oggi } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { lavoro } from '../lavori.mjs';
import { chiedi } from '../ai.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { ascoltatoriNuovi, leggiBando, filtriSql, FILTRI_BANDI, COLONNE_ELENCO } from './20-bandi.mjs';
import { punteggio } from '../alert/matching.mjs';
import { htmlDigest, oggettoDigest, mandaEmail, emailAttiva } from '../alert/email.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { emailSenzaAlert, bloccato, segnaFallito } from '../auth.mjs';
import { messaggioJazz } from '../avvisi.mjs';
import { L } from '../lingua.mjs';

schema(`CREATE TABLE IF NOT EXISTS ricerche (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, nome TEXT NOT NULL,
  filtri TEXT,                -- JSON: gli stessi filtri di /api/bandi (FILTRI_BANDI in 20-bandi.mjs)
  punteggio_min INTEGER DEFAULT 50,
  destinatari TEXT,           -- JSON lista di email
  frequenza TEXT DEFAULT 'giornaliera',   -- immediata | giornaliera | settimanale
  attiva INTEGER DEFAULT 1,
  ultimo_invio TEXT,          -- ultima email partita davvero
  ultimo_giro TEXT,           -- ultimo controllo del lavoro periodico (YYYY-MM-DD)
  esito TEXT,                 -- esito dell'ultimo giro, in italiano
  anteprima TEXT,             -- HTML dell'ultimo digest calcolato (anche senza SMTP)
  creata TEXT DEFAULT (date('now'))
)`);
schema(`CREATE TABLE IF NOT EXISTS invii (
  ricerca_id INTEGER NOT NULL, bando_id TEXT NOT NULL, data TEXT NOT NULL,
  UNIQUE (ricerca_id, bando_id)
)`);

if (!tutti('PRAGMA table_info(ricerche)').some(c => c.name === 'in_inbox')) esegui('ALTER TABLE ricerche ADD COLUMN in_inbox INTEGER NOT NULL DEFAULT 1'); // anche tra i messaggi di Jazz

const FREQUENZE = ['immediata', 'giornaliera', 'settimanale'];
const FILTRI = [...FILTRI_BANDI, 'senza']; // senza: parole da escludere
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const MAX_DIGEST = 50;

const leggiRicerca = row => row && { ...row, filtri: daJson(row.filtri, {}), destinatari: daJson(row.destinatari, []), attiva: Boolean(row.attiva), in_inbox: Boolean(row.in_inbox) };
const ricercaDa = id => {
  const x = leggiRicerca(uno('SELECT * FROM ricerche WHERE id = ?', id));
  if (!x) throw new Errore(404, 'Ricerca non trovata');
  return x;
};

// Stessi filtri di GET /api/bandi, solo bandi aperti.
function bandiFiltrati(filtri = {}, soloId) {
  const { dove, p } = filtriSql({ ...filtri, chiusi: '' });
  const id = soloId ? ` AND id IN (${soloId.map(() => '?').join(',')})` : '';
  return tutti(`SELECT ${COLONNE_ELENCO}, descrizione FROM bandi WHERE ${dove}${id}`, ...p, ...(soloId || [])).map(leggiBando);
}

// oggi si calcola una volta: la data con fuso orario, ripetuta per ogni bando, costava più del punteggio
const conPunteggio = (bandi, org, giorno = oggi()) => bandi.map(b => ({ ...b, ...punteggio(b, org, giorno) })).sort((a, b) => b.punteggio - a.punteggio || String(a.scadenza).localeCompare(String(b.scadenza)));

// I bandi da mandare: filtri + punteggio minimo, esclusi quelli già inviati per questa ricerca.
function digest(ricerca, { soloId, ancheInviati = false } = {}) {
  const org = orgDa(ricerca.org_id);
  const inviati = new Set(ancheInviati ? [] : tutti('SELECT bando_id FROM invii WHERE ricerca_id = ?', ricerca.id).map(x => x.bando_id));
  const bandi = conPunteggio(bandiFiltrati(ricerca.filtri, soloId), org)
    .filter(b => b.punteggio >= (ricerca.punteggio_min ?? 0) && !inviati.has(b.id)).slice(0, MAX_DIGEST);
  return { org, bandi, html: htmlDigest({ ricerca, org, bandi }) };
}

// Un giro di una ricerca: calcola, manda, registra. Un bando risulta mandato quando è partito per email o, se l'email non può partire, quando è nell'Inbox.
// Se l'invio fallisce non si segna niente: si riprova al giro dopo.
export async function giro(ricerca, soloId) {
  const { bandi, html } = digest(ricerca, { soloId });
  const no = emailSenzaAlert(); // chi ha spento gli alert nelle sue preferenze
  const a = ricerca.destinatari.filter(e => !no.has(e.toLowerCase()));
  let esito;
  const segna = () => { for (const b of bandi) esegui('INSERT OR IGNORE INTO invii (ricerca_id, bando_id, data) VALUES (?, ?, ?)', ricerca.id, b.id, oggi()); };
  const inInbox = () => {
    if (!ricerca.in_inbox) return '';
    messaggioJazz({ org_id: ricerca.org_id, tipo: 'alert', titolo: bandi.length === 1 ? L`Un bando nuovo per "${ricerca.nome}"` : L`${bandi.length} bandi nuovi per "${ricerca.nome}"`, testo: bandi.slice(0, 5).map(b => b.titolo).join('\n') + (bandi.length > 5 ? '\n' + L`e altri ${bandi.length - 5}` : ''), link: bandi.length === 1 ? '/bandi/' + encodeURIComponent(bandi[0].id) : '/alert?ricerca=' + ricerca.id });
    segna();
    return `${bandi.length} bandi nell'Inbox. `;
  };
  if (!bandi.length) esito = 'Nessun bando nuovo da mandare';
  else if (!a.length) esito = (inInbox() || 'Anteprima salvata. ') + 'Nessun destinatario per email';
  else if (!emailAttiva()) esito = (inInbox() || 'Anteprima salvata. ') + 'Email non configurata';
  else {
    try {
      await mandaEmail({ a, oggetto: oggettoDigest(ricerca, bandi.length), html });
      segna(); inInbox();
      esegui('UPDATE ricerche SET ultimo_invio = ? WHERE id = ?', new Date().toISOString(), ricerca.id);
      esito = `Mandati ${bandi.length} bandi a ${a.length} destinatari`;
    } catch (e) { esito = 'Invio fallito: ' + e.message; }
  }
  esegui('UPDATE ricerche SET ultimo_giro = ?, esito = ?, anteprima = ? WHERE id = ?', oggi(), esito, bandi.length ? html : null, ricerca.id);
  console.log(`[alert] ${ricerca.nome}: ${esito}`);
  return esito;
}

// Ora di Roma: giornaliere dalle 8, settimanali il lunedì dalle 8. Una volta al giorno al massimo.
const oraRoma = () => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Rome', hour: 'numeric', hourCycle: 'h23', weekday: 'short' }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return { ora: Number(p.hour), lunedi: p.weekday === 'Mon' };
};
lavoro('alert email', 60, async () => {
  const { ora, lunedi } = oraRoma();
  if (ora < 8) return;
  const dovute = tutti("SELECT * FROM ricerche WHERE attiva = 1 AND (ultimo_giro IS NULL OR ultimo_giro < ?) AND (frequenza = 'giornaliera' OR (frequenza = 'settimanale' AND ?))", oggi(), lunedi ? 1 : 0);
  for (const x of dovute) await giro(leggiRicerca(x));
});
// Immediate: partono appena la raccolta trova bandi nuovi.
ascoltatoriNuovi.push(async nuovi => {
  for (const x of tutti("SELECT * FROM ricerche WHERE attiva = 1 AND frequenza = 'immediata'")) await giro(leggiRicerca(x), nuovi);
});

// --- Bandi adatti ---
r('GET', '/api/organizzazioni/:id/bandi-adatti', ({ params, query }) => {
  const org = orgDa(params.id), min = Number(query.min) || 0;
  return conPunteggio(bandiFiltrati(), org).filter(b => b.punteggio >= min).slice(0, 200)
    .map(({ dati, descrizione, ...b }) => b);
});

r('POST', '/api/organizzazioni/:id/bandi-adatti/:bando/spiega', async ({ params }) => {
  const org = orgDa(params.id);
  const b = leggiBando(uno('SELECT * FROM bandi WHERE id = ?', params.bando));
  if (!b) throw new Errore(404, 'Bando non trovato');
  const { punteggio: p, motivi } = punteggio(b, org);
  const out = await chiedi({
    json: true, temperatura: 0.2,
    sistema: 'Sei un europrogettista esperto. Valuti se un bando è adatto a un\'organizzazione, in italiano, in modo onesto e concreto. Non inventare requisiti che il testo del bando non dice: se un\'informazione manca, dillo.',
    testo: `ORGANIZZAZIONE\n${await contestoOrg(org, b.titolo)}\n\nBANDO\nTitolo: ${b.titolo}\nProgramma: ${b.programma || ''} ${b.azione || ''}\nSettore: ${b.settore || 'non indicato'}\nScadenza: ${b.scadenza || 'non indicata'}\nTerritorio: ${b.territorio || 'non indicato'}\nBeneficiari: ${b.beneficiari.join(', ') || 'non indicati'}\nDescrizione: ${(b.descrizione || '').slice(0, 6000)}\n\nPUNTEGGIO A REGOLE: ${p}/100 (${motivi.join('; ')})\n\n` +
      'Rispondi SOLO con un oggetto JSON: {"sintesi": "2-3 frasi: il bando fa per questa organizzazione e perché", "punti_forza": ["max 4 frasi brevi"], "rischi": ["max 4 frasi brevi: requisiti mancanti, partner da trovare, tempi"], "prossimo_passo": "una frase"}',
  });
  const lista = v => Array.isArray(v) ? v.filter(x => typeof x === 'string' && x.trim()).slice(0, 4) : [];
  if (!out || typeof out.sintesi !== 'string' || !out.sintesi.trim()) throw new Errore(502, "L'AI ha risposto in un formato inatteso: riprova");
  return { sintesi: out.sintesi.trim(), punti_forza: lista(out.punti_forza), rischi: lista(out.rischi), prossimo_passo: typeof out.prossimo_passo === 'string' ? out.prossimo_passo : '' };
});

// --- Ricerche salvate ---
function pulisci(b, parziale = false) {
  const v = {};
  if (!parziale || 'nome' in b) { if (!String(b.nome || '').trim()) throw new Errore(400, "Dai un nome all'alert"); v.nome = String(b.nome).trim().slice(0, 120); }
  if ('filtri' in b) v.filtri = json(Object.fromEntries(FILTRI.map(k => [k, Array.isArray(b.filtri?.[k]) ? [...new Set(b.filtri[k].map(x => String(x).trim().slice(0, 200)).filter(Boolean))].slice(0, 100) : String(b.filtri?.[k] || '')]).filter(([, v]) => v.length)));
  if ('punteggio_min' in b) { const n = Number(b.punteggio_min); if (!(n >= 0 && n <= 100)) throw new Errore(400, 'Il punteggio minimo va da 0 a 100'); v.punteggio_min = Math.round(n); }
  if ('destinatari' in b) {
    const l = (Array.isArray(b.destinatari) ? b.destinatari : String(b.destinatari || '').split(/[\s,;]+/)).map(s => s.trim()).filter(Boolean);
    const errate = l.filter(e => !EMAIL.test(e));
    if (errate.length) throw new Errore(400, 'Indirizzi email non validi: ' + errate.join(', '));
    if (l.length > 50) throw new Errore(400, 'Al massimo 50 destinatari');
    v.destinatari = json([...new Set(l.map(e => e.toLowerCase()))]);
  }
  if ('frequenza' in b) { if (!FREQUENZE.includes(b.frequenza)) throw new Errore(400, 'Frequenza: immediata, giornaliera o settimanale'); v.frequenza = b.frequenza; }
  for (const k of ['attiva', 'in_inbox']) if (k in b) v[k] = b[k] ? 1 : 0;
  return v;
}

r('GET', '/api/organizzazioni/:id/ricerche', ({ params }) =>
  tutti('SELECT id, org_id, nome, filtri, punteggio_min, destinatari, frequenza, attiva, in_inbox, ultimo_invio, ultimo_giro, esito, creata FROM ricerche WHERE org_id = ? ORDER BY nome', orgDa(params.id).id)
    .map(x => ({ ...leggiRicerca(x), inviati: uno('SELECT COUNT(*) n FROM invii WHERE ricerca_id = ?', x.id).n })));

r('POST', '/api/organizzazioni/:id/ricerche', async ({ params, corpo }) => {
  const org = orgDa(params.id);
  const v = pulisci({ filtri: {}, destinatari: [], punteggio_min: 50, frequenza: 'giornaliera', attiva: true, ...(await corpo()) });
  const k = Object.keys(v);
  const { lastInsertRowid } = esegui(`INSERT INTO ricerche (org_id, ${k.join(',')}) VALUES (?, ${k.map(() => '?').join(',')})`, org.id, ...Object.values(v));
  return ricercaDa(lastInsertRowid);
});

r('GET', '/api/ricerche/:rid', ({ params }) => ricercaDa(params.rid));

r('PATCH', '/api/ricerche/:rid', async ({ params, corpo }) => {
  const x = ricercaDa(params.rid), v = pulisci(await corpo(), true);
  if (Object.keys(v).length) esegui(`UPDATE ricerche SET ${Object.keys(v).map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(v), x.id);
  return ricercaDa(x.id);
});

r('DELETE', '/api/ricerche/:rid', ({ params }) => {
  const x = ricercaDa(params.rid);
  esegui('DELETE FROM invii WHERE ricerca_id = ?', x.id);
  esegui('DELETE FROM ricerche WHERE id = ?', x.id);
  return { ok: true };
});

r('GET', '/api/ricerche/:rid/invii', ({ params }) =>
  tutti('SELECT i.data, i.bando_id, b.titolo, b.scadenza FROM invii i LEFT JOIN bandi b ON b.id = i.bando_id WHERE i.ricerca_id = ? ORDER BY i.data DESC, b.titolo LIMIT 300', ricercaDa(params.rid).id));

// Anteprima del prossimo digest, senza segnare nulla come inviato.
r('GET', '/api/ricerche/:rid/anteprima', ({ params }) => {
  const { bandi, html } = digest(ricercaDa(params.rid));
  return { email: emailAttiva(), bandi: bandi.length, html };
});

// Prova a un indirizzo: i bandi migliori della ricerca, anche già inviati; non segna nulla.
r('POST', '/api/ricerche/:rid/prova', async ({ req, params, corpo }) => {
  const x = ricercaDa(params.rid), { email } = await corpo();
  if (!EMAIL.test(String(email || '').trim())) throw new Errore(400, 'Scrivi un indirizzo email valido');
  const chiave = 'prova|' + (req.utente?.id ?? 0); // l'indirizzo è libero: 5 prove ogni 15 minuti, con lo stesso conto dell'accesso
  if (bloccato(chiave)) throw new Errore(429, 'Troppe email di prova: riprova tra 15 minuti');
  segnaFallito(chiave);
  const { bandi, html } = digest(x, { ancheInviati: true });
  await mandaEmail({ a: [email.trim()], oggetto: L('[Prova]') + ' ' + oggettoDigest(x, bandi.length), html });
  return { ok: true, bandi: bandi.length };
});

// Giro a mano (per provare senza aspettare le 8).
r('POST', '/api/ricerche/:rid/giro', async ({ req, params }) => {
  const x = ricercaDa(params.rid), chiave = 'giro|' + (req.utente?.id ?? 0); // parte posta vera: 5 giri a mano ogni 15 minuti, come per la prova
  if (bloccato(chiave)) throw new Errore(429, 'Troppe richieste: riprova tra 15 minuti');
  segnaFallito(chiave);
  return { esito: await giro(x) };
});
