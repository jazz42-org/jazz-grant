// Collegamenti Google, posta, calendario, ricerca nel brain e password dimenticata, con un finto Google e un db temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-google-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'prova.db'), JG_LAVORI: 'off', GOOGLE_CLIENT_ID: 'id', GOOGLE_CLIENT_SECRET: 'segreto' });
delete process.env.GEMINI_API_KEY; delete process.env.SUPABASE_AUTH_URL;

// Finto Google: si guarda cosa viene chiesto e si risponde da qui. Nessuna chiamata esce.
const chieste = [], posta = new Map();
let scrittoA = [], alias = [], inviate = [], mail = 'a@esempio.it', scope = '', refresh = 'ok', gemini = null;
const di = (d, stato = 200) => new Response(d == null ? null : JSON.stringify(d), { status: stato });
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u), corpo = o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : o.body ? JSON.parse(o.body) : null;
  chieste.push({ url: url.host + url.pathname, metodo: o.method || 'GET', corpo, q: url.searchParams.get('q') });
  if (url.pathname === '/token') {
    if (corpo.grant_type === 'refresh_token') return refresh === 'ok' ? di({ access_token: 'acc', expires_in: 3600 }) : di({ error: refresh }, refresh === 'invalid_grant' ? 400 : 500);
    return di({ access_token: 'acc', refresh_token: 'ref-' + mail, expires_in: 3600, scope, id_token: 'x.' + Buffer.from(JSON.stringify({ email: mail })).toString('base64url') + '.x' });
  }
  if (url.pathname === '/revoke') return di({});
  if (url.pathname.endsWith('/sendAs')) return di({ sendAs: alias });
  if (url.pathname.endsWith('/send')) return di({ id: 'x' });
  if (url.searchParams.get('q')?.startsWith('in:sent to:')) return di({ messages: scrittoA.includes(url.searchParams.get('q').slice(11)) ? [{ id: 's' }] : [] });
  if (url.pathname.endsWith('/messages') && url.searchParams.get('q').startsWith('in:sent')) return di({ messages: inviate });
  if (url.pathname.endsWith('/messages')) return di({ messages: [...posta.keys()].map(id => ({ id })) });
  if (url.pathname.includes('/messages/')) return di(posta.get(url.pathname.split('/').pop()));
  if (url.pathname.endsWith('/drafts')) return di({ id: 'bozza' });
  if (url.host.startsWith('generativelanguage')) return di({ candidates: [{ content: { parts: [{ text: JSON.stringify(typeof gemini === 'function' ? gemini(JSON.stringify(corpo)) : gemini) }] } }] });
  return di({ error: { message: 'non previsto ' + url } }, 500);
};

const { tutti, uno, esegui } = await import('./db.mjs');
await import('./rotte/10-organizzazioni.mjs'); await import('./rotte/50-partner.mjs'); await import('./rotte/60-progetti.mjs');
const g = await import('./google.mjs');
const d = await import('./brain/drive.mjs');
const p = await import('./posta.mjs');
const { sincronizza } = await import('./rotte/42-calendario.mjs');
const a = await import('./auth.mjs');
for (const n of ['Uno', 'Due']) esegui('INSERT INTO organizzazioni (slug, nome) VALUES (?, ?)', n.toLowerCase(), n);

async function collega(org, servizio, email, { utente = 7, ritorno = utente, permessi = g.SERVIZI[servizio].scope } = {}) {
  mail = email; scope = permessi.join(' ');
  const state = new URL(g.urlAutorizzazione(org, servizio, utente)).searchParams.get('state');
  return g.callback({ code: 'c', state }, ritorno);
}

test('più account per lo stesso servizio e lo stesso ente; ricollegare non duplica; il token non sta nel db', async () => {
  await collega(1, 'drive', 'A@esempio.it'); await collega(1, 'drive', 'b@esempio.it'); await collega(1, 'drive', 'a@esempio.it');
  assert.deepEqual(g.collegamentiDi(1, 'drive').map(c => c.email), ['a@esempio.it', 'b@esempio.it']);
  assert.equal(g.collegamentiDi(2).length, 0);
  assert.ok(!JSON.stringify(tutti('SELECT * FROM collegamenti')).includes('ref-'));
});

test('il ritorno da Google vale una volta, per chi ha iniziato, e con tutti i permessi', async () => {
  await assert.rejects(collega(1, 'posta', 'x@esempio.it', { ritorno: 8 }), /scaduta/);
  await assert.rejects(collega(1, 'posta', 'x@esempio.it', { permessi: [g.SERVIZI.posta.scope[0]] }), /Manca un permesso/);
  await assert.rejects(g.callback({ code: 'c', state: 'inventato' }, 7), /scaduta/);
  assert.equal(g.collegamentiDi(1, 'posta').length, 0);
});

test('scollegare revoca su Google solo se nessun altro ente usa lo stesso account', async () => {
  await collega(2, 'drive', 'a@esempio.it');
  const revoche = () => chieste.filter(c => c.url.endsWith('/revoke')).length;
  await g.scollega(g.collegamentiDi(2, 'drive')[0]);
  assert.equal(revoche(), 0, "l'ente Uno lo usa ancora");
  await g.scollega(g.collegamentiDi(1, 'drive')[1]);
  assert.equal(revoche(), 1);
  assert.throws(() => g.collegamento(2, g.collegamentiDi(1)[0].id), /non trovato/, "un ente non tocca i collegamenti dell'altro");
});

test('il vecchio collegamento unico passa a ogni ente che ha documenti da Drive', () => {
  for (const o of [1, 2]) esegui("INSERT INTO documenti (org_id, percorso, fonte, rif, stato) VALUES (?, 'x.pdf', 'drive', 'x', 'letto')", o);
  const file = path.join(tmp, 'drive-token.json');
  fs.writeFileSync(file, JSON.stringify({ refresh_token: 'vecchio', email: 'prima@esempio.it' }));
  g.migraDrive(); g.migraDrive();
  assert.equal(fs.existsSync(file), false);
  for (const o of [1, 2]) assert.ok(g.collegamentiDi(o, 'drive').some(c => c.email === 'prima@esempio.it'));
});

test('accesso revocato: il collegamento si segna; Google irraggiungibile: no', async () => {
  const c = g.collegamentiDi(2, 'drive')[0];
  refresh = 'server_error'; await assert.rejects(g.gapi(c, 'x')); assert.equal(g.collegamento(2, c.id).errore, null);
  refresh = 'invalid_grant'; await assert.rejects(g.gapi(c, 'x'), /ricollega/); assert.match(g.collegamento(2, c.id).errore, /ricollega/);
  refresh = 'ok';
  esegui("UPDATE documenti SET stato = 'errore', errore = 'Collegamento scaduto o revocato: ricollega' WHERE org_id = 2");
  process.env.JG_LAVORI = 'off'; d.riprendi(2);
  assert.notEqual(uno('SELECT errore FROM documenti WHERE org_id = 2').errore, 'Collegamento scaduto o revocato: ricollega', 'dopo il ricollegamento si riprova');
});

const messaggio = (id, testate, testo = 'Hello, can you join our project?') => ({ id, threadId: 't' + id, internalDate: String(Date.now()),
  payload: { mimeType: 'multipart/alternative', headers: Object.entries(testate).map(([name, value]) => ({ name, value })), parts: [
    { mimeType: 'text/plain', body: { data: Buffer.from(testo).toString('base64url') } }, { mimeType: 'application/pdf', filename: 'invito.pdf', body: {} }] } });
const ENTE = ['info@uno.it'];

test("posta: solo le email per l'ente, anche inoltrate; le altre non si toccano", () => {
  assert.equal(p.leggiMessaggio(messaggio('1', { From: 'amica@x.it', To: 'a@esempio.it' }), ENTE), null, 'personale');
  assert.equal(p.leggiMessaggio(messaggio('2', { From: 'info@uno.it', To: 'info@uno.it' }), ENTE), null, 'mandata dall\'ente');
  const m = p.leggiMessaggio(messaggio('3', { From: 'Jane <jane@ngo.org>', To: 'Uno <INFO@uno.it>', Subject: 'Partnership' }), ENTE);
  assert.deepEqual([m.rispondi_a, m.indirizzo, m.automatica, m.allegati], ['jane@ngo.org', 'info@uno.it', false, ['invito.pdf']]);
  assert.ok(p.leggiMessaggio(messaggio('4', { From: 'j@n.org', To: 'lista@n.org', 'X-Forwarded-For': 'info@uno.it a@esempio.it' }), ENTE), 'inoltro');
  assert.equal(p.leggiMessaggio(messaggio('5', { From: 'n@n.org', To: 'info@uno.it', 'List-Unsubscribe': '<x>' }), ENTE).automatica, true);
});

test('posta: senza indirizzi non si legge; senza chiave si raccoglie; con la chiave arriva la bozza; niente invii', async () => {
  await collega(1, 'posta', 'a@esempio.it');
  const c = g.collegamentiDi(1, 'posta')[0], lette = () => chieste.filter(x => x.url.includes('gmail')).length;
  posta.set('10', messaggio('10', { From: 'Jane <jane@ngo.org>', To: 'info@uno.it', Subject: 'Partnership', 'Message-ID': '<m10@ngo.org>' }, 'Hi, IBAN IT60X0542811101000000123456'));
  posta.set('11', messaggio('11', { From: 'amica@x.it', To: 'a@esempio.it' }));
  await p.leggiPosta(); assert.equal(lette(), 0);
  g.salvaDati(c, { indirizzi: ENTE });
  await p.leggiPosta(); await p.leggiPosta();
  assert.deepEqual(tutti('SELECT gmail_id, stato FROM posta').map(x => ({ ...x })), [{ gmail_id: '10', stato: 'attesa' }]);
  process.env.GEMINI_API_KEY_A_PAGAMENTO = 'chiave';
  gemini = { serve_risposta: true, lingua: 'en', sintesi: 'Jane propone una partnership.', bozza: 'Dear Jane, [da confermare: data]', traduzione: 'Cara Jane', ente: { nome: 'Ngo Example', paese: 'Germania' } };
  await p.leggiPosta();
  const e = uno('SELECT * FROM posta');
  assert.deepEqual([e.stato, e.lingua, e.bozza], ['bozza', 'en', gemini.bozza]);
  const ai = chieste.find(x => x.url.startsWith('generativelanguage'));
  assert.ok(!JSON.stringify(ai.corpo).includes('IT60X'), "l'IBAN non arriva all'AI");
  assert.match(JSON.stringify(ai.corpo), /una di queste: English, Italian/); assert.ok(e.tradotta, "l'email in inglese ha la traduzione");
  assert.deepEqual({ ...uno('SELECT p.nome, p.paese, m.org_id FROM miei_partner m JOIN partner p ON p.id = m.partner_id') }, { nome: 'Ngo Example', paese: 'DE', org_id: 1 });
  await p.bozzaInGmail(c, e, 'Dear Jane');
  const bozza = chieste.find(x => x.url.endsWith('/drafts')).corpo.message, raw = Buffer.from(bozza.raw, 'base64url').toString();
  assert.equal(bozza.threadId, 't10');
  assert.match(raw, /^To: jane@ngo\.org/m); assert.match(raw, /^Subject: Re: Partnership/m); assert.match(raw, /^In-Reply-To: <m10@ngo\.org>/m);
  assert.ok(!chieste.some(x => x.url.endsWith('/send')));
  const cattivo = (await p.messaggio({ ...e, oggetto: 'Ciao\r\nBcc: spia@x.it' }, 'x')).toString();
  assert.doesNotMatch(cattivo, /^Bcc:/mi, "un oggetto malevolo non aggiunge destinatari");
});

test("posta: si invia solo approvando, una volta, e solo se Gmail può scrivere come l'ente", async () => {
  const c = g.collegamentiDi(1, 'posta')[0], e = uno('SELECT * FROM posta'), invii = () => chieste.filter(x => x.url.endsWith('/send'));
  alias = [{ sendAsEmail: 'a@esempio.it', isPrimary: true }, { sendAsEmail: 'info@uno.it', verificationStatus: 'pending' }];
  await assert.rejects(p.invia(c, e, 'Dear Jane', 'Io'), /Invia messaggio come/); assert.equal(invii().length, 0);
  alias[1].verificationStatus = 'accepted';
  const esiti = await Promise.allSettled([p.invia(c, e, 'Dear Jane', 'Io'), p.invia(c, e, 'Dear Jane', 'Io')]);
  assert.deepEqual(esiti.map(x => x.status), ['fulfilled', 'rejected'], 'due clic, una email');
  await assert.rejects(p.invia(c, e, 'Dear Jane', 'Io'), /già risposto/);
  assert.equal(invii().length, 1); assert.equal(invii()[0].corpo.threadId, 't10');
  assert.equal(uno('SELECT stato FROM posta').stato, 'risposta');
});

test("firma: quella dell'indirizzo che risponde, mai quella di un altro; si cambia, si scrive o si toglie", async () => {
  const f = await import('./firme.mjs'), c = g.collegamentiDi(1, 'posta')[0], e = uno('SELECT * FROM posta');
  const gmail = [{ sendAsEmail: 'A@esempio.it', isPrimary: true, signature: '<b>Ada</b> &amp; C' }, { sendAsEmail: 'info@uno.it', verificationStatus: 'accepted', signature: '<div><br></div>' }];
  assert.equal(f.firmaPer(1, 'info@uno.it', gmail), null, 'firma vuota in Gmail: non si prende quella di un altro');
  assert.equal(f.firmaPer(1, 'a@esempio.it', gmail).html, '<b>Ada</b> &amp; C');
  assert.throws(() => f.scegliFirma(1, 'info@uno.it', gmail, { scelta: 'gmail:x@y.it' }), /non c'è più/);
  assert.throws(() => f.scegliFirma(1, 'info@uno.it', gmail, { scelta: 'mia', testo: ' ' }), /Scrivi la firma/);
  f.scegliFirma(1, 'info@uno.it', gmail, { scelta: 'gmail:a@esempio.it' }); assert.equal(f.firmaPer(1, 'info@uno.it', gmail).testo, 'Ada & C');
  f.scegliFirma(1, 'info@uno.it', gmail, { scelta: 'mia', testo: 'Uno <ente>\nNapoli' });
  const prima = alias; alias = gmail;
  esegui("UPDATE posta SET stato = 'bozza' WHERE id = ?", e.id); await p.invia(c, e, 'Dear <Jane>', 'Io');
  const raw = Buffer.from(chieste.filter(x => x.url.endsWith('/send')).at(-1).corpo.raw, 'base64url').toString();
  assert.match(raw, /multipart\/alternative/); assert.match(raw, /Dear <Jane>\r?\n\r?\nUno <ente>/); assert.match(raw, /Dear &lt;Jane&gt;/); assert.match(raw, /gmail_signature[^]*Uno &lt;ente&gt;/);
  f.scegliFirma(1, 'info@uno.it', gmail, { scelta: 'nessuna' }); assert.equal(f.firmaPer(1, 'info@uno.it', gmail), null);
  assert.equal(f.firmeDi(1, 'info@uno.it', gmail).testo, 'Uno <ente>\nNapoli', 'la firma scritta resta per dopo');
  alias = prima; esegui('DELETE FROM posta_firme_ente'); esegui("UPDATE posta SET bozza = 'Dear Jane' WHERE id = ?", e.id);
});

test("posta: risposte tipo e messaggi precedenti all'AI; spam scartato, tranne chi ha già scritto; risposte da Gmail riconosciute", async () => {
  esegui("INSERT INTO risposte_tipo (org_id, situazione, risposta) VALUES (1, 'Chiedono il PIF', 'Mandiamo il PIF aggiornato'), (2, 'Di un altro ente', 'SEGRETO DUE')");
  const c = g.collegamentiDi(1, 'posta')[0], dopo = new Date(Date.now() + 1000).toISOString();
  const nuova = (id, da, thread) => esegui("INSERT INTO posta (org_id, collegamento_id, gmail_id, thread_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo) VALUES (1, ?, ?, ?, ?, ?, 'info@uno.it', 'PIF', ?, 'Please send your PIF')", c.id, id, thread, da, da, dopo);
  gemini = { serve_risposta: false, spam: true, lingua: 'en', sintesi: 'Pubblicità', bozza: 'Ecco' };
  nuova('20', 'jane@ngo.org', 't10'); nuova('21', 'truffa@x.it', 't21');
  posta.clear(); await p.leggiPosta();
  const stato = id => uno('SELECT stato FROM posta WHERE gmail_id = ?', id).stato;
  assert.deepEqual([stato('20'), stato('21')], ['nessuna', 'scartata']);
  const testi = chieste.filter(x => x.url.startsWith('generativelanguage')).map(x => JSON.stringify(x.corpo)).filter(t => !t.includes("Traduci in italiano l'email")).slice(-2);
  assert.ok(testi.every(t => t.includes('Mandiamo il PIF') && !t.includes('SEGRETO DUE')));
  assert.equal(testi.filter(t => t.includes('Nostra risposta: Dear Jane')).length, 1);
  esegui("UPDATE posta SET stato = 'bozza' WHERE gmail_id IN ('20', '21')");
  inviate = [{ id: 's1', threadId: 't10' }, { id: 's2', threadId: 't21' }];
  posta.set('s1', { internalDate: String(Date.now() + 5000) }); posta.set('s2', { internalDate: String(Date.now() - 864e5) });
  await p.riconosciInviate(c);
  assert.deepEqual([stato('20'), stato('21')], ['risposta', 'bozza'], "una risposta più vecchia dell'email non conta");
  inviate = []; posta.clear();
});

test('casella condivisa: ogni email a un ente solo, pubblicità tra le scartate, niente doppioni; si può spostare', async () => {
  const di = id => uno('SELECT org_id, stato, collegamento_id FROM posta WHERE gmail_id = ?', id);
  await collega([1, 2], 'posta', 'Comune@esempio.it');
  const righe = g.collegamentiTutti('posta').filter(c => c.email === 'comune@esempio.it');
  assert.deepEqual(righe.map(c => c.org_id), [1, 2]);
  posta.clear(); posta.set('50', messaggio('50', { From: 'amico@x.it', To: 'comune@esempio.it', 'Message-ID': '<m50>' }));
  await p.leggiPosta(); assert.equal(di('50'), undefined, 'finché non si sceglie, non si legge');
  righe.forEach(c => g.salvaDati(c, { tutta: true }));
  posta.set('51', { ...messaggio('51', { From: 'saldi@negozio.it', To: 'comune@esempio.it' }), labelIds: ['INBOX', 'CATEGORY_PROMOTIONS'] });
  posta.set('52', messaggio('52', { From: 'offerte@x.it', To: 'comune@esempio.it' }, 'SCONTO'));
  posta.set('53', messaggio('53', { From: 'ente@x.it', To: 'comune@esempio.it, info@uno.it' }));
  posta.set('54', messaggio('54', { From: 'comune@esempio.it', To: 'comune@esempio.it' }));
  posta.set('55', messaggio('55', { From: 'guasto@x.it', To: 'comune@esempio.it' }, 'GUASTO'));
  posta.set('59', messaggio('59', { From: 'cliente@x.it', To: 'comune@esempio.it' }, 'CONSULENZA'));
  let smistate = [];
  gemini = t => {
    if (!t.includes('Smisti la posta')) return { serve_risposta: true, spam: false, lingua: 'it', sintesi: 's', bozza: 'b', traduzione: '' };
    smistate.push(t); if (t.includes('GUASTO')) return 'non valido';
    return { pubblicita: t.includes('SCONTO'), riguarda: !t.includes('CONSULENZA'), ente: t.includes('CONSULENZA') ? 0 : 2 };
  };
  await p.leggiPosta();
  assert.deepEqual([di('50').org_id, di('50').stato, di('50').collegamento_id], [2, 'bozza', righe[1].id]);
  assert.equal(di('51').stato, 'scartata'); assert.ok(!smistate.some(t => t.includes('negozio.it')), "ciò che Gmail segna come promozione non va all'AI");
  assert.equal(di('52').stato, 'scartata');
  assert.equal(di('53').org_id, 1, "mandata all'indirizzo di un ente: è sua"); assert.equal(tutti("SELECT 1 FROM posta WHERE gmail_id = '53'").length, 1);
  assert.equal(di('54'), undefined); const motivo = id => uno('SELECT motivo, testo FROM posta WHERE gmail_id = ?', id);
  assert.deepEqual([di('55').stato, motivo('55').motivo], ['scartata', 'dubbio'], 'nel dubbio resta fuori, ma si vede');
  assert.deepEqual([di('59').stato, { ...motivo('59') }], ['scartata', { motivo: 'estranea', testo: '' }], 'di ciò che non riguarda gli enti non si tiene il testo');
  const prima = smistate.length; await p.leggiPosta(); assert.equal(smistate.length, prima, 'al giro dopo non si rismista');
  // un progetto in corso citato decide l'ente, senza AI
  esegui("INSERT INTO progetti (org_id, azione, titolo, acronimo, stato) VALUES (1, 'KA2', 'Prova lunga', 'ESSA', 'approvato'), (2, 'KA2', 'Vecchio progetto', 'REACT', 'chiuso')");
  posta.set('57', messaggio('57', { From: 'p@x.it', To: 'comune@esempio.it', Subject: 'ESSA: date' })); posta.set('58', messaggio('58', { From: 'q@x.it', To: 'comune@esempio.it', Subject: 'MESSA e ESSAI' }));
  await p.leggiPosta(); assert.equal(di('57').org_id, 1); assert.equal(di('58').org_id, 2, 'una parte di parola non conta');
  assert.ok(!smistate.some(t => t.includes('ESSA: date')));
  // il nome dell'ente nell'oggetto decide; una newsletter che non cita nessuno resta fuori, senza AI
  const nome1 = uno('SELECT nome FROM organizzazioni WHERE id = 1').nome;
  posta.set('61', messaggio('61', { From: 'viaggi@x.it', To: 'comune@esempio.it', Subject: 'Re: per ' + nome1.toLowerCase() + ' 4 persone' }, 'CONSULENZA'));
  posta.set('62', messaggio('62', { From: 'news@x.it', To: 'comune@esempio.it', Subject: 'Novità', 'List-Unsubscribe': '<x>' }));
  await p.leggiPosta(); assert.deepEqual([di('61').org_id, di('61').stato], [1, 'bozza']); assert.equal(di('62').stato, 'scartata'); assert.ok(!smistate.some(t => t.includes('news@x.it')));
  // la stessa conversazione resta all'ente e non si filtra
  posta.set('56', { ...messaggio('56', { From: 'amico@x.it', To: 'comune@esempio.it' }, 'SCONTO'), threadId: 't50' });
  await p.leggiPosta(); assert.deepEqual([di('56').org_id, di('56').stato], [2, 'bozza']);
  posta.clear();
});

test("altri lavori: vanno nell'ente scelto; chi ha già corrispondenza non si scarta, le newsletter sì; le scartate si eliminano", async () => {
  const di = id => uno('SELECT org_id, stato, motivo, da FROM posta WHERE gmail_id = ?', id), righe = g.collegamentiTutti('posta').filter(c => c.email === 'comune@esempio.it');
  g.salvaDati(righe[1], { altro: true });
  const prima = gemini; let smistate = [];
  gemini = t => {
    if (!t.includes('Smisti la posta')) return { serve_risposta: true, spam: t.includes('SPAM'), lingua: 'it', sintesi: 's', bozza: 'b', traduzione: '' };
    smistate.push(t); return { pubblicita: false, riguarda: t.includes('SOCI'), altro_lavoro: t.includes('CONSULENZA'), ente: 1 };
  };
  posta.clear(); scrittoA = ['nota@x.it'];
  const arriva = (id, da, testo, extra = {}) => posta.set(id, messaggio(id, { From: da, To: 'comune@esempio.it', ...extra }, testo));
  arriva('80', 'cl@x.it', 'CONSULENZA'); arriva('81', 'nota@x.it', 'privata'); arriva('82', 'ignota@x.it', 'privata'); arriva('83', 'nota@x.it', 'x', { 'List-Unsubscribe': '<x>' }); arriva('84', 'socio@x.it', 'SOCI');
  await p.leggiPosta();
  assert.deepEqual(['80', '81', '82', '83', '84'].map(i => [di(i).org_id, di(i).motivo]), [[2, null], [2, null], [1, 'estranea'], [1, 'pubblicita'], [1, null]]);
  assert.ok(smistate.every(t => !t.includes('2. ')), "l'ente che raccoglie il resto non è tra le associazioni");
  // spam secondo l'AI, ma ci si è già scritti: resta
  posta.clear(); arriva('85', 'nota@x.it', 'SOCI SPAM'); await p.leggiPosta(); assert.equal(di('85').stato, 'bozza');
  // eliminare: solo dalle scartate, non torna al giro dopo; da sole dopo 7 giorni
  posta.clear(); arriva('82', 'ignota@x.it', 'privata');
  assert.equal(Number(p.elimina("WHERE gmail_id IN ('82', '84')").changes), 1);
  await p.leggiPosta(); assert.deepEqual([di('82').stato, di('82').da, di('84').stato], ['eliminata', null, 'bozza']);
  p.pulisciScartate(); assert.equal(di('83').stato, 'scartata');
  p.pulisciScartate(Date.now() + 6 * 864e5); assert.equal(di('83').stato, 'scartata');
  p.pulisciScartate(Date.now() + 8 * 864e5); assert.equal(di('83').stato, 'eliminata');
  g.salvaDati(righe[1], { altro: false }); scrittoA = []; posta.clear(); gemini = prima; esegui("DELETE FROM posta WHERE gmail_id LIKE '8_'");
});

test("allegati: il PIF dell'ente entra nella bozza, quello di un partner e i documenti personali no; parte con l'email", async () => {
  const a = await import('./allegati-posta.mjs'), { cartellaBrain } = await import('./brain/ingest.mjs');
  const org = uno('SELECT * FROM organizzazioni WHERE id = 1'), base = path.join(cartellaBrain(org.slug), 'originali');
  fs.mkdirSync(base, { recursive: true });
  const doc = (nome, titolo, categoria, suDisco = true) => { if (suDisco) fs.writeFileSync(path.join(base, nome), 'CONTENUTO ' + nome); return Number(esegui("INSERT INTO documenti (org_id, percorso, titolo, categoria, stato, fonte, dimensione, modificato) VALUES (1, ?, ?, ?, 'letto', 'caricato', 10, '2026-01-01')", nome, titolo, categoria).lastInsertRowid); };
  const suo = doc('pif.docx', 'PIF ' + org.nome, 'pif'); doc('altrui.docx', 'PIF Ente partner', 'profilo'); doc('cv.pdf', 'Curriculum PIF ' + org.nome, 'persone'); doc('guida.pdf', 'How to communicate your project', 'materiali'); doc('solo-testo.doc', 'PIF 2018 ' + org.nome, 'pif', false);
  assert.deepEqual(a.allegabili(org, 'please send your PIF for the project').map(d => d.id), [suo]);
  const vecchio = doc('pif 2019.docx', 'PIF ' + org.nome + ' 2019', 'pif'); // uno degli anni prima non si propone, e a mano viene dopo
  assert.deepEqual(a.allegabili(org, 'please send your PIF 2019').map(d => d.id), [suo]);
  assert.match(a.elencoAllegabili(a.allegabili(org, 'PIF')), /^1\. PIF attuale dell'ente, /);
  assert.deepEqual(a.cercaAllegabili(org, 'PIF').slice(0, 1).map(d => [d.id, d.attuale]), [[suo, true]]);
  // le bozze in attesa col PIF di prima passano all'attuale, quelle già inviate no
  for (const [g, s] of [['b1', 'bozza'], ['b2', 'risposta']]) esegui("INSERT INTO posta (org_id, gmail_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo, stato, file) VALUES (1, ?, 'x', 'x', 'x', 'x', '2026-01-01', 'x', ?, ?)", g, s, JSON.stringify([{ id: vecchio, nome: 'v' }, { id: 9999, nome: 'z' }]));
  assert.equal(a.aggiornaPifNelleBozze(org, vecchio), 1);
  assert.deepEqual(['b1', 'b2'].map(g => JSON.parse(uno('SELECT file FROM posta WHERE gmail_id = ?', g).file).map(f => f.id)), [[suo, 9999], [vecchio, 9999]]);
  esegui("DELETE FROM posta WHERE gmail_id IN ('b1', 'b2')");
  esegui('DELETE FROM documenti WHERE id = ?', vecchio);
  const c = g.collegamentiDi(1, 'posta').find(x => x.email === 'a@esempio.it'), prima = gemini;
  const id = Number(esegui("INSERT INTO posta (org_id, collegamento_id, gmail_id, thread_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo, allegati) VALUES (1, ?, '90', 't90', 'j@n.org', 'j@n.org', 'info@uno.it', 'PIF', '2026-12-20', 'please send your PIF', '[]')", c.id).lastInsertRowid);
  gemini = { serve_risposta: true, spam: false, lingua: 'it', sintesi: 's', bozza: 'In allegato il PIF', traduzione: '', allegati: [1, 7] };
  await p.preparaBozza(id); let e = uno('SELECT * FROM posta WHERE id = ?', id);
  assert.deepEqual(JSON.parse(e.file), [{ id: suo, nome: 'pif.docx' }]);
  alias = [{ sendAsEmail: 'info@uno.it', verificationStatus: 'accepted' }];
  fs.renameSync(path.join(base, 'pif.docx'), path.join(base, 'x')); await assert.rejects(p.invia(c, e, 'Ecco', 'Io'), /Non riesco ad aprire/); assert.equal(uno('SELECT stato FROM posta WHERE id = ?', id).stato, 'bozza');
  fs.renameSync(path.join(base, 'x'), path.join(base, 'pif.docx')); await p.invia(c, e, 'Ecco', 'Io');
  const raw = Buffer.from(chieste.findLast(x => x.url.endsWith('/send')).corpo.raw, 'base64url').toString();
  assert.match(raw, /filename=pif\.docx/); assert.ok(raw.includes(Buffer.from('CONTENUTO pif.docx').toString('base64')));
  gemini = prima; esegui('DELETE FROM posta WHERE id = ?', id); esegui('DELETE FROM documenti WHERE percorso IN (?, ?, ?, ?, ?)', 'guida.pdf', 'pif.docx', 'altrui.docx', 'cv.pdf', 'solo-testo.doc');
});

test("anteprima: gli allegati ricevuti e i documenti dell'ente si vedono senza scaricarli; non quelli di un altro ente", async () => {
  const http = await import('./http.mjs'), { cartellaBrain } = await import('./brain/ingest.mjs'); await import('./rotte/48-posta.mjs');
  const chiama = async url => { let stato, testo; await http.gestisci({ method: 'GET', url, headers: {} }, { writeHead: s => { stato = s; }, end: t => { testo = t; } }); return [stato, JSON.parse(testo)]; };
  const c = g.collegamentiDi(1, 'posta').find(x => x.email === 'a@esempio.it'), allegato = (filename, t) => ({ filename, mimeType: 'x/y', body: { data: Buffer.from(t).toString('base64url') } });
  posta.set('95', { id: '95', payload: { headers: [], parts: [{ mimeType: 'multipart/mixed', filename: '', parts: [allegato('foto.PNG', 'img')] }, allegato('note.txt', 'Ciao'), allegato('x.zip', 'PK')] } });
  const id = Number(esegui("INSERT INTO posta (org_id, collegamento_id, gmail_id, thread_id, da, indirizzo, oggetto, ricevuta, testo, allegati) VALUES (1, ?, '95', 't95', 'j@n.org', 'info@uno.it', 'o', '2026-12-20', 't', ?)", c.id, JSON.stringify(['foto.PNG', 'note.txt', 'x.zip'])).lastInsertRowid);
  const base = '/api/organizzazioni/uno/posta/' + id + '/allegati/';
  assert.deepEqual(await chiama(base + '0/anteprima'), [200, { pagine: ['data:image/png;base64,' + Buffer.from('img').toString('base64')], totale: 1 }]);
  assert.deepEqual(await chiama(base + '1/anteprima'), [200, { testo: 'Ciao' }]);
  assert.equal((await chiama(base + '2/anteprima'))[0], 422); assert.equal((await chiama(base + '9/anteprima'))[0], 404);
  assert.equal((await chiama(base.replace('/uno/', '/due/') + '0/anteprima'))[0], 404);
  const dir = path.join(cartellaBrain('uno'), 'originali'); fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(path.join(dir, 'a.md'), '# Titolo');
  const doc = Number(esegui("INSERT INTO documenti (org_id, percorso, titolo, categoria, stato, fonte, dimensione, modificato) VALUES (1, 'a.md', 'A', 'pif', 'letto', 'caricato', 8, '2026-01-01')").lastInsertRowid);
  assert.deepEqual(await chiama('/api/organizzazioni/uno/allegabili/' + doc + '/anteprima'), [200, { testo: '# Titolo' }]);
  assert.equal((await chiama('/api/organizzazioni/due/allegabili/' + doc + '/anteprima'))[0], 404);
  posta.delete('95'); esegui('DELETE FROM posta WHERE id = ?', id); esegui('DELETE FROM documenti WHERE id = ?', doc);
});

test('filtri della posta: elenco pronto, aggiunte, recupero dalle scartate', async () => {
  const f = await import('./filtri-posta.mjs');
  const e = (da, oggetto = '') => f.filtra({ da, oggetto }, 1);
  assert.equal(e('Google <no-reply@accounts.google.com>'), 'mittente'); assert.equal(e('Booking.com <x@sg.booking.com>'), 'mittente');
  assert.equal(e('Ada <ada@gmail.com>'), null, 'gmail.com sono persone'); assert.equal(e('a@finta-google.com'), null); assert.equal(e('"x@google.com" <vero@ngo.org>'), null);
  f.aggiungiRegola(1, 'spento', 'Booking'); assert.equal(e('x@booking.com'), null);
  f.aggiungiRegola(1, 'blocca', 'ngo.org'); assert.equal(e('a@mail.ngo.org'), 'mittente');
  f.aggiungiRegola(1, 'blocca', '3m'); assert.equal(e('a@x.it', 'Riunione 3M, date'), 'parola'); assert.equal(e('a@x.it', 'lunga 13mila'), null);
  f.aggiungiRegola(1, 'ammetti', 'a@ngo.org'); assert.equal(e('a@ngo.org'), 'ammessa'); assert.equal(e('a@ngo.org', '3M'), 'parola');
  f.aggiungiRegola(1, 'ammetti', 'no-reply@accounts.google.com'); assert.equal(e('no-reply@accounts.google.com'), 'ammessa');
  esegui('DELETE FROM posta_filtri');
  // recuperata: il testo si riprende da Gmail e il mittente entra sempre
  posta.clear(); posta.set('59', messaggio('59', { From: 'cliente@x.it', To: 'comune@esempio.it' }, 'CONSULENZA'));
  f.aggiungiRegola(2, 'ammetti', 'cliente@x.it');
  await p.riprendiScartata(uno("SELECT * FROM posta WHERE gmail_id = '59'"));
  const r = uno("SELECT stato, testo, motivo FROM posta WHERE gmail_id = '59'"); assert.equal(r.stato, 'attesa'); assert.match(r.testo, /CONSULENZA/); assert.equal(r.motivo, null);
  posta.set('60', messaggio('60', { From: 'cliente@x.it', To: 'comune@esempio.it' }, 'CONSULENZA'));
  await p.leggiPosta(); assert.equal(uno("SELECT stato FROM posta WHERE gmail_id = '60'").stato, 'bozza');
  posta.clear(); esegui('DELETE FROM posta_filtri');
});

test('risposta automatica: spenta non parte; accesa una volta sola per persona, mai a indirizzi automatici o email vecchie', async () => {
  const c = g.collegamentiDi(1, 'posta').find(x => x.email === 'a@esempio.it'), ora = Date.now(), invii = () => chieste.filter(x => x.url.endsWith('/send')).length;
  alias = [{ sendAsEmail: 'info@uno.it', verificationStatus: 'accepted' }];
  const nuova = (id, da, quando = ora) => { esegui("INSERT INTO posta (org_id, collegamento_id, gmail_id, thread_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo, stato, lingua) VALUES (1, ?, ?, ?, ?, ?, 'info@uno.it', 'Ciao', ?, 'x', 'bozza', 'en')", c.id, id, 't' + id, da, da, new Date(quando).toISOString()); return uno('SELECT id FROM posta WHERE gmail_id = ?', id).id; };
  const accendi = x => esegui('UPDATE organizzazioni SET risposta_auto = ? WHERE id = 1', JSON.stringify({ attiva: true, it: 'Ricevuta', altre: 'Received', da: new Date(ora - 5 * 864e5).toISOString(), ...x }));
  const base = invii(), a = nuova('70', 'p@q.it');
  assert.equal(await p.rispondiInAutomatico(a), false); accendi({ attiva: false }); assert.equal(await p.rispondiInAutomatico(a), false);
  alias.forEach(s => { s.signature = '<b>Firma di prova</b>'; });
  accendi(); assert.equal(await p.rispondiInAutomatico(a), true); assert.equal(await p.rispondiInAutomatico(a), false);
  assert.match(Buffer.from(chieste.filter(x => x.url.endsWith('/send')).at(-1).corpo.raw, 'base64url').toString(), /gmail_signature[^]*Firma di prova/);
  alias.forEach(s => { delete s.signature; });
  const raw = Buffer.from(chieste.findLast(x => x.url.endsWith('/send')).corpo.raw, 'base64url').toString(); assert.match(raw, /Received/); assert.match(raw, /^Auto-Submitted: auto-replied/m);
  assert.equal(await p.rispondiInAutomatico(nuova('71', 'p@q.it')), false, 'stessa persona, stessa settimana');
  assert.equal(await p.rispondiInAutomatico(nuova('72', 'no-reply@q.it')), false);
  assert.equal(await p.rispondiInAutomatico(nuova('73', 'comune@esempio.it')), false, 'mai a una nostra casella');
  assert.equal(await p.rispondiInAutomatico(nuova('74', 'z@q.it', ora - 2 * 864e5)), false);
  alias = []; assert.equal(await p.rispondiInAutomatico(nuova('75', 'w@q.it')), false);
  assert.equal(invii() - base, 1);
  // la risposta automatica, tra le inviate di Gmail, non chiude la conversazione
  esegui("UPDATE posta SET auto_id = 'a1' WHERE id = ?", a); inviate = [{ id: 'a1', threadId: 't70' }]; posta.set('a1', { internalDate: String(ora + 5000) });
  await p.riconosciInviate(c); assert.equal(uno('SELECT stato FROM posta WHERE id = ?', a).stato, 'bozza');
  inviate = []; posta.clear(); esegui('UPDATE organizzazioni SET risposta_auto = NULL'); esegui("DELETE FROM posta WHERE gmail_id LIKE '7_'");
});

test('un account per più enti: si estende e si toglie; un membro tocca solo i suoi enti', async () => {
  const http = await import('node:http'); const { gestisci } = await import('./http.mjs');
  await import('./rotte/00-auth.mjs'); await import('./rotte/15-collegamenti.mjs'); await import('./rotte/48-posta.mjs');
  process.env.JG_AUTH = 'on';
  const crea = (email, ruolo) => a.creaUtente({ email, nome: email, ruolo, password: 'password-di-prova' });
  const capo = await crea('capo@x.it', 'admin'), membro = await crea('membro@x.it', 'membro'), lettore = await crea('lettore@x.it', 'lettore');
  a.assegnaOrg(membro.id, [1]); a.assegnaOrg(lettore.id, [1]);
  let chi; const s = http.createServer((q, r) => { q.utente = chi; gestisci(q, r); }); await new Promise(k => s.listen(0, '127.0.0.1', k));
  const chiama = (u, metodo, url, dati) => new Promise((ok, no) => { chi = u; const q = http.request({ port: s.address().port, host: '127.0.0.1', method: metodo, path: '/api' + url, headers: { 'content-type': 'application/json' } }, r => { let t = ''; r.on('data', x => t += x); r.on('end', () => ok({ stato: r.statusCode, dove: r.headers.location, d: t ? JSON.parse(t) : null })); }); q.on('error', no); q.end(dati && JSON.stringify(dati)); });
  const enti = () => g.collegamentiTutti('posta').filter(c => c.email === 'comune@esempio.it').map(c => c.org_id);
  const b = { servizio: 'posta', email: 'comune@esempio.it' };
  assert.equal((await chiama(lettore, 'GET', '/collegamenti')).stato, 403);
  assert.deepEqual((await chiama(membro, 'GET', '/collegamenti')).d.enti.map(o => o.id), [1]);
  assert.equal((await chiama(membro, 'PUT', '/collegamenti', { ...b, enti: [1, 2] })).stato, 400);
  assert.equal((await chiama(membro, 'GET', '/collegamenti/collega/posta?enti=1,2')).stato, 400);
  assert.match((await chiama(membro, 'GET', '/collegamenti/collega/posta?enti=1')).dove, /^https:\/\/accounts\.google\.com/);
  assert.equal((await chiama(membro, 'PATCH', '/collegamenti', { email: b.email, tutta: true })).stato, 403);
  const dati = () => JSON.stringify(g.collegamentiTutti('posta').filter(c => c.email === b.email).map(c => c.dati)), prima = dati();
  assert.equal((await chiama(membro, 'PATCH', '/collegamenti', { email: b.email, indirizzi: { 1: ['due@esempio.it'] } })).stato, 403, 'neanche solo certi indirizzi, se la casella serve enti che non vede');
  assert.equal(dati(), prima);
  assert.equal((await chiama(membro, 'PUT', '/collegamenti', { ...b, enti: [] })).stato, 200); assert.deepEqual(enti(), [2], "l'altro ente resta collegato");
  assert.equal((await chiama(capo, 'PUT', '/collegamenti', { ...b, enti: [1, 2] })).stato, 200); assert.deepEqual(enti().sort(), [1, 2]);
  assert.ok(g.collegamentiTutti('posta').filter(c => c.email === b.email).every(c => c.dati.tutta));
  await g.gapi(g.collegamentiDi(1, 'posta').find(c => c.email === b.email), 'gmail/v1/users/me/messages', { params: { q: 'in:sent' } }); // il permesso è arrivato anche qui
  const una = uno("SELECT id FROM posta WHERE gmail_id = '50'").id;
  assert.equal((await chiama(membro, 'POST', '/posta/blocco', { azione: 'sposta', ids: [una], ente: 'due' })).stato, 404);
  assert.equal((await chiama(capo, 'POST', '/posta/blocco', { azione: 'sposta', ids: [una], ente: 'uno' })).d.fatte, 1);
  assert.equal(uno('SELECT org_id FROM posta WHERE id = ?', una).org_id, 1);
  await p.leggiPosta(); s.close(); process.env.JG_AUTH = 'off';
});

test('calendario: crea, aggiorna solo ciò che cambia, toglie, e ricrea il calendario cancellato a mano', async () => {
  await collega(1, 'calendario', 'a@esempio.it');
  const c = g.collegamentiDi(1, 'calendario')[0], eventi = new Map(); let giro = [], sparito = false;
  const finto = async (_, url, { metodo, dati }) => {
    giro.push(metodo); const id = url.split('/').pop();
    if (url.endsWith('/calendars')) { sparito = false; eventi.clear(); return { id: 'cal' }; }
    if (sparito || (metodo === 'PUT' && !eventi.has(id))) throw Object.assign(new Error('no'), { google: 404 });
    metodo === 'DELETE' ? eventi.delete(id) : eventi.set(dati.id, dati);
  };
  const passa = async () => { giro = []; await sincronizza(c, finto); return giro; };
  esegui("INSERT INTO scadenze (org_id, titolo, data, ora) VALUES (1, 'KA2', '2027-03-05', '12:00'), (1, 'Report', '2027-12-31', NULL)");
  await passa();
  const [ka, rep] = [...eventi.values()];
  assert.match(ka.id, /^[a-v0-9]{5,}$/);
  assert.equal(ka.start.dateTime, '2027-03-05T12:00:00'); assert.deepEqual([rep.start.date, rep.end.date], ['2027-12-31', '2028-01-01']);
  assert.deepEqual(await passa(), [], 'niente di nuovo, nessuna chiamata');
  esegui("UPDATE scadenze SET fatta = 1 WHERE titolo = 'KA2'"); esegui("DELETE FROM scadenze WHERE titolo = 'Report'");
  assert.deepEqual(await passa(), ['PUT', 'DELETE']);
  assert.equal([...eventi.values()][0].summary, 'Fatta: KA2');
  sparito = true; esegui("UPDATE scadenze SET titolo = 'KA220'"); await passa(); await passa();
  assert.equal([...eventi.values()][0].summary, 'Fatta: KA220');
});

test('password dimenticata: un link solo, una volta, entro un\'ora; le sessioni si chiudono', async () => {
  const u = a.creaUtente({ email: 'io@esempio.it', nome: 'Io', ruolo: 'admin', password: 'password-di-prova' });
  const s = a.apriSessione(u.id), NUOVA = 'una-frase-lunga-nuova';
  assert.equal(a.creaReimposta('nessuno@esempio.it'), null);
  const primo = a.creaReimposta('IO@esempio.it').token, { token } = a.creaReimposta('io@esempio.it');
  await assert.rejects(a.reimposta(primo, NUOVA), /non vale più/);
  await assert.rejects(a.reimposta(token, NUOVA, Date.now() + 36e5 + 1), /non vale più/);
  await assert.rejects(a.reimposta(token, 'corta'), /almeno 12/);
  await a.reimposta(token, NUOVA);
  assert.equal(a.utenteDaToken(s), null);
  assert.ok(await a.accedi('io@esempio.it', NUOVA)); assert.equal(await a.accedi('io@esempio.it', 'password-di-prova'), null);
  await assert.rejects(a.reimposta(token, NUOVA), /non vale più/);
});

test('resta connesso: 30 giorni; senza, cookie che finisce col browser e 12 ore al massimo', () => {
  const req = { headers: {} }, t = Date.now(), breve = a.apriSessione(1, t, null, false), lunga = a.apriSessione(1, t);
  assert.ok(a.utenteDaToken(breve, t + 11 * 36e5)); assert.equal(a.utenteDaToken(breve, t + 13 * 36e5), null); assert.ok(a.utenteDaToken(lunga, t + 29 * 864e5));
  assert.doesNotMatch(a.cookieSessione(req, breve, false), /Max-Age/); assert.match(a.cookieSessione(req, lunga), /Max-Age=2592000/);
});

test('risposta formattata: parte con formattazione, immagini nel testo e file dal computer', async () => {
  const { pulisciHtml, testoDi } = await import('./html-email.mjs'), a = await import('./allegati-posta.mjs'), c = g.collegamentiDi(1, 'posta')[0];
  alias = [{ sendAsEmail: 'info@uno.it', verificationStatus: 'accepted', signature: '<i>Uno</i>' }];
  esegui("DELETE FROM posta_firme_ente"); esegui("UPDATE posta SET stato = 'bozza', file = NULL WHERE id = (SELECT min(id) FROM posta)");
  const e = () => uno('SELECT * FROM posta ORDER BY id LIMIT 1');
  a.allegaDalComputer(e(), 'cartella/nota.txt', Buffer.from('ciao dal computer')); a.allegaDalComputer(e(), 'via.txt', Buffer.from('x'));
  const [nota] = a.fileDi(e()); assert.match(nota.id, /^c\d+$/);
  assert.equal(a.documento(2, nota.id), undefined, "un altro ente non lo vede");
  assert.throws(() => a.allegaDalComputer(e(), 'grande.zip', Buffer.alloc(a.MAX_ALLEGATI)), /10 MB/);
  esegui('UPDATE posta SET file = ? WHERE id = ?', JSON.stringify([nota]), e().id); a.pulisciFile();
  assert.equal(uno('SELECT count(*) AS n FROM posta_file').n, 1, 'il file tolto si elimina, quello allegato resta');
  const html = pulisciHtml('<div><b>Ciao</b> <a href="https://a.it/x">sito</a></div><ul><li>uno</li></ul><img src="data:image/png;base64,iVBORw0KGgo=">');
  await p.invia(c, e(), testoDi(html), 'Io', html);
  const raw = Buffer.from(chieste.findLast(x => x.url.endsWith('/send')).corpo.raw, 'base64url').toString().replace(/=\r\n/g, '').replace(/=3D/g, '=');
  assert.match(raw, /<b>Ciao<\/b>/); assert.match(raw, /<li>uno<\/li>/); assert.match(raw, /- uno/); assert.match(raw, /sito \(https:\/\/a\.it\/x\)/); assert.match(raw, /gmail_signature[^]*<i>Uno/);
  assert.match(raw, /src="cid:immagine1@jazzgrant"/); assert.match(raw, /Content-Id: <immagine1@jazzgrant>/i); assert.doesNotMatch(raw, /data:image/);
  assert.match(raw, /filename="?cartella nota\.txt/); assert.match(raw, new RegExp(Buffer.from('ciao dal computer').toString('base64').replace('=', '')));
  assert.equal(e().bozza_html, html);
});
