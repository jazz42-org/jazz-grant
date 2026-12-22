// Mapper delle fonti, con record finti (niente rete). Database in memoria per non toccare dati/.
process.env.JG_DB = ':memory:';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const inc = await import('./incentivi-it.mjs');
const era = await import('./erasmus-guida.mjs');

const incentivo = (extra = {}) => ({
  idBando: '12345', ID_Incentivo: '9', Titolo: ' Contributi di prova ', Descrizione: 'Cos\'è una prova',
  Data_apertura: '2026-01-01', Data_chiusura: '2027-01-31', Regioni: ['Lombardia'], Tipologia_Soggetto: ['Impresa', 'Cooperative/Associazioni Non Profit'],
  Forma_agevolazione: ['Contributo/Fondo perduto', 'Prestito/Anticipo rimborsabile'], Agevolazione_Concedibile_Min: 0, Agevolazione_Concedibile_Max: 50000,
  Stanziamento_incentivo: 1000000, Soggetto_Concedente: 'Regione di prova', Link_istituzionale: 'https://esempio.it/bando',
  Codici_ATECO: 'ATECO 2025: 82.3; 82.30', ...extra,
});

test('incentivi-it: bando regionale aperto', () => {
  const b = inc.converti(incentivo(), '2026-12-18');
  assert.equal(b.id, 'incentivi-it:12345');
  assert.equal(b.programma, 'Regionale');
  assert.equal(b.territorio, 'Lombardia');
  assert.equal(b.stato, 'aperto');
  assert.equal(b.titolo, 'Contributi di prova');
  assert.equal(b.importo_min, null);   // 0 = non indicato
  assert.equal(b.importo_max, 50000);
  assert.equal(b.dotazione, 1000000);
  assert.equal(b.forma, 'Contributo/Fondo perduto, Prestito/Anticipo rimborsabile');
  assert.deepEqual(b.dati.ateco, ['82.3', '82.30']);
  assert.equal(b.dati.rna, '12345');
  assert.match(b.dati.citazione, /CC BY 4\.0/);
});

test('incentivi-it: nazionale, in arrivo, chiuso', () => {
  const tutte = ['Lombardia', 'Lazio', 'Trentino-Alto Adige/Südtirol', 'Sicilia'];
  const n = inc.converti(incentivo({ Regioni: tutte, Data_apertura: '2027-02-01', Data_chiusura: null, Codici_ATECO: 'Tutti i settori economici ammissibili a ricevere aiuti;' }), '2026-12-18');
  assert.equal(n.programma, 'Nazionale');
  assert.equal(n.territorio, 'IT');
  assert.equal(n.stato, 'in-arrivo');
  assert.equal(n.dati.ateco, null);
  assert.equal(inc.converti(incentivo({ Data_chiusura: '2026-12-17' }), '2026-12-18'), null);
  assert.equal(inc.converti(incentivo({ idBando: null }), '2026-12-18'), null);
  // la sigla bilingue si accorcia; "Estero" non conta come regione
  assert.equal(inc.converti(incentivo({ Regioni: ['Trentino-Alto Adige/Südtirol', 'Estero'] }), '2026-12-18').territorio, 'Trentino-Alto Adige');
});

test('erasmus-guida: un bando per scadenza futura', () => {
  const rif = { invito: '2027', pubblicazione: '2026-11-18', azioni: [{
    codice: 'KA210-YOU', titolo: 'Partenariati su scala ridotta, gioventù', settore: 'gioventù', agenzia: 'Agenzia', forma: 'lump sum',
    importi: [30000, 60000], beneficiari: ['associazioni'], descrizione: 'Prova.', guida_url: 'https://g', agenzia_url: 'https://a',
    scadenze: [{ data: '2026-03-05', ora: '12:00', verificato: true }, { data: '2027-03-09', ora: '12:00', verificato: true, fonte: 'https://g' }, { data: '2027-10-05', round: 'secondo round', verificato: false, fonte: 'x' }],
  }] };
  const b = era.converti(rif, '2026-12-18');
  assert.equal(b.length, 2);
  assert.equal(b[0].id, 'erasmus-guida:KA210-YOU-2027-03-09');
  assert.equal(b[0].programma, 'Erasmus+');
  assert.equal(b[0].territorio, 'IT');
  assert.equal(b[0].importo_min, 30000);
  assert.equal(b[0].importo_max, 60000);
  assert.equal(b[1].dati.verificato, false);
  assert.match(b[1].titolo, /secondo round/);
});

test('erasmus-guida: il riferimento 2027 è ben formato', () => {
  const rif = JSON.parse(fs.readFileSync(era.FILE, 'utf8'));
  const codici = new Set();
  for (const a of rif.azioni) {
    assert.ok(!codici.has(a.codice), 'codice doppio ' + a.codice); codici.add(a.codice);
    for (const k of ['titolo', 'settore', 'agenzia', 'forma', 'descrizione', 'guida_url']) assert.ok(a[k], `${a.codice}: manca ${k}`);
    for (const s of a.scadenze) {
      assert.match(s.data, /^2027-\d{2}-\d{2}$/, a.codice);
      assert.equal(typeof s.verificato, 'boolean', a.codice);
      assert.ok(s.fonte, `${a.codice} ${s.data}: manca la fonte`);
    }
  }
});

test('erasmusplus-it: anno e differenze dalla tabella', async () => {
  const eit = await import('./erasmusplus-it.mjs');
  const html = `<body><h2>Scadenze Erasmus+ 2027</h2><table>
    <tr><td>Partenariati su scala ridotta KA210</td><td>Formazione professionale</td><td>9 Marzo<br>ore 12.00</td><td>INAPP</td></tr>
    <tr><td>Partenariati su scala ridotta KA210 Round 2</td><td>Formazione professionale</td><td>5 ottobre<br>ore 12.00</td><td>INAPP</td></tr>
    <tr><td>Mobilità KA152, KA153 e KA154</td><td>Gioventù</td><td>11 Febbraio</td><td>1° Ottobre ore 12:00</td><td>AIG</td></tr>
  </table></body>`;
  const t = eit.testo(html);
  assert.equal(eit.annoPagina(t), '2027');
  const scad = (...d) => d.map(data => ({ data }));
  const rif = { azioni: [
    { codice: 'KA210-VET', settore: 'VET', scadenze: scad('2027-03-09', '2027-10-05') },
    { codice: 'KA152-YOU', settore: 'gioventù', scadenze: scad('2027-02-11', '2027-10-05') },
    { codice: 'KA210-YOU', settore: 'gioventù', scadenze: scad('2027-03-09') },   // non in tabella: nessun confronto
  ] };
  assert.deepEqual(eit.confronta(t, rif), ['KA152-YOU: erasmusplus.it 02-11, 10-01, riferimento 02-11, 10-05']);
});
