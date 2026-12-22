// Riepilogo settimanale delle scadenze: composizione e giro del lunedì, senza invio reale. Db temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-riep-'));
process.env.JG_DATI = tmp; process.env.JG_DB = path.join(tmp, 'prova.db');
const { esegui, uno } = await import('./db.mjs');
const a = await import('./auth.mjs');
await import('./rotte/10-organizzazioni.mjs');
const { componiRiepilogo, giroRiepilogo } = await import('./rotte/47-riepilogo.mjs');

esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('alfa', 'Alfa'), ('beta', 'Beta')");
const admin = a.creaUtente({ email: 'admin@esempio.it', nome: 'Admin', ruolo: 'admin', password: 'password-di-prova' });
const membro = a.creaUtente({ email: 'membro@esempio.it', nome: 'Membro', ruolo: 'membro', password: 'password-di-prova' });
const vuoto = a.creaUtente({ email: 'vuoto@esempio.it', nome: 'Senza org', ruolo: 'membro', password: 'password-di-prova' });
const id = s => uno('SELECT id FROM organizzazioni WHERE slug = ?', s).id;
a.assegnaOrg(membro.id, [id('alfa')]);
const sc = (org, titolo, data, fatta = 0) => esegui('INSERT INTO scadenze (org_id, titolo, data, fatta) VALUES (?, ?, ?, ?)', id(org), titolo, data, fatta);
sc('alfa', 'Report <finale>', '2027-01-10');
sc('alfa', 'Già fatta', '2027-01-12', 1);
sc('alfa', 'Troppo lontana', '2027-03-01');
sc('alfa', 'Passata', '2027-01-01');
sc('beta', 'Di Beta', '2027-01-20');

test('il membro riceve solo le scadenze aperte delle sue organizzazioni nei 30 giorni', () => {
  const r = componiRiepilogo(membro, '2027-01-04');
  assert.deepEqual(r.scadenze.map(s => s.titolo), ['Report <finale>']);
  assert.match(r.oggetto, /una scadenza/);
  assert.ok(r.html.includes('Report &lt;finale&gt;'), 'il titolo è escapato');
  assert.ok(!r.html.includes('Di Beta'));
});

test("l'admin le vede tutte; senza organizzazioni o senza scadenze non si manda nulla", () => {
  assert.deepEqual(componiRiepilogo(admin, '2027-01-04').scadenze.map(s => s.titolo), ['Report <finale>', 'Di Beta']);
  assert.equal(componiRiepilogo(vuoto, '2027-01-04'), null);
  assert.equal(componiRiepilogo(membro, '2027-04-05'), null);
});

test('giro: solo il lunedì dalle 7, una volta a settimana, rispetta le preferenze', async () => {
  const mandate = [];
  const finta = async m => { mandate.push(m.a[0]); };
  assert.equal(await giroRiepilogo(new Date('2027-01-05T08:00:00+01:00'), finta), 0, 'martedì');
  assert.equal(await giroRiepilogo(new Date('2027-01-04T06:30:00+01:00'), finta), 0, 'lunedì troppo presto');
  a.salvaPreferenze(admin.id, { email_scadenze: false });
  assert.equal(await giroRiepilogo(new Date('2027-01-04T07:30:00+01:00'), finta), 1);
  assert.deepEqual(mandate, ['membro@esempio.it'], "l'admin l'ha spento, chi non ha scadenze non riceve nulla");
  assert.equal(await giroRiepilogo(new Date('2027-01-04T09:30:00+01:00'), finta), 0, 'già mandato questa settimana');
  assert.equal(a.leggiPreferenze(membro.id).email_scadenze, true, 'acceso di partenza');
});
