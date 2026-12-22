// Outlook: collegamento con Microsoft, lettura, bozza, invio e risposte date da Outlook, con un finto Microsoft e un db temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-outlook-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'prova.db'), JG_LAVORI: 'off', MICROSOFT_CLIENT_ID: 'id-ms', MICROSOFT_CLIENT_SECRET: 'segreto-ms' });
for (const k of ['GEMINI_API_KEY', 'GEMINI_API_KEY_A_PAGAMENTO', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'SUPABASE_AUTH_URL']) delete process.env[k];

// Finto Microsoft: si guarda cosa viene chiesto e si risponde da qui. Nessuna chiamata esce.
const chieste = [], posta = new Map();
let scope = 'Mail.ReadWrite Mail.Send User.Read openid profile email', scade = 3600, inviate = [];
const di = (d, stato = 200) => new Response(d == null ? null : JSON.stringify(d), { status: stato });
globalThis.fetch = async (u, o = {}) => {
  const url = new URL(u), h = o.headers || {};
  const corpo = o.body instanceof URLSearchParams ? Object.fromEntries(o.body) : h['content-type'] === 'application/json' ? JSON.parse(o.body) : o.body ?? null;
  chieste.push({ url: url.host + url.pathname, metodo: o.method || 'GET', corpo, h, params: Object.fromEntries(url.searchParams) });
  if (url.pathname.endsWith('/token')) {
    if (corpo.grant_type === 'refresh_token') return di({ access_token: 'acc2', refresh_token: 'r2', expires_in: 3600 });
    return di({ access_token: 'acc', refresh_token: 'r1', expires_in: scade, scope, id_token: 'x.' + Buffer.from(JSON.stringify({ preferred_username: 'Info@Uno.org' })).toString('base64url') + '.x' });
  }
  const p = url.pathname.replace('/v1.0/', '');
  if (p === 'me/mailFolders/inbox/messages') return di({ value: [...posta.keys()].map(id => ({ id })) });
  if (p === 'me/mailFolders/sentitems/messages') return di({ value: url.searchParams.get('$search') ? [] : inviate });
  if (p === 'me/sendMail') return di(null, 202);
  if (p === 'me/messages' && o.method === 'POST') return di({ id: 'bozza' }, 201);
  if (/^me\/messages\/[^/]+\/attachments\/a1\/\$value$/.test(p)) return new Response(Buffer.from('PDF-1'));
  if (p.endsWith('/attachments')) return di({ value: [{ id: 'a1', name: 'invito.pdf' }] });
  if (p.startsWith('me/messages/')) return di(posta.get(p.split('/')[2]));
  return di({ error: { message: 'non previsto ' + url } }, 500);
};

const { tutti, uno, esegui } = await import('./db.mjs');
await import('./rotte/10-organizzazioni.mjs');
const g = await import('./google.mjs');
const p = await import('./posta.mjs');
const { comeGmail } = await import('./outlook.mjs');
esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('uno', 'Uno')");

const msg = (id, { da = 'jane@ngo.org', a = 'info@uno.org', oggetto = 'Partnership', conv = 'c-' + id, allegati = false } = {}) => ({
  id, conversationId: conv, receivedDateTime: new Date().toISOString(), hasAttachments: allegati, subject: oggetto, internetMessageId: `<m${id}@ngo.org>`,
  from: { emailAddress: { name: 'Jane', address: da } }, toRecipients: [{ emailAddress: { address: a } }], ccRecipients: [], replyTo: [],
  body: { contentType: 'html', content: '<p>Hello, shall we work together?</p>' }, internetMessageHeaders: [{ name: 'X-Mailer', value: 'prova' }] });

test('Outlook si collega con Microsoft: permessi giusti, indirizzo dal nome di accesso, token fuori dal db', async () => {
  const u = new URL(g.urlAutorizzazione([1], 'outlook', 7));
  assert.equal(u.host, 'login.microsoftonline.com');
  assert.deepEqual(['offline_access', 'Mail.ReadWrite', 'Mail.Send'].filter(s => !u.searchParams.get('scope').split(' ').includes(s)), []);
  scope = 'Mail.ReadWrite User.Read openid';
  await assert.rejects(g.callback({ code: 'c', state: u.searchParams.get('state') }, 7), /Manca un permesso/);
  scope = 'https://graph.microsoft.com/Mail.ReadWrite https://graph.microsoft.com/mail.send openid'; scade = 0; // per esteso e in minuscolo vale lo stesso
  const da = await g.callback({ code: 'c', state: new URL(g.urlAutorizzazione([1], 'outlook', 7)).searchParams.get('state') }, 7);
  assert.equal(da.email, 'info@uno.org');
  assert.deepEqual(g.collegamentiDi(1).map(c => [c.servizio, c.email]), [['outlook', 'info@uno.org']]);
  assert.ok(!JSON.stringify(tutti('SELECT * FROM collegamenti')).includes('r1'));
  const old = process.env.MICROSOFT_CLIENT_SECRET; delete process.env.MICROSOFT_CLIENT_SECRET;
  assert.throws(() => g.urlAutorizzazione([1], 'outlook', 7), /Microsoft non configurato/);
  process.env.MICROSOFT_CLIENT_SECRET = old;
});

test("un messaggio di Outlook si legge come uno di Gmail", () => {
  const m = p.leggiMessaggio(comeGmail(msg('1'), [{ name: 'invito.pdf' }]), ['info@uno.org']);
  assert.deepEqual([m.gmail_id, m.thread_id, m.rispondi_a, m.indirizzo, m.message_id, m.allegati, m.testo], ['1', 'c-1', 'jane@ngo.org', 'info@uno.org', '<m1@ngo.org>', ['invito.pdf'], 'Hello, shall we work together?']);
  assert.equal(p.leggiMessaggio(comeGmail(msg('2', { a: 'amica@x.it' })), ['info@uno.org']), null, "non è per l'ente");
});

test('posta da Outlook: si legge, la bozza va tra le Bozze, si invia solo approvando; il token si rinnova', async () => {
  const c = g.collegamentiDi(1, 'outlook')[0];
  g.salvaDati(c, { indirizzi: ['info@uno.org'] });
  posta.set('10', msg('10', { allegati: true })); posta.set('11', msg('11', { a: 'amica@x.it' }));
  await p.leggiPosta();
  assert.deepEqual(tutti('SELECT gmail_id, thread_id, stato, allegati FROM posta').map(x => ({ ...x })), [{ gmail_id: '10', thread_id: 'c-10', stato: 'attesa', allegati: '["invito.pdf"]' }]);
  assert.ok(chieste.filter(x => x.url.startsWith('graph')).every(x => x.h.prefer === 'IdType="ImmutableId"'), 'codici che non cambiano');
  assert.equal(JSON.parse(fs.readFileSync(path.join(tmp, 'google', c.id + '.json'), 'utf8')).refresh_token, 'r2', 'Microsoft cambia il refresh token: si salva il nuovo');
  const e = uno('SELECT * FROM posta');
  assert.equal((await p.allegatoRicevuto(e, 0)).toString(), 'PDF-1');
  await p.bozzaInGmail(c, e, 'Dear Jane');
  const bozza = Buffer.from(chieste.find(x => x.url.endsWith('/me/messages') && x.metodo === 'POST').corpo, 'base64').toString();
  assert.match(bozza, /^To: jane@ngo\.org/m); assert.match(bozza, /^Subject: Re: Partnership/m); assert.match(bozza, /^In-Reply-To: <m10@ngo\.org>/m);
  assert.ok(!chieste.some(x => x.url.endsWith('/sendMail')), 'la bozza non parte');
  await p.invia(c, e, 'Dear Jane', 'Io');
  await assert.rejects(p.invia(c, e, 'Dear Jane', 'Io'), /già risposto/);
  assert.equal(chieste.filter(x => x.url.endsWith('/sendMail')).length, 1);
  assert.deepEqual({ ...uno('SELECT stato, risposta_da FROM posta') }, { stato: 'risposta', risposta_da: 'Io' });
});

test('chi risponde da Outlook: la conversazione si chiude anche qui', async () => {
  const c = g.collegamentiDi(1, 'outlook')[0];
  posta.clear(); posta.set('20', msg('20'));
  await p.leggiPosta();
  assert.equal(uno("SELECT stato FROM posta WHERE gmail_id = '20'").stato, 'attesa');
  inviate = [{ internetMessageId: '<r@uno.org>', conversationId: 'c-20', sentDateTime: new Date(Date.now() + 1000).toISOString() }];
  await p.riconosciInviate(c);
  assert.deepEqual({ ...uno("SELECT stato, risposta_da FROM posta WHERE gmail_id = '20'") }, { stato: 'risposta', risposta_da: 'Outlook' });
});

test("chi collega lo stesso indirizzo in un altro ente non prende il posto dell'account di questo ente", async () => {
  esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('altro', 'Altro')");
  const mio = g.collegamentiDi(1, 'outlook')[0];
  g.scriviToken(mio.id, 'vero');
  await g.callback({ code: 'c', state: new URL(g.urlAutorizzazione([2], 'outlook', 9)).searchParams.get('state') }, 9);
  assert.equal(g.leggiToken(mio.id), 'vero');
  assert.equal(g.leggiToken(g.collegamentiDi(2, 'outlook')[0].id), 'r1');
});
