// Scansione incrementale di una cartella collegata e deduplica per contenuto, su un database temporaneo.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-brain-'));
process.env.JG_DATI = path.join(tmp, 'dati');
delete process.env.GEMINI_API_KEY; // a regole, senza rete
const { esegui, uno, tutti } = await import('../db.mjs');
const { orgDa } = await import('../rotte/10-organizzazioni.mjs');
const { scansionaCartella, sveglia } = await import('./ingest.mjs');
const { idCartella } = await import('./drive.mjs');

esegui(`INSERT INTO organizzazioni (slug, nome) VALUES ('prova', 'Associazione Prova')`);
const org = orgDa('prova');
const cartella = path.join(tmp, 'Archivio');
fs.mkdirSync(path.join(cartella, 'sotto'), { recursive: true });
const testo = 'Progetto Erasmus+ KA210 del 2023 sulla formazione degli adulti. '.repeat(5);
fs.writeFileSync(path.join(cartella, 'progetto.txt'), testo);
fs.writeFileSync(path.join(cartella, 'sotto', 'copia del progetto.txt'), testo); // stesso contenuto
fs.writeFileSync(path.join(cartella, 'video.mp4'), 'x');
fs.writeFileSync(path.join(cartella, '~$temporaneo.docx'), 'x');

const finita = async () => { for (let i = 0; i < 100 && uno(`SELECT 1 FROM documenti WHERE stato = 'in-coda'`); i++) { sveglia(); await new Promise(ok => setTimeout(ok, 50)); } };
const stati = () => Object.fromEntries(tutti('SELECT percorso, stato FROM documenti').map(d => [d.percorso, d.stato]));

test('prima scansione: un documento per file, video solo registrato, file temporanei esclusi', async () => {
  const c = scansionaCartella(org, cartella);
  assert.equal(c.nuovi, 3);
  assert.deepEqual(c.perTipo, { txt: 2, mp4: 1 });
  await finita();
  const s = stati();
  assert.equal(s['Archivio/progetto.txt'], 'letto');
  assert.equal(s['Archivio/sotto/copia del progetto.txt'], 'doppione');
  assert.equal(s['Archivio/video.mp4'], 'saltato');
  assert.equal(tutti(`SELECT scheda FROM documenti WHERE scheda IS NOT NULL`).length, 1, 'una sola scheda per due file uguali');
  assert.ok(fs.existsSync(path.join(process.env.JG_DATI, 'org/prova/brain/index.md')));
});

test('seconda scansione: nessun doppione, solo i file cambiati o spariti', async () => {
  assert.deepEqual(scansionaCartella(org, cartella), { nuovi: 0, modificati: 0, invariati: 3, spariti: 0, file: 3, perTipo: { txt: 2, mp4: 1 } });
  fs.writeFileSync(path.join(cartella, 'progetto.txt'), testo + ' Aggiornato con i partner di Spagna.');
  fs.utimesSync(path.join(cartella, 'progetto.txt'), new Date(), new Date(Date.now() + 5000));
  fs.rmSync(path.join(cartella, 'video.mp4'));
  const c = scansionaCartella(org, cartella);
  assert.equal(c.modificati, 1);
  assert.equal(c.spariti, 1);
  assert.equal(uno('SELECT count(*) AS n FROM documenti').n, 3);
  await finita();
  assert.equal(stati()['Archivio/progetto.txt'], 'letto');
  assert.equal(stati()['Archivio/video.mp4'], 'sparito');
});

test('un documento spostato in un\'altra organizzazione non torna con la scansione successiva', () => {
  esegui(`INSERT INTO organizzazioni (slug, nome) VALUES ('altra', 'Altra')`);
  const video = uno(`SELECT id FROM documenti WHERE percorso = 'Archivio/video.mp4'`);
  esegui('UPDATE documenti SET org_id = ?, da_org = ? WHERE id = ?', orgDa('altra').id, org.id, video.id);
  assert.equal(scansionaCartella(org, cartella).nuovi, 0);
  assert.equal(tutti(`SELECT 1 FROM documenti WHERE percorso = 'Archivio/video.mp4'`).length, 1);
});

test('ID della cartella dal link di Drive', () => {
  assert.equal(idCartella('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing'), '1AbCdEfGhIjKlMnOp');
  assert.equal(idCartella('https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp'), '1AbCdEfGhIjKlMnOp');
  assert.equal(idCartella('https://drive.google.com/drive/u/0/shared-with-me'), null);
});
