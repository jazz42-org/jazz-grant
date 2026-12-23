// Router minimo: ogni modulo in server/rotte/ esporta rotte(r) e registra i suoi percorsi.
const tabella = [];

export function r(metodo, modello, fn) {
  const chiavi = [];
  const re = new RegExp('^' + modello.replace(/:(\w+)/g, (_, k) => (chiavi.push(k), '([^/]+)')) + '/?$');
  tabella.push({ metodo, re, chiavi, fn });
}

// Tetto al corpo: 10 MB per il JSON (le bozze con immagini arrivano a 8 MB), 60 MB per i file (i documenti fino a 50 MB). Contato mentre arriva, non dal content-length.
// Senza accesso bastano 64 KB (email, password, codici): index.mjs lo scrive in req.tetto.
const TETTO = { json: 10 * 1024 * 1024, file: 60 * 1024 * 1024 };
export const TETTO_SENZA_ACCESSO = 64 * 1024;
export const eJson = req => (req.headers['content-type'] || '').split(';')[0].trim().toLowerCase() === 'application/json';
export async function corpo(req) {
  const parti = [], max = req.tetto ?? (eJson(req) ? TETTO.json : TETTO.file);
  let n = 0;
  for await (const p of req) { if ((n += p.length) > max) { req.destroy(); throw new Errore(413, 'Richiesta troppo grande'); } parti.push(p); }
  const buf = Buffer.concat(parti);
  if (!buf.length) return {};
  if (eJson(req)) try { return JSON.parse(buf.toString('utf8')); } catch { throw new Errore(400, 'Richiesta non valida'); }
  return buf;
}

export function invia(res, stato, dati, tipo = 'application/json; charset=utf-8') {
  res.writeHead(stato, { 'content-type': tipo, 'cache-control': 'no-store' });
  res.end(tipo.startsWith('application/json') ? JSON.stringify(dati) : dati);
}

export class Errore extends Error { constructor(stato, msg) { super(msg); this.stato = stato; } }

// La rotta di un percorso, con i suoi parametri.
export function abbina(metodo, percorso) {
  for (const t of tabella) {
    const m = t.metodo === metodo && percorso.match(t.re);
    if (m) return { fn: t.fn, params: Object.fromEntries(t.chiavi.map((k, i) => [k, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

export async function gestisci(req, res) {
  const url = new URL(req.url, 'http://x');
  let t;
  try { t = abbina(req.method, url.pathname); } catch { invia(res, 400, { errore: 'Richiesta non valida' }); return true; }
  if (!t) return false;
  try {
    const dati = await t.fn({ req, res, params: t.params, query: Object.fromEntries(url.searchParams), corpo: async () => req.corpoLetto ?? corpo(req) });
    if (!res.writableEnded) invia(res, 200, dati ?? { ok: true });
  } catch (e) {
    if (!e.stato) console.error(e);
    invia(res, e.stato || 500, { errore: e.stato ? e.message : 'Errore interno' });
  }
  return true;
}
