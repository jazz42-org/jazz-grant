// Fase 10b: salvataggio di una raccolta (misure vecchie fuori, sparite nascoste, testi vietati all'AI non salvati). Db temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-racc-'));
process.env.JG_DATI = tmp; process.env.JG_DB = path.join(tmp, 'prova.db'); process.env.JG_LAVORI = 'off';
const { uno, tutti, oggi } = await import('../db.mjs');
const { registra, filtriSql } = await import('../rotte/20-bandi.mjs');

const b = (id, x = {}) => ({ id: 'prova:' + id, fonte: 'prova', titolo: 'Bando ' + id, territorio: 'Lombardia', descrizione: 'Testo del bando ' + id, ...x });
const aperti = () => { const { dove, p } = filtriSql({ fonte: 'prova' }); return tutti(`SELECT id FROM bandi WHERE ${dove} ORDER BY id`, ...p).map(r => r.id); };

test('le misure vecchie non entrano, quelle sparite si nascondono', () => {
  const anno = +oggi().slice(0, 4);
  const r = registra('prova', [b('nuovo'), b('vecchio', { apertura: `${anno - 9}-01-01` }), b('sparira'),
    b('vecchio-con-scadenza', { apertura: `${anno - 9}-01-01`, scadenza: `${anno + 1}-12-31` })]);
  assert.deepEqual(r.lista.map(x => x.id).sort(), ['prova:nuovo', 'prova:sparira', 'prova:vecchio-con-scadenza']);
  assert.equal(uno('SELECT 1 FROM bandi WHERE id = ?', 'prova:vecchio'), undefined);
  assert.deepEqual(aperti(), ['prova:nuovo', 'prova:sparira', 'prova:vecchio-con-scadenza']);

  registra('prova', [b('nuovo'), b('vecchio-con-scadenza', { apertura: `${anno - 9}-01-01`, scadenza: `${anno + 1}-12-31` })]);
  assert.equal(uno('SELECT stato FROM bandi WHERE id = ?', 'prova:sparira').stato, 'chiuso');   // resta, ma nascosto
  assert.deepEqual(aperti(), ['prova:nuovo', 'prova:vecchio-con-scadenza']);

  registra('prova', [b('nuovo'), b('sparira'), b('vecchio-con-scadenza', { scadenza: `${anno + 1}-12-31` })]);   // torna sul portale
  assert.ok(aperti().includes('prova:sparira'));
});

test('fonte con divieto di uso per l\'AI: il testo non si salva', () => {
  registra('prova-noai', [{ ...b('noai'), id: 'prova-noai:1', fonte: 'prova-noai', dati: { no_ai: true } }]);
  const r = uno('SELECT titolo, descrizione FROM bandi WHERE id = ?', 'prova-noai:1');
  assert.equal(r.titolo, 'Bando noai');
  assert.equal(r.descrizione, null);
});
