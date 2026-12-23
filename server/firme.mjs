// La firma delle risposte: quella che l'indirizzo ha già in Gmail, quella di un altro indirizzo della stessa casella, una scritta qui, o nessuna.
// Gmail dà una firma sola per indirizzo: quella predefinita. La scelta si ricorda per ente e indirizzo: due enti con lo stesso indirizzo non si cambiano la firma a vicenda.
import { db, schema, uno, esegui } from './db.mjs';
import { gapi } from './google.mjs';
import { testoHtml } from './brain/regole.mjs';

// Migrazione 2026-12-23: prima la chiave era solo l'indirizzo (posta_firme, che resta com'è). Una volta sola, ogni firma passa agli enti che hanno posta a quell'indirizzo.
const c_e = t => uno("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t);
if (!c_e('posta_firme_ente')) {
  db.exec('BEGIN');
  try {
    schema(`CREATE TABLE posta_firme_ente (
      org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE, indirizzo TEXT NOT NULL,
      scelta TEXT NOT NULL, -- gmail:indirizzo | mia | nessuna
      testo TEXT NOT NULL DEFAULT '', PRIMARY KEY (org_id, indirizzo))`);
    if (c_e('posta_firme') && c_e('posta')) schema(`INSERT INTO posta_firme_ente (org_id, indirizzo, scelta, testo)
      SELECT DISTINCT p.org_id, f.indirizzo, f.scelta, f.testo FROM posta_firme f JOIN posta p ON lower(p.indirizzo) = f.indirizzo JOIN organizzazioni o ON o.id = p.org_id`);
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const indirizziGmail = async c => (await gapi(c, 'gmail/v1/users/me/settings/sendAs')).sendAs || [];
export const inHtml = s => String(s).replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]).replace(/\r?\n/g, '<br>\n');
const piena = html => /<img\b/i.test(html || '') || Boolean(testoHtml(html || '').trim());

// gmail: la risposta di indirizziGmail. Senza una scelta vale la firma di quell'indirizzo, mai quella di un altro.
export function firmeDi(orgId, indirizzo, gmail) {
  const i = indirizzo.toLowerCase(), mia = uno('SELECT scelta, testo FROM posta_firme_ente WHERE org_id = ? AND indirizzo = ?', orgId, i);
  const firme = gmail.filter(s => piena(s.signature)).map(s => ({ id: 'gmail:' + s.sendAsEmail.toLowerCase(), indirizzo: s.sendAsEmail, html: s.signature }));
  const valida = mia && (['mia', 'nessuna'].includes(mia.scelta) || firme.some(f => f.id === mia.scelta));
  return { firme, testo: mia?.testo || '', scelta: valida ? mia.scelta : firme.some(f => f.id === 'gmail:' + i) ? 'gmail:' + i : 'nessuna' };
}
// La firma che parte: { html, testo }, o null.
export function firmaPer(orgId, indirizzo, gmail) {
  const { firme, testo, scelta } = firmeDi(orgId, indirizzo, gmail), f = firme.find(x => x.id === scelta);
  return f ? { html: f.html, testo: testoHtml(f.html).replace(/^ +| +$/gm, '') } : scelta === 'mia' && testo.trim() ? { html: inHtml(testo.trim()), testo: testo.trim() } : null;
}
export function scegliFirma(orgId, indirizzo, gmail, { scelta, testo }) {
  const errore = m => Object.assign(new Error(m), { stato: 400 }), t = String(testo ?? '').trim();
  if (!['mia', 'nessuna'].includes(scelta) && !firmeDi(orgId, indirizzo, gmail).firme.some(f => f.id === scelta)) throw errore('Questa firma non c\'è più in Gmail: scegline un\'altra');
  if (scelta === 'mia' && !t) throw errore('Scrivi la firma');
  if (t.length > 2000) throw errore('Firma troppo lunga: al massimo 2000 caratteri');
  esegui(`INSERT INTO posta_firme_ente (org_id, indirizzo, scelta, testo) VALUES (?, ?, ?, ?) ON CONFLICT (org_id, indirizzo) DO UPDATE SET scelta = excluded.scelta, testo = CASE WHEN excluded.testo = '' THEN testo ELSE excluded.testo END`, orgId, indirizzo.toLowerCase(), scelta, t);
}
