// Primi passi: cosa manca a un'installazione nuova per lavorare. Solo stato, letto da ciò che c'è già: nessuna tabella sua.
import { r } from '../http.mjs';
import { uno } from '../db.mjs';
import { aiAttiva } from '../ai.mjs';
import { emailAttiva } from '../alert/email.mjs';
import { authAttiva } from '../auth.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { pifDi } from '../brain/pif-ente.mjs';

const c = (sql, ...p) => Boolean(uno(sql, ...p));
r('GET', '/api/primi-passi', ({ req, query }) => {
  const org = query.org ? orgDa(query.org) : null, id = org?.id ?? 0;
  return {
    ai: aiAttiva(),
    organizzazione: Boolean(org),
    anagrafica: Boolean(org?.descrizione?.trim() && org?.tipo),
    documenti: c("SELECT 1 FROM documenti WHERE org_id = ? AND stato = 'letto'", id),
    smtp: emailAttiva(),
    persone: !authAttiva() || c('SELECT 1 FROM utenti WHERE id != ?', req.utente?.id ?? 0) || c('SELECT 1 FROM inviti'),
    posta: c("SELECT 1 FROM collegamenti WHERE org_id = ? AND servizio = 'posta'", id),
    canali: c('SELECT 1 FROM canali WHERE org_id = ? AND pronto = 1', id),
    alert: c('SELECT 1 FROM ricerche WHERE org_id = ?', id),
    scadenze: c('SELECT 1 FROM scadenze WHERE org_id = ?', id),
    pif: Boolean(org && pifDi(org).length),
  };
});
