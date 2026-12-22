// Cerca, impostazioni e pagine: le parole comuni portano al posto giusto e ogni indirizzo porta a una sezione che c'è.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { LUOGHI, combacia, vedeLuogo } from '../app/src/luoghi.js';

const cerca = q => LUOGHI.filter(l => combacia(q, l[0] + ' ' + l[2])).map(l => l[0]);
test('parole comuni, accenti, plurali', () => {
  for (const [q, nome] of [['password', 'Account e password'], ['tema scuro', 'Tema e preferenze'], ['invitare', 'Accessi e permessi'], ['attivita', 'Registro attività'], ['chiavi api', 'Integrazioni'], ['costo', 'Ottimizzazione'], ['whatsapp', 'Collegamenti'], ['loghi', 'Dati dell\'organizzazione'], ['newsletter', 'Mittenti esclusi']])
    assert.ok(cerca(q).includes(nome), q + ': ' + cerca(q));
  assert.deepEqual([cerca('zafer'), cerca(''), cerca('  ')], [[], [], []]);
});
test('ognuno vede solo le sezioni che può aprire', () => {
  const vede = (ruolo, auth = true) => LUOGHI.filter(l => vedeLuogo(l[3], { utente: ruolo && { ruolo }, auth, org: {} })).map(l => l[0]);
  assert.equal(vede('admin').length, LUOGHI.length);
  assert.ok(!vede('membro').includes('Integrazioni') && vede('membro').includes('Collegamenti'));
  assert.ok(!vede('lettore').includes('Collegamenti') && !vede('lettore').includes('Scartate') && vede('lettore').includes('Account e password'));
  assert.ok(!vede(null, false).includes('Account e password') && vede(null, false).includes('Integrazioni'));
});
test('gli indirizzi esistono', () => {
  const leggi = n => fs.readFileSync(new URL(`../app/src/moduli/${n}.jsx`, import.meta.url), 'utf8');
  const dove = { '/impostazioni': leggi('Impostazioni'), '/posta': leggi('Posta'), '/organizzazioni/{org}': leggi('Organizzazioni'), '/memoria': leggi('Memoria'), '/scadenze': leggi('Scadenze'), '/partner': leggi('Partner'), '/alert': leggi('Alert') };
  for (const [nome, a] of LUOGHI) { const [p, q] = a.split('?'); assert.ok(dove[p], nome); if (q) assert.ok(dove[p].includes(`'${q.split('=')[1]}'`), nome + ' ' + a); }
});
