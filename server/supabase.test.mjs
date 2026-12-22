// Login con Supabase Auth: un finto servizio degli account e un db temporaneo.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-account-'));
process.env.JG_DATI = tmp; process.env.JG_DB = path.join(tmp, 'prova.db');
const account = new Map(); // email -> { id, password }
let rotto = false;
const finto = http.createServer(async (req, res) => {
  let t = ''; for await (const c of req) t += c;
  const b = JSON.parse(t), di = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
  if (rotto) return di(500, {});
  if (req.headers.authorization !== 'Bearer chiave') return di(401, {});
  if (req.url.startsWith('/token')) { const a = account.get(b.email); return a?.password === b.password ? di(200, { user: { id: a.id } }) : di(400, { error_code: 'invalid_credentials' }); }
  if (req.method === 'PUT') { [...account.values()].find(a => decodeURIComponent(req.url).endsWith(a.id)).password = b.password; return di(200, {}); }
  if (account.has(b.email)) return di(422, { error_code: 'email_exists' });
  account.set(b.email, { id: 'id-' + b.email, password: b.password }); di(200, { id: 'id-' + b.email });
});
await new Promise(ok => finto.listen(0, '127.0.0.1', ok));
after(() => finto.close());
const a = await import('./auth.mjs');
const { uno, esegui } = await import('./db.mjs');
const PW = 'password-di-prova', NUOVA = 'un-altra-password';
const riga = email => uno('SELECT * FROM utenti WHERE email = ?', email);
const u = a.creaUtente({ email: 'io@esempio.it', nome: 'Io', ruolo: 'admin', password: PW });

test('senza Supabase il login resta locale', async () => {
  assert.equal((await a.accedi('io@esempio.it', PW)).id, u.id);
  assert.equal(account.size, 0);
});

test('primo accesso con Supabase: la password si sposta, quella locale sparisce', async () => {
  process.env.SUPABASE_AUTH_URL = `http://127.0.0.1:${finto.address().port}/`; process.env.SUPABASE_SERVICE_KEY = 'chiave';
  assert.equal(await a.accedi('io@esempio.it', 'sbagliata-sbagliata'), null);
  assert.equal(account.size, 0, 'una password sbagliata non crea account');
  assert.equal((await a.accedi(' IO@esempio.it', PW)).id, u.id);
  assert.equal(riga('io@esempio.it').account, 'id-io@esempio.it');
  assert.equal(riga('io@esempio.it').hash, '');
  assert.equal((await a.accedi('io@esempio.it', PW)).id, u.id);
});

test('cambio password: vale solo la nuova', async () => {
  await assert.rejects(a.cambiaPassword(u, 'sbagliata-sbagliata', NUOVA), /attuale/);
  await a.cambiaPassword(u, PW, NUOVA);
  assert.equal(await a.accedi('io@esempio.it', PW), null);
  assert.ok(await a.accedi('io@esempio.it', NUOVA));
});

test('un account Jazz non basta: serve essere utente attivo di JazzGrant', async () => {
  account.set('altro@esempio.it', { id: 'id-altro', password: PW });
  assert.equal(await a.accedi('altro@esempio.it', PW), null);
  esegui('UPDATE utenti SET attivo = 0 WHERE id = ?', u.id);
  assert.equal(await a.accedi('io@esempio.it', NUOVA), null);
  esegui('UPDATE utenti SET attivo = 1 WHERE id = ?', u.id);
});

test('email già usata da un account Jazz: la password locale diversa non entra', async () => {
  account.set('doppia@esempio.it', { id: 'id-doppia', password: NUOVA });
  a.creaUtente({ email: 'doppia@esempio.it', nome: 'D', ruolo: 'membro', password: PW });
  assert.equal(await a.accedi('doppia@esempio.it', PW), null);
  assert.ok(await a.accedi('doppia@esempio.it', NUOVA));
});

test('servizio degli account fermo: errore chiaro, non "password sbagliata"', async () => {
  rotto = true;
  await assert.rejects(a.accedi('io@esempio.it', NUOVA), e => e.stato === 503);
  rotto = false;
});
