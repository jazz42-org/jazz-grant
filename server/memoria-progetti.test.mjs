// Dalla memoria ai progetti, dai progetti a "I miei partner", e i doppioni di contenuto.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-memoria-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', GEMINI_API_KEY: 'finta' });
let scheda = null;
globalThis.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(scheda) }] } }] }));
const { tutti, uno, esegui, json } = await import('./db.mjs');
for (const f of ['10-organizzazioni', '30-brain', '50-partner', '60-progetti']) await import(`./rotte/${f}.mjs`);
const { aggiungiMiei, segnaMio, siglaPaese } = await import('./partner/miei.mjs');
const { trovati, daMemoria, ignora, legaPartner } = await import('./progetti/memoria.mjs');
const { unisciDoppioni } = await import('./brain/ingest.mjs');
const { paroleUguali } = await import('./brain/regole.mjs');
for (const n of ['Associazione Uno', 'Due']) esegui('INSERT INTO organizzazioni (slug, nome) VALUES (?, ?)', n.toLowerCase().replace(' ', '-'), n);
const doc = (org, titolo, testo, ai = 0) => Number(esegui("INSERT INTO documenti (org_id, percorso, titolo, testo, stato, ai) VALUES (?, ?, ?, ?, 'letto', ?)", org, titolo, titolo, testo, ai).lastInsertRowid);
const miei = org => tutti('SELECT p.nome, p.paese, m.origini FROM miei_partner m JOIN partner p ON p.id = m.partner_id WHERE m.org_id = ? AND m.tolto = 0 ORDER BY p.nome', org).map(x => ({ nome: x.nome, paese: x.paese, da: JSON.parse(x.origini).map(o => o.tipo) }));

test('paesi in italiano, inglese e sigle', () => assert.deepEqual(['Polonia', 'Turkey', 'el', 'PL', 'Regno Unito', 'boh'].map(siglaPaese), ['PL', 'TR', 'GR', 'PL', 'GB', null]));

test('i miei partner: niente doppioni, niente noi stessi, catalogo riusato, e chi è tolto non torna', () => {
  esegui("INSERT INTO partner (chiave, nome, paese, progetti) VALUES ('step to europe foundation|PL', 'Step to Europe Foundation', 'PL', '[]')");
  aggiungiMiei(1, [{ nome: 'ASSOCIAZIONE UNO' }, { nome: 'Spagna' }, { nome: 'Step to Europe Foundation', paese: 'Polonia' }, { nome: 'KDETYD Innovating', paese: 'GR' }], { tipo: 'progetto', id: 1, nome: 'ESSA' });
  aggiungiMiei(1, [{ nome: 'Kdetyd  innovating' }], { tipo: 'posta', id: 5, nome: 'Ciao' });
  assert.deepEqual(miei(1), [{ nome: 'KDETYD Innovating', paese: 'GR', da: ['posta', 'progetto'] }, { nome: 'Step to Europe Foundation', paese: 'PL', da: ['progetto'] }]);
  assert.equal(uno("SELECT count(*) AS n FROM partner WHERE org_id = 1").n, 1, 'quello del catalogo non si duplica');
  segnaMio(1, uno("SELECT id FROM partner WHERE org_id = 1").id, false);
  aggiungiMiei(1, [{ nome: 'KDETYD Innovating', paese: 'GR' }], { tipo: 'documento', id: 9, nome: 'x' });
  assert.deepEqual(miei(1).map(x => x.nome), ['Step to Europe Foundation']);
  assert.deepEqual(miei(2), [], "i partner di un ente non sono dell'altro");
  const sigla = Number(esegui("INSERT INTO organizzazioni (slug, nome) VALUES ('luetex', 'LUETEX')").lastInsertRowid);
  aggiungiMiei(2, [{ nome: 'LIBERA UNIVERSITA’ EUROPEA TERZA ETA’ XANTHI' }], { tipo: 'mano', id: 0 }); assert.deepEqual(miei(2), [], 'il nome esteso di uno dei nostri enti');
  esegui('DELETE FROM organizzazioni WHERE id = ?', sigla);
});

test('progetti nei documenti: dal codice alla scheda; gli elenchi di progetti altrui non contano', async () => {
  const c = '2022-1-SK01-KA220-VET-000085917', altri = [1, 2, 3, 4, 5].map(i => `2021-1-LT01-KA220-ADU-00002840${i}`).join(' ');
  doc(2, 'Accordo', `Grant ${c} TouRural`); doc(2, 'Report', `Progetto ${c}`); doc(2, 'Candidatura', altri); doc(2, 'Candidatura 2', altri); doc(1, 'Solo uno', c);
  assert.deepEqual(trovati([1, 2]).map(x => [x.org_id, x.codice, x.documenti]), [[2, c, 2]]);
  assert.deepEqual(trovati([1]), []);
  scheda = { partecipa: true, titolo: 'Tourism in rural areas', acronimo: 'TouRural', ruolo: 'partner', inizio: '2022-11-01', fine: '2024-10-31', sintesi: 'Turismo rurale.', partner: [{ nome: 'Zilina Academy', paese: 'SK', ruolo: 'Coordinatore' }, { nome: 'Due', paese: 'IT' }] };
  const { id } = await daMemoria({ id: 2, nome: 'Due' }, c), p = uno('SELECT * FROM progetti WHERE id = ?', id);
  assert.deepEqual([p.azione, p.stato, p.acronimo], ['KA220', 'chiuso', 'TouRural']);
  assert.deepEqual(miei(2).map(x => x.nome), ['Zilina Academy']); assert.deepEqual(trovati([2]), []);
  // ripassarci non tocca ciò che ha scritto una persona
  esegui('UPDATE progetti SET titolo = ?, dati = ? WHERE id = ?', 'Titolo mio', json({ codice: c, inizio: '2022-10-01', partner: [] }), id);
  assert.equal((await daMemoria({ id: 2, nome: 'Due' }, c)).id, id);
  const q = uno('SELECT * FROM progetti WHERE id = ?', id), d = JSON.parse(q.dati);
  assert.deepEqual([q.titolo, d.inizio, d.fine, d.partner.length], ['Titolo mio', '2022-10-01', '2024-10-31', 2]);
  legaPartner({ ...q, dati: { partner: [] } }); assert.deepEqual(miei(2), [], 'chi esce dal progetto esce dai partner, se era solo lì');
  doc(1, 'Secondo', c); assert.equal(trovati([1]).length, 1);
  scheda = { ...scheda, partecipa: false }; assert.deepEqual(await daMemoria({ id: 1, nome: 'Uno' }, c), { partecipa: false });
  scheda.inizio = '2022-01-01'; const f = (await daMemoria({ id: 1, nome: 'Uno' }, c, { forza: true })).id;
  assert.equal(JSON.parse(uno('SELECT dati FROM progetti WHERE id = ?', f).dati).inizio, null, 'prima del bando non si parte'); esegui('DELETE FROM progetti WHERE id = ?', f);
  ignora(1, c); assert.deepEqual(trovati([1]), []);
});

test('doppioni: stesse parole, stesso nome e stessa dimensione; nel dubbio restano tutti e due', () => {
  const t = Array.from({ length: 60 }, (_, i) => 'parola' + i).join(' '), o = ' [codice fiscale omesso] ';
  const file = (org, nome, testo, dimensione, ai = 0) => { const id = doc(org, nome, testo, ai); esegui('UPDATE documenti SET dimensione = ? WHERE id = ?', dimensione, id); return id; };
  const copia = file(1, 'A/Bando (1).docx', t + '.', 1000), buono = file(1, 'B/Bando.docx', t.toUpperCase(), 1005, 1);
  const restano = [buono, file(1, 'Bando 2.docx', t, 1000), file(1, 'C/Bando.docx', t + ' aggiunta', 1000), file(2, 'Bando.docx', t, 1000), file(1, 'D/Bando.docx', t, 1600), // altro numero, altre parole, altro ente, versione firmata
    file(1, 'Persona.pdf', t + o + t, 1000), file(1, 'Persona (1).pdf', t + o + t, 1000)];
  assert.equal(paroleUguali('troppo corto'), null);
  assert.equal(unisciDoppioni({ prova: true }).length, 1); assert.equal(uno('SELECT stato FROM documenti WHERE id = ?', copia).stato, 'letto', 'la prova non tocca nulla');
  unisciDoppioni();
  assert.deepEqual({ ...uno('SELECT stato, doppione_di FROM documenti WHERE id = ?', copia) }, { stato: 'doppione', doppione_di: buono }, "resta la scheda fatta con l'AI");
  for (const id of restano) assert.equal(uno('SELECT stato FROM documenti WHERE id = ?', id).stato, 'letto');
});
