// Test delle impostazioni sul server vero: migrazione da un db del vecchio schema, permessi per organizzazione
// su ogni gruppo di rotte, lettore in sola lettura, ultimo admin, cambio password. Db temporaneo, mai quello vero.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-imp-'));
const DB = path.join(tmp, 'prova.db');
const PORTA = 5400 + Math.floor(Math.random() * 500);
const PW = 'password-di-prova';
const hash = p => { const s = crypto.randomBytes(16); return `scrypt$${s.toString('hex')}$${crypto.scryptSync(p, s, 64).toString('hex')}`; };

// Il db com'era prima delle impostazioni: un admin, un membro, due organizzazioni.
const vecchio = new DatabaseSync(DB);
vecchio.exec(`CREATE TABLE utenti (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, ruolo TEXT NOT NULL DEFAULT 'membro',
  hash TEXT NOT NULL, attivo INTEGER NOT NULL DEFAULT 1, creato TEXT NOT NULL, ultimo_accesso TEXT);
CREATE TABLE sessioni (hash TEXT PRIMARY KEY, utente_id INTEGER NOT NULL REFERENCES utenti(id) ON DELETE CASCADE, scade INTEGER NOT NULL);
CREATE TABLE inviti (id INTEGER PRIMARY KEY, hash TEXT UNIQUE NOT NULL, email TEXT NOT NULL, ruolo TEXT NOT NULL,
  creato_da INTEGER REFERENCES utenti(id), creato TEXT NOT NULL, scade INTEGER NOT NULL, usato TEXT);
CREATE TABLE organizzazioni (id INTEGER PRIMARY KEY, slug TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, tipo TEXT, citta TEXT, regione TEXT,
  paese TEXT DEFAULT 'IT', sito TEXT, oid TEXT, pic TEXT, descrizione TEXT, settori TEXT, target TEXT, temi TEXT, profilo TEXT,
  creata TEXT DEFAULT (date('now')), aggiornata TEXT DEFAULT (date('now')));
INSERT INTO organizzazioni (id, slug, nome) VALUES (1, 'alfa', 'Alfa'), (2, 'beta', 'Beta');
CREATE TABLE partner (id INTEGER PRIMARY KEY, chiave TEXT UNIQUE NOT NULL, nome TEXT NOT NULL, paese TEXT, citta TEXT, tipo TEXT,
  settori TEXT, temi TEXT, lingue TEXT, progetti TEXT, oid TEXT, pic TEXT, sito TEXT, email_generica TEXT, note TEXT, fonte TEXT,
  creato TEXT DEFAULT (date('now')), aggiornato TEXT DEFAULT (date('now')));
CREATE TABLE contatti_partner (id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL REFERENCES partner(id) ON DELETE CASCADE, nome TEXT NOT NULL, ruolo TEXT, email TEXT);
CREATE TABLE relazioni (org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE, partner_id INTEGER NOT NULL REFERENCES partner(id) ON DELETE CASCADE,
  stato TEXT NOT NULL DEFAULT 'da-contattare', progetto TEXT, ultimo_contatto TEXT, prossimo_passo TEXT, storico TEXT, PRIMARY KEY (org_id, partner_id));
-- quando il database dei partner era in comune: uno dal catalogo con una nota, uno a mano, un contatto senza organizzazione
INSERT INTO partner (id, chiave, nome, paese, settori, temi, lingue, progetti, note, fonte) VALUES
  (1, 'catalogo uno|ES', 'Catalogo Uno', 'ES', '[]', '[]', '[]', '[]', 'nota scritta prima', 'erasmus-prp'),
  (2, 'a mano|IT', 'A mano', 'IT', '[]', '[]', '[]', '[]', NULL, 'manuale');
INSERT INTO contatti_partner (partner_id, nome, email) VALUES (1, 'Persona di prima', 'persona@esempio.it');`);
const ins = vecchio.prepare('INSERT INTO utenti (email, nome, ruolo, hash, creato) VALUES (?, ?, ?, ?, ?)');
ins.run('admin@esempio.it', 'Admin', 'admin', hash(PW), '2026-01-01');
ins.run('vecchio@esempio.it', 'Vecchio membro', 'membro', hash(PW), '2026-01-01');
const tokenVecchio = crypto.randomBytes(32).toString('base64url'); // invito mandato prima del deploy
vecchio.prepare('INSERT INTO inviti (hash, email, ruolo, creato, scade) VALUES (?, ?, ?, ?, ?)').run(crypto.createHash('sha256').update(tokenVecchio).digest('hex'), 'atteso@esempio.it', 'membro', '2026-01-01', Date.now() + 864e5);
vecchio.close();

let server, db;
const avvia = async () => {
  server = spawn(process.execPath, ['server/index.mjs', '--produzione'], { cwd: path.resolve(import.meta.dirname, '..'),
    env: { ...process.env, PORT: String(PORTA), JG_DB: DB, JG_DATI: tmp, JG_LAVORI: 'off', JG_AUTH: 'on' }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { server.stdout.on('data', b => String(b).includes('JazzGrant su') && ok()); server.on('exit', ko); });
};
const chiama = async (percorso, { metodo = 'GET', dati, cookie } = {}) => {
  const r = await fetch(`http://localhost:${PORTA}/api${percorso}`, { method: metodo, redirect: 'manual',
    headers: { ...(dati ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }, body: dati ? JSON.stringify(dati) : undefined });
  const d = await r.json().catch(() => ({}));
  return { stato: r.status, d, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
};
const accedi = async (email, password = PW) => (await chiama('/auth/accedi', { metodo: 'POST', dati: { email, password } })).cookie;
const invita = async (admin, email, ruolo, org) => {
  const { d } = await chiama('/inviti', { metodo: 'POST', cookie: admin, dati: { email, ruolo, org } });
  const t = new URL(d.link).searchParams.get('t');
  return (await chiama('/auth/invito/' + t, { metodo: 'POST', dati: { nome: email.split('@')[0], password: PW } })).cookie;
};

let admin, vecchioMembro, membro, lettore, P, R, Q;
before(async () => {
  await avvia();
  db = new DatabaseSync(DB);
  admin = await accedi('admin@esempio.it');
  vecchioMembro = await accedi('vecchio@esempio.it');
  membro = await invita(admin, 'membro@esempio.it', 'membro', [1]);
  lettore = await invita(admin, 'lettore@esempio.it', 'lettore', [1]);
  P = db.prepare("INSERT INTO progetti (org_id, azione, titolo) VALUES (2, 'KA152', 'Segreto')").run().lastInsertRowid;
  R = db.prepare("INSERT INTO rnd_rendiconti (org_id, titolo, finanziamento) VALUES (2, 'Segreto', 'lump-sum')").run().lastInsertRowid;
  Q = db.prepare("INSERT INTO ricerche (org_id, nome) VALUES (2, 'Segreta')").run().lastInsertRowid;
});
after(() => { db?.close(); server?.kill(); });

test('migrazione: ruoli intatti, il membro di prima vede tutte le organizzazioni', async () => {
  const ruoli = Object.fromEntries(db.prepare('SELECT email, ruolo FROM utenti').all().map(u => [u.email, u.ruolo]));
  assert.equal(ruoli['admin@esempio.it'], 'admin');
  assert.equal(ruoli['vecchio@esempio.it'], 'membro');
  assert.deepEqual((await chiama('/organizzazioni', { cookie: vecchioMembro })).d.map(o => o.slug), ['alfa', 'beta']);
  assert.equal((await chiama('/organizzazioni/beta', { cookie: vecchioMembro })).stato, 200);
  const atteso = (await chiama('/auth/invito/' + tokenVecchio, { metodo: 'POST', dati: { nome: 'Atteso', password: PW } })).cookie;
  assert.equal((await chiama('/organizzazioni', { cookie: atteso })).d.length, 2, "l'invito di prima vale per tutte");
});

test('permessi per organizzazione: ogni gruppo di rotte nega le org non assegnate', async () => {
  assert.deepEqual((await chiama('/organizzazioni', { cookie: membro })).d.map(o => o.slug), ['alfa']);
  assert.equal((await chiama('/organizzazioni/alfa', { cookie: membro })).stato, 200);
  const negate = [
    ['/organizzazioni/beta'], ['/organizzazioni/2'], ['/organizzazioni/%202'], // anagrafica, per slug e per id
    ['/organizzazioni/beta/documenti'], ['/organizzazioni/beta/documenti/riepilogo'], ['/organizzazioni/beta/documenti/1'], // brain
    ['/organizzazioni/beta/drive/avanzamento'], ['/organizzazioni/beta/drive/cartella', 'POST', { link: 'x' }], // drive
    ['/organizzazioni/beta/scadenze'], ['/organizzazioni/beta/ics'], ['/organizzazioni/beta/scadenze', 'POST', { titolo: 'x', data: '2027-01-01' }], // scadenze
    ['/organizzazioni/beta/bandi-adatti'], ['/organizzazioni/beta/ricerche'], [`/ricerche/${Q}`], [`/ricerche/${Q}/anteprima`], [`/ricerche/${Q}`, 'DELETE'], // alert
    ['/progetti?org=beta'], ['/progetti?org=2'], [`/progetti/${P}`], [`/progetti/${P}/esporta`], [`/progetti/${P}`, 'PATCH', { titolo: 'x' }], // progetti
    ['/progetti', 'POST', { org: 2, titolo: 'x', azione: 'KA152' }], ['/progetti', 'POST', { org: ' 2', titolo: 'x', azione: 'KA152' }],
    ['/rendiconti?org=beta'], [`/rendiconti/${R}`], [`/rendiconti/${R}/spese`, 'POST', {}], ['/rendiconti', 'POST', { org: 'beta' }], // rendiconto
    ['/partner?org=2'], ['/partner/1?org=2'], ['/partner/1/relazione', 'PUT', { org: 2 }], ['/partner/1/bozza', 'POST', { org: 'beta' }], // partner
    ['/organizzazioni/beta/collegamenti'], ['/organizzazioni/beta/collega/drive'], ['/organizzazioni/beta/collegamenti/1', 'DELETE'], ['/organizzazioni/beta/eventi'], // Google
    ['/organizzazioni/beta/posta'], ['/organizzazioni/beta/posta/1'], ['/organizzazioni/beta/posta/1/gmail', 'POST', { bozza: 'x' }], ['/organizzazioni/beta/drive/fonti/1', 'DELETE'], ['/brain/cerca?q=statuto&org=beta'], // posta e brain
    ['/organizzazioni', 'POST', { nome: 'Nuova' }], ['/organizzazioni/alfa', 'DELETE'], ['/organizzazioni/alfa', 'PATCH', { archiviata: true }], // gestione org
    ['/utenti'], ['/registro'], ['/integrazioni'],
  ];
  for (const [p, metodo, dati] of negate) assert.equal((await chiama(p, { metodo, dati, cookie: membro })).stato, 403, `${metodo || 'GET'} ${p}`);
  assert.equal((await chiama(`/progetti/${P}`, { cookie: admin })).stato, 200, "l'admin vede tutto");
  assert.equal((await chiama('/organizzazioni/alfa', { metodo: 'PATCH', dati: { citta: 'Roma' }, cookie: membro })).stato, 200, 'il membro lavora sulle sue');
});

test('lettore: vede, non scrive', async () => {
  assert.equal((await chiama('/organizzazioni/alfa', { cookie: lettore })).stato, 200);
  assert.equal((await chiama('/organizzazioni/alfa/scadenze', { cookie: lettore })).stato, 200);
  for (const p of ['/collegamenti/collega/drive?enti=1', '/collegamenti', '/organizzazioni/alfa/posta/1', '/posta']) assert.equal((await chiama(p, { cookie: lettore })).stato, 403, p);
  for (const [p, metodo, dati] of [['/organizzazioni/alfa', 'PATCH', { citta: 'x' }], ['/organizzazioni/alfa/scadenze', 'POST', { titolo: 'x', data: '2027-01-01' }],
    ['/partner', 'POST', { nome: 'x' }], ['/bandi/raccogli', 'POST'], ['/progetti', 'POST', { org: 1, titolo: 'x' }]])
    assert.equal((await chiama(p, { metodo, dati, cookie: lettore })).stato, 403, `${metodo} ${p}`);
  assert.equal((await chiama('/io/preferenze', { metodo: 'PUT', dati: { tema: 'scuro' }, cookie: lettore })).d.tema, 'scuro', 'le sue preferenze sì');
});

test("ultimo amministratore e permessi assegnati dall'admin", async () => {
  const io = (await chiama('/auth/io', { cookie: admin })).d.utente;
  assert.equal((await chiama('/utenti/' + io.id, { metodo: 'PATCH', dati: { ruolo: 'membro' }, cookie: admin })).stato, 400);
  assert.equal((await chiama('/utenti/' + io.id, { metodo: 'PATCH', dati: { attivo: false }, cookie: admin })).stato, 400);
  const m = (await chiama('/utenti', { cookie: admin })).d.find(u => u.email === 'membro@esempio.it');
  assert.deepEqual(m.org, [1]);
  assert.equal((await chiama('/utenti/' + m.id, { metodo: 'PATCH', dati: { org: [1, 99] }, cookie: admin })).stato, 400, 'org inesistente');
  assert.deepEqual((await chiama('/utenti/' + m.id, { metodo: 'PATCH', dati: { org: [1, 2] }, cookie: admin })).d.org, [1, 2]);
  assert.equal((await chiama('/organizzazioni/beta', { cookie: membro })).stato, 200);
  await chiama('/utenti/' + m.id, { metodo: 'PATCH', dati: { org: [1] }, cookie: admin });
  const voci = (await chiama('/registro', { cookie: admin })).d.map(v => v.azione);
  for (const a of ['Accesso', 'Invito creato', 'Invito accettato', 'Organizzazioni assegnate']) assert.ok(voci.includes(a), a);
});

test('sessioni: chi amministra vede quelle di tutti con nome ed email, un membro solo le sue', async () => {
  const tutte = (await chiama('/io/sessioni', { cookie: admin })).d, sue = (await chiama('/io/sessioni', { cookie: membro })).d;
  assert.ok(new Set(tutte.map(s => s.email)).size > 1); assert.ok(tutte.every(s => s.email && s.nome && !('hash' in s)));
  assert.equal(tutte.filter(s => s.questa).length, 1); assert.ok(tutte.find(s => s.questa).mia && tutte.find(s => s.questa).ora);
  assert.equal(new Set(sue.map(s => s.email)).size, 1); assert.ok(sue.every(s => s.mia));
});

test('cambio password: chiude le altre sessioni, non questa', async () => {
  const altra = await accedi('membro@esempio.it');
  assert.equal((await chiama('/io/sessioni', { cookie: membro })).d.filter(s => s.questa).length, 1);
  assert.equal((await chiama('/io/password', { metodo: 'POST', dati: { vecchia: 'sbagliata-sbagliata', nuova: 'nuova-password-lunga' }, cookie: membro })).stato, 400);
  assert.equal((await chiama('/io/password', { metodo: 'POST', dati: { vecchia: PW, nuova: 'corta' }, cookie: membro })).stato, 400);
  assert.equal((await chiama('/io/password', { metodo: 'POST', dati: { vecchia: PW, nuova: 'nuova-password-lunga' }, cookie: membro })).stato, 200);
  assert.equal((await chiama('/organizzazioni', { cookie: altra })).stato, 401, "l'altra sessione è chiusa");
  assert.equal((await chiama('/organizzazioni', { cookie: membro })).stato, 200, 'questa resta');
  assert.ok(await accedi('membro@esempio.it', 'nuova-password-lunga'));
});

test('partner, migrazione: il CRM di prima va alla prima organizzazione, il catalogo resta pubblico', () => {
  const p = Object.fromEntries(db.prepare('SELECT id, org_id, note FROM partner').all().map(x => [x.id, x]));
  assert.equal(p[1].org_id, null, 'dal catalogo');
  assert.equal(p[1].note, null, 'la nota non sta più sul catalogo');
  assert.equal(p[2].org_id, 1, 'quello a mano va alla prima organizzazione');
  assert.match(db.prepare('SELECT storico FROM relazioni WHERE org_id = 1 AND partner_id = 1').get().storico, /nota scritta prima/);
  assert.equal(db.prepare('SELECT org_id FROM contatti_partner').get().org_id, 1);
});

test('partner: catalogo pubblico in lettura, CRM per organizzazione', async () => {
  // l'admin aggiunge un partner privato a Beta e un contatto di Beta su un partner del catalogo
  const beta = (await chiama('/partner', { metodo: 'POST', dati: { nome: 'Privato Beta', paese: 'FR', org: 2 }, cookie: admin })).d;
  assert.equal(beta.org_id, 2);
  await chiama('/partner/1/contatti', { metodo: 'POST', dati: { nome: 'Contatto Beta', email: 'b@esempio.it', org: 2 }, cookie: admin });

  // membro di Alfa
  const elenco = (await chiama('/partner?org=1', { cookie: membro })).d.map(x => x.nome);
  assert.ok(elenco.includes('Catalogo Uno') && elenco.includes('A mano'));
  assert.ok(!elenco.includes('Privato Beta'), 'mai i partner di altre organizzazioni');
  assert.ok(!(await chiama('/partner', { cookie: membro })).d.some(x => x.nome === 'Privato Beta'), 'neanche senza ?org');
  assert.equal((await chiama('/partner/facette?org=1', { cookie: membro })).d.totale, 2);
  for (const [p, metodo, dati] of [[`/partner/${beta.id}`], [`/partner/${beta.id}?org=1`], [`/partner/${beta.id}`, 'PATCH', { note: 'x' }], [`/partner/${beta.id}`, 'DELETE'],
    [`/partner/${beta.id}/contatti`, 'POST', { nome: 'x', org: 1 }], [`/partner/${beta.id}/relazione`, 'PUT', { org: 1 }], [`/partner/${beta.id}/bozza`, 'POST', { org: 1, tipo: 'invito' }],
    ['/partner/1', 'PATCH', { note: 'x' }], ['/partner/1', 'DELETE'], ['/partner?org=2'], ['/partner/facette?org=2'], ['/partner/1/contatti/1?org=2', 'DELETE'],
    ['/partner', 'POST', { nome: 'Nel catalogo' }], ['/partner/prp/importa', 'POST', { elenco: 'x' }], ['/partner/prp/carica', 'POST']])
    assert.equal((await chiama(p, { metodo, dati, cookie: membro })).stato, 403, `membro: ${metodo || 'GET'} ${p}`);
  const uno = (await chiama('/partner/1?org=1', { cookie: membro })).d;
  assert.deepEqual(uno.contatti.map(c => c.nome), ['Persona di prima'], 'i contatti di Beta non passano ad Alfa');
  const nuovo = (await chiama('/partner', { metodo: 'POST', dati: { nome: 'Nuovo di Alfa', paese: 'PT', org: 1 }, cookie: membro })).d;
  assert.equal(nuovo.org_id, 1, 'un partner a mano nasce nella sua organizzazione');
  assert.equal((await chiama('/partner', { metodo: 'POST', dati: { nome: 'Catalogo Uno', paese: 'ES', org: 1 }, cookie: membro })).stato, 409, 'già nel catalogo');
  assert.equal((await chiama(`/partner/${nuovo.id}`, { metodo: 'PATCH', dati: { citta: 'Porto' }, cookie: membro })).d.citta, 'Porto');
  assert.equal((await chiama('/partner/1/relazione', { metodo: 'PUT', dati: { org: 1, nota: 'sentiti' }, cookie: membro })).stato, 200, 'la relazione sul catalogo sì');
  const rel = async stato => { if (stato) await chiama('/partner/1/relazione', { metodo: 'PUT', dati: { org: 1, stato }, cookie: membro }); return (await chiama('/partner/1?org=1', { cookie: membro })).d; };
  assert.deepEqual([(await rel('confermato')).relazione.stato, (await rel()).mio?.[0]?.tipo], ['confermato', 'mano'], 'confermato: entra tra i miei partner');
  const via = (await rel('nessuna')).relazione;
  assert.deepEqual([via.stato, via.storico.some(s => s.nota === 'sentiti')], [null, true], 'si torna a nessuna relazione, la nota resta');
  assert.equal((await chiama('/partner/1/contatti', { metodo: 'POST', dati: { nome: 'Altra persona', org: 1 }, cookie: membro })).d.length, 2);

  // lettore di Alfa: legge il suo CRM, non scrive
  assert.ok((await chiama('/partner?org=1', { cookie: lettore })).d.some(x => x.nome === 'Nuovo di Alfa'));
  assert.equal((await chiama(`/partner/${beta.id}`, { cookie: lettore })).stato, 403);
  for (const [p, metodo, dati] of [[`/partner/${nuovo.id}`, 'PATCH', { citta: 'x' }], ['/partner/1/contatti', 'POST', { nome: 'x', org: 1 }], ['/partner/1/relazione', 'PUT', { org: 1 }], ['/partner', 'POST', { nome: 'x', org: 1 }]])
    assert.equal((await chiama(p, { metodo, dati, cookie: lettore })).stato, 403, `lettore: ${metodo} ${p}`);

  // admin: tutto, compreso il catalogo
  assert.equal((await chiama(`/partner/${beta.id}`, { cookie: admin })).stato, 200);
  assert.equal((await chiama('/partner/1', { metodo: 'PATCH', dati: { citta: 'Madrid' }, cookie: admin })).d.citta, 'Madrid');
  assert.deepEqual((await chiama('/partner/1?org=2', { cookie: admin })).d.contatti.map(c => c.nome), ['Contatto Beta']);
});

test("organizzazioni: un id cancellato non torna, gli inviti aperti la perdono", async () => {
  const g = (await chiama('/organizzazioni', { metodo: 'POST', dati: { nome: 'Gamma' }, cookie: admin })).d;
  await chiama('/inviti', { metodo: 'POST', dati: { email: 'gamma@esempio.it', ruolo: 'membro', org: [1, g.id] }, cookie: admin });
  assert.equal((await chiama('/organizzazioni/' + g.slug, { metodo: 'DELETE', dati: { nome: 'Alfa' }, cookie: admin })).stato, 400);
  await chiama(`/organizzazioni/${g.slug}/scadenze`, { metodo: 'POST', dati: { titolo: 'x', data: '2027-01-01' }, cookie: admin });
  assert.equal((await chiama('/organizzazioni/' + g.slug, { metodo: 'DELETE', dati: { nome: 'Gamma' }, cookie: admin })).stato, 200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM scadenze WHERE org_id = ?').get(g.id).n, 0);
  assert.deepEqual((await chiama('/inviti', { cookie: admin })).d.find(i => i.email === 'gamma@esempio.it').org, [1]);
  const d = (await chiama('/organizzazioni', { metodo: 'POST', dati: { nome: 'Delta' }, cookie: admin })).d;
  assert.ok(d.id > g.id, `id nuovo ${d.id}, cancellato ${g.id}`);
});

test('login con email o password vuota: 400 chiaro, nessun tentativo contato', async () => {
  for (let i = 0; i < 6; i++) {
    const e = await chiama('/auth/accedi', { metodo: 'POST', dati: { email: ' ', password: 'x' } });
    assert.equal(e.stato, 400); assert.equal(e.d.errore, "Scrivi l'email");
    const p = await chiama('/auth/accedi', { metodo: 'POST', dati: { email: 'vuota@esempio.it', password: '' } });
    assert.equal(p.stato, 400); assert.equal(p.d.errore, 'Scrivi la password');
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM tentativi_login WHERE chiave LIKE 'vuota@%' OR chiave LIKE '|%'").get().n, 0);
});

test('limite ai tentativi di login: resiste al riavvio', async () => {
  const prova = () => chiama('/auth/accedi', { metodo: 'POST', dati: { email: 'nessuno@esempio.it', password: 'sbagliata-sbagliata' } });
  for (let i = 0; i < 5; i++) assert.equal((await prova()).stato, 401);
  assert.equal((await prova()).stato, 429);
  server.kill(); await new Promise(ok => server.on('exit', ok));
  await avvia();
  assert.equal((await prova()).stato, 429, 'dopo il riavvio è ancora bloccato');
});

test('alert: le email di prova hanno un limite per persona', async () => {
  const prova = () => chiama(`/ricerche/${Q}/prova`, { metodo: 'POST', dati: { email: 'x@esempio.it' }, cookie: admin });
  for (let i = 0; i < 5; i++) assert.notEqual((await prova()).stato, 429);
  assert.equal((await prova()).stato, 429);
});
