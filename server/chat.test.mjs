// Chat con la Memoria e casella condivisa: ognuno vede solo i suoi enti e le sue chat. Rotte vere, AI finta.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-chat-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', JG_AUTH: 'on', GEMINI_API_KEY: 'finta' });
delete process.env.SUPABASE_AUTH_URL;
let risposta = '', chiesto = '';
const vera = globalThis.fetch;
globalThis.fetch = async (u, o) => {
  if (!String(u).includes('generativelanguage')) return vera(u, o);
  chiesto = JSON.parse(o.body).contents[0].parts[0].text;
  return risposta ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: risposta }] } }] })) : new Response('{"error":{"message":"rotta"}}', { status: 400 });
};
const { uno, tutti, esegui } = await import('./db.mjs');
for (const f of ['10-organizzazioni', '30-brain', '32-chat', '40-scadenze', '48-posta', '60-progetti']) await import(`./rotte/${f}.mjs`);
const a = await import('./auth.mjs'), { gestisci, corpo } = await import('./http.mjs');
const { radici } = await import('./brain/cerca.mjs');
for (const n of ['Uno', 'Due']) esegui('INSERT INTO organizzazioni (slug, nome) VALUES (?, ?)', n.toLowerCase(), n);
const doc = (org, titolo, testo) => esegui("INSERT INTO documenti (org_id, percorso, titolo, testo, stato) VALUES (?, ?, ?, ?, 'letto')", org, titolo + '.pdf', titolo, testo);
doc(1, 'Accordo Alfa', 'Il progetto Alfa finisce a marzo. IBAN IT60X0542811101000000123456'); doc(2, 'Accordo Beta', 'Il progetto Beta finisce ad aprile.'); doc(1, 'Credenziali banca', 'Il progetto usa il codice Zeta.');
for (const [org, id] of [[1, 'm1'], [2, 'm2']]) esegui("INSERT INTO posta (org_id, gmail_id, da, rispondi_a, indirizzo, oggetto, ricevuta, stato, bozza) VALUES (?, ?, 'x@x.it', 'x@x.it', 'info@x.it', 'Ciao', '2026-12-19', 'bozza', 'Salve')", org, id);

const entra = (nome, ruolo, org) => { const u = a.creaUtente({ email: nome + '@x.it', nome, ruolo, password: 'password-di-prova' }); a.assegnaOrg(u.id, org); return a.apriSessione(u.id); };
const admin = entra('admin', 'admin', []), mara = entra('mara', 'membro', [1]), leo = entra('leo', 'lettore', [1]);
const server = http.createServer(async (req, res) => { // gli stessi controlli di index.mjs
  req.utente = a.utenteDaToken(a.leggiCookie(req));
  const url = new URL(req.url, 'http://x');
  if (req.method !== 'GET') req.corpoLetto = await corpo(req);
  const no = a.negato(url.pathname, req.utente, { metodo: req.method, query: Object.fromEntries(url.searchParams), corpo: req.corpoLetto });
  if (no) { res.writeHead(no[0]); return res.end(JSON.stringify({ errore: no[1] })); }
  if (!(await gestisci(req, res))) { res.writeHead(404); res.end('{}'); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok)); after(() => { server.closeAllConnections(); server.close(); });
async function api(chi, metodo, url, dati) {
  const r = await vera(`http://127.0.0.1:${server.address().port}/api${url}`, { method: metodo, headers: { cookie: `jg_sessione=${chi}`, 'content-type': 'application/json' }, body: dati && JSON.stringify(dati) });
  return { stato: r.status, d: await r.json() };
}

test('radici: singolare e plurale insieme, niente parole vuote', () => assert.deepEqual(radici('Quali sono i progetti della scuola?'), ['progett', 'scuol']));

test('la chat risponde con le fonti, solo dagli enti visibili, e senza IBAN', async () => {
  risposta = 'Alfa finisce a **marzo** [1] [9].';
  const { d } = await api(mara, 'POST', '/io/chat', { domanda: 'Quando finisce il progetto?' });
  assert.equal(d.messaggi[0].risposta, 'Alfa finisce a marzo [1].');
  assert.deepEqual(d.messaggi[0].fonti.map(f => [f.slug, f.titolo]), [['uno', 'Accordo Alfa']]);
  assert.ok(chiesto.includes('Alfa') && !chiesto.includes('Beta') && !chiesto.includes('IT60X') && !chiesto.includes('Zeta'));
  await api(leo, 'POST', '/io/chat', { domanda: 'Che cosa dice su lfa?' }); assert.ok(!chiesto.includes('Accordo Alfa'), 'solo a inizio parola');
  await api(admin, 'POST', '/io/chat', { domanda: 'Quando finisce il progetto?' }); assert.ok(chiesto.includes('Beta'), "l'admin vede tutto");
  await api(admin, 'POST', '/io/chat', { domanda: 'Quando finisce il progetto?', org: 'uno' }); assert.ok(!chiesto.includes('Beta'), 'un ente solo');
  assert.equal((await api(mara, 'POST', '/io/chat', { domanda: 'Progetto?', org: 'due' })).stato, 403);
});

test("l'assistente porta solo in pagine di JazzGrant, conosce la situazione, e usa solo modelli con la chiave", async () => {
  risposta = 'Apri la Posta {/posta} {https://male.it} {/posta/../api/x}.';
  const { d } = await api(mara, 'POST', '/io/chat', { domanda: 'Cosa devo fare?' });
  assert.equal(d.messaggi[0].risposta, 'Apri la Posta {/posta}.');
  assert.match(chiesto, /Uno: 1 email a cui rispondere/); assert.doesNotMatch(chiesto, /Due: /);
  await api(leo, 'POST', '/io/chat', { domanda: 'Cosa devo fare?' }); assert.doesNotMatch(chiesto, /email a cui rispondere/, 'il lettore non sa della posta');
  assert.equal((await api(mara, 'POST', '/io/chat', { domanda: 'Progetto?', modello: 'openai/gpt-6-luna' })).stato, 400);
  assert.ok((await api(mara, 'GET', '/io/modelli')).d.every(m => m.id === 'auto' || m.id.startsWith('gemini/')));
  await api(mara, 'DELETE', '/io/chat/' + d.id);
});

test('le chat sono private, continuano, si eliminano; il lettore può chiedere; un errore non lascia niente', async () => {
  const [c] = (await api(mara, 'GET', '/io/chat')).d;
  for (const [m, dati] of [['GET'], ['POST', { domanda: 'x' }], ['DELETE']]) assert.equal((await api(admin, m, '/io/chat/' + c.id, dati)).stato, 404);
  assert.equal((await api(mara, 'POST', '/io/chat/' + c.id, { domanda: 'E poi?' })).d.messaggi.length, 2);
  assert.ok(chiesto.includes('Accordo Alfa') && chiesto.includes('conversazione_finora'), 'la domanda corta si capisce da quella prima');
  assert.equal((await api(leo, 'POST', '/io/chat', { domanda: 'Progetto?' })).stato, 200);
  risposta = ''; const n = uno('SELECT count(*) AS n FROM chat').n;
  assert.equal((await api(mara, 'POST', '/io/chat', { domanda: 'Progetto?' })).stato, 502); assert.equal(uno('SELECT count(*) AS n FROM chat').n, n);
  assert.equal((await api(mara, 'DELETE', '/io/chat/' + c.id)).stato, 200);
  assert.equal(tutti('SELECT 1 FROM chat_messaggi WHERE chat_id = ?', c.id).length, 0);
});

test('casella condivisa: ognuno vede e tocca solo la posta dei suoi enti; il lettore niente', async () => {
  assert.deepEqual((await api(admin, 'GET', '/posta')).d.email.map(e => e.slug).sort(), ['due', 'uno']);
  assert.deepEqual((await api(mara, 'GET', '/posta')).d.email.map(e => e.slug), ['uno']);
  assert.equal((await api(leo, 'GET', '/posta')).stato, 403);
  const ids = tutti('SELECT id FROM posta ORDER BY id').map(x => x.id), stati = () => tutti('SELECT stato FROM posta ORDER BY id').map(x => x.stato);
  assert.equal((await api(mara, 'POST', '/posta/blocco', { azione: 'archivia', ids })).d.fatte, 1); assert.deepEqual(stati(), ['archiviata', 'bozza']);
  await api(mara, 'POST', '/posta/blocco', { azione: 'ripristina', ids }); assert.deepEqual(stati(), ['bozza', 'bozza']);
  await api(mara, 'POST', '/posta/blocco', { azione: 'risposto', ids }); assert.deepEqual(stati(), ['risposta', 'bozza']);
  assert.equal((await api(mara, 'POST', '/posta/blocco', { azione: 'altro', ids })).stato, 400);
  assert.equal((await api(leo, 'POST', '/posta/blocco', { azione: 'archivia', ids })).stato, 403);
  assert.equal((await api(mara, 'POST', '/organizzazioni/due/risposte-tipo', { situazione: 'a', risposta: 'b' })).stato, 403);
  const parentesi = await api(admin, 'POST', `/organizzazioni/due/posta/${ids[1]}/invia`, { bozza: 'Ciao [da confermare: data]' });
  assert.equal(parentesi.stato, 409); assert.match(parentesi.d.errore, /parentesi quadre/);
});

test("email di una casella condivisa: si vedono solo i propri enti tra quelli dove spostarla", async () => {
  for (const o of [1, 2]) esegui("INSERT INTO collegamenti (org_id, servizio, email) VALUES (?, 'posta', 'comune@x.it')", o);
  esegui('UPDATE posta SET collegamento_id = (SELECT id FROM collegamenti c WHERE c.org_id = posta.org_id)');
  const id = uno('SELECT id FROM posta WHERE org_id = 1').id, enti = async chi => (await api(chi, 'GET', '/organizzazioni/uno/posta/' + id)).d.enti.map(o => o.slug);
  assert.deepEqual(await enti(mara), ['uno']); assert.deepEqual(await enti(admin), ['due', 'uno']);
});
