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
