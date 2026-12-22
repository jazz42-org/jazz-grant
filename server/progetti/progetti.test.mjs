import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fasciaViaggio, lumpSum, unitCost } from './budget.mjs';
import { controlliMeccanici, leggiValutazioneAI } from './valutatore.mjs';
import { modulo, azioneDaBando } from './moduli.mjs';

test('fasce di viaggio', () => {
  assert.equal(fasciaViaggio(5, true), 0);
  assert.equal(fasciaViaggio(10, false), 28);
  assert.equal(fasciaViaggio(1365, true), 417);
  assert.equal(fasciaViaggio(1999, false), 309);
  assert.equal(fasciaViaggio(9000, false), 1735);
});

test('lump sum KA210: importo ammesso e ripartizioni', () => {
  const b = lumpSum('KA210', { importo: 60000, wp: [{ nome: 'Gestione', importo: 10000, gestione: true }, { nome: 'Attività', importo: 50000 }], partner: [{ nome: 'A', importo: 40000 }, { nome: 'B', importo: 20000 }] });
  assert.deepEqual(b.problemi, []);
  assert.equal(b.wp[1].quota, 83.33);
  assert.equal(lumpSum('KA210', { importo: 45000 }).problemi.length, 1);
  assert.match(lumpSum('KA210', { importo: 30000, partner: [{ importo: 10000 }] }).problemi[0], /per partner fa 10\.000/);
});

test('lump sum KA220: gestione oltre il 20% e troppi work package', () => {
  const wp = [{ nome: 'G', importo: 30000, gestione: true }, ...[1, 2, 3, 4, 5].map(i => ({ nome: 'WP' + i, importo: 18000 }))];
  const b = lumpSum('KA220', { importo: 120000, wp });
  assert.equal(b.somma_wp, 120000);
  assert.ok(b.problemi.some(p => p.includes('20%')));
  assert.ok(b.problemi.some(p => p.includes('al massimo 4')));
  assert.equal(lumpSum('KA152', {}), null);
});

test('unit cost KA152: scambio in Italia', () => {
  const b = unitCost('KA152', { paese: 'Italy', giorni: 7, flussi: [
    { da: 'Spain', km: 1365, verde: false, partecipanti: 8, accompagnatori: 1, meno_opportunita: 2 },
    { da: 'Italy', km: 50, verde: true, partecipanti: 8, accompagnatori: 1, giorni_extra_verde: 9 },
  ] });
  assert.equal(b.voci.viaggio, 9 * 309 + 9 * 56);
  // 7 giorni + 2 di viaggio; il gruppo verde prende al massimo 4 giorni in più
  assert.equal(b.voci.individuale, 9 * 9 * 69 + 9 * 13 * 69);
  assert.equal(b.voci.organizzativo, 16 * 125);
  assert.equal(b.voci.inclusione, 2 * 125);
  assert.equal(b.totale, b.voci.viaggio + b.voci.individuale + b.voci.organizzativo + b.voci.inclusione);
  assert.deepEqual(b.problemi, []);
});

test('unit cost KA154: gestione, coaching, eventi e tetto', () => {
  const b = unitCost('KA154', { paese: 'Italy', mesi: 12, coaching_giorni: 15, eventi_persone: 40 });
  assert.equal(b.voci.gestione, 6000);
  assert.equal(b.voci.coaching, 12 * 241);
  assert.equal(b.voci.eventi, 4000);
  assert.ok(b.problemi.some(p => p.includes('12 giorni')));
  const grande = unitCost('KA154', { paese: 'Italy', mesi: 24, eventi_persone: 600 });
  assert.ok(grande.problemi.some(p => p.includes('massimo per progetto')));
});

test('azione dal bando', () => {
  assert.equal(azioneDaBando({ id: 'sedia:ERASMUS-SPORT-2027-SSCP', azione: 'ERASMUS-SPORT-2027-SSCP' }), 'KA210');
  assert.equal(azioneDaBando({ azione: 'ERASMUS-YOUTH-2027-PCOOP-ENGO' }), 'KA220');
  assert.equal(azioneDaBando({ azione: 'KA154-YOU' }), 'KA154');
  assert.equal(azioneDaBando({ azione: 'CERV-2027-EQUAL-DISA' }), null);
});

test('controlli meccanici KA210', () => {
  const mod = modulo('KA210');
  const p = { azione: 'KA210', dati: { durata: 30, partner: [], budget: { importo: 60000 }, limiti: { rilevanza: 10 } } };
  const { criteri, problemi } = controlliMeccanici(p, mod, { rilevanza: { testo: 'Un testo troppo lungo' } }, { paese: 'IT' });
  assert.ok(problemi.some(x => x.tipo === 'limite' && x.sezione === 'rilevanza'));
  assert.ok(problemi.some(x => x.tipo === 'vuota' && x.sezione === 'impatto'));
  assert.ok(problemi.some(x => x.tipo === 'criterio' && x.criterio === 'impatto'));
  assert.ok(problemi.some(x => x.testo.includes('fuori dall\'intervallo 6-24')));
  assert.ok(problemi.some(x => x.testo.includes('almeno 2 organizzazioni')));
  assert.equal(criteri.find(c => c.chiave === 'rilevanza').scritte, 1);
});

test('lettura della valutazione AI', () => {
  const mod = modulo('KA210');
  const r = leggiValutazioneAI({
    criteri: [{ chiave: 'rilevanza', punteggio: 40 }, { chiave: 'progettazione', punteggio: 20 }, { chiave: 'partenariato', punteggio: 12.4 }, { chiave: 'impatto', punteggio: 'x' }],
    miglioramenti: [{ azione: 'a', guadagno: 1 }, { azione: 'b', guadagno: 3, sezione: 'inventata' }, { azione: '' }],
  }, mod);
  assert.equal(r.criteri[0].punteggio, 30);
  assert.equal(r.criteri[2].punteggio, 12);
  assert.equal(r.criteri[3].punteggio, null);
  assert.equal(r.totale, null);
  assert.deepEqual(r.miglioramenti.map(m => m.azione), ['b', 'a']);
  assert.equal(r.miglioramenti[0].sezione, null);
  assert.throws(() => leggiValutazioneAI({}, mod));
});
