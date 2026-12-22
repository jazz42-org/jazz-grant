// Telegram, WhatsApp, Slack: solo chi ha il codice si collega, i segreti non stanno nel db, gli avvisi partono una volta.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-canali-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off' });
let mandati = [], messaggi = [], rotto = false;
globalThis.fetch = async (u, o) => {
  const url = String(u), b = JSON.parse(o.body);
  if (rotto) throw new Error('fetch failed ' + url);
  if (url.endsWith('/getMe')) return new Response(JSON.stringify({ result: { username: 'uno_bot' } }));
  if (url.endsWith('/getUpdates')) return new Response(JSON.stringify({ result: messaggi.map(message => ({ message })) }));
  mandati.push({ url, b }); return new Response(url.includes('slack') ? 'ok' : '{"result":{}}');
};
const { uno, tutti, esegui, oggi } = await import('./db.mjs');
await import('./rotte/10-organizzazioni.mjs');
const k = await import('./canali.mjs');
esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('uno', 'Uno')");
const TOKEN = '123456:' + 'a'.repeat(35);

test('Telegram: serve il codice; il token resta fuori dal db', async () => {
  await assert.rejects(k.creaCanale(1, { tipo: 'telegram', token: 'x/../y' }), /BotFather/);
  let c = await k.creaCanale(1, { tipo: 'telegram', token: TOKEN });
  messaggi = [{ chat: { id: 666 }, text: '/start' }, { chat: { id: 667 }, text: '/start sbagliato' }];
  await assert.rejects(k.confermaCanale(c), /Non vedo ancora/);
  await assert.rejects(k.manda(c, 'x'), /Finisci prima/);
  messaggi.push({ chat: { id: 42, first_name: 'Io' }, text: '/start ' + c.dati.codice });
  c = await k.confermaCanale(c); assert.equal(c.dati.chat, 42);
  assert.ok(!JSON.stringify(tutti('SELECT * FROM canali')).includes(TOKEN));
});

test('WhatsApp manda il modello approvato, Slack solo a hooks.slack.com', async () => {
  for (const webhook of ['https://male.it/services/a', 'https://hooks.slack.com.male.it/services/a', 'http://hooks.slack.com/services/a']) await assert.rejects(k.creaCanale(1, { tipo: 'slack', webhook }), /hooks\.slack\.com/);
  await k.creaCanale(1, { tipo: 'slack', webhook: 'https://hooks.slack.com/services/T0/B0/xyz' });
  await k.creaCanale(1, { tipo: 'whatsapp', token: 't', telefono_id: '123456789', numero: '+39 333 1234567', modello: 'avviso', lingua: 'it' });
  mandati = []; await k.avvisa(1, 'posta', 'Riga uno\nRiga due <x>');
  assert.equal(mandati.length, 3);
  const w = mandati.find(m => m.url.includes('graph')).b; assert.deepEqual([w.to, w.template.name, w.template.components[0].parameters[0].text], ['393331234567', 'avviso', 'Riga uno. Riga due <x>']);
  assert.equal(mandati.find(m => m.url.includes('slack')).b.text, 'Riga uno\nRiga due &lt;x&gt;');
});

test('scadenze: un avviso per volta; un canale rotto non mostra il token e si vede nei collegamenti', async () => {
  const dieci = new Date(); dieci.setUTCHours(10);
  esegui("INSERT INTO scadenze (org_id, titolo, data) VALUES (1, 'Report', date(?, '+7 days')), (1, 'Lontana', date(?, '+20 days'))", oggi(), oggi());
  mandati = []; await k.giroScadenze(dieci); await k.giroScadenze(dieci);
  assert.equal(mandati.length, 3); assert.match(mandati[0].b.text, /^Uno, scade tra 7 giorni: Report/);
  const t = k.canaliDi(1).find(c => c.tipo === 'telegram'); k.scegliAvvisi(t, ['posta', 'altro']);
  mandati = []; await k.avvisa(1, 'scadenze', 'x'); assert.equal(mandati.length, 2);
  rotto = true; await k.avvisa(1, 'posta', 'x'); rotto = false;
  const e = uno('SELECT errore FROM canali WHERE id = ?', t.id).errore; assert.match(e, /non risponde/); assert.ok(!e.includes(TOKEN));
  k.eliminaCanale(t); assert.ok(!fs.existsSync(path.join(tmp, 'canali', t.id + '.json')));
});

test('Inbox: i messaggi di Telegram e WhatsApp entrano una volta sola, la risposta torna nella stessa chat', async () => {
  const crypto = await import('node:crypto'), http = await import('./http.mjs'), { Readable } = await import('node:stream');
  const me = await import('./messaggi.mjs'), p = await import('./posta.mjs'); await import('./rotte/49-messaggi.mjs');
  const nuovo = await k.creaCanale(1, { tipo: 'telegram', token: TOKEN }); messaggi = [{ chat: { id: 42, first_name: 'Io' }, text: '/start ' + nuovo.dati.codice }]; await k.confermaCanale(nuovo);
  const tg = k.canaliInbox().find(c => c.tipo === 'telegram');
  messaggi = [{ message_id: 1, date: 1797760000, chat: { id: 99, type: 'private' }, from: { first_name: 'Ada' }, text: 'Quando inizia il corso?' }, { message_id: 2, date: 1797760000, chat: { id: 42, type: 'private' }, from: {}, text: 'chat degli avvisi' }, { message_id: 3, date: 1797760000, chat: { id: -5, type: 'group' }, from: {}, text: 'gruppo' }];
  assert.equal(await me.leggiTelegram(), 1); assert.equal(await me.leggiTelegram(), 0);
  const e = uno("SELECT * FROM posta WHERE fonte = 'telegram'"); assert.deepEqual([e.da, e.rispondi_a, e.indirizzo, e.canale_id], ['Ada', '99', '@uno_bot', tg.id]);
  mandati = []; await p.invia(null, e, 'Lunedì', 'Io');
  assert.deepEqual([mandati.length, mandati[0].b.chat_id, mandati[0].b.text, uno('SELECT stato FROM posta WHERE id = ?', e.id).stato], [1, '99', 'Lunedì', 'risposta']);
  // WhatsApp: senza chiave segreta non riceve; con la chiave conta la firma
  const w = await k.creaCanale(1, { tipo: 'whatsapp', token: 't', telefono_id: '555555', numero: '+39 333 7654321', modello: 'avviso', lingua: 'it', segreto: 'chiave' });
  assert.ok(!JSON.stringify(tutti('SELECT * FROM canali')).includes('chiave'));
  const chiama = async (metodo, url, corpo = '', firma) => { const req = Object.assign(Readable.from([Buffer.from(corpo)]), { method: metodo, url, headers: { 'x-hub-signature-256': firma } }); let stato, testo = ''; await http.gestisci(req, { writableEnded: false, writeHead: s => { stato = s; }, end(t) { testo = t; this.writableEnded = true; } }); return [stato, testo]; };
  const corpo = JSON.stringify({ entry: [{ changes: [{ value: { metadata: { phone_number_id: '555555' }, contacts: [{ wa_id: '39111', profile: { name: 'Bea' } }], messages: [{ id: 'w1', from: '39111', timestamp: '1797760000', type: 'text', text: { body: 'Salve' } }] } }] }] });
  const firma = 'sha256=' + crypto.createHmac('sha256', 'chiave').update(corpo).digest('hex'), url = '/api/whatsapp/' + w.id;
  assert.equal((await chiama('POST', url, corpo, 'sha256=00'))[0], 403); assert.equal(uno("SELECT count(*) AS n FROM posta WHERE fonte = 'whatsapp'").n, 0);
  assert.equal((await chiama('POST', url, corpo, firma))[0], 200); await chiama('POST', url, corpo, firma);
  assert.deepEqual(tutti("SELECT da, rispondi_a FROM posta WHERE fonte = 'whatsapp'").map(x => ({ ...x })), [{ da: 'Bea', rispondi_a: '39111' }]);
  assert.deepEqual(await chiama('GET', url + '?hub.mode=subscribe&hub.verify_token=' + w.dati.verifica + '&hub.challenge=123'), [200, '123']);
  assert.equal((await chiama('GET', url + '?hub.mode=subscribe&hub.verify_token=no&hub.challenge=123'))[0], 403);
});
