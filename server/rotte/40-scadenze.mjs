// Scadenze per organizzazione: elenco, aggiunta a mano, fatta, feed ICS per Google Calendar.
import crypto from 'node:crypto';
import { schema, tutti, uno, esegui } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { aggiungiScadenza } from '../scadenze.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { creaIcs } from '../alert/ics.mjs';
import { baseUrl } from '../alert/email.mjs';

schema('CREATE TABLE IF NOT EXISTS ics_token (org_id INTEGER PRIMARY KEY, token TEXT UNIQUE NOT NULL)');

export const TIPI_SCADENZA = ['candidatura', 'esito', 'avvio', 'report-intermedio', 'report-finale', 'pagamento', 'altro'];

function valida(b, parziale = false) {
  if (!parziale || 'titolo' in b) if (!String(b.titolo || '').trim()) throw new Errore(400, 'Il titolo è obbligatorio');
  if (!parziale || 'data' in b) if (!/^\d{4}-\d{2}-\d{2}$/.test(b.data || '') || isNaN(new Date(b.data))) throw new Errore(400, 'La data deve essere nel formato YYYY-MM-DD');
  if (b.ora && !/^([01]\d|2[0-3]):[0-5]\d$/.test(b.ora)) throw new Errore(400, "L'ora deve essere nel formato HH:MM");
  if (b.tipo && !TIPI_SCADENZA.includes(b.tipo)) throw new Errore(400, 'Tipo non valido: ' + TIPI_SCADENZA.join(', '));
}
const scadenzaDa = (org, sid) => {
  const s = uno('SELECT * FROM scadenze WHERE id = ? AND org_id = ?', sid, org.id);
  if (!s) throw new Errore(404, 'Scadenza non trovata');
  return s;
};

r('GET', '/api/organizzazioni/:id/scadenze', ({ params }) =>
  tutti('SELECT * FROM scadenze WHERE org_id = ? ORDER BY data, ora', orgDa(params.id).id));

r('POST', '/api/organizzazioni/:id/scadenze', async ({ params, corpo }) => {
  const org = orgDa(params.id), b = await corpo();
  valida(b);
  aggiungiScadenza({ org_id: org.id, bando_id: b.bando_id || null, titolo: b.titolo.trim(), data: b.data, ora: b.ora || null, tipo: b.tipo || 'altro', note: b.note || null });
  return uno('SELECT * FROM scadenze WHERE org_id = ? ORDER BY id DESC LIMIT 1', org.id);
});

r('PATCH', '/api/organizzazioni/:id/scadenze/:sid', async ({ params, corpo }) => {
  const org = orgDa(params.id), s = scadenzaDa(org, params.sid), b = await corpo();
  valida(b, true);
  const campi = ['titolo', 'data', 'ora', 'tipo', 'note', 'fatta'].filter(k => k in b);
  if (campi.length) esegui(`UPDATE scadenze SET ${campi.map(k => k + ' = ?').join(', ')} WHERE id = ?`,
    ...campi.map(k => k === 'fatta' ? (b.fatta ? 1 : 0) : (b[k] || null)), s.id);
  return scadenzaDa(org, s.id);
});

r('DELETE', '/api/organizzazioni/:id/scadenze/:sid', ({ params }) => {
  const org = orgDa(params.id);
  esegui('DELETE FROM scadenze WHERE id = ?', scadenzaDa(org, params.sid).id);
  return { ok: true };
});

// Feed ICS: il token casuale nell'URL è l'unica protezione, come i calendari "indirizzo segreto" di Google.
const nuovoToken = org_id => {
  const t = crypto.randomBytes(16).toString('hex');
  esegui('INSERT OR REPLACE INTO ics_token (org_id, token) VALUES (?, ?)', org_id, t);
  return t;
};
const feed = org => {
  const token = uno('SELECT token FROM ics_token WHERE org_id = ?', org.id)?.token || nuovoToken(org.id);
  const percorso = `/api/ics/${org.slug}-${token}.ics`;
  return { percorso, url: baseUrl() + percorso };
};
r('GET', '/api/organizzazioni/:id/ics', ({ params }) => feed(orgDa(params.id)));
r('POST', '/api/organizzazioni/:id/ics/rigenera', ({ params }) => { const o = orgDa(params.id); nuovoToken(o.id); return feed(o); });

r('GET', '/api/ics/:file', ({ params, query, res }) => {
  const m = params.file.match(/^(.+)-([0-9a-f]{32})\.ics$/);
  const riga = m && uno('SELECT org_id FROM ics_token WHERE token = ?', m[2]);
  const org = riga && orgDa(riga.org_id);
  if (!org || org.slug !== m[1]) throw new Errore(404, 'Calendario non trovato: il link è stato rigenerato o è sbagliato');
  const testo = creaIcs({ nomeOrg: org.nome, scadenze: tutti('SELECT * FROM scadenze WHERE org_id = ? ORDER BY data', org.id), baseUrl: baseUrl() });
  res.writeHead(200, {
    'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'no-store',
    ...(query.scarica ? { 'content-disposition': `attachment; filename="jazzgrant-${org.slug}.ics"` } : {}),
  });
  res.end(testo);
});
