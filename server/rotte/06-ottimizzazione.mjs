// Chiavi dei servizi (Impostazioni, Integrazioni) e Ottimizzazione. Tutto sotto /api/integrazioni: solo per chi amministra.
import { r, Errore } from '../http.mjs';
import { registra } from '../auth.mjs';
import { catalogo, provaServizio } from '../ai.mjs';
import { servizi, SERVIZI, salvaServizio, togliServizio, EFFICIENZA, efficienza, salvaEfficienza, salvaModelli, modelliScelti,
  competenze, aggiungiCompetenza, accendiCompetenza, togliCompetenza, MAX_COMPETENZA } from '../configurazione.mjs';

// Nel registro va il nome del servizio, mai il valore.
r('GET', '/api/integrazioni/servizi', () => servizi());
r('PUT', '/api/integrazioni/servizi/:id', async ({ req, params, corpo }) => {
  salvaServizio(params.id, await corpo());
  registra(req.utente, 'Chiavi cambiate', SERVIZI[params.id].nome);
  return servizi();
});
r('DELETE', '/api/integrazioni/servizi/:id', ({ req, params }) => {
  togliServizio(params.id);
  registra(req.utente, 'Chiavi tolte', SERVIZI[params.id].nome);
  return servizi();
});
r('POST', '/api/integrazioni/servizi/:id/prova', ({ params }) => provaServizio(params.id));

const stato = () => ({ modelli: catalogo(), scelti: modelliScelti(), efficienza: efficienza(), livelli: Object.entries(EFFICIENZA).map(([id, e]) => ({ id, nome: e.nome, aiuto: e.aiuto })), competenze: competenze() });
r('GET', '/api/integrazioni/ottimizzazione', stato);
r('PUT', '/api/integrazioni/ottimizzazione', async ({ req, corpo }) => {
  const b = await corpo();
  if ('modelli' in b) { salvaModelli(b.modelli); registra(req.utente, 'Modelli AI cambiati'); }
  if ('efficienza' in b) { salvaEfficienza(b.efficienza); registra(req.utente, 'Efficienza cambiata', EFFICIENZA[b.efficienza].nome); }
  return stato();
});
r('POST', '/api/integrazioni/competenze', async ({ req, query, corpo }) => {
  if (Number(req.headers['content-length']) > MAX_COMPETENZA * 4) throw new Errore(413, 'Il file supera i 20.000 caratteri: viaggia a ogni domanda, accorcialo');
  const b = await corpo();
  aggiungiCompetenza(query.nome, Buffer.isBuffer(b) ? b.toString('utf8') : '');
  registra(req.utente, 'Competenza aggiunta', query.nome);
  return stato();
});
r('PATCH', '/api/integrazioni/competenze/:cid', async ({ params, corpo }) => { accendiCompetenza(params.cid, Boolean((await corpo()).attiva)); return stato(); });
r('DELETE', '/api/integrazioni/competenze/:cid', ({ req, params }) => { togliCompetenza(params.cid); registra(req.utente, 'Competenza eliminata'); return stato(); });
