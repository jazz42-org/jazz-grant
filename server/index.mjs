// JazzGrant: un solo processo. API in /api, interfaccia da Vite (sviluppo) o da app/dist (produzione).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './db.mjs';
import { gestisci, r, corpo, TETTO_SENZA_ACCESSO } from './http.mjs';
import { avviaLavori, elencoLavori } from './lavori.mjs';
import { aiAttiva } from './ai.mjs';
import crypto from 'node:crypto';
import { eJson } from './http.mjs';
import { authAttiva, negato, leggiCookie, utenteDaToken, sitoHttps, ciSonoUtenti } from './auth.mjs';

// .env senza dipendenze
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) for (const riga of fs.readFileSync(envFile, 'utf8').split(/\r?\n/)) {
  const m = riga.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
  if (m && !(m[1] in process.env)) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
}

// Ogni file in server/rotte/ registra i suoi percorsi.
for (const f of fs.readdirSync(path.join(ROOT, 'server/rotte')).filter(f => f.endsWith('.mjs')).sort())
  await import('./rotte/' + f);

// Senza sessione /api/stato dice solo i booleani.
r('GET', '/api/stato', ({ req }) => ({ ai: aiAttiva(), email: Boolean(process.env.SMTP_HOST), ...(req.utente || !authAttiva() ? { lavori: elencoLavori() } : {}) }));

// Primo avvio senza JG_SETUP_TOKEN: il codice per creare l'amministratore si inventa qui e si legge nel registro del server.
// Vale finché il server non si riavvia; creato l'amministratore non serve più.
if (authAttiva() && !ciSonoUtenti() && !process.env.JG_SETUP_TOKEN) {
  process.env.JG_SETUP_TOKEN = crypto.randomBytes(18).toString('base64url');
  console.log(`Primo avvio: codice per creare l'amministratore: ${process.env.JG_SETUP_TOKEN}`);
}

const produzione = process.argv.includes('--produzione');
const porta = Number(process.env.PORT || 5190);
let vite;
if (!produzione) {
  const { createServer } = await import('vite');
  vite = await createServer({ configFile: path.join(ROOT, 'vite.config.js'), server: { middlewareMode: true, hmr: { port: porta + 20000 } }, appType: 'spa' });
}

const DIST = path.join(ROOT, 'app/dist');
const tipi = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

// In locale si risponde solo a localhost; una modifica (non GET) con Origin deve venire dallo stesso indirizzo.
const LOCALE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
function altroSito(req) {
  const host = req.headers.host || '';
  if (!produzione && !LOCALE.test(host)) return true;
  const o = req.headers.origin;
  if (!o || req.method === 'GET' || req.method === 'HEAD') return false;
  try { return new URL(o).host !== host; } catch { return true; }
}

const servi = async (req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('X-Frame-Options', 'DENY');
  if (produzione && sitoHttps()) res.setHeader('Strict-Transport-Security', 'max-age=31536000'); // solo questo dominio, sottodomini esclusi
  if (req.url.startsWith('/api/')) {
    if (altroSito(req)) { res.writeHead(403, { 'content-type': 'application/json' }); res.end('{"errore":"Richiesta da un altro sito"}'); return; }
    req.utente = utenteDaToken(leggiCookie(req));
    if (authAttiva() && !req.utente) req.tetto = TETTO_SENZA_ACCESSO;
    const url = new URL(req.url, 'http://x');
    let no;
    try {
      // Per chi vede solo alcune organizzazioni il corpo JSON si legge prima: può contenere "org".
      if (req.utente && req.utente.ruolo !== 'admin' && req.method !== 'GET' && eJson(req)) req.corpoLetto = await corpo(req);
      no = negato(url.pathname, req.utente, { metodo: req.method, query: Object.fromEntries(url.searchParams), corpo: req.corpoLetto });
    } catch { no = [400, 'Richiesta non valida']; }
    if (no) { res.writeHead(no[0], { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify({ errore: no[1] })); return; }
    if (!(await gestisci(req, res))) { res.writeHead(404, { 'content-type': 'application/json' }); res.end('{"errore":"Percorso sconosciuto"}'); }
    return;
  }
  if (vite) return vite.middlewares(req, res);
  const p = path.join(DIST, decodeURIComponent(new URL(req.url, 'http://x').pathname));
  const file = p.startsWith(DIST + path.sep) && fs.existsSync(p) && fs.statSync(p).isFile() ? p : path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': tipi[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).on('error', () => res.destroy()).pipe(res); // un file sparito non deve spegnere il server
};
// Una richiesta malformata (es. /%ff) non deve spegnere il server. Fuori produzione si ascolta solo da questo computer.
http.createServer((req, res) => servi(req, res).catch(e => {
  if (!(e instanceof URIError) && e?.stato !== 413) console.error(e);
  if (!res.headersSent) res.writeHead(e?.stato === 413 ? 413 : 400, { 'content-type': 'application/json' });
  res.end('{"errore":"Richiesta non valida"}');
})).listen(porta, produzione ? undefined : '127.0.0.1', () => {
  console.log(`JazzGrant su http://localhost:${porta}${authAttiva() ? ' (accesso con login)' : ''}`);
  avviaLavori();
});
