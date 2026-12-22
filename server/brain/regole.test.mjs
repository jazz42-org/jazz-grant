import { test } from 'node:test';
import assert from 'node:assert/strict';
import { oscura, categoriaDaNome, fattiDaTesto, schedaSenzaAi, validaClassifica, validaProposta, parole } from './regole.mjs';

test('oscura toglie codice fiscale, IBAN, partita IVA e documenti', () => {
  const t = oscura('CF RSSMRA80A01H501U, IBAN IT60 X054 2811 1010 0000 0123 456, P.IVA 01234567890, passaporto YA1234567');
  assert.ok(!/RSSMRA80A01H501U|0123 456|01234567890|YA1234567/.test(t), t);
  assert.match(t, /\[codice fiscale omesso\]/);
  assert.match(t, /\[IBAN omesso\]/);
});

test('oscura toglie email, telefoni e partita IVA con prefisso', () => {
  const t = oscura('mail nome.cognome@esempio.it tel +39 333 1234567 VAT IT01234567890');
  assert.ok(!/esempio|1234567|01234567890/.test(t), t);
});

test('oscura lascia stare i titoli in maiuscolo e gli OID', () => {
  const t = 'KA22 PROJECT DESCRIPTION SUMMARY, OID E10209388, anno 2021';
  assert.equal(oscura(t), t);
});

test('categoria dal nome del file', () => {
  assert.equal(categoriaDaNome('cartella/CV Mario.pdf'), 'persone');
  assert.equal(categoriaDaNome('02. Contract-Project-2021-KA210.doc'), 'amministrazione');
  assert.equal(categoriaDaNome('PIF Partners/PIF MOSAIC GR.docx'), 'partner');
  assert.equal(categoriaDaNome('Erasmus plus/THERME SUBMITTED 11.03.2020.pdf'), 'esperienza');
  assert.equal(categoriaDaNome('presentazione cooperativa.docx'), 'profilo');
  assert.equal(categoriaDaNome('Progetti/foto.docx'), 'esperienza'); // dal percorso
  assert.equal(categoriaDaNome('varie/nota.txt'), 'altro');
  assert.equal(categoriaDaNome('call/ACME pif 2023.doc', 'Acme'), 'pif');
  assert.equal(categoriaDaNome('Background for small scale partnership.odt'), 'profilo');
});

test('fatti dal testo', () => {
  const f = fattiDaTesto('Project 2021-2-BG01-KA210-VET-000048742 under KA210 in 2021 and Creative Europe 2023');
  assert.deepEqual(f.anni, ['2021', '2023']);
  assert.ok(f.azioni.includes('KA210') && f.azioni.includes('Creative Europe'));
  assert.equal(f.codici.length, 1);
});

test('scheda senza AI: description sotto 90 e niente dati sensibili', () => {
  const s = schedaSenzaAi({ titolo: 'X'.repeat(120), categoria: 'esperienza', fonte: 'originali/a/b.pdf', testo: 'IBAN IT60X0542811101000000123456 progetto KA220 2022', data: '2026-12-18' });
  assert.ok(s.description.length < 90);
  assert.ok(!s.md.includes('IT60X0542811101000000123456'));
  assert.match(s.md, /fonte: "originali\/a\/b.pdf"/);
  assert.match(s.md, /revisione: "a regole/);
});

test('validazione delle risposte AI', () => {
  assert.equal(validaClassifica({ categoria: 'boh', description: 'x', sintesi: 'y' }), null);
  assert.equal(validaClassifica({ categoria: 'partner', description: 'x', sintesi: 'y', fatti: ['a', 3] }).fatti.length, 1);
  assert.equal(validaProposta({}), null);
  assert.deepEqual(validaProposta({ settori: ['gioventù', 'gioventù', 4] }).settori, ['gioventù']);
  assert.deepEqual(parole('Progetti Erasmus per i giovani'), ['progetti', 'erasmus', 'giovani']);
});
