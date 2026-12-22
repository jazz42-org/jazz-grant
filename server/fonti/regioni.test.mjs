// Fase 10: parser delle fonti regionali e delle fondazioni su fixture salvate (niente rete), classificazione e deduplica.
process.env.JG_DB = ':memory:';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifica, natura, forme, tipoEnte, provinceDa, dateIt, stessoBando, trovaDoppioni } from './_comune.mjs';

const OGGI = '2026-12-18';
const fx = f => fs.readFileSync(path.join(import.meta.dirname, 'fixture', f), 'utf8');

test('campania-fse: elenco e scheda', async () => {
  const c = await import('./campania-fse.mjs');
  const voci = c.elenco(fx('campania-fse-elenco.html'));
  assert.equal(voci.length, 2);
  assert.equal(voci[0].titolo, 'Borse di studio di prova – Anno 2026-2027. Avviso');
  assert.deepEqual(voci[0].nature, ['Persona', 'Ente pubblico']);
  const b = c.converti(voci[0], fx('campania-fse-scheda.html'), OGGI);
  assert.equal(b.id, 'campania-fse:borse-di-studio-prova-avviso');
  assert.equal(b.scadenza, '2027-03-31');       // la più lontana delle due
  assert.equal(b.dotazione, 110000000);
  assert.deepEqual(b.regioni, ['Campania']);
  assert.ok(b.natura.includes('Associazione/ETS'));
  assert.match(b.descrizione, /studenti universitari/);
  assert.doesNotMatch(JSON.stringify(b), /Ufficio di prova/);   // il responsabile del procedimento non si salva
  assert.equal(c.converti(voci[0], fx('campania-fse-scheda.html'), '2027-04-01'), null);
});

test('lombardia: schede della ricerca', async () => {
  const l = await import('./lombardia.mjs');
  const { bandi, pagine } = l.pagina(fx('lombardia.html'), OGGI);
  assert.equal(pagine, 3);
  assert.equal(bandi.length, 2);                // la scaduta si scarta
  const [a, s] = bandi;
  assert.equal(a.id, 'lombardia:RLM12026000001');
  assert.equal(a.titolo, 'Contributi alle imprese agricole – prova');
  assert.equal(a.scadenza, '2027-02-01');
  assert.equal(a.scadenza_ora, '16:00');
  assert.match(a.url, /^https:\/\/www\.bandi\.regione\.lombardia\.it\/servizi\/servizio\/bandi\/dettaglio\//);
  assert.deepEqual(a.natura, ['Impresa']);
  assert.equal(s.scadenza, null);
  assert.deepEqual(s.natura.sort(), ['Associazione/ETS', 'Ente pubblico', 'Persona']);
});

test('emilia-romagna: API Plone', async () => {
  const e = await import('./emilia-romagna.mjs');
  const bandi = JSON.parse(fx('emilia-romagna.json')).items.map(x => e.converti(x, OGGI)).filter(Boolean);
  assert.equal(bandi.length, 2);
  assert.equal(bandi[0].id, 'emilia-romagna:a1');
  assert.equal(bandi[0].scadenza, '2027-03-31');
  assert.equal(bandi[0].scadenza_ora, '13:00');   // UTC 11:00 = 13:00 a Roma (ora legale)
  assert.deepEqual(bandi[0].natura, ['Impresa']);
  assert.deepEqual(bandi[0].forme, ['Fondo perduto']);
  assert.equal(bandi[1].scadenza, null);           // a sportello, stato "open"
  assert.deepEqual(bandi[1].natura, ['Associazione/ETS', 'Ente pubblico']);
});

test('lazio: elenco HTML e API WordPress', async () => {
  const z = await import('./lazio.mjs');
  const { stati, pagine } = z.elenco(fx('lazio-elenco.html'));
  assert.deepEqual(stati, { 'filiere-tecnologiche': 'aperto', 'contributo-bei': 'in-arrivo' });
  assert.equal(pagine, 3);
  const b = z.converti(JSON.parse(fx('lazio.json'))[0], 'aperto', OGGI);
  assert.equal(b.scadenza, '2027-03-02');
  assert.equal(b.ente, 'Lazio Innova S.p.A.');
  assert.equal(b.ente_tipo, 'Regione');
  assert.deepEqual(b.natura, ['Università e ricerca', 'Impresa', 'Professionista']);
  assert.deepEqual(b.forme, ['Fondo perduto']);
  assert.equal(z.converti(JSON.parse(fx('lazio.json'))[0], 'chiuso', OGGI), null);
});

test('fondazione-con-il-sud: scadenza dal testo', async () => {
  const f = await import('./fondazione-con-il-sud.mjs');
  const bandi = JSON.parse(fx('fondazione-con-il-sud.json')).map(x => f.converti(x, OGGI)).filter(Boolean);
  assert.equal(bandi.length, 1);
  assert.equal(bandi[0].scadenza, '2027-09-30');   // non la data della delibera
  assert.deepEqual(bandi[0].regioni, ['Campania', 'Puglia']);
  assert.equal(bandi[0].titolo, 'Bando Volontariato – prova');
});

test('classificazione: livello, ente, natura, forma, province', () => {
  assert.equal(tipoEnte('CAMERA DI COMMERCIO INDUSTRIA ARTIGIANATO E AGRICOLTURA DI SALERNO'), 'Camera di commercio');
  assert.deepEqual(provinceDa('CAMERA DI COMMERCIO INDUSTRIA ARTIGIANATO E AGRICOLTURA DI SALERNO'), ['Salerno']);
  assert.equal(tipoEnte('Comune di Sacco'), 'Comune');
  assert.equal(tipoEnte('Ministero delle Imprese e del Made in Italy'), 'Amministrazione centrale');
  assert.deepEqual(natura(['Cooperative/Associazioni Non Profit']), ['Associazione/ETS', 'Impresa']);
  assert.deepEqual(natura(['Impresa da costituire - Giovanile']), ['Impresa']);
  assert.deepEqual(natura(['Lavoratori autonomi']), ['Professionista']);
  assert.deepEqual(forme('Contributo/Fondo perduto, Prestito/Anticipo rimborsabile'), ['Fondo perduto', 'Finanziamento agevolato']);
  assert.deepEqual(dateIt('dal 1° febbraio alle 17 del 2 marzo 2027, oppure 05/01/2027'), ['2027-03-02', '2027-01-05']);
  const c = b => classifica({ id: 'x', titolo: 't', ...b });
  assert.equal(c({ fonte: 'sedia', territorio: 'UE' }).livello, 'europeo');
  assert.equal(c({ fonte: 'incentivi-it', territorio: 'Campania', ente: 'Comune di Sacco' }).livello, 'comunale');
  assert.equal(c({ fonte: 'incentivi-it', territorio: 'Campania', ente: 'CCIAA di Napoli' }).livello, 'provinciale');
  assert.equal(c({ fonte: 'incentivi-it', territorio: 'Campania', ente: 'Regione Campania' }).livello, 'regionale');
  assert.deepEqual(c({ fonte: 'incentivi-it', territorio: 'Campania' }).regioni, ['Campania']);
  assert.equal(c({ fonte: 'incentivi-it', territorio: 'IT' }).livello, 'nazionale');
  assert.equal(c({ fonte: 'lazio', livello: 'regionale', territorio: 'IT' }).livello, 'regionale');   // vince la fonte
});

test('deduplica: la scheda del portale vince sull\'aggregatore', () => {
  const u = { id: 'lombardia:1', titolo: 'Nuova impresa 2026', url: 'https://www.bandi.regione.lombardia.it/servizi/x', scadenza: '2027-01-31', regioni: ['Lombardia'] };
  const copia = { id: 'incentivi-it:9', titolo: 'Bando "Nuova Impresa 2026"', url: 'https://altro.it', scadenza: '2027-01-31', regioni: ['Lombardia'] };
  const altroTitolo = { ...copia, id: 'incentivi-it:10', titolo: 'Nuova impresa agricola giovanile 2026 in montagna' };
  const altraRegione = { ...copia, id: 'incentivi-it:11', regioni: ['Veneto'] };
  const stessaPagina = { id: 'incentivi-it:12', titolo: 'Impresa: sportello unico', url: 'http://bandi.regione.lombardia.it/servizi/x/', scadenza: null, regioni: ['Lombardia'] };
  const altraScadenza = { ...copia, id: 'incentivi-it:13', scadenza: '2027-06-30' };
  assert.deepEqual(trovaDoppioni([u], [copia, altroTitolo, altraRegione, stessaPagina, altraScadenza]),
    [['incentivi-it:9', 'lombardia:1'], ['incentivi-it:12', 'lombardia:1']]);
  // pagina generica condivisa, titoli senza parole in comune: non è lo stesso bando
  assert.equal(stessoBando({ titolo: 'Comune di Berzo, prevenzione', url: 'https://x.it/fsc' }, { titolo: 'Formazione continua', url: 'https://x.it/fsc/' }), false);
  assert.equal(stessoBando({ titolo: 'Avviso pubblico' }, { titolo: 'Avviso pubblico' }), false);   // titoli troppo generici
});

// --- Fase 10b: misure vecchie, Invitalia, finanziarie regionali, fondazioni ---
import { vecchia, scadenzaDa } from './_comune.mjs';

test('misure vecchie: più di 2 anni e senza scadenza futura', () => {
  assert.equal(vecchia({ apertura: '2017-04-11', scadenza: null }, OGGI), true);
  assert.equal(vecchia({ dati: { pubblicato: '2019-12-31' } }, OGGI), true);          // Lombardia, anno dal codice
  assert.equal(vecchia({ apertura: '2017-04-11', scadenza: '2027-12-31' }, OGGI), false);   // scadenza futura certa
  assert.equal(vecchia({ apertura: '2025-10-15', scadenza: null }, OGGI), false);   // sportello recente
  assert.equal(vecchia({ apertura: null, scadenza: null }, OGGI), false);           // senza date non si giudica
  assert.equal(vecchia({ apertura: '2024-12-18' }, OGGI), false);                   // esattamente 2 anni: resta
  assert.equal(vecchia({ apertura: '2024-12-17' }, OGGI), true);
});

test('lombardia: anno di pubblicazione dal codice', async () => {
  const l = await import('./lombardia.mjs');
  const { bandi } = l.pagina(fx('lombardia.html'), OGGI);
  assert.equal(bandi[0].dati.pubblicato, '2026-12-31');
});

test('invitalia: schede degli elenchi', async () => {
  const i = await import('./invitalia.mjs');
  const { schede, pagine } = i.pagina(fx('invitalia.html'), OGGI, ['Persona', 'Impresa']);
  assert.equal(pagine, 3);
  assert.deepEqual(schede.map(b => b.id), ['invitalia:voucher-cloud-e-cybersecurity', 'invitalia:smartstart-italia', 'invitalia:resto-al-sud-20']);  // il chiuso no
  assert.equal(schede[0].apertura, '2026-10-20');
  assert.equal(schede[0].scadenza, '2027-01-20');
  assert.equal(schede[1].titolo, 'Smart&Start Italia');
  assert.equal(schede[2].url, 'https://www.invitalia.it/incentivi-e-strumenti/resto-al-sud-20');   // senza ?from=
  assert.deepEqual(schede[2].regioni, []);
  assert.equal(schede[2].livello, 'nazionale');
});

test('toscana: bandi aperti', async () => {
  const t = await import('./toscana.mjs');
  const b = t.elenco(fx('toscana.html'), OGGI);
  assert.equal(b.length, 3);
  assert.equal(b[0].scadenza, '2027-01-26');
  assert.equal(b[0].scadenza_ora, '12:00');
  assert.equal(b[0].dati.pubblicato, '2026-12-02');   // data BURT
  assert.equal(b[1].scadenza, '2027-12-31');           // formato 2027.12.31, senza ora
  assert.equal(b[1].scadenza_ora, null);
  assert.equal(b[2].scadenza, null);
  assert.equal(vecchia(b[2], OGGI), true);             // pubblicata nel 2022, senza scadenza
});

test('finpiemonte: agevolazioni aperte', async () => {
  const f = await import('./finpiemonte.mjs');
  const b = f.elenco(fx('finpiemonte.html'), OGGI);
  assert.equal(b.length, 2);                            // la chiusa no
  assert.equal(b[1].id, 'finpiemonte:aiuti-spettacolo-dal-vivo');
  assert.equal(b[1].scadenza, '2026-12-31');
  assert.equal(b[1].dati.codice, '1009');
  assert.deepEqual(b[1].forme, ['Fondo perduto']);
  assert.deepEqual(b[0].forme, ['Finanziamento agevolato']);
});

test('compagnia-di-san-paolo: elenco contributi', async () => {
  const c = await import('./compagnia-di-san-paolo.mjs');
  const p = c.pagina(fx('compagnia-di-san-paolo.html'), OGGI);
  assert.equal(p.pagine, 13);
  assert.equal(p.inCorso, 2);
  assert.equal(p.bandi.length, 2);
  assert.equal(p.bandi[0].scadenza, '2027-03-01');
  assert.equal(p.bandi[1].scadenza, '2026-12-18');     // scade oggi: ancora aperto
  assert.equal(c.pagina(fx('compagnia-di-san-paolo.html'), '2026-12-19').bandi.length, 1);
});

test('fondazioni su WordPress: scadenza nel testo', async () => {
  const lista = JSON.parse(fx('wordpress-fondazioni.json'));
  const cib = await import('./con-i-bambini.mjs');
  const a = lista.map(x => cib.converti(x, OGGI));
  assert.equal(a[0].scadenza, '2027-06-30');           // "entro, e non oltre, le ore 13:00 del"
  assert.equal(a[1].scadenza, null);                   // uscito da 8 giorni, scadenza nel PDF: resta
  assert.equal(a[2], null);                            // vecchio e senza scadenza
  const crt = await import('./fondazione-crt.mjs');
  assert.equal(crt.converti(lista[6], OGGI).scadenza, '2027-09-30');   // non la data dell'evento
  assert.deepEqual(crt.converti(lista[6], OGGI).regioni, ['Piemonte', "Valle d'Aosta"]);
  const fbn = await import('./fondazione-banco-napoli.mjs');
  assert.equal(fbn.converti(lista[3], OGGI).scadenza, '2027-02-05');
  assert.equal(fbn.converti(lista[4], OGGI), null);    // albo fornitori: non è un bando
  const v = await import('./otto-per-mille-valdese.mjs');
  const b = v.converti(lista[5], OGGI);
  assert.equal(b.scadenza, '2027-01-29');
  assert.equal(b.stato, 'in-arrivo');
  assert.equal(b.apertura, '2027-01-07');
  assert.equal(scadenzaDa('Approvato con delibera del 12 marzo 2027.'), null);
});

test('fondazione-cariparo: fase di presentazione', async () => {
  const c = await import('./fondazione-cariparo.mjs');
  const voci = c.elenco(fx('cariparo-elenco.html'));
  assert.equal(voci.length, 2);
  const b = c.converti(voci[0], fx('cariparo-scheda.html'), OGGI);
  assert.equal(b.apertura, '2026-11-02');
  assert.equal(b.scadenza, '2027-01-29');
  assert.deepEqual(b.province, ['Padova', 'Rovigo']);
  assert.doesNotMatch(b.descrizione, /Referente/);     // i referenti non si salvano
  assert.equal(c.converti(voci[1], '<div class="activity-single-content">Progetto</div>', OGGI), null);
});

test('deduplica: due schede nazionali (Invitalia e incentivitalia)', () => {
  const u = { id: 'invitalia:smartstart-italia', titolo: 'Smart&Start Italia', url: 'https://www.invitalia.it/incentivi-e-strumenti/smartstart-italia', scadenza: null, regioni: [] };
  const copia = { id: 'incentivi-it:1', titolo: 'Smart&Start Italia - Sostegno alle startup innovative', url: 'https://x.it', scadenza: null, regioni: [] };
  const regionale = { ...copia, id: 'incentivi-it:2', regioni: ['Lazio'] };
  assert.deepEqual(trovaDoppioni([u], [copia, regionale]), [['incentivi-it:1', 'invitalia:smartstart-italia']]);
});
