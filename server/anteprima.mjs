// Anteprima di un file senza scaricarlo: pagine come immagini (PDF, foto e Office) oppure, se non si può, il testo.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { estrai } from './brain/ingest.mjs';

const MAX_PAGINE = 80, MAX_IMMAGINE = 15 * 1024 * 1024, IN_MEMORIA = 6;
const FOTO = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
const OFFICE = ['doc', 'docx', 'odt', 'rtf', 'xls', 'xlsx', 'ods', 'ppt', 'pptx', 'odp'];
const FOGLI = ['xls', 'xlsx', 'ods']; // ogni foglio resta intero, a grandezza leggibile: si scorre
const PAGINE = `import sys, json, base64, pymupdf
fogli = sys.argv[1:] == ["fogli"]
d = pymupdf.open(stream=sys.stdin.buffer.read(), filetype="pdf")
p = [base64.b64encode(x.get_pixmap(matrix=pymupdf.Matrix(z, z), alpha=False).tobytes("jpeg", jpg_quality=72)).decode() for x in d.pages(0, min(${MAX_PAGINE}, d.page_count)) for z in [min(1.6, 6000 / max(x.rect.width, x.rect.height, 1)) if fogli else min(1200 / max(x.rect.width, 1), 1700 / max(x.rect.height, 1))]]
print(json.dumps({"pagine": p, "totale": d.page_count}))`;
const PYTHON = process.platform === 'win32' ? ['uv', ['run', '--offline', '--no-project', '--quiet', '--with', 'pymupdf', 'python']] : ['python3', []];
// Le impostazioni di LibreOffice: niente macro e niente contenuti presi da fuori.
const PROFILO = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry"><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item><item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item></oor:items>`;

// Il programma parte senza le chiavi del server tra le sue variabili.
const esegui = (cmd, args, { dentro, casa = os.tmpdir() }) => new Promise((ok, no) => {
  const { PATH, Path, SystemRoot, LOCALAPPDATA, APPDATA, TEMP } = process.env;
  const p = spawn(cmd, args, { windowsHide: true, timeout: 60_000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'ignore'],
    env: process.platform === 'win32' ? { PATH: PATH || Path, SystemRoot, LOCALAPPDATA, APPDATA, TEMP } : { PATH, HOME: casa, LANG: 'C.UTF-8' } });
  const parti = [];
  p.on('error', no); p.stdin.on('error', () => {}); p.stdout.on('data', b => parti.push(b));
  p.on('close', c => c === 0 ? ok(Buffer.concat(parti)) : no(new Error(`${cmd}: uscita ${c}`)));
  p.stdin.end(dentro);
});

const pagine = async (pdf, fogli = false) => {
  const r = JSON.parse(await esegui(PYTHON[0], [...PYTHON[1], '-c', PAGINE, ...(fogli ? ['fogli'] : [])], { dentro: pdf }));
  return { pagine: r.pagine.map(x => 'data:image/jpeg;base64,' + x), totale: r.totale, ...(fogli ? { fogli } : {}) };
};

async function inPdf(buf, ext) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-anteprima-'));
  try {
    fs.mkdirSync(path.join(dir, 'profilo/user'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'profilo/user/registrymodifications.xcu'), PROFILO);
    fs.writeFileSync(path.join(dir, 'file.' + ext), buf);
    await esegui('soffice', ['-env:UserInstallation=file://' + dir + '/profilo', '--headless', '--norestore', '--convert-to', FOGLI.includes(ext) ? 'pdf:calc_pdf_Export:{"SinglePageSheets":{"type":"boolean","value":"true"}}' : 'pdf', '--outdir', dir, path.join(dir, 'file.' + ext)], { casa: dir });
    return fs.readFileSync(path.join(dir, 'file.pdf'));
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

async function prepara(buf, ext) {
  if (FOTO[ext]) {
    if (buf.length > MAX_IMMAGINE) throw new Error('immagine troppo grande');
    return { pagine: [`data:${FOTO[ext]};base64,${buf.toString('base64')}`], totale: 1 };
  }
  try {
    if (ext === 'pdf') return await pagine(buf);
    if (OFFICE.includes(ext)) return await pagine(await inPdf(buf, ext), FOGLI.includes(ext));
  } catch (e) { console.error('[anteprima]', ext, e.message); }
  const testo = (await estrai(buf, ext)).trim();
  if (!testo) throw new Error('nessun testo');
  return { testo: testo.slice(0, 200_000) };
}

// Una conversione alla volta, per non riempire la memoria; le ultime restano pronte.
const pronte = new Map();
let coda = Promise.resolve();
export function anteprima(chiave, leggi, nome) {
  if (pronte.has(chiave)) return pronte.get(chiave);
  const ext = (nome.match(/\.([a-z0-9]{1,5})$/i)?.[1] || '').toLowerCase();
  const lavoro = coda.then(async () => prepara(await leggi(), ext));
  coda = lavoro.catch(() => {});
  pronte.set(chiave, lavoro);
  lavoro.catch(() => pronte.delete(chiave));
  if (pronte.size > IN_MEMORIA) pronte.delete(pronte.keys().next().value);
  return lavoro;
}
