import { test } from 'node:test';
import assert from 'node:assert/strict';
import { punteggio } from './matching.mjs';
import { creaIcs } from './ics.mjs';
import { htmlDigest } from './email.mjs';

const org = { nome: 'Associazione Esempio', tipo: 'associazione', regione: 'Lazio', paese: 'IT', settori: ['gioventù'], temi: ['inclusione', 'ambiente'], target: [] };
const OGGI = '2027-01-01';
const bando = x => ({ id: 'x:1', titolo: 'Youth inclusion and green skills', descrizione: 'Projects on climate', settore: 'gioventù', territorio: 'UE', beneficiari: [], scadenza: '2027-03-01', ...x });

test('bando perfetto prende 100 con i motivi', () => {
  const r = punteggio(bando(), org, OGGI);
  assert.equal(r.punteggio, 100);
  assert.ok(r.motivi.some(m => m.includes('inclusione') && m.includes('ambiente')));
});

test('settore diverso e nessun tema abbassano il punteggio', () => {
  const r = punteggio(bando({ settore: 'scuola', titolo: 'Teachers academy', descrizione: '' }), org, OGGI);
  assert.equal(r.punteggio, 40);
  assert.ok(r.motivi.some(m => m.startsWith('Settore scuola non')));
});

test('meno di 10 giorni: penalità', () => {
  assert.equal(punteggio(bando({ scadenza: '2027-01-05' }), org, OGGI).punteggio, 70);
});

test('scaduto o di un\'altra regione: zero', () => {
  assert.equal(punteggio(bando({ scadenza: '2026-12-01' }), org, OGGI).punteggio, 0);
  assert.equal(punteggio(bando({ territorio: 'Lombardia' }), org, OGGI).punteggio, 0);
  assert.equal(punteggio(bando({ territorio: 'Lazio' }), org, OGGI).punteggio, 100);
});

test('beneficiari: associazioni ammesse, solo scuole no', () => {
  assert.equal(punteggio(bando({ beneficiari: ['associazioni', 'enti pubblici'] }), org, OGGI).punteggio, 100);
  assert.equal(punteggio(bando({ beneficiari: ['scuole'] }), org, OGGI).punteggio, 90);
});

test('ICS valido: CRLF, righe corte, date e ore', () => {
  const ics = creaIcs({ nomeOrg: 'Esempio, prova', adesso: new Date('2027-01-01T10:00:00Z'), scadenze: [
    { id: 1, titolo: 'Candidatura KA210; scadenza', data: '2027-03-05', ora: '12:00', tipo: 'candidatura', note: 'x'.repeat(200) },
    { id: 2, titolo: 'Report finale', data: '2027-12-31', tipo: 'report-finale', fatta: 1 },
  ] });
  const righe = ics.split('\r\n');
  assert.equal(righe[0], 'BEGIN:VCALENDAR');
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(righe.every(r => Buffer.byteLength(r) <= 75));
  assert.ok(!/[^\r]\n/.test(ics));
  assert.ok(ics.includes('DTSTART;TZID=Europe/Brussels:20270305T120000'));
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101'));
  assert.ok(ics.includes('SUMMARY:Candidatura KA210\\; scadenza'));
  assert.ok(ics.includes('UID:scadenza-2@jazzgrant'));
  assert.equal(ics.match(/BEGIN:VEVENT/g).length, 2);
});

test('digest: escape dell\'HTML e link alla scheda', () => {
  const html = htmlDigest({ ricerca: { id: 3, nome: 'Gioventù <test>' }, org, bandi: [{ ...bando(), id: 'sedia:A B', punteggio: 80, motivi: ['ok: +10'] }] });
  assert.ok(html.includes('Gioventù &lt;test&gt;'));
  assert.ok(html.includes('/bandi/sedia%3AA%20B'));
});

test('beneficiari composti: parola per parola', () => {
  assert.equal(punteggio(bando({ beneficiari: ['Cooperative/Associazioni Non Profit', 'Impresa'] }), org, OGGI).punteggio, 100);
});
