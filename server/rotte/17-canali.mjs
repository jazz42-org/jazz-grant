// Canali di avviso di un ente: Telegram, WhatsApp, Slack. I token entrano e non escono più.
import { r } from '../http.mjs';
import { registra } from '../auth.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { canaliDi, canale, creaCanale, confermaCanale, scegliAvvisi, eliminaCanale, manda } from '../canali.mjs';

const NOMI = { telegram: 'Telegram', whatsapp: 'WhatsApp', slack: 'Slack' };
// Numeri e codice di collegamento li vede solo chi può scrivere.
r('GET', '/api/organizzazioni/:id/canali', ({ req, params }) => canaliDi(orgDa(params.id).id).map(c => (req.utente?.ruolo === 'lettore' ? { id: c.id, tipo: c.tipo, nome: c.tipo === 'whatsapp' ? 'Numero collegato' : c.nome, pronto: c.pronto, dati: {} } : c)));
r('POST', '/api/organizzazioni/:id/canali', async ({ req, params, corpo }) => {
  const o = orgDa(params.id), c = await creaCanale(o.id, await corpo());
  registra(req.utente, NOMI[c.tipo] + ' collegato', `${o.nome}: ${c.nome}`);
  return c;
});
r('POST', '/api/organizzazioni/:id/canali/:cid/conferma', ({ params }) => confermaCanale(canale(orgDa(params.id).id, params.cid)));
r('POST', '/api/organizzazioni/:id/canali/:cid/prova', async ({ params }) => { const o = orgDa(params.id); await manda(canale(o.id, params.cid), `Prova di JazzGrant: gli avvisi di ${o.nome} arrivano qui.`); return { ok: true }; });
r('PATCH', '/api/organizzazioni/:id/canali/:cid', async ({ params, corpo }) => {
  const o = orgDa(params.id), b = await corpo();
  scegliAvvisi(canale(o.id, params.cid), Array.isArray(b.avvisi) ? b.avvisi : []);
  return canale(o.id, params.cid);
});
r('DELETE', '/api/organizzazioni/:id/canali/:cid', ({ req, params }) => {
  const o = orgDa(params.id), c = canale(o.id, params.cid);
  eliminaCanale(c); registra(req.utente, NOMI[c.tipo] + ' scollegato', `${o.nome}: ${c.nome}`);
  return { ok: true };
});
