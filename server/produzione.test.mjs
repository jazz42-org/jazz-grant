// Il server come gira online (--produzione): file dell'interfaccia, limiti e intestazioni. Db temporaneo, nessun servizio vero.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const RADICE = path.resolve(import.meta.dirname, '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-prod-'));
const PORTA = 6000 + Math.floor(Math.random() * 500);
const VICINA = path.join(RADICE, 'app', `dist-prova-${process.pid}`); // una cartella accanto a dist, con un nome che comincia uguale
const PW = 'password-di-prova';
let server;

before(async () => {
  fs.mkdirSync(VICINA); fs.writeFileSync(path.join(VICINA, 'riservato.txt'), 'CONTENUTO-RISERVATO');
  server = spawn(process.execPath, ['server/index.mjs', '--produzione'], { cwd: RADICE, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, PORT: String(PORTA), JG_DB: path.join(tmp, 'p.db'), JG_DATI: tmp, JG_LAVORI: 'off', JG_SETUP_TOKEN: 'codice-di-prova', JG_URL: 'https://esempio.it',
      SMTP_HOST: '', SUPABASE_AUTH_URL: '' } });
  await new Promise((ok, ko) => { server.stdout.on('data', b => String(b).includes('JazzGrant su') && ok()); server.on('exit', ko); });
});
after(async () => {
  if (server) { server.kill(); await new Promise(ok => server.once('exit', ok)); }
  fs.rmSync(VICINA, { recursive: true, force: true });
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* Windows: file ancora aperto */ }
});

const chiama = async (percorso, dati, intestazioni = {}) => {
  const r = await fetch(`http://localhost:${PORTA}${percorso}`, { method: dati ? 'POST' : 'GET', headers: { ...(dati ? { 'content-type': 'application/json' } : {}), ...intestazioni }, body: dati && JSON.stringify(dati) });
  return { stato: r.status, intestazioni: r.headers, d: await r.json().catch(() => ({})) };
};

test("i file fuori dalla cartella dell'interfaccia non si servono", async () => {
  const testo = await fetch(`http://localhost:${PORTA}/..%2f${path.basename(VICINA)}/riservato.txt`).then(r => r.text()).catch(() => ''); // senza build manca anche index.html
  assert.doesNotMatch(testo, /RISERVATO/);
});

test("l'accesso conta gli errori per IP, qualunque email si provi", async () => {
  const prova = (email, ip) => chiama('/api/auth/accedi', { email, password: 'sbagliata-sbagliata' }, { 'x-forwarded-for': ip });
  for (let i = 0; i < 30; i++) assert.equal((await prova(`p${i}@esempio.it`, '203.0.113.1')).stato, 401);
  assert.equal((await prova('altra@esempio.it', '203.0.113.1')).stato, 429);
  assert.equal((await prova('altra@esempio.it', '203.0.113.2')).stato, 401);
});

test('con JG_URL in https il cookie è Secure e il browser resta in https', async () => {
  const r = await chiama('/api/auth/esci', {});
  assert.match(r.intestazioni.get('set-cookie'), /; Secure/);
  assert.equal(r.intestazioni.get('strict-transport-security'), 'max-age=31536000');
});

test('il giro a mano di un alert ha un limite, e il nome una lunghezza massima', async () => {
  const r = await chiama('/api/auth/primo-admin', { token: 'codice-di-prova', email: 'admin@esempio.it', nome: 'Admin', password: PW });
  assert.equal(r.stato, 200);
  const cookie = r.intestazioni.get('set-cookie').split(';')[0];
  const org = (await chiama('/api/organizzazioni', { nome: 'Alfa' }, { cookie })).d;
  const alert = (await chiama(`/api/organizzazioni/${org.id}/ricerche`, { nome: 'x'.repeat(500) }, { cookie })).d;
  assert.equal(alert.nome.length, 120);
  for (let i = 0; i < 5; i++) assert.equal((await chiama(`/api/ricerche/${alert.id}/giro`, {}, { cookie })).stato, 200);
  assert.equal((await chiama(`/api/ricerche/${alert.id}/giro`, {}, { cookie })).stato, 429);
});
