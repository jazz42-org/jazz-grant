import { test } from 'node:test';
import assert from 'node:assert/strict';
import { vaAllOcr, schedaSenzaAi } from './regole.mjs';

const scan = { stato: 'scansione', ocr: null, percorso: 'Archivio/mandato firmato.PDF' };

test("all'OCR solo le scansioni PDF mai tentate", () => {
  assert.equal(vaAllOcr(scan), true);
  assert.equal(vaAllOcr({ ...scan, ocr: 'vuoto' }), false, 'già tentato');
  assert.equal(vaAllOcr({ ...scan, ocr: 'errore' }), false);
  assert.equal(vaAllOcr({ ...scan, stato: 'letto' }), false);
  assert.equal(vaAllOcr({ ...scan, percorso: 'foto.docx' }), false, 'solo PDF');
  assert.equal(vaAllOcr(null), false);
});

test('in produzione o senza uv non si fa OCR', () => {
  assert.equal(vaAllOcr(scan, { produzione: true }), false);
  assert.equal(vaAllOcr(scan, { uv: false }), false);
});

test('la scheda dice quante pagine ha letto l\'OCR', () => {
  const s = schedaSenzaAi({ titolo: 'Mandato', categoria: 'amministrazione', fonte: 'x.pdf', testo: 'Mandato KA220 2023 firmato dal legale rappresentante', data: '2026-12-18', nota: 'Testo letto con OCR locale: prime 15 pagine su 40' });
  assert.match(s.md, /Nota: Testo letto con OCR locale: prime 15 pagine su 40\./);
});
