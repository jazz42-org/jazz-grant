// Accesso: login, primo amministratore, inviti, gestione utenti (solo admin, il controllo è in auth.negato).
import { r, Errore } from '../http.mjs';
import { tutti, uno, esegui } from '../db.mjs';
import {
  authAttiva, ciSonoUtenti, pubblico, creaUtente, accedi, apriSessione, chiudiSessione, chiudiSessioniDi,
  leggiCookie, cookieSessione, creaInvito, invitoValido, accettaInvito, tokenSetupGiusto, bloccato, segnaFallito,
  tentativo, ricordaAccesso, ipDi, normaEmail, RUOLI, PASSWORD_MIN, dispositivo, creaReimposta, reimposta, registra, leggiPreferenze, assegnaOrg, idOrgValidi,
} from '../auth.mjs';
import { daJson } from '../db.mjs';
import { emailAttiva, baseUrl, mandaEmail } from '../alert/email.mjs';
import { L, linguaCasa, salvaLinguaCasa } from '../lingua.mjs';

const entra = (req, res, u, azione = 'Accesso', resta = true) => {
  res.setHeader('set-cookie', cookieSessione(req, apriSessione(u.id, Date.now(), dispositivo(req.headers['user-agent']), resta), resta));
  registra(u, azione, dispositivo(req.headers['user-agent']));
  ricordaAccesso(u.email, ipDi(req));
  return { utente: pubblico(u) };
};
const NOMI_RUOLO = { admin: 'amministratore', membro: 'membro', lettore: 'lettore' };
const nomiOrg = ids => ids.map(id => uno('SELECT nome FROM organizzazioni WHERE id = ?', id)?.nome).filter(Boolean).join(', ') || 'nessuna';
const orgDiUtente = id => tutti('SELECT org_id FROM utenti_org WHERE utente_id = ?', id).map(x => x.org_id);

r('GET', '/api/auth/io', ({ req }) => ({
  auth: authAttiva(), utente: pubblico(req.utente) || null, preferenze: leggiPreferenze(req.utente?.id),
  da_configurare: authAttiva() && !ciSonoUtenti(), password_min: PASSWORD_MIN, lingua_casa: linguaCasa(),
}));

r('POST', '/api/auth/accedi', async ({ req, res, corpo }) => {
  const b = await corpo();
  // campi vuoti: errore chiaro e nessun tentativo contato
  if (!normaEmail(b.email)) throw new Errore(400, "Scrivi l'email");
  if (typeof b.password !== 'string' || !b.password) throw new Errore(400, 'Scrivi la password');
  const t = tentativo(b.email, ipDi(req));
  if (!t) throw new Errore(429, 'Troppi tentativi sbagliati: riprova tra 15 minuti');
  let u;
  try { u = await accedi(b.email, b.password); } catch (e) { t.annulla(); throw e; } // servizio degli account fermo: non è un tentativo sbagliato
  if (!u) { registra(null, 'Accesso non riuscito', normaEmail(b.email).slice(0, 120)); throw new Errore(401, 'Email o password non corrette'); }
  t.riuscito();
  return entra(req, res, u, 'Accesso', b.resta !== false);
});

// Password dimenticata: la risposta è la stessa anche se l'email non ha un account, e l'email parte senza farla aspettare.
r('POST', '/api/auth/dimenticata', async ({ req, corpo }) => {
  const email = normaEmail((await corpo()).email);
  if (!email) throw new Errore(400, "Scrivi l'email");
  if (!emailAttiva()) throw new Errore(503, "Le email non sono configurate: chiedi aiuto all'amministratore");
  const chiavi = ['reimposta|' + email, 'reimposta-ip|' + ipDi(req)];
  if (chiavi.some(k => bloccato(k))) throw new Errore(429, 'Troppe richieste: riprova tra 15 minuti');
  chiavi.forEach(k => segnaFallito(k));
  const x = creaReimposta(email);
  if (x) {
    const link = `${baseUrl()}/reimposta?t=${x.token}`;
    registra(null, 'Password dimenticata: link chiesto', email);
    mandaEmail({ a: [email], oggetto: L('JazzGrant: scegli una password nuova'),
      html: `<p>${esc(L`Ciao ${x.utente.nome},`)}</p><p><a href="${esc(link)}">${L('Scegli la password nuova')}</a></p><p>${L("Il link vale un'ora e si usa una volta sola. Se non l'hai chiesto tu, ignora questa email: la password resta quella di prima.")}</p>` })
      .catch(e => { console.error('[accesso] email non partita:', e.message); registra(null, 'Password dimenticata: email non partita', email); });
  }
  return { ok: true };
});
r('POST', '/api/auth/reimposta', async ({ req, res, corpo }) => {
  const b = await corpo();
  return entra(req, res, await reimposta(b.token, b.password), 'Password reimpostata');
});

r('POST', '/api/auth/esci', ({ req, res }) => {
  if (req.utente) registra(req.utente, 'Uscita');
  chiudiSessione(leggiCookie(req));
  res.setHeader('set-cookie', cookieSessione(req, null));
  return { ok: true };
});

// Primo avvio: chi ha JG_SETUP_TOKEN crea l'amministratore. Poi la porta si chiude.
r('POST', '/api/auth/primo-admin', async ({ req, res, corpo }) => {
  if (ciSonoUtenti()) throw new Errore(409, "L'amministratore esiste già: accedi con email e password");
  const b = await corpo();
  if (!tokenSetupGiusto(b.token)) throw new Errore(403, 'Codice di configurazione sbagliato: è quello scritto nel registro del server al primo avvio, o il valore di JG_SETUP_TOKEN');
  if (b.lingua) salvaLinguaCasa(b.lingua);
  return entra(req, res, creaUtente({ email: b.email, nome: b.nome, ruolo: 'admin', password: b.password }), 'Primo amministratore creato');
});

r('GET', '/api/auth/invito/:token', ({ params }) => {
  const inv = invitoValido(params.token);
  if (!inv) throw new Errore(410, "Questo invito non vale più: è scaduto o è già stato usato. Chiedine uno nuovo all'amministratore.");
  return { email: inv.email, ruolo: inv.ruolo, scade: new Date(inv.scade).toISOString().slice(0, 10), password_min: PASSWORD_MIN };
});
r('POST', '/api/auth/invito/:token', async ({ req, res, params, corpo }) => entra(req, res, accettaInvito(params.token, await corpo()), 'Invito accettato'));

// --- Gestione (solo admin) ---
r('GET', '/api/utenti', () => tutti('SELECT * FROM utenti ORDER BY attivo DESC, nome').map(u => ({ ...pubblico(u), org: orgDiUtente(u.id) })));

r('PATCH', '/api/utenti/:id', async ({ req, params, corpo }) => {
  const u = uno('SELECT * FROM utenti WHERE id = ?', Number(params.id));
  if (!u) throw new Errore(404, 'Utente non trovato');
  const b = await corpo();
  if (u.id === req.utente.id && b.attivo === false) throw new Errore(400, 'Non puoi disattivare te stesso');
  if (b.ruolo !== undefined && !RUOLI.includes(b.ruolo)) throw new Errore(400, 'Ruolo sconosciuto');
  const perdeAdmin = u.ruolo === 'admin' && u.attivo && ((b.ruolo && b.ruolo !== 'admin') || b.attivo === false);
  if (perdeAdmin && !uno("SELECT 1 FROM utenti WHERE ruolo = 'admin' AND attivo = 1 AND id != ?", u.id))
    throw new Errore(400, "È l'ultimo amministratore: prima rendi amministratore un'altra persona");
  const org = b.org !== undefined ? idOrgValidi(b.org) : null;
  if (b.ruolo !== undefined && b.ruolo !== u.ruolo) {
    esegui('UPDATE utenti SET ruolo = ? WHERE id = ?', b.ruolo, u.id);
    registra(req.utente, 'Ruolo cambiato', `${u.nome}: ${NOMI_RUOLO[u.ruolo]} → ${NOMI_RUOLO[b.ruolo]}`);
  }
  if (b.attivo !== undefined && Boolean(b.attivo) !== Boolean(u.attivo)) {
    esegui('UPDATE utenti SET attivo = ? WHERE id = ?', b.attivo ? 1 : 0, u.id);
    if (!b.attivo) chiudiSessioniDi(u.id);
    registra(req.utente, b.attivo ? 'Utente riattivato' : 'Utente disattivato', u.nome);
  }
  if (org) { assegnaOrg(u.id, org); registra(req.utente, 'Organizzazioni assegnate', `${u.nome}: ${nomiOrg(org)}`); }
  return { ...pubblico(uno('SELECT * FROM utenti WHERE id = ?', u.id)), org: orgDiUtente(u.id) };
});

r('GET', '/api/inviti', () => tutti(`SELECT id, email, ruolo, creato, scade, org FROM inviti WHERE usato IS NULL AND scade > ? ORDER BY creato DESC`, Date.now())
  .map(i => ({ ...i, org: daJson(i.org, []), scade: new Date(i.scade).toISOString().slice(0, 10) })));

// Il link si vede una volta sola: nel db resta solo l'hash.
r('POST', '/api/inviti', async ({ req, corpo }) => {
  const b = await corpo();
  const token = creaInvito({ email: b.email, ruolo: b.ruolo || 'membro', da: req.utente.id, org: b.org || [] });
  registra(req.utente, 'Invito creato', `${normaEmail(b.email)} come ${NOMI_RUOLO[b.ruolo || 'membro']}`);
  const link = `${baseUrl()}/invito?t=${token}`;
  let inviata = false, errore_email = null;
  if (b.manda_email) {
    if (!emailAttiva()) errore_email = 'Email non configurata: manda il link a mano';
    else try {
      await mandaEmail({ a: [normaEmail(b.email)], oggetto: L('Invito a JazzGrant'),
        html: `<p>${esc(L`${req.utente.nome} ti invita a usare JazzGrant.`)}</p><p><a href="${esc(link)}">${L('Scegli la password ed entra')}</a></p><p>${L('Il link vale 7 giorni e si usa una volta sola.')}</p>` });
      inviata = true;
    } catch (e) { errore_email = 'Email non partita: ' + e.message + '. Manda il link a mano.'; }
  }
  return { link, inviata, errore_email };
});

r('DELETE', '/api/inviti/:id', ({ req, params }) => {
  const i = uno('SELECT email FROM inviti WHERE id = ? AND usato IS NULL', Number(params.id));
  if (i) { esegui('DELETE FROM inviti WHERE id = ?', Number(params.id)); registra(req.utente, 'Invito revocato', i.email); }
  return { ok: true };
});

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
