// Collegamenti: ogni account Google o Microsoft, o casella PEC, si collega una volta e serve gli enti che si scelgono. Chi lavora su un ente (admin e membri) collega e scollega.
import { r, Errore } from '../http.mjs';
import { authAttiva, orgDi, registra } from '../auth.mjs';
import { tutti } from '../db.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { SERVIZI, configurato, redirect, urlAutorizzazione, callback, collegamentiDi, collegamentiTutti, estendi, scollega, salvaDati, gruppo } from '../google.mjs';
import { fontiDi, riprendi, migraDrive } from '../brain/drive.mjs';
import { canaliDi } from '../canali.mjs';
import { aiPostaAttiva, leggiPosta } from '../posta.mjs';
import { GESTORI, collegaPec } from '../pec.mjs';

migraDrive();

r('GET', '/api/organizzazioni/:id/collegamenti', ({ params }) => {
  const o = orgDa(params.id);
  return { configurato: configurato(), collegamenti: collegamentiDi(o.id), fonti: fontiDi(o.id) };
});

// Le rotte qui sotto non hanno l'ente nel percorso: il controllo su ruolo ed enti si fa qui.
function visibili(req) {
  if (authAttiva() && req.utente.ruolo === 'lettore') throw new Errore(403, 'Hai accesso in sola lettura: i collegamenti li gestisce chi lavora sull\'organizzazione');
  const mie = orgDi(req.utente);
  return tutti('SELECT id, slug, nome FROM organizzazioni WHERE archiviata = 0 ORDER BY nome').filter(o => !mie || mie.includes(o.id));
}
// Le righe di un account che chi chiede può toccare.
function account(req, b) {
  const enti = visibili(req), stesse = collegamentiTutti(String(b.servizio)).filter(c => c.email === b.email);
  const righe = stesse.filter(c => enti.some(o => o.id === c.org_id));
  if (!righe.length) throw new Errore(404, 'Collegamento non trovato');
  const gruppi = new Set(righe.map(gruppo)), tutte = stesse.filter(c => gruppi.has(gruppo(c))); // la stessa casella, non solo lo stesso indirizzo
  return { enti, righe, tutte };
}

r('GET', '/api/collegamenti', ({ req }) => {
  const enti = visibili(req);
  return { configurato: configurato(), microsoft: configurato('microsoft'), redirect: redirect(), ai_posta: aiPostaAttiva(), enti, gestori_pec: Object.entries(GESTORI).map(([id, g]) => ({ id, nome: g.nome, domini: g.domini, password: g.password })),
    collegamenti: enti.flatMap(o => collegamentiDi(o.id)).map(c => ({ id: c.id, org_id: c.org_id, servizio: c.servizio, email: c.email, errore: c.errore, tutta: Boolean(c.dati.tutta), altro: Boolean(c.dati.altro), indirizzi: c.dati.indirizzi || [],
      pec: c.dati.pec ? { gestore: c.dati.pec.gestore, utente: c.dati.pec.utente, imap_host: c.dati.pec.imap.host, smtp_host: c.dati.pec.smtp.host, smtp_porta: c.dati.pec.smtp.port } : null })),
    canali: enti.flatMap(o => canaliDi(o.id)) };
});

// È un GET perché il browser deve andare su Google.
r('GET', '/api/collegamenti/collega/:servizio', ({ req, res, params, query }) => {
  const enti = visibili(req), scelti = [...new Set(String(query.enti || '').split(',').map(Number))];
  if (scelti.some(id => !enti.some(o => o.id === id))) throw new Errore(400, 'Scegli almeno un\'organizzazione');
  res.writeHead(302, { location: urlAutorizzazione(scelti, params.servizio, req.utente?.id ?? null) }); res.end();
});

// La PEC non passa da Google o Microsoft: indirizzo e password, provati prima di salvarli. Vale anche per ricollegarla.
r('POST', '/api/collegamenti/pec', async ({ req, corpo }) => {
  const b = await corpo(), enti = visibili(req), scelti = [...new Set([b.enti].flat().map(Number))];
  if (!scelti.length || scelti.some(id => !enti.some(o => o.id === id))) throw new Errore(400, 'Scegli almeno un\'organizzazione');
  const { email } = await collegaPec(b, scelti);
  registra(req.utente, 'PEC collegata', `${email}: ${enti.filter(o => scelti.includes(o.id)).map(o => o.nome).join(', ')}`);
  return { ok: true, email };
});

r('GET', '/api/drive/callback', async ({ req, res, query }) => {
  let esito;
  try {
    const da = await callback(query, req.utente?.id ?? null);
    if (da.servizio === 'drive') da.orgs.forEach(riprendi);
    registra(req.utente, SERVIZI[da.servizio].nome + ' collegato', da.email);
    esito = { collegato: da.servizio };
  } catch (e) {
    if (!e.stato) console.error('[google]', e);
    esito = { errore: e.stato ? e.message : 'Collegamento non riuscito: riprova' };
  }
  res.writeHead(302, { location: '/impostazioni?' + new URLSearchParams({ sezione: 'collegamenti', ...esito }) }); res.end();
});

// Quali enti usano un account. Nessuno = scollegato.
r('PUT', '/api/collegamenti', async ({ req, corpo }) => {
  const b = await corpo(), { enti, righe } = account(req, b), voluti = new Set(Array.isArray(b.enti) ? b.enti.map(Number) : [NaN]);
  if ([...voluti].some(id => !enti.some(o => o.id === id))) throw new Errore(400, 'Organizzazione non trovata');
  for (const id of voluti) if (!righe.some(c => c.org_id === id)) estendi(righe[0], id);
  for (const c of righe) if (!voluti.has(c.org_id)) await scollega(c);
  registra(req.utente, SERVIZI[b.servizio].nome + (voluti.size ? ': organizzazioni cambiate' : ' scollegato'), `${b.email}: ${enti.filter(o => voluti.has(o.id)).map(o => o.nome).join(', ') || 'nessuna'}`);
  return { ok: true };
});

// Cosa leggere di una casella Gmail o Outlook: tutta (senza spam e pubblicità), oppure solo la posta mandata agli indirizzi di ogni ente.
r('PATCH', '/api/collegamenti', async ({ req, corpo }) => {
  const b = await corpo(), { righe, tutte } = account(req, { ...b, servizio: ['outlook', 'pec'].includes(b.servizio) ? b.servizio : 'posta' });
  // vale per ogni scelta: anche gli indirizzi decidono quale posta della casella arriva a chi
  if (righe.length !== tutte.length) throw new Errore(403, 'Questa casella serve anche organizzazioni che non vedi: lo cambia un amministratore');
  if (b.tutta === true) {
    for (const c of righe) salvaDati(c, { tutta: true, altro: c.org_id === Number(b.altro) && righe.length > 1 });
  } else {
    const puliti = righe.map(c => [c, [...new Set([b.indirizzi?.[c.org_id] || []].flat().map(x => String(x).trim().toLowerCase()).filter(Boolean))]]);
    for (const [, l] of puliti) if (l.length > 10 || l.some(x => !/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/.test(x)))
      throw new Errore(400, 'Scrivi indirizzi email validi, al massimo 10, separati da virgola');
    for (const [c, indirizzi] of puliti) salvaDati(c, { tutta: false, altro: false, indirizzi });
  }
  registra(req.utente, 'Posta da leggere', `${b.email}: ${b.tutta === true ? 'solo ciò che riguarda le organizzazioni' : 'solo certi indirizzi'}`);
  leggiPosta().catch(e => console.error('[posta]', e.message));
  return { ok: true };
});
