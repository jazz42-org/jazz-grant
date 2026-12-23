// Firme per ente: un db di prima, con la firma legata solo all'indirizzo, si apre senza perdere righe.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-firme-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off' });
const vecchio = new DatabaseSync(process.env.JG_DB);
vecchio.exec(`CREATE TABLE organizzazioni (id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT, nome TEXT);
CREATE TABLE posta (id INTEGER PRIMARY KEY, org_id INTEGER, indirizzo TEXT);
CREATE TABLE posta_firme (indirizzo TEXT PRIMARY KEY, scelta TEXT NOT NULL, testo TEXT NOT NULL DEFAULT '');
INSERT INTO organizzazioni (slug, nome) VALUES ('uno', 'Uno'), ('due', 'Due'), ('tre', 'Tre');
INSERT INTO posta (org_id, indirizzo) VALUES (1, 'Info@x.it'), (1, 'info@x.it'), (2, 'info@x.it'), (3, 'altro@x.it');
INSERT INTO posta_firme VALUES ('info@x.it', 'mia', 'Prima'), ('sola@x.it', 'nessuna', '')`);
vecchio.close();
const f = await import('./firme.mjs'), { tutti, esegui } = await import('./db.mjs');

test('ogni ente che usava un indirizzo tiene la sua firma, poi ognuno cambia solo la propria', async () => {
  const testo = org => f.firmeDi(org, 'info@x.it', []).testo;
  assert.deepEqual([1, 2, 3].map(testo), ['Prima', 'Prima', '']);
  assert.equal(tutti('SELECT * FROM posta_firme').length, 2, 'le righe di prima restano');
  f.scegliFirma(1, 'info@x.it', [], { scelta: 'mia', testo: 'Uno' });
  assert.equal(f.firmaPer(2, 'info@x.it', []).testo, 'Prima');
  esegui("INSERT INTO posta (org_id, indirizzo) VALUES (3, 'info@x.it')");
  await import('./firme.mjs?riavvio');
  assert.deepEqual([1, 2, 3].map(testo), ['Uno', 'Prima', ''], 'al riavvio la migrazione non si ripete');
});
