// Chiavi, modelli, efficienza e competenze dall'interfaccia; allegati e chat lunghe. Rotte vere, AI finta.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-otti-'));
for (const k of ['OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'GEMINI_API_KEY', 'GEMINI_API_KEY_A_PAGAMENTO', 'AI_URL', 'AI_CHIAVE', 'AI_MODELLI', 'AI_PREZZI', 'SUPABASE_AUTH_URL']) delete process.env[k];
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', JG_AUTH: 'on', ANTHROPIC_API_KEY: 'chiave-del-server-1234', SMTP_HOST: 'smtp.esempio.it', SMTP_PASS: 'segreta-del-server' });
const vera = globalThis.fetch, inviati = [];
let stato = 200, rispondi = () => 'Va bene.';
globalThis.fetch = async (u, o) => {
  if (String(u).includes('127.0.0.1')) return vera(u, o);
  const b = o.body ? JSON.parse(o.body) : null;
  inviati.push({ url: String(u), headers: o.headers, b });
  return new Response(JSON.stringify({ content: [{ type: 'text', text: rispondi(b) }], choices: [{ message: { content: 'Ok.' } }] }), { status: stato });
};
const { uno, esegui } = await import('./db.mjs');
for (const f of ['06-ottimizzazione', '10-organizzazioni', '32-chat', '40-scadenze', '48-posta', '60-progetti']) await import(`./rotte/${f}.mjs`);
const a = await import('./auth.mjs'), { gestisci, corpo } = await import('./http.mjs');
esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('uno', 'Uno')");
const entra = (nome, ruolo) => { const u = a.creaUtente({ email: nome + '@x.it', nome, ruolo, password: 'password-di-prova' }); a.assegnaOrg(u.id, [1]); return a.apriSessione(u.id); };
const admin = entra('admin', 'admin'), mara = entra('mara', 'membro'), leo = entra('leo', 'lettore');
const server = http.createServer(async (req, res) => {
  req.utente = a.utenteDaToken(a.leggiCookie(req));
  const url = new URL(req.url, 'http://x');
  const no = a.negato(url.pathname, req.utente, { metodo: req.method, query: Object.fromEntries(url.searchParams) });
  if (no) { res.writeHead(no[0]); return res.end(JSON.stringify({ errore: no[1] })); }
  if (!(await gestisci(req, res))) { res.writeHead(404); res.end('{}'); }
});
await new Promise(ok => server.listen(0, '127.0.0.1', ok)); after(() => { server.closeAllConnections(); server.close(); });
async function api(chi, metodo, url, dati) {
  const file = Buffer.isBuffer(dati);
  const r = await vera(`http://127.0.0.1:${server.address().port}/api${url}`, { method: metodo, headers: { cookie: `jg_sessione=${chi}`, 'content-type': file ? 'application/octet-stream' : 'application/json' }, body: file ? dati : dati && JSON.stringify(dati) });
  return { stato: r.status, d: await r.json() };
}
const S = '/integrazioni/servizi', O = '/integrazioni/ottimizzazione', K = '/integrazioni/competenze';
const ultima = () => inviati.at(-1).b;
const aspetta = async f => { for (let i = 0; i < 100; i++) { if (f()) return; await new Promise(ok => setTimeout(ok, 10)); } assert.fail('non è successo in 1 secondo'); };

test('le chiavi: solo admin, non si rileggono, e togliendole torna quella del server', async () => {
  for (const chi of [mara, leo]) for (const [m, u] of [['GET', S], ['PUT', S + '/claude'], ['DELETE', S + '/claude'], ['POST', S + '/claude/prova'], ['GET', O], ['PUT', O], ['POST', K + '?nome=a.md']]) assert.equal((await api(chi, m, u, m === 'GET' ? undefined : {})).stato, 403, m + u);
  const { d } = await api(admin, 'PUT', S + '/claude', { ANTHROPIC_API_KEY: 'chiave-nuova-molto-segreta-9876' });
  assert.ok(!JSON.stringify(d).includes('molto-segreta')); assert.equal(d.find(x => x.id === 'claude').campi[0].valore, '…9876');
  assert.equal(process.env.ANTHROPIC_API_KEY, 'chiave-nuova-molto-segreta-9876');
  assert.ok(!JSON.stringify(uno("SELECT group_concat(azione || coalesce(dettaglio, '')) AS t FROM registro")).includes('segreta'));
  if (process.platform !== 'win32') assert.equal(fs.statSync(path.join(tmp, 'chiavi/servizi.json')).mode & 0o777, 0o600);
  assert.equal((await api(admin, 'POST', S + '/claude/prova')).stato, 200); assert.equal(inviati.at(-1).headers['x-api-key'], 'chiave-nuova-molto-segreta-9876');
  stato = 401; assert.equal((await api(admin, 'POST', S + '/claude/prova')).stato, 400); stato = 200;
  await api(admin, 'DELETE', S + '/claude'); assert.equal(process.env.ANTHROPIC_API_KEY, 'chiave-del-server-1234');
  for (const x of ['boh', '__proto__', 'constructor']) assert.equal((await api(admin, 'PUT', `${S}/${x}`, {})).stato, 404);
});

test("una chiave già salvata non segue un indirizzo nuovo", async () => {
  assert.equal((await api(admin, 'PUT', S + '/email', { SMTP_HOST: 'smtp.altrove.it' })).stato, 400);
  assert.equal(process.env.SMTP_HOST, 'smtp.esempio.it');
  assert.equal((await api(admin, 'PUT', S + '/email', { SMTP_HOST: 'smtp.esempio.it', SMTP_FROM: 'Uno <info@x.it>' })).stato, 200);
  assert.equal(process.env.SMTP_PASS, 'segreta-del-server');
  assert.equal((await api(admin, 'PUT', S + '/altro', { AI_URL: 'file:///etc/passwd' })).stato, 400);
});

test('i modelli: si scelgono, se ne aggiungono, almeno uno resta', async () => {
  assert.deepEqual((await api(admin, 'GET', O)).d.modelli.filter(m => m.attivo).map(m => m.id), ['claude/claude-haiku-5-5', 'claude/claude-sonnet-5-5']);
  await api(admin, 'PUT', S + '/altro', { AI_URL: 'http://localhost:11434/v1' });
  const { d } = await api(admin, 'PUT', O, { modelli: [{ id: 'altro/locale', prezzo: [0, 0] }, { id: 'claude/claude-haiku-5-5' }] });
  assert.deepEqual(d.modelli.filter(m => m.attivo).map(m => [m.id, m.prezzo]), [['altro/locale', [0, 0]], ['claude/claude-haiku-5-5', [0.1, 0.5]]]);
  assert.ok(d.modelli.some(m => m.id === 'claude/claude-sonnet-5-5' && !m.attivo));
  for (const modelli of [[], [{ id: 'claude/a,b' }], [{ id: 'claude/x', prezzo: [1] }], [{ id: 'boh/x' }]]) assert.equal((await api(admin, 'PUT', O, { modelli })).stato, 400);
  await api(admin, 'PUT', O, { modelli: null }); await api(admin, 'DELETE', S + '/altro'); assert.equal(process.env.AI_MODELLI, undefined);
});

test('efficienza e competenze cambiano le istruzioni; una competenza spenta non viaggia', async () => {
  await api(mara, 'POST', '/io/chat', { domanda: 'Come va?', modello: 'claude/claude-haiku-5-5' }); assert.match(ultima().system, /Scrivi asciutto/); assert.doesNotMatch(ultima().system, /80 parole/);
  await api(admin, 'PUT', O, { efficienza: 'massima' }); assert.equal((await api(admin, 'PUT', O, { efficienza: 'boh' })).stato, 400);
  const { d } = await api(admin, 'POST', K + '?nome=stile.md', Buffer.from('# Stile\nDai del lei.'));
  await api(mara, 'POST', '/io/chat', { domanda: 'Come va?' }); assert.match(ultima().system, /80 parole[\s\S]*Dai del lei/);
  await api(admin, 'PATCH', `${K}/${d.competenze[0].id}`, { attiva: false });
  await api(mara, 'POST', '/io/chat', { domanda: 'Come va?' }); assert.doesNotMatch(ultima().system, /Dai del lei/);
  assert.equal((await api(admin, 'POST', K + '?nome=x.exe', Buffer.from('x'))).stato, 415);
  assert.equal((await api(admin, 'POST', K + '?nome=x.md', Buffer.from([0xff, 0xfe, 0, 1]))).stato, 400);
  assert.equal((await api(admin, 'POST', K + '?nome=x.md', Buffer.from('a'.repeat(20_001)))).stato, 413);
  assert.deepEqual((await api(admin, 'DELETE', `${K}/${d.competenze[0].id}`)).d.competenze, []);
});

test('allegati: letti in quella chat soltanto, senza IBAN, e solo da chi li ha aggiunti', async () => {
  const su = (chi, nome, t) => api(chi, 'POST', '/io/allegati?nome=' + nome, Buffer.from(t));
  const { d: f } = await su(leo, 'verbale.txt', 'La riunione è il 12 marzo. IBAN IT60X0542811101000000123456');
  assert.equal((await api(mara, 'POST', '/io/chat', { domanda: 'Quando?', allegati: [f.id] })).stato, 400, "l'allegato di un altro");
  const { d: c } = await api(leo, 'POST', '/io/chat', { domanda: 'Quando?', allegati: [f.id] });
  assert.deepEqual(c.messaggi[0].allegati.map(x => x.nome), ['verbale.txt']);
  rispondi = () => 'È il 12 marzo [fatti: verbale] [guida].'; assert.equal((await api(leo, 'POST', '/io/chat/' + c.id, { domanda: 'Quando?' })).d.messaggi[1].risposta, 'È il 12 marzo.'); rispondi = () => 'Va bene.';
  let t = ultima().messages[0].content; assert.match(t, /File: verbale\.txt[\s\S]*12 marzo/); assert.ok(!t.includes('IT60X'));
  await api(leo, 'POST', '/io/chat/' + c.id, { domanda: 'E dove?' }); assert.match(ultima().messages[0].content, /12 marzo/, 'resta per le domande dopo');
  await api(leo, 'POST', '/io/chat', { domanda: 'Quando?' }); assert.doesNotMatch(ultima().messages[0].content, /12 marzo/);
  assert.equal(uno('SELECT count(*) AS n FROM documenti').n, 0);
  assert.equal((await su(leo, 'foto.png', 'x')).stato, 415); assert.equal((await su(leo, 'vuoto.txt', '  ')).stato, 422);
  await api(leo, 'DELETE', '/io/chat/' + c.id); assert.equal(uno('SELECT count(*) AS n FROM chat_allegati').n, 0, 'spariscono con la chat');
});

test('una chat lunga si riassume da sola, e a video resta intera', async () => {
  rispondi = b => (b.system.startsWith('Riassumi') ? 'RIASSUNTO-A' : 'Risposta lunga. ' + 'dettaglio '.repeat(350));
  let { d: c } = await api(mara, 'POST', '/io/chat', { domanda: 'PRIMA-DOMANDA' });
  for (const domanda of ['due', 'tre']) await api(mara, 'POST', '/io/chat/' + c.id, { domanda });
  await aspetta(() => uno('SELECT riassunto FROM chat WHERE id = ?', c.id).riassunto);
  ({ d: c } = await api(mara, 'POST', '/io/chat/' + c.id, { domanda: 'quattro' }));
  const t = inviati.filter(x => x.b && !x.b.system.startsWith('Riassumi')).at(-1).b.messages[0].content;
  assert.match(t, /RIASSUNTO-A/); assert.doesNotMatch(t, /PRIMA-DOMANDA/); assert.match(t, /Domanda: tre/);
  assert.equal(c.messaggi.length, 4); assert.equal(c.messaggi[0].domanda, 'PRIMA-DOMANDA');
});
