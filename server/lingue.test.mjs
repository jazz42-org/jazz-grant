// Le lingue: ogni testo italiano dell'interfaccia ha la sua traduzione in lingue/en.json (e in fr, es, pt, de), oppure sta in lingue/uguali.json
// (nomi, sigle, codici, testi da lasciare in italiano). Un testo nuovo senza traduzione fa fallire npm test con l'elenco.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { trovaTesti, avvolgi } from '../lingue/testi.mjs';

const RADICE = path.resolve(import.meta.dirname, '..');
const leggi = f => JSON.parse(fs.readFileSync(path.join(RADICE, f), 'utf8'));
const en = leggi('lingue/en.json'), uguali = new Set(leggi('lingue/uguali.json'));
const ALTRE = Object.fromEntries(['fr', 'es', 'pt', 'de'].map(l => [l, leggi(`lingue/${l}.json`)]));
const segnaposti = s => (s.match(/\{\d\}/g) || []).sort().join();

test('ogni testo dell\'interfaccia ha la traduzione inglese', () => {
  const cartella = path.join(RADICE, 'app/src'), mancano = new Set();
  for (const f of fs.readdirSync(cartella, { recursive: true }).filter(f => /\.jsx?$/.test(f) && !/lingua\.js$/.test(f)))
    for (const x of trovaTesti(fs.readFileSync(path.join(cartella, f), 'utf8'))) if (!Object.hasOwn(en, x.chiave) && !uguali.has(x.chiave)) mancano.add(x.chiave);
  assert.deepEqual([...mancano], [], 'Aggiungi a lingue/en.json (o a lingue/uguali.json se resta così)');
});

test('traduzioni con gli stessi segnaposti, e i valori in codice mai tradotti', () => {
  for (const testi of [en, ...Object.values(ALTRE)]) for (const [k, v] of Object.entries(testi)) assert.equal(segnaposti(v), segnaposti(k), k);
  for (const k of ['a mano', 'bozza', 'scartata', 'admin', 'chiaro', 'scuro']) assert.ok(!Object.hasOwn(en, k), `"${k}" è un valore usato nel codice: non va in en.json`);
});

test('francese, spagnolo, portoghese e tedesco hanno gli stessi testi dell\'inglese', () => {
  for (const [l, testi] of Object.entries(ALTRE)) assert.deepEqual(Object.keys(en).filter(k => !Object.hasOwn(testi, k) || !testi[k]), [], `Aggiungi a lingue/${l}.json`);
});

test('avvolgi: testi, attributi e frasi con parti variabili', () => {
  const chiavi = { Salva: 'Save', 'Ciao {0}': 'Hi {0}', Nome: 'Name' };
  const out = avvolgi('const a = <b title="Nome">Salva</b>; const s = `Ciao ${x}`; if (y === "Salva") z();', chiavi, 'jsx');
  assert.match(out, /title=\{__t\("Nome"\)\}/);
  assert.match(out, />\{__t\("Salva"\)\}</);
  assert.match(out, /__t\("Ciao \{0\}", x\)/);
  assert.match(out, /y === "Salva"/); // i confronti restano com'erano
});
