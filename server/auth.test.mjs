// Test dell'accesso: db temporaneo, mai quello vero.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-auth-'));
process.env.JG_DATI = tmp; process.env.JG_DB = path.join(tmp, 'prova.db');
const a = await import('./auth.mjs');

test('hash e verifica della password', () => {
  const h = a.hashPassword('una password lunga');
  assert.match(h, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(h, a.hashPassword('una password lunga'), 'il sale cambia ogni volta');
  assert.equal(a.verificaPassword('una password lunga', h), true);
  assert.equal(a.verificaPassword('una password Lunga', h), false);
  assert.equal(a.verificaPassword('x', 'rotto'), false);
  assert.ok(a.controllaPassword('corta'));
  assert.equal(a.controllaPassword('dodici caratt'), null);
});

test('utente, login e sessione', () => {
  const u = a.creaUtente({ email: ' Admin@Esempio.it ', nome: 'Admin', ruolo: 'admin', password: 'password-di-prova' });
  assert.equal(u.email, 'admin@esempio.it');
  assert.throws(() => a.creaUtente({ email: 'admin@esempio.it', nome: 'X', ruolo: 'membro', password: 'password-di-prova' }), /già/);
  assert.equal(a.verificaCredenziali('admin@esempio.it', 'sbagliata-sbagliata'), null);
  assert.equal(a.verificaCredenziali('nessuno@esempio.it', 'password-di-prova'), null);
  const token = a.apriSessione(u.id);
  assert.equal(a.utenteDaToken(token).id, u.id);
  assert.equal(a.utenteDaToken(token, Date.now() + a.DURATA_SESSIONE + 1), null, 'scade dopo 30 giorni');
  a.chiudiSessione(token);
  assert.equal(a.utenteDaToken(token), null, 'logout cancella la sessione');
});

test('invito: monouso e scadenza a 7 giorni', () => {
  const t0 = Date.now();
  const tok = a.creaInvito({ email: 'membro@esempio.it', ruolo: 'membro' }, t0);
  assert.ok(a.invitoValido(tok, t0 + a.DURATA_INVITO - 1000));
  assert.equal(a.invitoValido(tok, t0 + a.DURATA_INVITO + 1), null, 'scaduto');
  assert.throws(() => a.accettaInvito(tok, { nome: 'M', password: 'password-di-prova' }, t0 + a.DURATA_INVITO + 1), /non vale più/);
  assert.throws(() => a.accettaInvito(tok, { nome: 'M', password: 'corta' }, t0), /12 caratteri/);
  const u = a.accettaInvito(tok, { nome: 'Membro', password: 'password-di-prova' }, t0);
  assert.equal(u.ruolo, 'membro');
  assert.throws(() => a.accettaInvito(tok, { nome: 'M', password: 'password-di-prova' }, t0), /non vale più/, 'usato una volta sola');
});

test('controllo di accesso alle rotte', () => {
  const admin = { ruolo: 'admin' }, membro = { ruolo: 'membro' };
  delete process.env.JG_AUTH;
  assert.equal(a.negato('/api/bandi', null), null, 'auth spenta: tutto aperto');
  assert.equal(a.negato('/api/utenti', null)[0], 403, 'utenti solo admin anche ad auth spenta');
  process.env.JG_AUTH = 'on';
  assert.equal(a.negato('/api/bandi', null)[0], 401);
  assert.equal(a.negato('/api/bandi', membro), null);
  for (const p of ['/api/auth/io', '/api/auth/accedi', '/api/stato', '/api/ics/abc.ics', '/api/drive/callback'])
    assert.equal(a.negato(p, null), null, p);
  assert.equal(a.negato('/api/statoX', null)[0], 401);
  assert.equal(a.negato('/api/ics/a/b', null)[0], 401);
  assert.equal(a.negato('/api/utenti', membro)[0], 403);
  assert.equal(a.negato('/api/inviti/3', membro)[0], 403);
  assert.equal(a.negato('/api/utenti', admin), null);
  delete process.env.JG_AUTH;
});

test('limite ai tentativi di login', () => {
  const k = 'x@esempio.it|1.2.3.4', t = Date.now();
  for (let i = 0; i < 5; i++) { assert.equal(a.bloccato(k, t), false); a.segnaFallito(k, t); }
  assert.equal(a.bloccato(k, t), true);
  assert.equal(a.bloccato(k, t + 15 * 60e3 + 1), false, 'dopo 15 minuti si riprova');
});

test('accesso: tetto per IP e per email, senza chiudere fuori chi è già entrato da lì', () => {
  const t = Date.now() + 36e5;
  for (let i = 0; i < 30; i++) assert.ok(a.tentativo(`p${i}@esempio.it`, '203.0.113.1', t));
  assert.equal(a.tentativo('altra@esempio.it', '203.0.113.1', t), null, 'troppi errori dallo stesso IP');
  assert.ok(a.tentativo('altra@esempio.it', '203.0.113.2', t), 'gli altri IP non c\'entrano');

  a.ricordaAccesso('vittima@esempio.it', '198.51.100.1', t);
  for (let i = 0; i < 50; i++) assert.ok(a.tentativo('vittima@esempio.it', '192.0.2.' + i, t));
  assert.equal(a.tentativo('vittima@esempio.it', '192.0.2.200', t), null, 'troppi errori sulla stessa email');
  for (let i = 0; i < 5; i++) assert.ok(a.tentativo('Vittima@esempio.it', '198.51.100.1', t), 'da dove è già entrata può ancora provare');
  assert.equal(a.tentativo('vittima@esempio.it', '198.51.100.1', t), null, 'ma sempre cinque volte');
  assert.ok(a.tentativo('vittima@esempio.it', '192.0.2.200', t + 15 * 60e3 + 1), 'dopo 15 minuti si riprova');

  for (let i = 0; i < 60; i++) a.tentativo('giusta@esempio.it', '203.0.113.9', t).riuscito(); // gli accessi riusciti non consumano i tetti
});

test("l'IP di chi chiama: X-Forwarded-For vale solo se arriva da un proxy", () => {
  const ip = (remoteAddress, xff) => a.ipDi({ headers: xff ? { 'x-forwarded-for': xff } : {}, socket: { remoteAddress } });
  assert.equal(ip('127.0.0.1', '203.0.113.7'), '127.0.0.1', 'in locale non c\'è un proxy');
  process.argv.push('--produzione');
  try {
    for (const proxy of ['::ffff:172.18.0.3', '10.0.1.5', '127.0.0.1', '::1', 'fd00::3']) {
      assert.equal(ip(proxy, '1.1.1.1, 203.0.113.7'), '203.0.113.7', proxy);
      assert.equal(ip(proxy, '203.0.113.8'), '203.0.113.8', 'due persone dietro lo stesso proxy restano due');
    }
    assert.equal(ip('::ffff:203.0.113.5', '1.1.1.1'), '203.0.113.5', 'da internet l\'intestazione non conta');
    assert.equal(ip('10.0.1.5'), '10.0.1.5');
    assert.equal(ip('10.0.1.5', '2001:db8:1:2:aaaa::1'), ip('10.0.1.5', '2001:db8:1:2:bbbb::9'), 'stessa rete IPv6');
    assert.equal(ip('10.0.1.5', '2001:db8::1'), '2001:db8:0:0');
    process.env.JG_PROXY = 'off'; assert.equal(ip('10.0.1.5', '1.1.1.1'), '10.0.1.5');
    process.env.JG_PROXY = 'on'; assert.equal(ip('203.0.113.5', '1.1.1.1'), '1.1.1.1');
  } finally { delete process.env.JG_PROXY; process.argv.splice(process.argv.lastIndexOf('--produzione'), 1); }
});

test('cookie Secure con JG_URL in https o dietro un proxy https, non in http', () => {
  const req = { headers: {} }, prima = process.env.JG_URL;
  try {
    process.env.JG_URL = 'http://localhost:5190'; assert.doesNotMatch(a.cookieSessione(req, 'x'), /Secure/);
    assert.match(a.cookieSessione({ headers: { 'x-forwarded-proto': 'https' } }, 'x'), /; Secure/);
    process.env.JG_URL = 'https://esempio.it'; assert.match(a.cookieSessione(req, 'x'), /; Secure/);
  } finally { if (prima === undefined) delete process.env.JG_URL; else process.env.JG_URL = prima; }
});

test('token di configurazione', () => {
  delete process.env.JG_SETUP_TOKEN;
  assert.throws(() => a.tokenSetupGiusto('x'), /JG_SETUP_TOKEN/);
  process.env.JG_SETUP_TOKEN = 'segreto-di-prova';
  assert.equal(a.tokenSetupGiusto('segreto-di-prova'), true);
  assert.equal(a.tokenSetupGiusto('altro'), false);
});

test("registro: tanti accessi sbagliati non cancellano ciò che ha fatto chi è entrato", async () => {
  const { uno } = await import('./db.mjs');
  a.registra({ nome: 'Admin', email: 'admin@esempio.it' }, 'Prova che resta');
  for (let i = 0; i < 520; i++) a.registra(null, 'Accesso non riuscito', i + '@x.it');
  assert.ok(uno("SELECT 1 FROM registro WHERE azione = 'Prova che resta'"));
  assert.equal(uno('SELECT count(*) AS n FROM registro WHERE chi IS NULL').n, 500);
});
