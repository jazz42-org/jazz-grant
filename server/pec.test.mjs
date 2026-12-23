// PEC: busta del gestore e ricevute, collegamento con password, lettura, bozza, invio e risposte date dalla webmail, con un finto server e un db temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import MailComposer from 'nodemailer/lib/mail-composer/index.js';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-pec-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'prova.db'), JG_LAVORI: 'off' });
for (const k of ['GEMINI_API_KEY', 'GEMINI_API_KEY_A_PAGAMENTO', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'SUPABASE_AUTH_URL']) delete process.env[k];

const eml = o => new MailComposer(o).compile().build();
const PEC_ENTE = 'ente@pec.esempio.it';
const interna = (n, extra = {}) => eml({ from: 'Comune <protocollo@pec.comune.it>', to: PEC_ENTE, subject: 'Convocazione ' + n, text: 'Gentili, siete convocati.', messageId: `<interna${n}@comune.it>`,
  attachments: [{ filename: 'convocazione.pdf', content: 'PDF-' + n }], ...extra });
const busta = async (n, extra) => eml({ from: '"Per conto di: protocollo@pec.comune.it" <posta-certificata@pec.aruba.it>', replyTo: 'protocollo@pec.comune.it', to: PEC_ENTE,
  subject: 'POSTA CERTIFICATA: Convocazione ' + n, headers: { 'X-Trasporto': 'posta-certificata' }, text: 'Messaggio di posta certificata',
  attachments: [{ filename: 'daticert.xml', content: '<postacert/>' }, { filename: 'postacert.eml', content: await interna(n, extra), contentType: 'message/rfc822' }, { filename: 'smime.p7s', content: 'firma' }] });
const ricevuta = () => eml({ from: 'posta-certificata@pec.aruba.it', to: PEC_ENTE, subject: 'ACCETTAZIONE: Re: Convocazione', headers: { 'X-Ricevuta': 'accettazione' }, text: 'Ricevuta di accettazione' });

// Finto server PEC: cartelle in memoria, la password giusta è "giusta".
const cartelle = { INBOX: [], 'Posta inviata': [], Bozze: [] }, appese = [], inviati = [], connessioni = [];
class Finto {
  constructor(cfg, pass) { Object.assign(this, { cfg, pass, usable: true }); connessioni.push(cfg); }
  on() {}
  async connect() { if (!['giusta', 'altra'].includes(this.pass)) throw Object.assign(new Error('auth'), { authenticationFailed: true }); }
  async logout() { this.usable = false; }
  async getMailboxLock(p) { this.mailbox = { path: p, uidValidity: 7n }; return { release() {} }; }
  async search(q) { return cartelle[this.mailbox.path].filter(m => !q.to || m.to === q.to).map(m => m.uid); }
  async fetchOne(uid, q) { return { source: cartelle.INBOX.find(m => String(m.uid) === String(uid))?.source?.subarray(0, q.source.maxLength) }; }
  async list() { return [{ path: 'INBOX', name: 'INBOX' }, { path: 'Posta inviata', name: 'Posta inviata', specialUse: '\\Sent' }, { path: 'Bozze', name: 'Bozze', specialUse: '\\Drafts' }]; }
  async append(p, raw, flags) { appese.push({ p, raw: raw.toString(), flags }); }
  async *fetch(uid) { for (const m of cartelle[this.mailbox.path].filter(m => uid.includes(m.uid))) yield m.f; }
}

const { tutti, uno, esegui } = await import('./db.mjs');
await import('./rotte/10-organizzazioni.mjs');
const g = await import('./google.mjs');
const p = await import('./posta.mjs');
const pec = await import('./pec.mjs');
pec.finti.client = (cfg, pass) => new Finto(cfg, pass);
pec.finti.trasporto = () => ({ verify: async () => true, sendMail: async o => { inviati.push(o); } });
esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('uno', 'Uno')");

test("dalla busta della PEC si legge l'email vera; le ricevute del gestore non sono posta", async () => {
  const m = p.leggiMessaggio(await pec.comeGmail('7:1', await busta(1)), [PEC_ENTE]);
  assert.deepEqual([m.rispondi_a, m.indirizzo, m.oggetto, m.allegati, m.thread_id, m.testo], ['protocollo@pec.comune.it', PEC_ENTE, 'Convocazione 1', ['convocazione.pdf'], '<interna1@comune.it>', 'Gentili, siete convocati.']);
  assert.equal(await pec.comeGmail('7:2', await ricevuta()), null);
});

test('collegare la PEC: si prova l\'accesso, gestori noti o server su internet con porte cifrate; la password non sta nel db', async () => {
  const b = { gestore: 'aruba', email: PEC_ENTE, password: 'sbagliata' };
  await assert.rejects(pec.collegaPec(b, [1]), /Accesso alla PEC non riuscito/);
  await assert.rejects(pec.collegaPec({ ...b, gestore: 'altro', imap_host: 'localhost', smtp_host: 'localhost', password: 'giusta' }, [1]), /nome del server|non è un server su internet|non esiste/);
  await assert.rejects(pec.collegaPec({ ...b, gestore: 'altro', imap_host: 'imap.esempio.it', imap_porta: 143, smtp_host: 'smtp.esempio.it', password: 'giusta' }, [1]), /Porte ammesse/);
  await assert.rejects(pec.collegaPec({ ...b, gestore: 'inventato', password: 'giusta' }, [1]), /Scegli il gestore/);
  assert.equal(g.collegamentiDi(1).length, 0, 'niente salvato finché non entra');
  await pec.collegaPec({ ...b, email: ' ENTE@pec.esempio.it ', password: 'giusta' }, [1]);
  const c = g.collegamentiDi(1, 'pec')[0];
  assert.deepEqual([c.email, c.dati.pec.imap.host, c.dati.pec.smtp.port, c.dati.pec.utente], [PEC_ENTE, 'imaps.pec.aruba.it', 465, PEC_ENTE]);
  assert.ok(!JSON.stringify(tutti('SELECT * FROM collegamenti')).includes('giusta'));
});

test('posta dalla PEC: entra solo il messaggio, la bozza va tra le Bozze, la risposta parte come PEC solo approvando', async () => {
  const c = g.collegamentiDi(1, 'pec')[0];
  g.salvaDati(c, { indirizzi: [PEC_ENTE] });
  cartelle.INBOX.push({ uid: 1, source: await busta(1) }, { uid: 2, source: await ricevuta() });
  await p.leggiPosta();
  assert.deepEqual(tutti('SELECT gmail_id, rispondi_a, oggetto, stato FROM posta').map(x => ({ ...x })), [{ gmail_id: '7:1', rispondi_a: 'protocollo@pec.comune.it', oggetto: 'Convocazione 1', stato: 'attesa' }]);
  const e = uno('SELECT * FROM posta');
  assert.equal((await p.allegatoRicevuto(e, 0)).toString(), 'PDF-1');
  await p.bozzaInGmail(c, e, 'Gentili, confermiamo.');
  assert.equal(appese.at(-1).p, 'Bozze'); assert.ok(appese.at(-1).flags.includes('\\Draft'));
  assert.match(appese.at(-1).raw, /^In-Reply-To: <interna1@comune\.it>/m);
  assert.equal(inviati.length, 0, 'la bozza non parte');
  await assert.rejects(p.invia(c, { ...e, indirizzo: 'altro@pec.esempio.it' }, 'x', 'Io'), /può rispondere solo da/);
  await p.invia(c, e, 'Gentili, confermiamo.', 'Io');
  await assert.rejects(p.invia(c, e, 'Gentili, confermiamo.', 'Io'), /già risposto/);
  assert.equal(inviati.length, 1);
  assert.deepEqual(inviati[0].envelope, { from: PEC_ENTE, to: ['protocollo@pec.comune.it'] });
  assert.equal(appese.at(-1).p, 'Posta inviata', 'la copia resta tra le inviate della PEC');
  assert.equal(uno('SELECT stato FROM posta').stato, 'risposta');
});

test('chi risponde dalla webmail della PEC: la conversazione si chiude anche qui', async () => {
  const c = g.collegamentiDi(1, 'pec')[0];
  cartelle.INBOX.push({ uid: 3, source: await busta(2) });
  await p.leggiPosta();
  assert.equal(uno("SELECT stato FROM posta WHERE gmail_id = '7:3'").stato, 'attesa');
  cartelle['Posta inviata'].push({ uid: 1, to: 'protocollo@pec.comune.it', f: { envelope: { messageId: '<r@pec.esempio.it>', inReplyTo: '<interna2@comune.it>', date: new Date(Date.now() + 1000) }, headers: Buffer.from('References: <interna2@comune.it>\r\n') } });
  await p.riconosciInviate(c);
  assert.deepEqual({ ...uno("SELECT stato, risposta_da FROM posta WHERE gmail_id = '7:3'") }, { stato: 'risposta', risposta_da: 'PEC' });
});

test('busta firmata come quelle dei gestori: postacert.eml dentro a multipart/signed e multipart/mixed', async () => {
  const dentro = (await interna(9)).toString();
  const raw = ['From: "Per conto di: protocollo@pec.comune.it" <posta-certificata@pec.aruba.it>', `To: ${PEC_ENTE}`, 'Subject: POSTA CERTIFICATA: Convocazione 9', 'X-Trasporto: posta-certificata',
    'MIME-Version: 1.0', 'Content-Type: multipart/signed; protocol="application/x-pkcs7-signature"; micalg=sha-256;', '\tboundary="----FIRMA"', '',
    '------FIRMA', 'Content-Type: multipart/mixed; boundary="----MISTO"', '',
    '------MISTO', 'Content-Type: text/plain; charset=UTF-8', '', 'Messaggio di posta certificata', '',
    '------MISTO', 'Content-Type: application/xml; name="daticert.xml"', 'Content-Disposition: inline; filename="daticert.xml"', '', '<postacert tipo="posta-certificata"/>', '',
    '------MISTO', 'Content-Type: message/rfc822; name="postacert.eml"', 'Content-Disposition: inline; filename="postacert.eml"', '', dentro, '',
    '------MISTO--', '', '------FIRMA', 'Content-Type: application/x-pkcs7-signature; name="smime.p7s"', 'Content-Transfer-Encoding: base64', '', 'ZmlybWE=', '', '------FIRMA--', ''].join('\r\n');
  const m = p.leggiMessaggio(await pec.comeGmail('7:9', Buffer.from(raw)), [PEC_ENTE]);
  assert.deepEqual([m.oggetto, m.allegati, m.thread_id, m.testo], ['Convocazione 9', ['convocazione.pdf'], '<interna9@comune.it>', 'Gentili, siete convocati.']);
});

test("un'anomalia (mittente non PEC) non si spaccia per PEC e non riceve risposte automatiche", async () => {
  const raw = await eml({ from: 'posta-certificata@pec.aruba.it', replyTo: 'finto@ministero.example', to: PEC_ENTE, subject: 'ANOMALIA MESSAGGIO: Urgente', headers: { 'X-Trasporto': 'errore' }, text: 'Il messaggio non è certificato',
    attachments: [{ filename: 'postacert.eml', content: await interna(5), contentType: 'message/rfc822' }] });
  const m = p.leggiMessaggio(await pec.comeGmail('7:50', raw), [PEC_ENTE]);
  assert.equal(m.oggetto, 'ANOMALIA MESSAGGIO: Urgente');
  assert.equal(m.automatica, true);
});

test("chi collega una PEC con l'indirizzo di un altro ente ma un'altra password resta una casella a parte", async () => {
  esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('due', 'Due')");
  await pec.collegaPec({ gestore: 'aruba', email: PEC_ENTE, password: 'altra' }, [2]);
  const [mia, sua] = [1, 2].map(o => g.collegamentiDi(o, 'pec')[0]);
  assert.notEqual(g.gruppo(mia), g.gruppo(sua));
  await pec.collegaPec({ gestore: 'aruba', email: PEC_ENTE, password: 'giusta' }, [2]);
  assert.equal(g.gruppo(mia), g.gruppo(g.collegamentiDi(2, 'pec')[0]), 'con la stessa password è la stessa casella');
});

test('server della PEC: anche gli IPv6 che portano a un IPv4 interno sono rifiutati', async () => {
  const { ipPrivato } = await import('./rete.mjs');
  for (const ip of ['64:ff9b::a00:1', '2002:a00:1::1', '2001:0:4136:e378::1', '::ffff:10.0.0.1', '10.1.2.3']) assert.ok(ipPrivato(ip), ip);
  for (const ip of ['2a00:1450:4001::1', '8.8.8.8']) assert.ok(!ipPrivato(ip), ip);
});

test("PEC: l'errore di Aruba dice della password per programmi di posta; per un altro gestore la porta d'uscita si trova da sola", async () => {
  await assert.rejects(pec.collegaPec({ gestore: 'aruba', email: PEC_ENTE, password: 'sbagliata' }, [1]), /password per programmi di posta/);
  assert.ok(pec.GESTORI.aruba.domini.includes('certificazioneposta.it'));
  const prima = pec.finti.trasporto;
  pec.finti.trasporto = cfg => ({ verify: async () => { if (cfg.smtp.port !== 587) throw new Error('no'); } });
  const dns = await import('node:dns/promises'), lookup = dns.default.lookup;
  dns.default.lookup = async () => [{ address: '93.184.216.34', family: 4 }];
  try { await pec.collegaPec({ gestore: 'altro', email: 'ufficio@pec.altro.example', imap_host: 'imap.altro.example', smtp_host: 'smtp.altro.example', password: 'giusta' }, [1]); }
  finally { pec.finti.trasporto = prima; dns.default.lookup = lookup; }
  assert.equal(g.collegamentiDi(1, 'pec').find(c => c.email === 'ufficio@pec.altro.example').dati.pec.smtp.port, 587);
});

test("PEC solo HTML molto annidata: si legge in fretta; un messaggio enorme non si scarica intero e l'allegato si apre dalla webmail", async () => {
  const inizio = Date.now(), n = 60_000;
  const semplice = await pec.comeGmail('7:59', await busta(59, { attachments: [], text: undefined, html: '<p>Siete convocati</p>' })), grezza = await pec.comeGmail('7:60', await busta(60, { attachments: [], text: undefined, html: '<div>'.repeat(n) + 'Siete convocati' + '</div>'.repeat(n) })), m = p.leggiMessaggio(grezza, [PEC_ENTE]);
  assert.ok(!semplice.payload.parts.some(x => x.mimeType === 'text/plain'), "il testo non lo ricava la libreria");
  assert.equal(m.testo.trim(), 'Siete convocati'); assert.ok(Date.now() - inizio < 5000);
  cartelle.INBOX.push({ uid: 61, source: Buffer.alloc(pec.MAX_PEC + 1000, 'a') });
  await assert.rejects(pec.PEC.allegato(g.collegamentiDi(1, 'pec')[0], '7:61', 0), { stato: 413 });
});
