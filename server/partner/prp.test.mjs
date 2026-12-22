import { test } from 'node:test';
import assert from 'node:assert/strict';
import { righeCsv, oggettiCsv } from './csv.mjs';
import { organizzazioniDaRiga, tipoDa, chiaveOrg } from './prp.mjs';

const raccogli = async it => { const out = []; for await (const x of it) out.push(x); return out; };

test('CSV: virgolette, doppie virgolette e a capo dentro i campi, anche spezzati tra pezzi', async () => {
  const righe = await raccogli(righeCsv(['a,"b ""x"",\nc', '",d\r\n1,2,3\n']));
  assert.deepEqual(righe, [['a', 'b "x",\nc', 'd'], ['1', '2', '3']]);
});

test('organizzazioni da una riga PRP: coordinatore + partner, città dall\'indirizzo, EL -> GR', async () => {
  const csv = '﻿Project Identifier,Project Title,Call year,Action Type,Topics,Results Platform Project Card,' +
    "Coordinating organisation name,Coordinating organisation type,Coordinator's address,Coordinator's country,Coordinator's website," +
    'Partner 1 name,Partner 1 organisation type,Partner 1 address,Partner 1 country,Partner 1 website,' +
    'Partner 2 name,Partner 2 organisation type,Partner 2 address,Partner 2 country,Partner 2 website\n' +
    '2024-1-IT03-KA210-YOU-000000001,Progetto finto,2024,Small-scale partnerships in youth,"Inclusion; Creativity, arts and culture",https://x/1,' +
    'Associazione Finta,Non-governmental organisation/association/social enterprise,"Via Roma 1, 00100, Roma",IT,https://finta.example,' +
    'Scuola Finta,School/Institute/Educational centre – General education (secondary level),"Odos 2, 10431, Athina",EL,,' +
    ',,,,\n';
  const [riga] = await raccogli(oggettiCsv([csv]));
  const orgs = organizzazioniDaRiga(riga);
  assert.equal(orgs.length, 2);
  assert.deepEqual(orgs.map(o => [o.nome, o.paese, o.citta, o.tipo, o.progetto.coordinatore]),
    [['Associazione Finta', 'IT', 'Roma', 'ONG', true], ['Scuola Finta', 'GR', 'Athina', 'scuola', false]]);
  assert.equal(orgs[0].progetto.azione, 'KA210-YOU');
  assert.deepEqual(orgs[0].settori, ['gioventù']);
  assert.deepEqual(orgs[0].temi, ['Inclusion', 'Creativity, arts and culture']);
});

test('tipi e chiave di deduplica', () => {
  assert.equal(tipoDa('Higher education institution (tertiary level)'), 'università');
  assert.equal(tipoDa('Small and medium sized enterprise'), 'impresa');
  assert.equal(tipoDa('Local Public body'), 'ente pubblico');
  assert.equal(chiaveOrg('Associazione  Città-Viva ', 'IT'), chiaveOrg('associazione citta viva', 'IT'));
});
