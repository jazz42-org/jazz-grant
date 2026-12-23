// L'assistente che fa le cose: AI finta, rotte vere. Permessi, modifiche, annullamento.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-mani-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', JG_AUTH: 'on', GEMINI_API_KEY: 'finta' });
let copione = [], chiesto = [];
globalThis.fetch = async (u, o) => {
  chiesto.push(JSON.parse(o.body).contents[0].parts[0].text);
  const t = copione.length > 1 ? copione.shift() : copione[0];
  return t ? new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: t }] } }] })) : new Response('{"error":{"message":"rotta"}}', { status: 400 });
};
const { uno, esegui } = await import('./db.mjs');
const { abbina } = await import('./http.mjs');
const { pulisciSito } = await import('./rotte/10-organizzazioni.mjs');
await import('./rotte/32-chat.mjs');
for (const n of ['Uno', 'Due']) esegui('INSERT INTO organizzazioni (slug, nome) VALUES (?, ?)', n.toLowerCase(), n);
for (const [org, t] of [[1, 'PIF Uno 2024'], [1, 'PIF Uno 2025'], [1, 'Statuto'], [1, 'PIF credenziali'], [2, 'PIF Due']]) esegui("INSERT INTO documenti (org_id, percorso, titolo, testo, stato) VALUES (?, ?, ?, 'OID E10000001', 'letto')", org, t + '.pdf', t);
const membro = { id: 1, nome: 'M', email: 'm@x.it', ruolo: 'membro' }, lettore = { ...membro, id: 2, email: 'l@x.it', ruolo: 'lettore' };
for (const u of [membro, lettore]) { esegui('INSERT INTO utenti (id, email, nome, ruolo, hash, creato) VALUES (?, ?, ?, ?, ?, ?)', u.id, u.email, u.nome, u.ruolo, 'x', '2026-01-01'); esegui('INSERT INTO utenti_org (utente_id, org_id) VALUES (?, 1)', u.id); }
const rotta = (utente, metodo, url, dati) => { const x = abbina(metodo, '/api' + url); return x.fn({ req: { utente }, res: {}, params: x.params, query: {}, corpo: async () => dati }); };
const chiedi = async (utente, ...righe) => { copione = righe; chiesto = []; return rotta(utente, 'POST', '/io/chat', { domanda: 'Prova' }); };
const A = (nome, dati) => 'AZIONE ' + JSON.stringify({ strumento: nome, ...dati });
const org = (id = 1) => uno('SELECT * FROM organizzazioni WHERE id = ?', id);

test('conta tutti i PIF dei suoi enti, senza credenziali, e li cita', async () => {
  const c = await chiedi(membro, A('elenca_documenti', { parole: 'PIF' }), 'Ne conosco 2 [1] [2].'), ultimo = chiesto.at(-1);
  assert.match(ultimo, /Totale: 2 \(Uno 2\)/); assert.doesNotMatch(ultimo, /PIF Due|credenziali,/);
  assert.equal(c.messaggi[0].fonti.length, 2); assert.deepEqual(c.messaggi[0].modifiche, []);
});

test('i PIF degli enti si contano a parte da quelli dei partner', async () => {
  esegui("UPDATE documenti SET categoria = CASE WHEN titolo LIKE '%2024' THEN 'profilo' ELSE 'pif' END WHERE titolo LIKE 'PIF%20%'"); esegui("INSERT INTO documenti (org_id, percorso, titolo, testo, stato, categoria) VALUES (1, 'PIF Gamma.pdf', 'PIF Gamma', '', 'letto', 'partner')");
  await chiedi(membro, A('elenca_pif', {}), 'Ok.');
  assert.match(chiesto.at(-1), /Totale: 2 PIF degli enti\. A parte, 1 PIF di partner/); assert.doesNotMatch(chiesto.at(-1), /Due: /);
});

test('trova un dato dentro i testi, parola intera, solo nei suoi enti', async () => {
  esegui("UPDATE documenti SET testo = 'Topic EPIC. Ente Uno, PIC 900000001' WHERE titolo = 'Statuto'"); esegui("UPDATE documenti SET testo = 'Topic PIC 900000002' WHERE org_id = 2 OR titolo LIKE '%credenziali%'");
  await chiedi(membro, [A('cerca_nei_testi', { testo: 'PIC' }), A('cerca_nei_testi', { testo: 'opic' }), A('cerca_nei_testi', { testo: 'a.*(' })].join('\n'), 'Ok.');
  assert.match(chiesto.at(-1), /Statuto, Uno.*900000001/); assert.doesNotMatch(chiesto.at(-1), /900000002/); assert.equal(chiesto.at(-1).match(/Non compare/g).length, 2);
});

test('aggiorna l\'anagrafica e si annulla, ma non sopra il lavoro di un altro', async () => {
  let c = await chiedi(membro, A('aggiorna_ente', { ente: 'uno', campi: { oid: 'E10000001', sito: 'www.uno.it' } }), 'Aggiunto.');
  assert.equal(org().oid, 'E10000001'); assert.equal(org().sito, 'https://www.uno.it/');
  const m = c.messaggi[0]; assert.equal(m.modifiche.length, 1); assert.equal(m.modifiche[0].annulla, undefined);
  esegui("UPDATE organizzazioni SET oid = 'E10000009' WHERE id = 1");
  await assert.rejects(rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: m.id, n: 0 }), { stato: 409 });
  esegui("UPDATE organizzazioni SET oid = 'E10000001' WHERE id = 1");
  c = await rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: m.id, n: 0 });
  assert.equal(org().oid, null); assert.equal(org().sito, null); assert.equal(c.messaggi[0].modifiche[0].annullata, true);
  await assert.rejects(rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: m.id, n: 0 }), { stato: 404 });
});

test('niente fuori dai permessi: lettore, altri enti, campi e strumenti inventati', async () => {
  let c = await chiedi(lettore, A('aggiorna_ente', { ente: 'uno', campi: { oid: 'E10000002' } }), 'No.');
  assert.equal(org().oid, null); assert.equal(c.messaggi[0].modifiche.length, 0); assert.match(chiesto.at(-1), /non riuscito/);
  c = await chiedi(membro, [A('aggiorna_ente', { ente: 'due', campi: { oid: 'E10000002' } }), A('aggiorna_ente', { ente: 'uno', campi: { archiviata: 1 } }), A('aggiorna_ente', { ente: 'uno', campi: { oid: '12' } }), A('elimina_ente', { ente: 'uno' }), A('constructor', {}), 'AZIONE {rotto}'].join('\n'), 'No.');
  assert.equal(chiesto.at(-1).match(/non riuscito/g).length, 6); assert.equal(org(2).oid, null); assert.equal(org().archiviata, 0); assert.equal(c.messaggi[0].modifiche.length, 0);
});

test('scadenze, progetti, PIF e bozze: scritti e riportati com\'erano', async () => {
  const p = Number(esegui("INSERT INTO progetti (org_id, azione, titolo, stato, dati) VALUES (1, 'KA152', 'Alfa', 'approvato', '{\"partner\":[{\"nome\":\"Beta\"}]}')").lastInsertRowid);
  const e = Number(esegui("INSERT INTO posta (org_id, gmail_id, da, rispondi_a, indirizzo, oggetto, ricevuta, stato, bozza) VALUES (1, 'm1', 'x@x.it', 'x@x.it', 'i@x.it', 'Ciao', '2026-12-19', 'bozza', 'Salve')").lastInsertRowid);
  const stato = () => JSON.stringify([uno('SELECT count(*) AS n FROM scadenze WHERE org_id = 1').n, JSON.parse(uno('SELECT dati FROM progetti WHERE id = ?', p).dati).partner, JSON.parse(uno('SELECT dati FROM progetti WHERE id = ?', p).dati).inizio ?? null, uno("SELECT testo FROM pif WHERE org_id = 1 AND chiave = 'presentazione'")?.testo || '', uno('SELECT bozza FROM posta WHERE id = ?', e).bozza]);
  const prima = stato();
  const c = await chiedi(membro, [A('aggiungi_scadenza', { ente: 'uno', titolo: 'Rapporto', data: '2027-01-10' }), A('aggiorna_progetto', { id: p, campi: { inizio: '2026-01-01' } }), A('aggiungi_partner', { id: p, nome: 'Gamma' }), A('scrivi_pif', { ente: 'uno', chiave: 'presentazione', testo: 'We are Uno.' }), A('scrivi_bozza', { id: e, testo: 'Buongiorno' })].join('\n'), 'Fatto.');
  const m = c.messaggi[0]; assert.equal(m.modifiche.length, 5, chiesto.at(-1));
  assert.match(stato(), /^\[1,.*Gamma.*2026-01-01.*We are Uno.*Buongiorno/);
  for (const n of [4, 3, 2, 1, 0]) await rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: m.id, n });
  assert.equal(stato(), prima);
});

test('un giro infinito si ferma, e se l\'AI cade le modifiche fatte si vedono', async () => {
  let c = await chiedi(membro, A('leggi_ente', { ente: 'uno' })); assert.equal(chiesto.length, 7); assert.doesNotMatch(c.messaggi[0].risposta, /AZIONE/);
  c = await chiedi(membro, A('aggiorna_ente', { ente: 'uno', campi: { citta: 'Napoli' } }), ''); assert.equal(c.messaggi[0].modifiche.length, 1);
});

test('il sito si incolla come viene, ma è solo un indirizzo web', () => {
  assert.equal(pulisciSito(' www.associazione.org '), 'https://www.associazione.org/'); assert.equal(pulisciSito(''), null);
  for (const x of ['javascript:alert(1)', 'ciao', 'mailto:a@b.it', 'ftp://x.it']) assert.throws(() => pulisciSito(x), { stato: 400 });
});

test('dopo aver letto testi di fuori una modifica aspetta la conferma, poi si fa e si annulla', async () => {
  esegui('UPDATE organizzazioni SET pic = NULL WHERE id = 1');
  const conferma = (utente, c, n = 0) => rotta(utente, 'POST', `/io/chat/${c.id}/conferma`, { messaggio: c.messaggi.at(-1).id, n });
  const cambia = A('aggiorna_ente', { ente: 'uno', campi: { pic: '900000009' } });
  let c = await chiedi(membro, A('cerca_nei_testi', { testo: 'PIC' }), cambia, 'Pronto.');
  assert.equal(org().pic, null, 'niente scritto'); assert.match(chiesto.at(-1), /da confermare/);
  const x = c.messaggi[0].modifiche[0]; assert.equal(x.da_confermare, true); assert.equal(x.proposta, undefined); assert.match(x.testo, /900000009/);
  await assert.rejects(rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: c.messaggi[0].id, n: 0 }), { stato: 404 });
  await assert.rejects(conferma(lettore, c), { stato: 404 }, 'solo chi ha la chat');
  c = await conferma(membro, c); assert.equal(org().pic, '900000009'); assert.equal(c.messaggi[0].modifiche[0].da_confermare, undefined);
  await assert.rejects(conferma(membro, c), { stato: 404 }, 'una volta sola');
  await rotta(membro, 'POST', `/io/chat/${c.id}/annulla`, { messaggio: c.messaggi[0].id, n: 0 }); assert.equal(org().pic, null);
  copione = [cambia, 'Pronto.']; // nella stessa chat le risposte di prima contano come testi di fuori
  c = await rotta(membro, 'POST', '/io/chat/' + c.id, { domanda: 'Prova' }); assert.equal(org().pic, null); assert.equal(c.messaggi[1].modifiche[0].da_confermare, true);
  esegui("UPDATE utenti SET ruolo = 'lettore' WHERE id = 1");
  await assert.rejects(conferma({ ...membro, ruolo: 'lettore' }, c), { stato: 409 }, 'valgono i permessi di adesso'); assert.equal(org().pic, null);
  esegui("UPDATE utenti SET ruolo = 'membro' WHERE id = 1");
});

test('anche un documento già davanti all\'AI o un allegato fanno aspettare la conferma, e il testo proposto si vede intero', async () => {
  const lungo = 'We are Uno. '.repeat(80).trim(), scrivi = A('scrivi_pif', { ente: 'uno', chiave: 'presentazione', testo: lungo });
  copione = [scrivi, 'Pronto.']; let c = await rotta(membro, 'POST', '/io/chat', { domanda: 'Statuto' });
  assert.equal(c.messaggi[0].modifiche[0].da_confermare, true); assert.ok(c.messaggi[0].modifiche[0].testo.includes(lungo));
  const f = Number(esegui("INSERT INTO chat_allegati (utente_id, nome, testo, creato) VALUES (1, 'a.txt', 'Testo', 1)").lastInsertRowid);
  copione = [scrivi, 'Pronto.']; c = await rotta(membro, 'POST', '/io/chat', { domanda: 'Prova', allegati: [f] });
  assert.equal(c.messaggi[0].modifiche[0].da_confermare, true);
});
