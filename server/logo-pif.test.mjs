// Logo, PIF ed elenco dei bandi sul server vero, con login attivo, db temporaneo e AI spenta.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-logo-'));
const PORTA = 5900 + Math.floor(Math.random() * 90);
Object.assign(process.env, { JG_DB: path.join(tmp, 'prova.db'), JG_DATI: tmp, JG_LAVORI: 'off', JG_AUTH: 'on', GEMINI_API_KEY: '' });
const { creaUtente, assegnaOrg, apriSessione } = await import('./auth.mjs');
const { esegui, uno, db } = await import('./db.mjs');
const { senzaPifAltrui, controllaPif, sezioniFisse, SEZIONI, MANCA } = await import('./brain/pif.mjs');

let server, cookie;
const chiama = async (chi, percorso, { metodo = 'GET', dati, file } = {}) => {
  const r = await fetch(`http://localhost:${PORTA}/api${percorso}`, { method: metodo, body: file ?? (dati ? JSON.stringify(dati) : undefined),
    headers: { cookie: 'jg_sessione=' + cookie[chi], ...(dati ? { 'content-type': 'application/json' } : {}), ...(file ? { 'content-type': 'application/octet-stream' } : {}) } });
  const testo = await r.text();
  let d; try { d = JSON.parse(testo); } catch { d = testo; }
  return { stato: r.status, d, h: r.headers };
};
before(async () => {
  server = spawn(process.execPath, ['server/index.mjs', '--produzione'], { cwd: path.resolve(import.meta.dirname, '..'), env: { ...process.env, PORT: String(PORTA) }, stdio: ['ignore', 'pipe', 'inherit'] });
  await new Promise((ok, ko) => { server.stdout.on('data', b => String(b).includes('JazzGrant su') && ok()); server.on('exit', ko); });
  esegui("INSERT INTO organizzazioni (id, slug, nome, citta) VALUES (1, 'alfa', 'Alfa', 'Torino'), (2, 'beta', 'Beta', NULL)");
  cookie = Object.fromEntries(['admin', 'membro', 'lettore'].map(ruolo => {
    const u = creaUtente({ email: ruolo + '@esempio.it', nome: ruolo, ruolo, password: 'password-di-prova' });
    if (ruolo !== 'admin') assegnaOrg(u.id, [1]);
    return [ruolo, apriSessione(u.id)];
  }));
});
after(async () => { server?.kill(); await new Promise(ok => server.on('exit', ok)); db.close(); fs.rmSync(tmp, { recursive: true, force: true }); });

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const SVG = Buffer.from('<?xml version="1.0"?><!-- x --><svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"><script>alert(1)</script></svg>');

test('loghi: tipo letto dai byte, dimensione, catalogo, scelta ed eliminazione', async () => {
  const su = (file, q = '') => chiama('membro', '/organizzazioni/alfa/loghi' + q, { metodo: 'POST', file });
  let ultimo;
  assert.equal((await su(Buffer.from('<html><svg></svg></html>'))).stato, 415);
  assert.equal((await su(Buffer.from('%PDF-1.4'))).stato, 415);
  assert.equal((await su(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]))).stato, 413);
  assert.equal((await chiama('membro', '/organizzazioni/alfa/logo')).stato, 404);
  for (const [file, tipo] of [[PNG, 'image/png'], [Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'image/jpeg'], [Buffer.from('RIFF0000WEBPVP8 '), 'image/webp'], [SVG, 'image/svg+xml']]) {
    const c = await su(file, '?nome=Logo_bianco.png&fondo=scuro');
    assert.equal(c.stato, 200); ultimo = c.d.at(-1);
    assert.equal(c.d.filter(l => l.scelto).length, 1, 'uno solo in uso');
    assert.equal((await chiama('membro', '/organizzazioni/alfa/loghi/' + ultimo.id, { metodo: 'PATCH', dati: { scelto: true } })).d.find(l => l.scelto).id, ultimo.id);
    const r = await chiama('lettore', '/organizzazioni/alfa/logo');
    assert.equal(r.h.get('content-type'), tipo);
    assert.match(r.h.get('content-security-policy'), /default-src 'none'.*sandbox/, "un SVG aperto da solo non esegue script");
  }
  const file = () => fs.readdirSync(path.join(tmp, 'org/alfa')).filter(f => f.startsWith('logo-')).length;
  assert.equal(file(), 4); assert.equal(ultimo.nome, 'Logo bianco');
  assert.equal(uno('SELECT logo_fondo FROM organizzazioni WHERE id = 1').logo_fondo, 'scuro');
  assert.equal((await chiama('membro', '/organizzazioni/alfa/loghi/' + ultimo.id, { metodo: 'PATCH', dati: { fondo: 'chiaro' } })).stato, 200);
  assert.equal(uno('SELECT logo_fondo FROM organizzazioni WHERE id = 1').logo_fondo, 'chiaro');
  assert.equal((await chiama('admin', '/organizzazioni/beta/loghi/' + ultimo.id)).stato, 404, "il logo di un'altra organizzazione non si apre");
  const restano = (await chiama('membro', '/organizzazioni/alfa/loghi/' + ultimo.id, { metodo: 'DELETE' })).d;
  assert.equal(restano.length, 3); assert.ok(restano[0].scelto, 'tolto quello in uso, passa al primo'); assert.equal(file(), 3);
  for (const l of restano) await chiama('membro', '/organizzazioni/alfa/loghi/' + l.id, { metodo: 'DELETE' });
  assert.equal(uno('SELECT logo FROM organizzazioni WHERE id = 1').logo, null);
});

test('permessi: il lettore guarda, il membro solo sulla sua organizzazione', async () => {
  for (const [p, metodo] of [['loghi', 'POST'], ['loghi/1', 'PATCH'], ['loghi/1', 'DELETE'], ['pif/ente', 'PUT'], ['pif/genera', 'POST'], ['documenti?categoria=pif&percorso=a.pdf', 'POST']]) {
    assert.equal((await chiama('lettore', '/organizzazioni/alfa/' + p, { metodo, dati: {} })).stato, 403, 'lettore ' + p);
    assert.equal((await chiama('membro', '/organizzazioni/beta/' + p, { metodo, dati: {} })).stato, 403, 'membro altrui ' + p);
  }
  for (const p of ['logo', 'loghi', 'pif', 'pif/esporta']) assert.equal((await chiama('membro', '/organizzazioni/beta/' + p)).stato, 403, p);
  assert.equal((await chiama('lettore', '/organizzazioni/alfa/pif')).stato, 200);
});

test('PIF caricato: solo PDF o Word, categoria pif', async () => {
  const su = nome => chiama('membro', `/organizzazioni/alfa/documenti?categoria=pif&percorso=PIF/${nome}`, { metodo: 'POST', file: Buffer.from('non è un vero documento') });
  assert.equal((await su('pif.txt')).stato, 415);
  const { stato, d } = await su('presentazione.docx');
  assert.equal(stato, 200);
  assert.equal(uno('SELECT categoria FROM documenti WHERE id = ?', d.id).categoria, 'pif');
  assert.equal((await chiama('membro', '/organizzazioni/alfa/pif')).d.caricati.length, 1);
});

test('PIF attuale: quello dell\'anno più recente; si rinomina, si elimina e due file uguali non si sovrascrivono', async () => {
  const base = '/organizzazioni/alfa/', su = (nome, altro = '') => chiama('membro', base + 'documenti?categoria=pif&percorso=' + nome + altro, { metodo: 'POST', file: Buffer.from(nome + altro) });
  const elenco = async () => (await chiama('lettore', base + 'pif')).d.caricati;
  const quest = new Date().getFullYear(), prima = (await elenco())[0].id;
  await chiama('membro', base + 'documenti/' + prima, { metodo: 'DELETE' });
  const a = (await su('pif%20alfa%202024.docx')).d, b = (await su('presentazione.pdf', '&anno=' + quest + '&nome=PIF%20Alfa')).d, c = (await su('presentazione.pdf', '&anno=' + quest)).d;
  assert.notEqual(b.id, c.id); // stesso nome e anno: restano tutti e due
  let l = await elenco();
  assert.deepEqual(l.map(x => [x.id, x.anno, x.attuale]), [[c.id, quest, true], [b.id, quest, false], [a.id, 2024, false]]);
  assert.equal(l[1].file, 'PIF Alfa.pdf');
  assert.equal((await su('x.pdf', '&anno=1990')).stato, 400);
  assert.equal((await chiama('lettore', base + 'documenti/' + a.id, { metodo: 'PATCH', dati: { nome: 'x', anno: 2024 } })).stato, 403);
  assert.equal((await chiama('membro', base + 'documenti/' + a.id, { metodo: 'PATCH', dati: { nome: ' ', anno: 2024 } })).stato, 400);
  assert.equal((await chiama('membro', base + 'documenti/' + a.id, { metodo: 'PATCH', dati: { nome: 'Alfa/nuovo.docx', anno: quest + 1 } })).stato, 200);
  l = await elenco();
  assert.deepEqual([l[0].id, l[0].titolo, l[0].file, l[0].attuale], [a.id, 'Alfa nuovo', 'Alfa nuovo.docx', true]);
  assert.equal((await chiama('lettore', '/organizzazioni')).d[0].pif_anno, quest + 1);
  const f = await chiama('lettore', base + 'pif/file/' + a.id);
  assert.equal(f.stato, 200); assert.match(f.h.get('content-disposition'), /Alfa%20nuovo\.docx/);
  assert.equal((await chiama('membro', '/organizzazioni/beta/pif/file/' + a.id)).stato, 403);
  assert.equal((await chiama('admin', '/organizzazioni/beta/pif/file/' + a.id)).stato, 404);
  for (const x of [a, b]) await chiama('membro', base + 'documenti/' + x.id, { metodo: 'DELETE' });
  assert.deepEqual((await elenco()).map(x => x.id), [c.id]);
});

test('anno del PIF: scelto, poi nel nome, poi la data del file; un PIF di Drive eliminato non ritorna', async () => {
  const { annoPif } = await import('./brain/pif-ente.mjs'), { registra } = await import('./brain/ingest.mjs');
  assert.deepEqual(annoPif({ percorso: 'Progetti 2021/PIF 2020.doc', pif_anno: 2026 }), { anno: 2026, stimato: false });
  assert.deepEqual(annoPif({ percorso: 'Progetti 2021/PIF 2023-2024.doc' }, 2026), { anno: 2024, stimato: false });
  assert.deepEqual(annoPif({ percorso: 'a/pif.doc', titolo: 'PIF per 2030', modificato: '2021-12-16T10:00:00Z' }, 2026), { anno: 2021, stimato: true });
  const alfa = { id: 1, slug: 'alfa', nome: 'Alfa' }, f = { fonte: 'drive', rif: 'z9', percorso: 'Google Drive/video.mp4', dimensione: 1, modificato: '2026-01-01' };
  assert.equal(registra(alfa, f), 'nuovo');
  const id = uno("SELECT id FROM documenti WHERE rif = 'z9'").id;
  assert.equal((await chiama('membro', '/organizzazioni/alfa/documenti/' + id, { metodo: 'DELETE' })).stato, 200);
  assert.equal(registra(alfa, { ...f, modificato: '2026-02-01' }), 'invariato');
});

test('PIF senza AI: i dati noti citano l\'anagrafica, il resto resta da completare; le sezioni riviste non si toccano', async () => {
  const genera = () => chiama('membro', '/organizzazioni/alfa/pif/genera', { metodo: 'POST', dati: { lingua: 'en' } });
  let s = Object.fromEntries((await genera()).d.sezioni.map(x => [x.chiave, x]));
  assert.match(s.ente.testo, /^Legal name: Alfa \[\[anagrafica\]\]$/m);
  assert.match(s.ente.testo, /^OID: \[TO COMPLETE\]$/m);
  for (const x of SEZIONI.filter(x => x.ai)) assert.equal(s[x.chiave].testo, MANCA);
  await chiama('membro', '/organizzazioni/alfa/pif/presentazione?lingua=en', { metodo: 'PUT', dati: { testo: 'We <b>teach</b> [[anagrafica]]', stato: 'rivista' } });
  const d = (await genera()).d;
  s = Object.fromEntries(d.sezioni.map(x => [x.chiave, x]));
  assert.deepEqual(d.tenute, ['presentazione']);
  assert.equal(s.presentazione.versioni[0].testo, MANCA);
  const html = (await chiama('lettore', '/organizzazioni/alfa/pif/esporta?lingua=en')).d;
  assert.ok(html.includes('We &lt;b&gt;teach&lt;/b&gt;') && !html.includes('[[') && html.includes('<mark>[TO COMPLETE]</mark>'));
  assert.equal((await chiama('membro', '/organizzazioni/alfa/pif?lingua=__proto__')).stato, 400);
});

test('risposta AI: niente fonti inventate, numeri inventati o righe senza fonte', () => {
  const contesto = '--- Scheda anagrafica ---\nAlfa\n- [[profilo/chi-siamo]] · chi siamo\n--- Scheda esperienza/verde ---\nKA210 2021-1-IT02-KA210-ADU-000012345, 60.000 euro';
  const c = controllaPif({
    presentazione: 'Alfa works with young people. [[profilo/chi-siamo]]\nAlfa won a prize. [[profilo/inventata]]\nAlfa is big.',
    progetti: 'KA210, 2021, 60000 EUR [[esperienza/verde]]\nKA220, 2019 [[esperienza/verde]]', attivita: 42, competenze: '', persone: 'Contact: a@b.it [[anagrafica]]',
  }, contesto);
  const p = c.presentazione.split('\n');
  assert.equal(p[0], 'Alfa works with young people. [[profilo/chi-siamo]]');
  assert.match(p[1], /^Alfa won a prize\. \[TO COMPLETE: no source/);
  assert.match(p[2], /\[TO COMPLETE: no source/);
  const g = c.progetti.split('\n');
  assert.ok(!g[0].includes('TO COMPLETE'));
  assert.match(g[1], /\[TO COMPLETE: 220, 2019 not found/);
  assert.equal(c.attivita, MANCA); assert.equal(c.competenze, MANCA); assert.equal(c.partner, MANCA);
  assert.ok(!c.persone.includes('a@b.it'), 'i dati personali restano redatti');
  assert.equal(controllaPif({ altro: 'x' }, contesto), null);
  assert.match(sezioniFisse({ nome: 'Alfa' }, 'en', { nome: 'pif/alfa', testo: 'OID: E10012345' }).ente, /^OID: E10012345 \[\[pif\/alfa\]\]$/m);
});

test('i PIF di altri enti non entrano nelle fonti, quelli propri sì', () => {
  const c = senzaPifAltrui(['- [[profilo/pif-gamma]] · di Gamma', '- [[partner/pif-delta]] · di Delta', '- [[profilo/chi-siamo]] · noi', '',
    '--- Scheda profilo/pif-gamma ---', 'We are Gamma', '', '--- Scheda partner/pif-delta ---', 'We are Delta', '', '--- Scheda profilo/pif-alfa-2023 ---', 'We are Alfa', '', '--- Scheda pif/presentazione ---', 'ok'].join('\n'), 'alfa');
  assert.ok(!c.includes('Gamma') && !c.includes('We are Delta'));
  for (const x of ['partner/pif-delta', 'profilo/chi-siamo', 'We are Alfa', 'pif/presentazione']) assert.ok(c.includes(x), x);
});

test('elenco dei bandi: leggero, e sempre aggiornato dopo una raccolta (nessuna cache)', async () => {
  const ins = id => esegui("INSERT INTO bandi (id, fonte, titolo, descrizione, dati, regioni, stato) VALUES (?, 'prova', 'Bando', 'testo lungo', '{\"a\":1}', '[\"Lazio\"]', 'aperto')", id);
  ins('prova:1');
  const prima = (await chiama('lettore', '/bandi')).d;
  assert.equal(prima.length, 1);
  assert.deepEqual(prima[0].regioni, ['Lazio']);
  assert.ok(!('descrizione' in prima[0]) && !('dati' in prima[0]));
  const solo = (await chiama('lettore', '/bandi/prova%3A1')).d;
  assert.equal(solo.descrizione, 'testo lungo'); assert.deepEqual(solo.dati, { a: 1 });
  ins('prova:2');
  assert.equal((await chiama('lettore', '/bandi')).d.length, 2);
  assert.equal((await chiama('lettore', '/organizzazioni/alfa/bandi-adatti')).d.length, 2);
});

test('un file fatto di soli commenti si controlla subito', async () => {
  const { tipoLogo } = await import('./rotte/12-logo.mjs'), inizio = Date.now();
  assert.equal(tipoLogo(Buffer.from('<!---->'.repeat(580))), null);
  assert.equal(tipoLogo(Buffer.from('<!-- mai chiuso <svg>')), null);
  assert.ok(Date.now() - inizio < 1000);
  for (const t of ['<svg>', '\uFEFF <?xml version="1.0"?>\n<!-- a --> <!---->\n<!DOCTYPE svg PUBLIC "x">\n<!-- b --><SVG width="1">']) assert.equal(tipoLogo(Buffer.from(t)), 'svg');
});

test('senza accesso un corpo grande si rifiuta, con accesso no', async () => {
  const manda = (cookie, percorso, body, tipo) => fetch(`http://localhost:${PORTA}/api${percorso}`, { method: 'POST', body, headers: { 'content-type': tipo, ...(cookie ? { cookie: 'jg_sessione=' + cookie } : {}) } }).then(x => x.status, () => 'chiusa');
  const accesso = n => JSON.stringify({ email: 'a@esempio.it', password: 'x'.repeat(n) });
  assert.equal(await manda(null, '/auth/accedi', accesso(20), 'application/json'), 401);
  assert.ok([413, 'chiusa'].includes(await manda(null, '/auth/accedi', accesso(200_000), 'application/json')));
  assert.equal(await manda(cookie.membro, '/organizzazioni/alfa/loghi', Buffer.concat([PNG, Buffer.alloc(200_000)]), 'application/octet-stream'), 200);
});
