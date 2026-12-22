import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcolaScadenze, conservazione, lumpSumRendiconto, unitCostRendiconto, percentualeProve, checklist, piuGiorni } from './calcoli.mjs';

test('scadenze: intermedio a metà, finale a 60 giorni, saldo 60 giorni dopo', () => {
  const s = calcolaScadenze({ titolo: 'Prova', inizio: '2026-01-01', fine: '2026-12-31' });
  assert.deepEqual(s.map(x => x.tipo), ['report-intermedio', 'report-finale', 'pagamento']);
  assert.equal(s[0].data, '2026-07-02');
  assert.equal(s[1].data, '2027-03-01');
  assert.equal(s[2].data, '2027-04-30');
  assert.equal(calcolaScadenze({ titolo: 'x', fine: '2026-12-31', data_intermedio: '2026-05-15' })[0].data, '2026-05-15');
  assert.deepEqual(calcolaScadenze({ titolo: 'x', fine: '' }), []);
  assert.equal(piuGiorni('2024-02-28', 1), '2024-02-29');
});

test('conservazione: 3 anni fino a 60.000 €, poi 5', () => {
  assert.equal(conservazione(60000), 3);
  assert.equal(conservazione(60001), 5);
  assert.equal(conservazione(null), 5);
});

test('lump sum: quote, completezza e avvisi per WP senza prove', () => {
  const wp = [
    { id: 1, nome: 'Gestione', importo: 6000, gestione: 1, attivita: [{ id: 11, stato: 'documentata' }] },
    { id: 2, nome: 'Formazione', importo: 24000, attivita: [{ id: 21, stato: 'fatta' }, { id: 22, stato: 'pianificata' }] },
  ];
  const r = lumpSumRendiconto(30000, wp, [{ attivita_id: 11 }]);
  assert.equal(r.wp[0].quota, 20);
  assert.equal(r.wp[0].completo, true);
  assert.equal(r.wp[1].completo, false);
  assert.equal(r.completo, 6000);
  assert.ok(r.avvisi.some(a => a.includes('Formazione') && a.includes('prove')));
  assert.ok(r.avvisi.some(a => a.includes('Formazione') && a.includes('1 attività ancora da fare')));
  assert.ok(lumpSumRendiconto(60000, wp, []).avvisi.some(a => a.includes('sommano 30.000')));
});

test('unit cost: totale ricalcolato dalle mobilità con il calcolatore dei progetti', () => {
  const mob = [{ a: 'Italy', giorni: 7, da: 'ES', km: 1365, verde: false, partecipanti: 10, accompagnatori: 2, meno_opportunita: 3 },
    { a: 'Italy', giorni: 7, da: 'PL', km: 1300, verde: true, partecipanti: 10, accompagnatori: 1, meno_opportunita: 0, giorni_extra_verde: 2 }];
  const r = unitCostRendiconto('KA152', mob, {}, [{ importo: 150 }]);
  assert.equal(r.voci.viaggio, 12 * 309 + 11 * 417);
  assert.equal(r.voci.individuale, 12 * 9 * 69 + 11 * 11 * 69);
  assert.equal(r.voci.organizzativo, 20 * 125);
  assert.equal(r.voci.inclusione, 3 * 125);
  assert.equal(r.eccezionali, 150);
  assert.equal(r.persone, 23);
  const k122 = unitCostRendiconto('KA122', [{ km: 50, partecipanti: 2 }]);
  assert.equal(k122.calcolabile, false);
  assert.equal(k122.voci.viaggio, 56);
});

test('percentuale prove e checklist', () => {
  assert.equal(percentualeProve([{ id: 1 }, { id: 2 }], [{ attivita_id: 1 }], 'attivita_id'), 50);
  assert.equal(percentualeProve([], [], 'attivita_id'), null);
  const c = checklist('lump-sum', { convenzione: 'fatto', modifiche: 'non-applicabile' }, [{ tipo: 'verbale' }]);
  assert.ok(c.voci.every(v => v.chiave !== 'mobilita'));
  assert.equal(c.voci.find(v => v.chiave === 'wp').prove, 1);
  assert.equal(c.percento, Math.round(1 / (c.voci.length - 1) * 100));
});
