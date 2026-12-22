// Webhook di WhatsApp: lo chiama Meta, senza accesso. Vale la firma con la chiave segreta dell'app.
import { r, Errore, invia } from '../http.mjs';
import { canaliInbox, firmaValida } from '../canali.mjs';
import { riceviWhatsApp } from '../messaggi.mjs';

const canale = id => { const c = canaliInbox().find(x => x.tipo === 'whatsapp' && x.id === Number(id)); if (!c) throw new Errore(404, 'Canale non trovato'); return c; };
r('GET', '/api/whatsapp/:cid', ({ res, params, query }) => {
  if (query['hub.mode'] !== 'subscribe' || query['hub.verify_token'] !== canale(params.cid).dati.verifica) throw new Errore(403, 'Codice di verifica sbagliato');
  invia(res, 200, String(query['hub.challenge'] || '').slice(0, 200), 'text/plain; charset=utf-8');
});
r('POST', '/api/whatsapp/:cid', async ({ req, params }) => {
  const c = canale(params.cid), parti = []; let n = 0;
  for await (const p of req) { if ((n += p.length) > 1_000_000) throw new Errore(413, 'Troppo grande'); parti.push(p); }
  const grezzo = Buffer.concat(parti);
  if (!firmaValida(c, grezzo, req.headers['x-hub-signature-256'])) throw new Errore(403, 'Firma non valida');
  riceviWhatsApp(c, JSON.parse(grezzo.toString('utf8')));
  return { ok: true };
});
