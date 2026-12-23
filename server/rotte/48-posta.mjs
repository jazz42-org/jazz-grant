// Posta: una casella sola per tutti gli enti che puoi vedere, con bozze e risposte tipo. La vedono admin e membri, non chi ha la sola lettura.
import { r, Errore } from '../http.mjs';
import { tutti, uno, esegui, json, daJson } from '../db.mjs';
import { authAttiva, orgDi, registra } from '../auth.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { collegamento } from '../google.mjs';
import { aiPostaAttiva, preparaBozza, traduciRicevuta, bozzaInGmail, casella, casellePosta, invia, leggiPosta, riprendiScartata, allegatoRicevuto, rispostaAuto, elimina, linguePosta, LINGUE_POSTA } from '../posta.mjs';
import { modelloPosta, nomeModello } from '../ai.mjs';
import { canaliInbox } from '../canali.mjs';
import { cercaAllegabili, documento, bytes, fileDi, allegaDalComputer, pulisciFile, MAX_ALLEGATI } from '../allegati-posta.mjs';
import { nomeFile } from '../brain/pif-ente.mjs';
import { firmeDi, scegliFirma } from '../firme.mjs';
import { pulisciHtml, testoDi } from '../html-email.mjs';
import { anteprima } from '../anteprima.mjs';
import { GRUPPI, regoleDi, aggiungiRegola, togliRegola, applicaFiltri, pulisci, indirizzoDi } from '../filtri-posta.mjs';

const controlla = req => { if (authAttiva() && req.utente.ruolo === 'lettore') throw new Errore(403, "La posta dell'ente non si vede con l'accesso in sola lettura"); };
const org = (req, params) => { controlla(req); return orgDa(params.id); };
const visibili = req => { const mie = orgDi(req.utente); return tutti('SELECT id, slug, nome, lingue_posta, risposta_auto FROM organizzazioni WHERE archiviata = 0 ORDER BY nome').filter(o => !mie || mie.includes(o.id)); };
const chi = req => req.utente?.nome || 'JazzGrant';
// Tolta dall'archivio o dalle scartate, un'email torna dov'era.
const RIPRISTINA = "stato = CASE WHEN risposta_il IS NOT NULL THEN 'risposta' WHEN coalesce(bozza, '') != '' THEN 'bozza' ELSE 'nessuna' END";
const email = (req, o, id) => {
  const p = uno("SELECT * FROM posta WHERE id = ? AND org_id = ? AND stato != 'eliminata'", Number(id) || 0, o.id);
  if (!p) throw new Errore(404, 'Email non trovata');
  // enti: dove si può spostare, cioè gli altri che usano la stessa casella, tra quelli che chi chiede vede
  const suoi = new Set(visibili(req).map(x => x.slug));
  // casella: da quale casella è arrivata (posta = Gmail, outlook)
  return { ...p, casella: uno('SELECT servizio FROM collegamenti WHERE id = ?', p.collegamento_id)?.servizio || null, allegati: daJson(p.allegati, []), file: fileDi(p), enti: tutti('SELECT o.slug, o.nome FROM collegamenti c JOIN collegamenti x ON x.servizio = c.servizio AND x.email = c.email JOIN organizzazioni o ON o.id = x.org_id WHERE c.id = ? AND o.archiviata = 0 ORDER BY o.nome', p.collegamento_id).filter(x => suoi.has(x.slug)) };
};

// La bozza che arriva dalla pagina: formattata (html) o solo testo. Il testo si ricava sempre qui dall'html, così i controlli valgono per ciò che parte.
const bozzaDa = (p, b) => {
  if (typeof b.html !== 'string' || p.fonte !== 'gmail') return { testo: String(b.bozza ?? ''), html: null };
  if (b.html.length > 8_000_000) throw new Errore(413, 'Le immagini nel testo sono troppo grandi: toglietene qualcuna o mettetela tra gli allegati');
  const html = pulisciHtml(b.html); return { testo: testoDi(html), html };
};

// Quelle a cui rispondere ci sono sempre; delle altre le più recenti, fino a 600 in tutto.
r('GET', '/api/posta', ({ req }) => {
  controlla(req);
  const enti = visibili(req), ids = enti.map(o => o.id).join(',') || 'NULL', gmail = casellePosta(), chat = canaliInbox();
  return { ai: aiPostaAttiva(), modello: aiPostaAttiva() ? nomeModello(modelloPosta().modello) : null, lingue: LINGUE_POSTA,
    enti: enti.map(o => ({ slug: o.slug, nome: o.nome, lingue: linguePosta(o), auto: rispostaAuto(o), indirizzi: [...new Set(gmail.filter(c => c.org_id === o.id).flatMap(c => c.dati.tutta ? [c.email] : c.dati.indirizzi || [])), ...chat.filter(c => c.org_id === o.id).map(c => c.nome)] })),
    tipo: tutti(`SELECT t.id, t.situazione, t.risposta, o.slug, o.nome AS org FROM risposte_tipo t JOIN organizzazioni o ON o.id = t.org_id WHERE t.org_id IN (${ids}) ORDER BY o.nome, t.id`),
    email: tutti(`SELECT p.id, p.da, p.oggetto, p.indirizzo, p.ricevuta, p.stato, p.lingua, p.sintesi, p.errore, p.motivo, p.controllata, p.auto_il, p.fonte, p.file IS NOT NULL AS con_file, (SELECT servizio FROM collegamenti c WHERE c.id = p.collegamento_id) AS casella, (SELECT count(*) FROM posta_note n WHERE n.posta_id = p.id) AS note, o.slug, o.nome AS org FROM posta p JOIN organizzazioni o ON o.id = p.org_id
      WHERE p.org_id IN (${ids}) AND p.stato != 'eliminata' ORDER BY p.stato IN ('attesa', 'bozza', 'in-gmail') DESC, p.ricevuta DESC LIMIT 600`).sort((a, b) => b.ricevuta.localeCompare(a.ricevuta)) };
});

// Azioni su una o più email, anche di enti diversi: solo quelle degli enti che chi chiede può vedere.
r('POST', '/api/posta/blocco', async ({ req, corpo }) => {
  controlla(req);
  const b = await corpo(), ids = (Array.isArray(b.ids) ? b.ids : []).map(Number).filter(Number.isInteger).slice(0, 600);
  const dove = `WHERE id IN (${ids.join(',') || 'NULL'}) AND org_id IN (${visibili(req).map(o => o.id).join(',') || 'NULL'})`;
  let fatte;
  if (b.azione === 'archivia') fatte = esegui(`UPDATE posta SET stato = 'archiviata' ${dove}`);
  else if (b.azione === 'ripristina') fatte = esegui(`UPDATE posta SET ${RIPRISTINA} ${dove}`);
  else if (b.azione === 'risposto') fatte = esegui(`UPDATE posta SET stato = 'risposta', risposta_il = ?, risposta_da = ? ${dove}`, new Date().toISOString(), chi(req) + ', segnata a mano');
  else if (b.azione === 'scarta') fatte = esegui(`UPDATE posta SET stato = 'scartata', motivo = 'mano', controllata = 1 ${dove}`);
  else if (b.azione === 'blocca') {
    for (const p of tutti(`SELECT da FROM posta ${dove}`)) for (const o of visibili(req)) if (indirizzoDi(p.da)) aggiungiRegola(o.id, 'blocca', indirizzoDi(p.da));
    fatte = esegui(`UPDATE posta SET stato = 'scartata', motivo = 'mittente', controllata = 1 ${dove}`);
    visibili(req).forEach(o => applicaFiltri(o.id));
  }
  else if (b.azione === 'elimina') fatte = elimina(dove);
  else if (b.azione === 'conferma') fatte = esegui(`UPDATE posta SET controllata = 1 ${dove} AND stato = 'scartata'`);
  else if (b.azione === 'entra') return { fatte: await faiEntrare(req, tutti(`SELECT * FROM posta ${dove} AND stato = 'scartata'`)) };
  else if (b.azione === 'sposta') return { fatte: sposta(req, ids, b.ente) };
  else throw new Errore(400, 'Azione sconosciuta');
  return { fatte: Number(fatte.changes) };
});

// Email scartate per errore: entrano, e il mittente da ora non si scarta più.
async function faiEntrare(req, lista) {
  for (const p of lista) {
    for (const o of visibili(req)) if (indirizzoDi(p.da)) aggiungiRegola(o.id, 'ammetti', indirizzoDi(p.da));
    await riprendiScartata(p);
  }
  if (lista.length) leggiPosta().catch(e => console.error('[posta]', e.message));
  return lista.length;
}

// Chi non entra in Posta. Le regole valgono per tutti gli enti che chi chiede può vedere.
const filtri = req => {
  const r = visibili(req).map(o => regoleDi(o.id)), unisci = k => [...new Set(r.flatMap(x => x[k]))].sort();
  return { gruppi: GRUPPI.map(([nome, domini]) => ({ nome, domini, attivo: r.some(x => !x.spento.includes(nome)) })), bloccati: unisci('blocca'), ammessi: unisci('ammetti') };
};
r('GET', '/api/posta/filtri', ({ req }) => { controlla(req); return filtri(req); });
r('POST', '/api/posta/filtri', async ({ req, corpo }) => {
  controlla(req);
  const b = await corpo(), enti = visibili(req), gruppo = GRUPPI.find(g => g[0] === b.gruppo);
  const valore = gruppo ? gruppo[0] : pulisci(b.valore);
  if (!valore || (b.gruppo && !gruppo)) throw new Errore(400, 'Scrivi un indirizzo, un dominio o una parola');
  const tipo = gruppo ? 'spento' : b.tipo === 'ammetti' ? 'ammetti' : 'blocca';
  const togli = gruppo ? b.attivo === true : b.togli === true;
  let scartate = 0;
  for (const o of enti) {
    togli ? togliRegola(o.id, tipo, valore) : aggiungiRegola(o.id, tipo, valore);
    if (tipo === 'blocca' ? !togli : togli) scartate += applicaFiltri(o.id);
  }
  registra(req.utente, 'Filtri della posta', `${gruppo ? (togli ? 'non entra: ' : 'entra: ') : (togli ? 'tolto: ' : tipo + ': ')}${valore}`);
  return { ...filtri(req), scartate };
});

// Risposta automatica di un ente: testo fisso, spenta finché non si accende.
r('PUT', '/api/organizzazioni/:id/risposta-auto', async ({ req, params, corpo }) => {
  const o = org(req, params), b = await corpo(), testo = k => String(b[k] || '').trim(), prima = rispostaAuto(uno('SELECT risposta_auto FROM organizzazioni WHERE id = ?', o.id));
  const nuova = { attiva: b.attiva === true, it: testo('it'), altre: testo('altre'), da: b.attiva === true ? (prima.attiva ? prima.da : new Date().toISOString()) : null };
  if (nuova.attiva && !nuova.it) throw new Errore(400, 'Scrivi il testo principale prima di accenderla');
  if (nuova.it.length > 3000 || nuova.altre.length > 3000) throw new Errore(400, 'Testo troppo lungo: al massimo 3000 caratteri');
  esegui('UPDATE organizzazioni SET risposta_auto = ? WHERE id = ?', json(nuova), o.id);
  if (nuova.attiva !== prima.attiva) registra(req.utente, 'Risposta automatica ' + (nuova.attiva ? 'accesa' : 'spenta'), o.nome);
  return nuova;
});

// Una casella condivisa serve più enti: se l'email è finita in quello sbagliato la si sposta, e la bozza si rifà a nome di quello giusto.
function sposta(req, ids, ente) {
  const a = visibili(req).find(o => o.slug === ente);
  if (!a) throw new Errore(404, 'Organizzazione non trovata');
  let fatte = 0;
  for (const p of tutti(`SELECT p.id, p.stato, c.email FROM posta p JOIN collegamenti c ON c.id = p.collegamento_id WHERE p.id IN (${ids.join(',') || 'NULL'}) AND p.org_id IN (${visibili(req).map(o => o.id).join(',')}) AND p.org_id != ?`, a.id)) {
    const c = casellePosta().find(x => x.org_id === a.id && x.email === p.email);
    if (!c) throw new Errore(409, `${p.email} non è collegato a ${a.nome}: aggiungilo in Impostazioni, Collegamenti`);
    const rifai = ['bozza', 'in-gmail'].includes(p.stato);
    fatte += Number(esegui(`UPDATE OR IGNORE posta SET org_id = ?, collegamento_id = ?, file = NULL${rifai ? ", stato = 'attesa', bozza = NULL, bozza_html = NULL, traduzione = NULL, errore = NULL" : ''} WHERE id = ?`, a.id, c.id, p.id).changes);
  }
  if (fatte) pulisciFile();
  if (fatte) leggiPosta().catch(e => console.error('[posta]', e.message));
  return fatte;
}

// Le lingue in cui un ente risponde, la predefinita per prima.
r('PUT', '/api/organizzazioni/:id/lingue-posta', async ({ req, params, corpo }) => {
  const o = org(req, params), b = await corpo(), lingue = [...new Set(Array.isArray(b.lingue) ? b.lingue : [])];
  if (!lingue.length || lingue.some(l => !LINGUE_POSTA.includes(l))) throw new Errore(400, 'Scegli almeno una lingua');
  esegui('UPDATE organizzazioni SET lingue_posta = ? WHERE id = ?', json(lingue), o.id);
  return { lingue };
});

// Risposte tipo: situazioni che si ripetono e come risponde l'ente. L'AI le segue nelle bozze.
r('POST', '/api/organizzazioni/:id/risposte-tipo', async ({ req, params, corpo }) => {
  const o = org(req, params), b = await corpo(), situazione = String(b.situazione || '').trim(), risposta = String(b.risposta || '').trim();
  if (!situazione || !risposta) throw new Errore(400, 'Scrivi quando vale e come si risponde');
  if (situazione.length > 500 || risposta.length > 5000) throw new Errore(400, 'Testo troppo lungo: 500 caratteri per la situazione, 5000 per la risposta');
  esegui('INSERT INTO risposte_tipo (org_id, situazione, risposta) VALUES (?, ?, ?)', o.id, situazione, risposta);
  return { ok: true };
});
r('DELETE', '/api/organizzazioni/:id/risposte-tipo/:tid', ({ req, params }) => {
  if (!esegui('DELETE FROM risposte_tipo WHERE id = ? AND org_id = ?', Number(params.tid) || 0, org(req, params).id).changes) throw new Errore(404, 'Risposta tipo non trovata');
  return { ok: true };
});

r('GET', '/api/organizzazioni/:id/posta/:pid', ({ req, params }) => email(req, org(req, params), params.pid));

r('PATCH', '/api/organizzazioni/:id/posta/:pid', async ({ req, params, corpo }) => {
  const o = org(req, params), p = email(req, o, params.pid), b = await corpo();
  if (typeof b.bozza === 'string' || typeof b.html === 'string') { const x = bozzaDa(p, b); esegui('UPDATE posta SET bozza = ?, bozza_html = ? WHERE id = ?', x.testo.slice(0, 20_000), x.html, p.id); }
  if (Array.isArray(b.file)) { // gli allegati della risposta: solo documenti di questo ente
    const file = [...new Set(b.file.map(String))].slice(0, 10).map(id => documento(o.id, id)).filter(Boolean).map(d => ({ id: d.id, nome: nomeFile(d) }));
    esegui('UPDATE posta SET file = ? WHERE id = ?', file.length ? json(file) : null, p.id);
    pulisciFile();
  }
  return email(req, o, p.id);
});

// Un file dal computer di chi risponde: si allega a questa email e non entra tra i documenti dell'ente.
r('POST', '/api/organizzazioni/:id/posta/:pid/file', async ({ req, params, query, corpo }) => {
  const o = org(req, params), p = email(req, o, params.pid);
  if (p.fonte !== 'gmail' || ['risposta', 'scartata'].includes(p.stato)) throw new Errore(409, 'A questa email non si può allegare un file');
  if (Number(req.headers['content-length']) > MAX_ALLEGATI) throw new Errore(413, 'Il file supera i 10 MB');
  allegaDalComputer(p, query.nome, await corpo());
  return email(req, o, p.id);
});

// Documenti da allegare: si cercano per nome, e si scaricano per controllarli prima di inviare.
r('GET', '/api/organizzazioni/:id/allegabili', ({ req, params, query }) => cercaAllegabili(org(req, params), String(query.q || '')));
r('GET', '/api/organizzazioni/:id/allegabili/:doc', async ({ req, res, params }) => {
  const d = documento(org(req, params).id, params.doc);
  if (!d) throw new Errore(404, 'Documento non trovato');
  let buf; try { buf = await bytes(d); } catch (e) { console.error('[posta] documento', d.id, e.message); throw new Errore(409, 'Il file non si apre: in JazzGrant c\'è solo il testo'); }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nomeFile(d))}` });
  res.end(buf);
});

const vedi = (...x) => anteprima(...x).catch(e => { console.error('[anteprima]', e.message); throw new Errore(422, "Di questo file non si può mostrare l'anteprima"); });
r('GET', '/api/organizzazioni/:id/allegabili/:doc/anteprima', ({ req, params }) => {
  const d = documento(org(req, params).id, params.doc);
  if (!d) throw new Errore(404, 'Documento non trovato');
  return vedi(`d${d.id}-${d.modificato}-${d.dimensione}`, () => bytes(d), d.percorso);
});
r('GET', '/api/organizzazioni/:id/posta/:pid/allegati/:n/anteprima', ({ req, params }) => {
  const p = email(req, org(req, params), params.pid), n = Number(params.n), nome = p.allegati[n];
  if (!nome || p.fonte !== 'gmail') throw new Errore(404, 'Allegato non trovato');
  return vedi(`p${p.id}-${n}`, () => allegatoRicevuto(p, n), nome);
});

r('POST', '/api/organizzazioni/:id/posta/:pid/bozza', async ({ req, params, corpo }) => {
  const o = org(req, params), p = email(req, o, params.pid);
  if (!aiPostaAttiva()) throw new Errore(503, 'Le bozze partono quando il server ha una chiave AI per la posta');
  const b = await corpo();
  await preparaBozza(p.id, String(b.istruzioni || '').trim() || (b.attuale ? 'Scrivi una risposta diversa.' : 'Prepara comunque una risposta.'), String(b.attuale || '').trim());
  return email(req, o, p.id);
});

r('POST', '/api/organizzazioni/:id/posta/:pid/traduci', async ({ req, params }) => {
  const o = org(req, params), p = email(req, o, params.pid);
  if (!aiPostaAttiva()) throw new Errore(503, 'La traduzione parte quando il server ha una chiave AI per la posta');
  await traduciRicevuta(p.id);
  return email(req, o, p.id);
});

// La firma con cui parte la risposta: le scelte arrivano dalla casella collegata (Outlook non ne dà: resta quella scritta qui).
const firmeEmail = async (req, o, pid) => {
  const p = email(req, o, pid);
  if (p.fonte !== 'gmail' || !p.collegamento_id) throw new Errore(409, 'La casella da cui è arrivata questa email non è più collegata');
  const c = collegamento(o.id, p.collegamento_id);
  return { p, gmail: await casella(c).indirizzi(c) };
};
r('GET', '/api/organizzazioni/:id/posta/:pid/firma', async ({ req, params }) => { const { p, gmail } = await firmeEmail(req, org(req, params), params.pid); return firmeDi(p.org_id, p.indirizzo, gmail); });
r('PUT', '/api/organizzazioni/:id/posta/:pid/firma', async ({ req, params, corpo }) => {
  const b = await corpo(), { p, gmail } = await firmeEmail(req, org(req, params), params.pid);
  scegliFirma(p.org_id, p.indirizzo, gmail, b);
  return firmeDi(p.org_id, p.indirizzo, gmail);
});

r('POST', '/api/organizzazioni/:id/posta/:pid/gmail', async ({ req, params, corpo }) => {
  const o = org(req, params), p = email(req, o, params.pid), x = bozzaDa(p, await corpo()), testo = x.testo.trim();
  if (!testo) throw new Errore(400, 'La bozza è vuota');
  if (!p.collegamento_id) throw new Errore(409, 'La casella da cui è arrivata questa email non è più collegata');
  await bozzaInGmail(collegamento(o.id, p.collegamento_id), p, testo, x.html);
  esegui("UPDATE posta SET bozza = ?, bozza_html = ?, stato = 'in-gmail' WHERE id = ?", testo, x.html, p.id);
  return email(req, o, p.id);
});

r('POST', '/api/organizzazioni/:id/posta/:pid/invia', async ({ req, params, corpo }) => {
  const o = org(req, params), p = email(req, o, params.pid), x = bozzaDa(p, await corpo()), testo = x.testo.trim();
  if (!testo) throw new Errore(400, 'La risposta è vuota');
  if (/\[[^\]]*\p{L}{3,}[^\]]*\]/u.test(testo)) throw new Errore(409, 'Ci sono ancora parti tra parentesi quadre: completale o toglile, poi invia');
  if (p.fonte === 'gmail' && !p.collegamento_id) throw new Errore(409, 'La casella da cui è arrivata questa email non è più collegata');
  await invia(p.fonte === 'gmail' ? collegamento(o.id, p.collegamento_id) : null, p, testo, chi(req), x.html);
  registra(req.utente, 'Email inviata', `${o.nome}: risposta a ${p.rispondi_a}`);
  return email(req, o, p.id);
});
