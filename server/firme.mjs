// La firma delle risposte: quella che l'indirizzo ha già in Gmail, quella di un altro indirizzo della stessa casella, una scritta qui, o nessuna.
// Gmail dà una firma sola per indirizzo: quella predefinita. La scelta si ricorda per indirizzo.
import { schema, uno, esegui } from './db.mjs';
import { gapi } from './google.mjs';
import { testoHtml } from './brain/regole.mjs';

schema(`CREATE TABLE IF NOT EXISTS posta_firme (
  indirizzo TEXT PRIMARY KEY, scelta TEXT NOT NULL, -- gmail:indirizzo | mia | nessuna
  testo TEXT NOT NULL DEFAULT '')`);

export const indirizziGmail = async c => (await gapi(c, 'gmail/v1/users/me/settings/sendAs')).sendAs || [];
export const inHtml = s => String(s).replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]).replace(/\r?\n/g, '<br>\n');
const piena = html => /<img\b/i.test(html || '') || Boolean(testoHtml(html || '').trim());

// gmail: la risposta di indirizziGmail. Senza una scelta vale la firma di quell'indirizzo, mai quella di un altro.
export function firmeDi(indirizzo, gmail) {
  const i = indirizzo.toLowerCase(), mia = uno('SELECT scelta, testo FROM posta_firme WHERE indirizzo = ?', i);
  const firme = gmail.filter(s => piena(s.signature)).map(s => ({ id: 'gmail:' + s.sendAsEmail.toLowerCase(), indirizzo: s.sendAsEmail, html: s.signature }));
  const valida = mia && (['mia', 'nessuna'].includes(mia.scelta) || firme.some(f => f.id === mia.scelta));
  return { firme, testo: mia?.testo || '', scelta: valida ? mia.scelta : firme.some(f => f.id === 'gmail:' + i) ? 'gmail:' + i : 'nessuna' };
}
// La firma che parte: { html, testo }, o null.
export function firmaPer(indirizzo, gmail) {
  const { firme, testo, scelta } = firmeDi(indirizzo, gmail), f = firme.find(x => x.id === scelta);
  return f ? { html: f.html, testo: testoHtml(f.html).replace(/^ +| +$/gm, '') } : scelta === 'mia' && testo.trim() ? { html: inHtml(testo.trim()), testo: testo.trim() } : null;
}
export function scegliFirma(indirizzo, gmail, { scelta, testo }) {
  const errore = m => Object.assign(new Error(m), { stato: 400 }), t = String(testo ?? '').trim();
  if (!['mia', 'nessuna'].includes(scelta) && !firmeDi(indirizzo, gmail).firme.some(f => f.id === scelta)) throw errore('Questa firma non c\'è più in Gmail: scegline un\'altra');
  if (scelta === 'mia' && !t) throw errore('Scrivi la firma');
  if (t.length > 2000) throw errore('Firma troppo lunga: al massimo 2000 caratteri');
  esegui(`INSERT INTO posta_firme (indirizzo, scelta, testo) VALUES (?, ?, ?) ON CONFLICT (indirizzo) DO UPDATE SET scelta = excluded.scelta, testo = CASE WHEN excluded.testo = '' THEN testo ELSE excluded.testo END`, indirizzo.toLowerCase(), scelta, t);
}
