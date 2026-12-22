// Controllo automatico: nei moduli dell'interfaccia ogni azione che scrive (api con POST/PUT/PATCH/DELETE,
// "Nuovo…", trascina e rilascia) deve stare dentro <Scrive>, dietro una condizione `puo &&` / `puo ?` o in un componente che esce con
// `if (!puo) return`. Così un pulsante nuovo dimenticato fa fallire npm test invece di comparire al lettore.
// È un controllo per righe, non un parser: se segnala un falso allarme, metti la protezione esplicita.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const CARTELLA = path.resolve(import.meta.dirname, '../app/src/moduli');
// Impostazioni, Utenti e Servizi: il proprio account (il lettore ci scrive) e sezioni già solo per admin. Chat: le proprie domande, anche del lettore.
// PrimiPassi: la pagina la vede solo chi amministra, e l'unica scrittura è una propria preferenza (nasconderla).
const ESCLUSI = new Set(['Impostazioni.jsx', 'Utenti.jsx', 'Servizi.jsx', 'Chat.jsx', 'PrimiPassi.jsx']);

const SCRIVE = /metodo:\s*'(POST|PUT|PATCH|DELETE)'/;
const EVENTO = /\bon[A-Z]\w*=\{/;
const DICHIARA = /(?:const|let)\s+(\w+)\s*=\s*(?:async\s*)?(?:\([^)]*\)|\w+)\s*=>|function\s+(\w+)\s*\(/;
// Pulsanti e link che aprono una scrittura anche senza chiamare l'API: si riconoscono dall'etichetta.
const VERBO = /<(button|Link)\b[^>]*>[^<]*\b(Nuov[oa]|Aggiungi|Crea|Prepara|Elimina|Modifica|Salva|Importa|Carica|Rigenera|Togli|Collega|Scollega)\b/;
const COMPONENTE = /^(?:export\s+)?(?:default\s+)?function\s+[A-Z]/;

export function nonProtette(testo) {
  const righe = testo.split(/\r?\n/);
  // la funzione che contiene la riga i: si saltano quelle chiuse sulla loro stessa riga, prima di i
  const bilancio = r => (r.match(/[({]/g) || []).length - (r.match(/[)}]/g) || []).length;
  const dichiarazione = i => { for (let j = i; j >= 0; j--) { const m = righe[j].match(DICHIARA); if (m && (j === i || bilancio(righe[j]) > 0)) return m[1] || m[2]; } return null; };
  // Le funzioni che scrivono, anche passando da altre funzioni che scrivono.
  const nomi = new Set();
  let prima = -1;
  while (nomi.size !== prima) {
    prima = nomi.size;
    righe.forEach((r, i) => {
      const scrive = SCRIVE.test(r) || [...nomi].some(n => new RegExp(`\\b${n}\\(`).test(r));
      if (!scrive || EVENTO.test(r)) return;
      const n = dichiarazione(i);
      if (n && !/^[A-Z]/.test(n)) nomi.add(n);
    });
  }
  const parola = [...nomi].length ? new RegExp(`\\b(${[...nomi].join('|')})\\b`) : null;
  const scatenanti = righe.map((r, i) => ({ r, i })).filter(({ r }) =>
    (EVENTO.test(r) && (SCRIVE.test(r) || (parola && parola.test(r.slice(r.search(EVENTO)))))) ||
    /\bdraggable\b|\bonDrop=/.test(r) || />\s*Nuov[oa]\b/.test(r) || VERBO.test(r));
  const protetta = i => {
    const apre = r => (r.match(/<Scrive\b(?![^>]*\/>)/g) || []).length;
    let aperti = apre(righe[i]);
    for (let j = 0; j < i; j++) aperti += apre(righe[j]) - (righe[j].match(/<\/Scrive>/g) || []).length;
    if (aperti > 0) return true;
    // {puo && <button…>} sulla stessa riga, oppure {puo && ( a fine della riga prima
    if (/\bpuo\w*\s*(&&|\?)/.test(righe[i]) || (i > 0 && /\bpuo\w*\s*(&&|\?)\s*\(?\s*$/.test(righe[i - 1]))) return true;
    let c = i; while (c > 0 && !COMPONENTE.test(righe[c])) c--;
    return righe.slice(c, i).some(r => /if \(!puo\w*\) return/.test(r));
  };
  return scatenanti.filter(({ i }) => !protetta(i)).map(({ r, i }) => `${i + 1}: ${r.trim().slice(0, 110)}`);
}

test('nessuna azione di scrittura senza protezione nei moduli', () => {
  const trovate = [];
  for (const f of fs.readdirSync(CARTELLA).filter(f => f.endsWith('.jsx') && !ESCLUSI.has(f)))
    for (const riga of nonProtette(fs.readFileSync(path.join(CARTELLA, f), 'utf8'))) trovate.push(`${f}:${riga}`);
  assert.deepEqual(trovate, [], 'Azioni che il lettore vedrebbe: avvolgile in <Scrive> o usa usePuoScrivere()\n' + trovate.join('\n'));
});

test('il controllo trova un pulsante dimenticato e accetta quelli protetti', () => {
  const codice = `function Prova() {
  const elimina = async () => { await api('/x', { metodo: 'DELETE' }); };
  const puo = usePuoScrivere();
  return <>
    <button onClick={elimina}>Elimina</button>
    <Scrive><button onClick={elimina}>Elimina</button></Scrive>
    {puo && <button onClick={() => api('/y', { metodo: 'POST' })}>Crea</button>}
    <Link a="/x/nuovo">Nuovo progetto</Link>
  </>;
}`;
  assert.deepEqual(nonProtette(codice).map(r => r.split(':')[0]), ['5', '8']);
});
