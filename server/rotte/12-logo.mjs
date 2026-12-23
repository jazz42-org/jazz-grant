// Loghi dell'organizzazione: quanti ne servono (bianco, nero, a colori), uno in uso. PNG, JPG, WebP o SVG, al massimo 2 MB, in dati/org/<slug>/.
// Il tipo si legge dai byte, non dal nome. organizzazioni.logo è il file in uso e logo_fondo il suo fondo: li leggono interfaccia ed esportazioni.
import fs from 'node:fs';
import path from 'node:path';
import { schema, tutti, uno, esegui } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { registra } from '../auth.mjs';
import { orgDa, cartellaOrg } from './10-organizzazioni.mjs';

const colonne = tutti('PRAGMA table_info(organizzazioni)').map(c => c.name);
for (const c of ['logo', 'logo_fondo']) if (!colonne.includes(c)) schema(`ALTER TABLE organizzazioni ADD COLUMN ${c} TEXT`);
schema(`CREATE TABLE IF NOT EXISTS loghi (id INTEGER PRIMARY KEY AUTOINCREMENT, org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  file TEXT NOT NULL, nome TEXT NOT NULL, fondo TEXT NOT NULL DEFAULT 'chiaro');
INSERT INTO loghi (org_id, file, nome) SELECT id, logo, 'Logo' FROM organizzazioni o WHERE logo IS NOT NULL AND NOT EXISTS (SELECT 1 FROM loghi l WHERE l.org_id = o.id)`); // il logo unico di prima entra nel catalogo

export const MAX_LOGO = 2 * 1024 * 1024;
const MAX_LOGHI = 20;
const TIPI = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp', svg: 'image/svg+xml' };

// I commenti si tolgono con un ciclo: con un'espressione regolare il tempo può esplodere.
function senzaCommenti(s) {
  while (s.startsWith('<!--')) { const fine = s.indexOf('-->', 4); if (fine < 0) return ''; s = s.slice(fine + 3).trimStart(); }
  return s;
}
export function tipoLogo(b) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  // SVG: dopo BOM, <?xml?>, commenti e doctype il primo elemento è <svg>
  const testa = senzaCommenti(b.toString('utf8', 0, 4096).trimStart().replace(/^<\?xml[^>]*\?>\s*/i, ''));
  if (/^<svg[\s>]/i.test(senzaCommenti(testa.replace(/^<!DOCTYPE[^>]*>\s*/i, '')))) return 'svg';
  return null;
}

const dove = (o, file) => path.join(cartellaOrg(o.slug), file);
const loghiDi = o => tutti('SELECT id, file, nome, fondo FROM loghi WHERE org_id = ? ORDER BY id', o.id).map(l => ({ ...l, scelto: l.file === o.logo }));
const unLogo = (o, id) => { const l = uno('SELECT * FROM loghi WHERE id = ? AND org_id = ?', Number(id) || 0, o.id); if (!l) throw new Errore(404, 'Logo non trovato'); return l; };
const usa = (o, l) => esegui('UPDATE organizzazioni SET logo = ?, logo_fondo = ? WHERE id = ?', l?.file ?? null, l?.fondo ?? null, o.id);
const fondoDi = f => (f === 'scuro' ? 'scuro' : 'chiaro');

// Per le esportazioni: il logo dentro la pagina, così resta anche nel file salvato. In un <img> gli script di un SVG non partono.
export function logoHtml(o) {
  if (!o?.logo || !fs.existsSync(dove(o, o.logo))) return '';
  const fondo = o.logo_fondo === 'scuro' ? ';background:#13284a;padding:12px;-webkit-print-color-adjust:exact;print-color-adjust:exact' : ''; // un logo bianco sulla carta non si vede
  return `<img alt="" style="display:block;max-width:180px;max-height:80px;margin-bottom:1.5rem${fondo}" src="data:${TIPI[o.logo.split('.').pop()]};base64,${fs.readFileSync(dove(o, o.logo)).toString('base64')}">`;
}

r('GET', '/api/organizzazioni/:id/loghi', ({ params }) => loghiDi(orgDa(params.id)));
r('POST', '/api/organizzazioni/:id/loghi', async ({ req, params, query, corpo }) => {
  const o = orgDa(params.id);
  if (Number(req.headers['content-length']) > MAX_LOGO) throw new Errore(413, 'Il logo supera i 2 MB');
  const buf = await corpo();
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Errore(400, 'File vuoto');
  if (buf.length > MAX_LOGO) throw new Errore(413, 'Il logo supera i 2 MB');
  const tipo = tipoLogo(buf);
  if (!tipo) throw new Errore(415, 'Il logo deve essere un file PNG, JPG, SVG o WebP');
  if (loghiDi(o).length >= MAX_LOGHI) throw new Errore(400, `Al massimo ${MAX_LOGHI} loghi: eliminane uno`);
  const nome = String(query.nome || '').replace(/\.[a-z0-9]+$/i, '').replace(/[-_\s]+/g, ' ').trim().slice(0, 80) || 'Logo';
  const l = { file: `logo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${tipo}`, fondo: fondoDi(query.fondo) }; // nome sempre nuovo: il browser può tenerlo in cache
  fs.mkdirSync(cartellaOrg(o.slug), { recursive: true });
  fs.writeFileSync(dove(o, l.file), buf);
  esegui('INSERT INTO loghi (org_id, file, nome, fondo) VALUES (?, ?, ?, ?)', o.id, l.file, nome, l.fondo);
  if (!orgDa(params.id).logo) usa(o, l); // il primo va subito in uso
  registra(req.utente, 'Logo aggiunto', `${o.nome}: ${nome}`);
  return loghiDi(orgDa(params.id));
});

r('PATCH', '/api/organizzazioni/:id/loghi/:logo', async ({ req, params, corpo }) => {
  const o = orgDa(params.id), l = unLogo(o, params.logo), b = await corpo();
  if (b.fondo) { l.fondo = fondoDi(b.fondo); esegui('UPDATE loghi SET fondo = ? WHERE id = ?', l.fondo, l.id); }
  if (b.scelto || l.file === o.logo) usa(o, l);
  if (b.scelto) registra(req.utente, 'Logo cambiato', `${o.nome}: ${l.nome}`);
  return loghiDi(orgDa(params.id));
});

r('DELETE', '/api/organizzazioni/:id/loghi/:logo', ({ req, params }) => {
  const o = orgDa(params.id), l = unLogo(o, params.logo);
  esegui('DELETE FROM loghi WHERE id = ?', l.id);
  if (l.file === o.logo) usa(o, loghiDi(o)[0]); // era quello in uso: passa al primo rimasto
  fs.rmSync(dove(o, l.file), { force: true });
  registra(req.utente, 'Logo eliminato', `${o.nome}: ${l.nome}`);
  return loghiDi(orgDa(params.id));
});

function manda(res, o, file) {
  if (!file || !fs.existsSync(dove(o, file))) throw new Errore(404, 'Nessun logo');
  // CSP: un SVG aperto da solo non esegue script né carica nulla da fuori
  res.writeHead(200, { 'content-type': TIPI[file.split('.').pop()], 'cache-control': 'private, max-age=31536000, immutable',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox" });
  res.end(fs.readFileSync(dove(o, file)));
}
r('GET', '/api/organizzazioni/:id/logo', ({ params, res }) => { const o = orgDa(params.id); manda(res, o, o.logo); });
r('GET', '/api/organizzazioni/:id/loghi/:logo', ({ params, res }) => { const o = orgDa(params.id); manda(res, o, unLogo(o, params.logo).file); });
