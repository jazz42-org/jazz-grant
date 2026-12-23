// Richieste malformate o enormi: risposta d'errore, mai il server spento o la memoria piena.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { r, gestisci, corpo, TETTO_SENZA_ACCESSO } from './http.mjs';

const risposta = () => { const x = { stato: 0, testo: '', writableEnded: false }; x.writeHead = s => { x.stato = s; }; x.end = t => { x.testo = t; x.writableEnded = true; }; return x; };

test('un parametro con codifica sbagliata dà 400', async () => {
  r('GET', '/api/prova-codifica/:x', ({ params }) => params);
  const res = risposta();
  assert.equal(await gestisci({ method: 'GET', url: '/api/prova-codifica/%ff' }, res), true);
  assert.equal(res.stato, 400);
});

test('il corpo oltre il tetto si ferma con 413', async () => {
  const pezzo = Buffer.alloc(1024 * 1024, 'a'), req = Readable.from(Array(11).fill(pezzo));
  req.headers = { 'content-type': 'application/json' };
  await assert.rejects(corpo(req), e => e.stato === 413);
  const piccolo = Readable.from([Buffer.from('{"a":1}')]); piccolo.headers = { 'content-type': 'application/json' };
  assert.deepEqual(await corpo(piccolo), { a: 1 });
});

test('senza accesso il tetto è quello più basso', async () => {
  const req = Readable.from([Buffer.alloc(TETTO_SENZA_ACCESSO + 1, 'a')]); Object.assign(req, { headers: { 'content-type': 'application/octet-stream' }, tetto: TETTO_SENZA_ACCESSO });
  await assert.rejects(corpo(req), e => e.stato === 413);
});
