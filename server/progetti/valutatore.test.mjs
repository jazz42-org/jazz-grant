import test from 'node:test';
import assert from 'node:assert/strict';
import { limiteDi } from './valutatore.mjs';

test('il limite di una sezione è sempre un numero', () => {
  const sezione = { chiave: 'rilevanza', limite: 3000 };
  assert.equal(limiteDi({ dati: {} }, sezione), 3000);
  assert.equal(limiteDi({ dati: { limiti: { rilevanza: 1500 } } }, sezione), 1500);
  assert.equal(limiteDi({ dati: { limiti: { rilevanza: '2000' } } }, sezione), 2000);
  assert.equal(limiteDi({ dati: { limiti: { rilevanza: 0 } } }, sezione), 0);
  // un valore che non è un numero non passa: vale il limite del modulo
  for (const v of ['<b>x</b>', '12<i>', {}, [], ['5'], true, -1, NaN, Infinity, ''])
    assert.equal(limiteDi({ dati: { limiti: { rilevanza: v } } }, sezione), 3000, JSON.stringify(v));
  assert.equal(limiteDi({ dati: { limiti: { rilevanza: '<b>' } } }, { chiave: 'rilevanza', limite: null }), null);
});
