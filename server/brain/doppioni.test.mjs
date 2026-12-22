// Doppioni locale↔Drive su un database temporaneo con documenti finti.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-doppioni-'));
process.env.JG_DATI = path.join(tmp, 'dati');
process.env.JG_LAVORI = 'off';
const { esegui, uno } = await import('../db.mjs');
await import('../rotte/10-organizzazioni.mjs');
const { trovaDoppioni, unisci, normaNome } = await import('./doppioni.mjs');

esegui(`INSERT INTO organizzazioni (slug, nome) VALUES ('prova', 'Associazione Prova')`);
const org = uno(`SELECT * FROM organizzazioni WHERE slug = 'prova'`);
const brain = path.join(process.env.JG_DATI, 'org/prova/brain');
const parole = (seme, n = 120) => Array.from({ length: n }, (_, i) => `p${seme}x${(i * 7919 + seme) % 1000}`).join(' ');
const doc = (fonte, percorso, { testo = null, stato = testo ? 'letto' : 'saltato', scheda = null, ai = 0, dimensione = 100 } = {}) => {
  if (scheda) { fs.mkdirSync(path.join(brain, path.dirname(scheda)), { recursive: true }); fs.writeFileSync(path.join(brain, scheda), `---\ndescription: "x"\nfonte: "C:/vecchio"\n---\n\nOriginale: C:/vecchio\n`); }
  return Number(esegui(`INSERT INTO documenti (org_id, percorso, titolo, fonte, rif, stato, testo, scheda, ai, dimensione) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    org.id, percorso, percorso.split('/').pop(), fonte, percorso, stato, testo, scheda, ai, dimensione).lastInsertRowid);
};

const uguale = parole(1), diverso = parole(2), quasi = parole(3);
const l1 = doc('locale', 'PC/Progetto Alfa (1).docx', { testo: uguale, scheda: 'esperienza/alfa-pc.md' });
const d1 = doc('drive', 'Drive/Progetto Alfa.docx', { testo: uguale, scheda: 'esperienza/alfa.md' });
const l2 = doc('locale', 'PC/Relazione.docx', { testo: parole(4), scheda: 'altro/relazione-pc.md' });
const d2 = doc('drive', 'Drive/Relazione.pdf', { testo: diverso, scheda: 'altro/relazione.md' });
const l3 = doc('locale', 'PC/bozza.docx', { testo: quasi, scheda: 'altro/bozza.md' });
const d3 = doc('drive', 'Drive/Testo definitivo.docx', { testo: quasi + ' una parola', scheda: 'altro/definitivo.md' });
const l4 = doc('locale', 'PC/Statuto.pdf', { testo: parole(5), scheda: 'amministrazione/statuto.md', ai: 1 });
const d4 = doc('drive', 'Drive/Statuto.pdf', { stato: 'scansione' });

test('nome normalizzato: estensione, accenti, (1), copia', () => {
  assert.equal(normaNome('a/Progetto Alfa (1).docx'), normaNome('b/progetto_alfà - copia.pdf'));
});

test('coppie: nome e testo uguali sì, nome uguale e testo diverso no, testo quasi identico sì', () => {
  const { certe, incerte } = trovaDoppioni(org.id);
  const di = id => certe.find(c => c.locale.id === id)?.drive.id;
  assert.equal(di(l1), d1);
  assert.equal(di(l2), undefined);
  assert.ok(!incerte.some(c => c.locale.id === l2), 'testo del tutto diverso: nemmeno incerto');
  assert.equal(di(l3), d3);
  assert.equal(di(l4), d4, 'senza testo su Drive: stesso nome e stessa dimensione');
});

test('unione: il locale diventa rimando, la scheda del locale passa al Drive che non l\'aveva', () => {
  const { certe } = trovaDoppioni(org.id);
  assert.deepEqual(unisci(org, certe), { unite: 3, spostate: 1 });
  const l = uno('SELECT * FROM documenti WHERE id = ?', l1);
  assert.equal(l.stato, 'doppione'); assert.equal(l.doppione_di, d1); assert.equal(l.testo, null); assert.equal(l.scheda, null);
  assert.ok(!fs.existsSync(path.join(brain, 'esperienza/alfa-pc.md')));
  assert.ok(fs.existsSync(path.join(brain, 'esperienza/alfa.md')));
  const d = uno('SELECT * FROM documenti WHERE id = ?', d4);
  assert.equal(d.stato, 'letto'); assert.equal(d.scheda, 'amministrazione/statuto.md'); assert.equal(d.testo, parole(5)); assert.equal(d.ai, 1);
  const md = fs.readFileSync(path.join(brain, 'amministrazione/statuto.md'), 'utf8');
  assert.match(md, /fonte: "Google Drive: Drive\/Statuto.pdf"/);
  assert.equal(uno('SELECT stato FROM documenti WHERE id = ?', l2).stato, 'letto');
  assert.match(fs.readFileSync(path.join(brain, 'index.md'), 'utf8'), /amministrazione\/statuto/);
  assert.equal(trovaDoppioni(org.id).certe.length, 0, 'una seconda passata non trova più nulla');
});
