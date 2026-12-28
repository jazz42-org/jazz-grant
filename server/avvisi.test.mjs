// Messaggi di Jazz, note con menzioni sulle email, alert con più criteri e destinatari.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-avvisi-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', JG_AUTH: 'on', SMTP_HOST: '' });
const { uno, tutti, esegui, oggi } = await import('./db.mjs');
const { abbina } = await import('./http.mjs');
const { negato, salvaPreferenze } = await import('./auth.mjs');
const { filtriSql } = await import('./rotte/20-bandi.mjs');
const { giro } = await import('./rotte/45-alert.mjs');
const { elimina } = await import('./posta.mjs');
const { segnaErrore } = await import('./google.mjs');
const { giroScadenze } = await import('./canali.mjs');
await import('./rotte/46-avvisi.mjs'); await import('./rotte/48-posta.mjs');

for (const n of ['Uno', 'Due']) esegui("INSERT INTO organizzazioni (slug, nome, tipo) VALUES (?, ?, 'associazione')", n.toLowerCase(), n);
const U = {};
for (const [id, nome, ruolo, org] of [[1, 'Ada Neri', 'admin'], [2, 'Bo Rossi', 'membro', 1], [3, 'Cy Verdi', 'membro', 2], [4, 'Di Bianchi', 'lettore', 1]]) {
  const email = nome[0].toLowerCase() + '@x.it'; U[id] = { id, nome, ruolo, email };
  esegui('INSERT INTO utenti (id, email, nome, ruolo, hash, creato) VALUES (?, ?, ?, ?, ?, ?)', id, email, nome, ruolo, 'x', '2026-01-01');
  if (org) esegui('INSERT INTO utenti_org (utente_id, org_id) VALUES (?, ?)', id, org);
}
const rotta = async (u, metodo, url, dati = {}) => { const x = abbina(metodo, '/api' + url); return x.fn({ req: { utente: U[u] }, res: {}, params: x.params, query: {}, corpo: async () => dati }); };
const messaggi = async u => (await rotta(u, 'GET', '/io/avvisi')).filter(a => a.tipo !== 'benvenuto');
const posta = (org, id) => esegui("INSERT INTO posta (org_id, gmail_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo, allegati, stato) VALUES (?, ?, 'z', 'z@x.it', 'a@x.it', 'Oggetto', '2026-12-01T10:00:00Z', 'ciao', '[]', 'attesa')", org, id).lastInsertRowid;
const N = '/organizzazioni/uno/posta/' + posta(1, 'a') + '/note';

test('benvenuto una volta sola; chi ha la sola lettura non vede i messaggi', async () => {
  await rotta(1, 'GET', '/io/avvisi');
  const l = await rotta(1, 'GET', '/io/avvisi'); assert.equal(l.length, 1); assert.equal(l[0].tipo, 'benvenuto');
  await rotta(1, 'POST', '/io/avvisi/letti'); assert.ok((await rotta(1, 'GET', '/io/avvisi'))[0].letto);
  await assert.rejects(rotta(4, 'GET', '/io/avvisi'), /sola lettura/); await assert.rejects(rotta(4, 'GET', N), /sola lettura/);
});

test('note: si menziona solo chi vede l\'ente ed è ancora nel testo; la cambia solo chi la scrive', async () => {
  const r = await rotta(1, 'POST', N, { testo: 'Vedi tu @Bo Rossi? E @Cy Verdi', menzioni: [1, 2, 3, 4] });
  assert.deepEqual(r.persone.map(p => p.id), [2]); assert.deepEqual(r.note[0].menzioni.map(m => m.id), [2]); assert.ok(r.note[0].mia);
  const m = await messaggi(2); assert.equal(m.length, 1); assert.match(m[0].titolo, /Ada Neri ti ha menzionato/); assert.match(m[0].link, /^\/posta\?email=\d+$/);
  assert.equal((await messaggi(1)).length, 0); assert.equal((await messaggi(3)).length, 0);
  const n = N + '/' + r.note[0].id;
  await assert.rejects(rotta(2, 'PATCH', n, { testo: 'x' }), /chi l'ha scritta/); await assert.rejects(rotta(2, 'DELETE', n), /chi l'ha scritta/);
  await rotta(1, 'PATCH', n, { testo: 'Ancora @Bo Rossi', menzioni: [2] }); assert.equal((await messaggi(2)).length, 1, 'già avvisato');
  await assert.rejects(rotta(1, 'POST', N, { testo: '  ' }), /Scrivi la nota/);
  assert.equal(negato(N.replace('uno', 'due').replace(/^/, '/api'), U[2], { metodo: 'GET', query: {}, corpo: {} })?.[0], 403);
  await assert.rejects(rotta(1, 'GET', N.replace('uno', 'due')), /non trovata/);
  esegui('DELETE FROM utenti_org WHERE utente_id = 2'); assert.equal((await messaggi(2)).length, 0, 'senza accesso all\'ente spariscono'); esegui('INSERT INTO utenti_org (utente_id, org_id) VALUES (2, 1)');
  esegui("UPDATE posta SET stato = 'scartata' WHERE gmail_id = 'a'"); elimina('WHERE org_id = ?', 1);
  assert.equal(uno('SELECT count(*) AS n FROM posta_note').n, 0);
});

const bando = (id, programma, azione, titolo = 'Bando ' + id) => esegui("INSERT INTO bandi (id, fonte, titolo, descrizione, programma, azione, stato, scadenza, territorio) VALUES (?, 'prova', ?, '', ?, ?, 'aperto', date('now', '+60 days'), 'UE')", id, titolo, programma, azione);
for (const b of [['e1', 'Erasmus+', 'KA220', 'Scuola adulti'], ['e2', 'Erasmus+', 'KA152', 'Giovani'], ['c1', 'CERV', null, 'Cittadini'], ['l1', 'LIFE', null, 'Clima']]) bando(...b);
const trova = f => { const x = filtriSql(f), [dove, p] = Array.isArray(x) ? x : [x.dove ?? x.sql, x.p ?? x.params]; return tutti(`SELECT id FROM bandi ${/^\s*where/i.test(dove) || !dove ? dove : 'WHERE ' + dove} ORDER BY id`, ...p).map(r => r.id); };

test('criteri: uno o più valori, azioni per programma, parole da escludere', () => {
  assert.deepEqual(trova({ programma: 'Erasmus+' }), ['e1', 'e2']);
  assert.deepEqual(trova({ programma: ['Erasmus+', 'CERV'] }), ['c1', 'e1', 'e2']);
  assert.deepEqual(trova({ programma: ['Erasmus+', 'CERV'], azione: ['KA220'] }), ['c1', 'e1']);
  assert.deepEqual(trova({ azione: ['KA220'] }), ['e1']);
  assert.deepEqual(trova({ q: ['giovani', 'clima'] }), ['e2', 'l1']);
  assert.deepEqual(trova({ senza: ['giovani', 'clima'] }), ['c1', 'e1']);
  assert.equal(trova({ programma: [], q: [] }).length, 4);
});

test('alert: destinatari scelti, vecchi filtri validi, senza email arriva nell\'Inbox una volta sola', async () => {
  const a = await rotta(2, 'POST', '/organizzazioni/uno/ricerche', { nome: 'Prova', filtri: { programma: ['Erasmus+', 'CERV'], settore: [], altro: 'x' }, punteggio_min: 0, destinatari: ['B@x.it', 'b@x.it', 'fuori@y.it'], frequenza: 'giornaliera' });
  assert.deepEqual(a.destinatari, ['b@x.it', 'fuori@y.it']); assert.deepEqual(a.filtri, { programma: ['Erasmus+', 'CERV'] }); assert.equal(a.in_inbox, true);
  await assert.rejects(rotta(2, 'PATCH', '/ricerche/' + a.id, { destinatari: ['non-valida'] }));
  const riga = () => ({ ...a, ...uno('SELECT * FROM ricerche WHERE id = ?', a.id), filtri: a.filtri, destinatari: a.destinatari, in_inbox: true });
  await giro(riga()); await giro(riga());
  const m = (await messaggi(2)).filter(x => x.tipo === 'alert'); assert.equal(m.length, 1); assert.match(m[0].titolo, /^3 bandi nuovi per "Prova"/);
  assert.equal((await messaggi(3)).length, 0);
  assert.deepEqual((await rotta(2, 'PATCH', '/ricerche/' + a.id, { filtri: { programma: 'LIFE' } })).filtri, { programma: 'LIFE' });
});

test('scadenze anche senza canali e account da ricollegare, un messaggio per volta', async () => {
  salvaPreferenze(1, { inbox_scadenze: false });
  esegui("INSERT INTO scadenze (org_id, titolo, data) VALUES (1, 'Report', date(?, '+1 day'))", oggi());
  const dieci = new Date(); dieci.setUTCHours(10); await giroScadenze(dieci); await giroScadenze(dieci);
  const id = esegui("INSERT INTO collegamenti (org_id, servizio, email) VALUES (1, 'drive', 'a@x.it')").lastInsertRowid, c = uno('SELECT * FROM collegamenti WHERE id = ?', id);
  segnaErrore(c, 'Google non risponde'); segnaErrore(c, 'Collegamento scaduto o revocato: ricollega'); segnaErrore(c, 'Collegamento scaduto o revocato: ricollega');
  const l = await messaggi(2);
  assert.equal(l.filter(x => x.tipo === 'scadenza').length, 1); assert.equal(l.filter(x => x.tipo === 'collegamento').length, 1);
  assert.equal((await messaggi(1)).filter(x => x.tipo === 'scadenza').length, 0, 'spento nelle Preferenze: nessun messaggio');
});
