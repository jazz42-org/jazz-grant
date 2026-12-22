// OCR delle scansioni: RapidOCR (ocr/ocr.py), offline, un documento alla volta, fuori dal processo Node.
// Regola del proprietario: i documenti delle organizzazioni non vanno a servizi esterni.
// In locale gira con uv; in produzione (Docker) con il python3 dell'immagine, solo con JG_OCR=on.
import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, spawnSync } from 'node:child_process';
import { uno, esegui, DATI } from '../db.mjs';
import { conOrg, byteDi, cartellaBrain, testoDaOcr } from './ingest.mjs';
import { vaAllOcr, PAGINE_OCR } from './regole.mjs';

const SCRIPT = path.join(import.meta.dirname, 'ocr', 'ocr.py');
const produzione = process.argv.includes('--produzione') || process.env.NODE_ENV === 'production';
const MIN_LIBERI = 500 * 1024 * 1024; // sotto 500 MB liberi l'OCR si ferma
const LIMITE_DOC = 20 * 60_000, LIMITE_AVVIO = 5 * 60_000;
// --offline: in locale si usano solo pacchetti e modelli già nella cache di uv, niente download.
// Nel container i pacchetti (server/brain/ocr/requirements.txt) e i modelli sono già nell'immagine.
const [CMD, ARGS] = produzione ? ['python3', [SCRIPT]]
  : ['uv', ['run', '--offline', '--no-project', '--quiet', '--with', 'pymupdf', '--with', 'rapidocr-onnxruntime', 'python', SCRIPT]];
let presente = null;
const haCmd = () => (presente ??= spawnSync(CMD, ['--version'], { timeout: 15_000, windowsHide: true }).status === 0);
export const ocrDisponibile = () => (!produzione || process.env.JG_OCR === 'on') && haCmd();

let proc = null, attese = new Map(), occupato = false;

function avvia() {
  return new Promise((ok, ko) => {
    proc = spawn(CMD, ARGS, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, env: Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET|PASS|CHIAVE/i.test(k))) });
    let errori = '';
    const t = setTimeout(() => { ferma(); ko(new Error('OCR: avvio oltre 5 minuti')); }, LIMITE_AVVIO);
    proc.stdin.on('error', () => {}); // processo già uscito: lo gestisce 'exit'
    proc.stderr.on('data', b => { errori = (errori + b).slice(-500); });
    readline.createInterface({ input: proc.stdout }).on('line', l => {
      let j; try { j = JSON.parse(l); } catch { return; }
      if (j.pronto) { clearTimeout(t); ok(); return; }
      attese.get(j.id)?.(j); attese.delete(j.id);
    });
    proc.on('exit', codice => {
      clearTimeout(t); proc = null;
      for (const f of attese.values()) f({ errore: ('OCR interrotto: ' + errori.trim().split('\n').pop()).slice(0, 300) });
      attese.clear();
      ko(new Error(`OCR: ${CMD} è uscito (${codice}) ${errori.trim()}`));
    });
  });
}
function ferma() { if (proc) { proc.stdin.end(); proc.kill(); proc = null; } }

function leggi(msg) {
  return new Promise(ok => {
    const t = setTimeout(() => { ferma(); ok({ errore: 'OCR oltre 20 minuti' }); }, LIMITE_DOC);
    attese.set(msg.id, r => { clearTimeout(t); ok(r); });
    proc.stdin.write(JSON.stringify(msg) + '\n');
  });
}

const spazioLibero = () => { try { const s = fs.statfsSync(DATI); return s.bavail * s.bsize; } catch { return Infinity; } };

// JG_OCR_PARTE=k/n: più processi in parallelo, ognuno legge solo gli id con id % n = k.
const [k, n] = (process.env.JG_OCR_PARTE || '').split('/').map(Number);
const PARTE = n > 1 && k >= 0 && k < n ? `AND id % ${n} = ${k}` : '';
// Nel container i file 'locale' (cartelle del PC) non esistono: restano da leggere per l'istanza sul PC.
const SOLO_QUI = produzione ? `AND fonte != 'locale'` : '';

// Un giro: tutte le scansioni ancora da tentare, una alla volta. max limita il giro (istanze di prova).
export async function giroOcr({ max = Infinity } = {}) {
  if (occupato || !ocrDisponibile()) return { fatti: 0 };
  occupato = true;
  let fatti = 0;
  try {
    while (fatti < max) {
      const prossimo = uno(`SELECT id FROM documenti WHERE stato = 'scansione' AND ocr IS NULL AND lower(percorso) LIKE '%.pdf' ${PARTE} ${SOLO_QUI} ORDER BY id LIMIT 1`);
      if (!prossimo) break;
      const d = conOrg(prossimo.id);
      if (!vaAllOcr(d)) { esegui(`UPDATE documenti SET ocr = 'saltato' WHERE id = ?`, d.id); continue; }
      if (spazioLibero() < MIN_LIBERI) { console.error('[ocr] meno di 500 MB liberi sul disco: OCR fermo'); break; }
      try {
        if (!proc) await avvia();
        const msg = { id: d.id, pagine: PAGINE_OCR };
        if (d.fonte === 'drive') msg.b64 = (await byteDi(d, cartellaBrain(d.org_slug))).toString('base64'); // in memoria, mai su disco
        else msg.file = d.fonte === 'locale' ? d.rif : path.join(cartellaBrain(d.org_slug), 'originali', d.percorso);
        const r = await leggi(msg);
        if (r.errore) throw new Error(r.errore);
        const esito = await testoDaOcr(d.id, r);
        console.log(`[ocr] ${d.id} ${esito}: ${r.lette}/${r.totali} pagine in ${r.secondi} s`);
      } catch (e) {
        console.error('[ocr]', d.id, e.message);
        esegui(`UPDATE documenti SET ocr = 'errore', errore = ? WHERE id = ?`, String(e.message).slice(0, 300), d.id);
      }
      fatti++;
    }
  } finally { ferma(); occupato = false; } // il modello esce dalla memoria a fine giro
  return { fatti };
}

// Coda automatica: con JG_LAVORI=off solo se JG_OCR_MAX dice quanti documenti provare.
const prova = Number(process.env.JG_OCR_MAX) || 0;
if (process.env.JG_LAVORI !== 'off') {
  setTimeout(() => giroOcr(), 60_000).unref();
  setInterval(() => giroOcr(), 30 * 60_000).unref(); // le scansioni nuove si leggono entro mezz'ora
} else if (prova) setTimeout(() => giroOcr({ max: prova }), 5_000).unref();
