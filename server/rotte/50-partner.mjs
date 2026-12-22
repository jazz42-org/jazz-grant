// Partenariato. Due livelli:
// - catalogo pubblico (org_id NULL): le organizzazioni importate dalla Erasmus+ Project Results Platform, dati pubblici.
//   Tutti lo leggono, solo l'admin lo modifica.
// - CRM per organizzazione: partner aggiunti a mano (partner.org_id), contatti di persone (contatti_partner.org_id),
//   relazioni con stato, note e storico (relazioni.org_id). Un membro vede e modifica solo quelli delle sue organizzazioni.
// Il controllo per organizzazione è in auth.negato (percorso /api/partner/:id, ?org=, "org" nel corpo); qui le query filtrate.
// Poi l'import dalla Erasmus+ Project Results Platform, bozze email e traduzioni.
import path from 'node:path';
import fs from 'node:fs';
import { db, schema, tutti, uno, esegui, json, daJson, oggi, DATI } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { chiedi } from '../ai.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { authAttiva } from '../auth.mjs';
import { segnaMio } from '../partner/miei.mjs';
import { elenchiDisponibili, scaricaCsv, importaCsv, chiaveOrg } from '../partner/prp.mjs';

schema(`CREATE TABLE IF NOT EXISTS partner (
  id INTEGER PRIMARY KEY, chiave TEXT UNIQUE NOT NULL,   -- nome normalizzato | paese: evita i doppioni tra import
  nome TEXT NOT NULL, paese TEXT, citta TEXT,
  tipo TEXT,                         -- ONG, scuola, università, ente pubblico, impresa, ente di formazione...
  settori TEXT, temi TEXT, lingue TEXT, progetti TEXT,   -- JSON; progetti: [{codice, titolo, anno, azione, coordinatore, url}]
  oid TEXT, pic TEXT, sito TEXT, email_generica TEXT, note TEXT,
  fonte TEXT,                        -- manuale | erasmus-prp
  creato TEXT DEFAULT (date('now')), aggiornato TEXT DEFAULT (date('now'))
)`);
schema(`CREATE TABLE IF NOT EXISTS contatti_partner (
  id INTEGER PRIMARY KEY, partner_id INTEGER NOT NULL REFERENCES partner(id) ON DELETE CASCADE,
  nome TEXT NOT NULL, ruolo TEXT, email TEXT   -- solo dati inseriti a mano dall'utente
)`);
schema(`CREATE TABLE IF NOT EXISTS relazioni (
  org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  partner_id INTEGER NOT NULL REFERENCES partner(id) ON DELETE CASCADE,
  stato TEXT NOT NULL DEFAULT 'da-contattare', progetto TEXT, ultimo_contatto TEXT, prossimo_passo TEXT,
  storico TEXT,                      -- JSON: [{data, nota}]
  PRIMARY KEY (org_id, partner_id)
)`);

// Migrazione 2026-12-18: partner e contatti prendono un'organizzazione. I partner aggiunti a mano, i contatti
// e le note scritti quando il database era in comune vanno alla prima organizzazione. Nessuna riga si cancella.
if (!tutti('PRAGMA table_info(partner)').some(c => c.name === 'org_id')) {
  db.exec('BEGIN');
  try {
    esegui('ALTER TABLE partner ADD COLUMN org_id INTEGER REFERENCES organizzazioni(id) ON DELETE CASCADE');
    esegui('ALTER TABLE contatti_partner ADD COLUMN org_id INTEGER REFERENCES organizzazioni(id) ON DELETE CASCADE');
    const casa = uno('SELECT MIN(id) AS id FROM organizzazioni')?.id;
    if (casa != null) {
      for (const p of tutti("SELECT id, nome, paese FROM partner WHERE fonte = 'manuale'"))
        esegui('UPDATE partner SET org_id = ?, chiave = ? WHERE id = ?', casa, chiaveDi(p.nome, p.paese, casa), p.id);
      // un contatto va all'organizzazione del partner, o all'unica che ci ha una relazione, altrimenti alla prima
      esegui(`UPDATE contatti_partner SET org_id = coalesce((SELECT org_id FROM partner WHERE id = contatti_partner.partner_id),
        (SELECT MIN(org_id) FROM relazioni WHERE partner_id = contatti_partner.partner_id HAVING COUNT(*) = 1), ?)`, casa);
      // le note scritte sul catalogo diventano una voce nello storico della sua relazione
      for (const p of tutti("SELECT id, note FROM partner WHERE org_id IS NULL AND note IS NOT NULL AND trim(note) != ''")) {
        const rel = uno('SELECT storico FROM relazioni WHERE org_id = ? AND partner_id = ?', casa, p.id);
        const storico = [{ data: oggi(), nota: 'Nota spostata dal catalogo: ' + p.note.trim() }, ...daJson(rel?.storico, [])];
        if (rel) esegui('UPDATE relazioni SET storico = ? WHERE org_id = ? AND partner_id = ?', json(storico), casa, p.id);
        else esegui('INSERT INTO relazioni (org_id, partner_id, storico) VALUES (?, ?, ?)', casa, p.id, json(storico));
        esegui('UPDATE partner SET note = NULL WHERE id = ?', p.id);
      }
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}

export const STATI = ['da-contattare', 'contattato', 'interessato', 'confermato', 'non-interessato'];
const CAMPI = ['nome', 'paese', 'citta', 'tipo', 'oid', 'pic', 'sito', 'email_generica', 'note'];
const LISTE = ['settori', 'temi', 'lingue', 'progetti'];

// La chiave evita i doppioni: nel catalogo per nome+paese, in un'organizzazione anche per org.
function chiaveDi(nome, paese, org) { return chiaveOrg(nome, paese) + (org ? '|org' + org : ''); }
// Il catalogo pubblico si modifica solo da admin (o senza login, in locale).
const soloAdminSulCatalogo = (req, p) => {
  if (p.org_id == null && authAttiva() && req.utente?.ruolo !== 'admin') throw new Errore(403, "Il catalogo pubblico lo modifica solo l'amministratore: aggiungi note e contatti nella scheda della tua organizzazione");
};
const contattiDi = (partner, org) => tutti('SELECT * FROM contatti_partner WHERE partner_id = ? AND org_id = ? ORDER BY nome', partner, Number(org) || 0);
const leggi = row => row && { ...row, ...Object.fromEntries(LISTE.map(k => [k, daJson(row[k], [])])) };
const partnerDa = id => {
  const p = leggi(uno('SELECT * FROM partner WHERE id = ?', id));
  if (!p) throw new Errore(404, 'Partner non trovato');
  return p;
};

// Inserisce o unisce per chiave (nome+paese): i progetti si sommano per codice, le liste si uniscono.
export function salvaPartner(lista, fonte) {
  let nuovi = 0, aggiornati = 0;
  db.exec('BEGIN');
  try {
    for (const x of lista) {
      const chiave = chiaveOrg(x.nome, x.paese);
      const g = leggi(uno('SELECT * FROM partner WHERE chiave = ? AND org_id IS NULL', chiave));
      if (!g) {
        esegui(`INSERT INTO partner (chiave, nome, paese, citta, tipo, sito, settori, temi, lingue, progetti, fonte) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          chiave, x.nome, x.paese || null, x.citta || null, x.tipo || null, x.sito || null,
          json(x.settori || []), json(x.temi || []), json(x.lingue || []), json(x.progetti || []), fonte);
        nuovi++; continue;
      }
      const codici = new Set(g.progetti.map(p => p.codice));
      esegui(`UPDATE partner SET citta = coalesce(citta, ?), tipo = coalesce(tipo, ?), sito = coalesce(sito, ?),
        settori = ?, temi = ?, progetti = ?, aggiornato = date('now') WHERE id = ?`,
        x.citta || null, x.tipo || null, x.sito || null,
        json([...new Set([...g.settori, ...(x.settori || [])])]), json([...new Set([...g.temi, ...(x.temi || [])])]),
        json([...g.progetti, ...(x.progetti || []).filter(p => !codici.has(p.codice))]), g.id);
      aggiornati++;
    }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  return { nuovi, aggiornati };
}

// Ricerca: filtri e ordinamento per numero di progetti passati pertinenti (dell'azione cercata, se c'è).
// Si vedono il catalogo e i partner dell'organizzazione attiva (?org=, controllata da negato): mai quelli di altre.
r('GET', '/api/partner', ({ query: q }) => {
  const dove = ['(p.org_id IS NULL OR p.org_id = ?)'], p = [Number(q.org) || 0];
  if (q.q) { dove.push('(p.nome LIKE ? OR p.citta LIKE ? OR p.note LIKE ? OR p.temi LIKE ?)'); p.push(...Array(4).fill(`%${q.q}%`)); }
  for (const k of ['paese', 'tipo']) if (q[k]) { dove.push(`p.${k} = ?`); p.push(q[k]); }
  if (q.settore) { dove.push('EXISTS (SELECT 1 FROM json_each(p.settori) WHERE value = ?)'); p.push(q.settore); }
  if (q.tema) { dove.push('p.temi LIKE ?'); p.push(`%${q.tema}%`); }
  if (q.azione) { dove.push(`EXISTS (SELECT 1 FROM json_each(p.progetti) WHERE json_extract(value, '$.azione') LIKE ?)`); p.push(q.azione + '%'); }
  if (q.stato) { dove.push('r.stato = ?'); p.push(q.stato); }
  if (q.miei) dove.push('m.tolto = 0');
  const sql = `SELECT p.id, p.nome, p.paese, p.citta, p.tipo, p.settori, p.temi, p.sito, p.oid, p.fonte, p.org_id,
      json_array_length(p.progetti) AS n_progetti,
      (SELECT COUNT(*) FROM json_each(p.progetti) WHERE json_extract(value, '$.azione') LIKE ?) AS pertinenti,
      (SELECT COUNT(*) FROM json_each(p.progetti) WHERE json_extract(value, '$.coordinatore')) AS coordinati,
      nullif(r.stato, 'nessuna') AS stato, r.ultimo_contatto, r.prossimo_passo, m.tolto = 0 AS mio, m.origini
    FROM partner p LEFT JOIN relazioni r ON r.partner_id = p.id AND r.org_id = ? LEFT JOIN miei_partner m ON m.partner_id = p.id AND m.org_id = ?
    WHERE ${dove.join(' AND ')}
    ORDER BY ${q.miei ? 'p.nome COLLATE NOCASE' : "nullif(r.stato, 'nessuna') IS NULL, pertinenti DESC, n_progetti DESC, p.nome"} LIMIT 300`;
  return tutti(sql, (q.azione || '') + '%', Number(q.org) || 0, Number(q.org) || 0, ...p)
    .map(x => ({ ...x, mio: Boolean(x.mio), origini: daJson(x.origini, []), settori: daJson(x.settori, []), temi: daJson(x.temi, []) }));
});

r('GET', '/api/partner/facette', ({ query }) => {
  const o = Number(query.org) || 0, vis = '(partner.org_id IS NULL OR partner.org_id = ?)';
  return {
    totale: uno(`SELECT COUNT(*) AS n FROM partner WHERE ${vis}`, o).n,
    paese: tutti(`SELECT paese AS v, COUNT(*) AS n FROM partner WHERE ${vis} AND paese IS NOT NULL GROUP BY paese ORDER BY n DESC`, o),
    tipo: tutti(`SELECT tipo AS v, COUNT(*) AS n FROM partner WHERE ${vis} AND tipo IS NOT NULL AND tipo != '' GROUP BY tipo ORDER BY n DESC`, o),
    settore: tutti(`SELECT j.value AS v, COUNT(*) AS n FROM partner, json_each(partner.settori) j WHERE ${vis} GROUP BY j.value ORDER BY n DESC`, o),
    azione: tutti(`SELECT substr(json_extract(j.value, '$.azione'), 1, 5) AS v, COUNT(DISTINCT partner.id) AS n
      FROM partner, json_each(partner.progetti) j WHERE ${vis} AND json_extract(j.value, '$.azione') LIKE 'KA%' GROUP BY v ORDER BY v`, o),
  };
});

// Import PRP: lavoro lungo (download ~100 MB + lettura), si avvia e si segue con /stato.
const imp = { inCorso: false, fase: '', esito: null, errore: null };
const CARTELLA_PRP = path.join(DATI, 'prp');
async function avviaImport(trovaFile, filtri) {
  if (imp.inCorso) throw new Errore(409, "C'è già un import in corso");
  Object.assign(imp, { inCorso: true, fase: 'avvio', esito: null, errore: null, filtri });
  (async () => {
    try {
      const file = await trovaFile();
      imp.fase = 'lettura del CSV';
      imp.esito = await importaCsv(file, filtri, l => salvaPartner(l, 'erasmus-prp'), f => { imp.fase = f; });
    } catch (e) { imp.errore = e.message; console.error('[import prp]', e.message); }
    finally { imp.inCorso = false; imp.fase = ''; }
  })();
  return imp;
}
r('GET', '/api/partner/prp/elenchi', async () => {
  try { return await elenchiDisponibili(); }
  catch (e) { throw new Errore(502, 'Non riesco a leggere la pagina degli elenchi della Project Results Platform: ' + e.message); }
});
r('GET', '/api/partner/prp/stato', () => imp);
r('POST', '/api/partner/prp/importa', async ({ corpo }) => {
  const b = await corpo();
  if (!b.elenco) throw new Errore(400, "Scegli l'elenco da importare");
  return avviaImport(async () => {
    imp.fase = 'ricerca del file';
    const e = (await elenchiDisponibili()).find(x => x.nome === b.elenco);
    if (!e) throw new Error('elenco non trovato sulla pagina ufficiale: ' + b.elenco);
    imp.fase = 'download del CSV (circa 100 MB, qualche minuto)';
    return scaricaCsv(e, CARTELLA_PRP);
  }, { anno: b.anno || null, azione: b.azione || null });
});
// Alternativa a mano: l'utente scarica il CSV dal sito e lo carica qui.
r('POST', '/api/partner/prp/carica', async ({ corpo, query }) => {
  const buf = await corpo();
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Errore(400, 'Carica il file CSV scaricato dalla Project Results Platform');
  if (!/Project Identifier/.test(buf.subarray(0, 5000).toString('utf8'))) throw new Errore(400, 'Non sembra un CSV della Project Results Platform: manca la colonna "Project Identifier"');
  fs.mkdirSync(CARTELLA_PRP, { recursive: true });
  const file = path.join(CARTELLA_PRP, 'caricato.csv');
  fs.writeFileSync(file, buf);
  return avviaImport(async () => file, { anno: query.anno || null, azione: query.azione || null });
});

// Traduzione IT <-> EN e altre lingue UE.
r('POST', '/api/partner/traduci', async ({ corpo }) => {
  const b = await corpo();
  if (!b.testo?.trim()) throw new Errore(400, 'Incolla il testo da tradurre');
  if (b.testo.length > 30000) throw new Errore(400, 'Testo troppo lungo: massimo 30.000 caratteri per volta');
  const lingua = c => new Intl.DisplayNames(['en'], { type: 'language' }).of(c || 'en');
  const testo = await chiedi({
    sistema: 'You are a professional translator for EU-funded projects (Erasmus+, CERV, Creative Europe). Keep the meaning, tone, paragraphs and lists. Use the official Erasmus+ terminology of the target language (e.g. KA220 "cooperation partnership", "partenariato di cooperazione"). Do not add comments: return only the translation.',
    testo: `Translate from ${b.da ? lingua(b.da) : 'the detected language'} into ${lingua(b.a)}.\n\n${b.testo}`,
    temperatura: 0.2,
  });
  if (!testo.trim()) throw new Errore(502, "L'AI ha restituito una traduzione vuota: riprova");
  return { testo: testo.trim() };
});

// Un partner aggiunto a mano nasce nell'organizzazione attiva; senza organizzazione (solo admin) va nel catalogo.
r('POST', '/api/partner', async ({ req, corpo }) => {
  const b = await corpo();
  if (!b.nome?.trim()) throw new Errore(400, 'Il nome è obbligatorio');
  if (b.paese && !/^[A-Z]{2}$/.test(b.paese)) throw new Errore(400, 'Paese: usa il codice di due lettere (IT, ES, DE...)');
  const org = b.org != null && b.org !== '' ? orgDa(b.org).id : null;
  if (org == null) soloAdminSulCatalogo(req, { org_id: null });
  const chiave = chiaveDi(b.nome.trim(), b.paese, org);
  if (uno('SELECT 1 FROM partner WHERE chiave IN (?, ?)', chiave, chiaveOrg(b.nome.trim(), b.paese)))
    throw new Errore(409, org ? 'Esiste già un partner con questo nome e paese, nel catalogo o nella tua organizzazione: cercalo' : 'Esiste già un partner con questo nome e paese');
  const { lastInsertRowid } = esegui(`INSERT INTO partner (chiave, org_id, ${CAMPI.join(',')}, ${LISTE.join(',')}, fonte) VALUES (?, ?, ${CAMPI.map(() => '?').join(',')}, ?, ?, ?, ?, 'manuale')`,
    chiave, org, ...CAMPI.map(k => (k === 'nome' ? b.nome.trim() : b[k] || null)), ...LISTE.map(k => json(b[k] || [])));
  return partnerDa(lastInsertRowid);
});

const mioDi = (org, id) => { const m = uno('SELECT origini FROM miei_partner WHERE org_id = ? AND partner_id = ? AND tolto = 0', Number(org) || 0, id); return m ? daJson(m.origini, []) : null; };
r('GET', '/api/partner/:id', ({ params, query }) => ({
  ...partnerDa(params.id),
  contatti: contattiDi(params.id, query.org), // solo quelli dell'organizzazione attiva
  relazione: leggiRelazione(query.org, params.id),
  mio: mioDi(query.org, params.id),
}));

r('PATCH', '/api/partner/:id', async ({ req, params, corpo }) => {
  const p = partnerDa(params.id), b = await corpo();
  soloAdminSulCatalogo(req, p);
  if (b.paese && !/^[A-Z]{2}$/.test(b.paese)) throw new Errore(400, 'Paese: usa il codice di due lettere (IT, ES, DE...)');
  const set = [], val = [];
  for (const k of CAMPI) if (k in b) { set.push(`${k} = ?`); val.push(b[k] || null); }
  for (const k of LISTE) if (k in b) { set.push(`${k} = ?`); val.push(json(b[k] || [])); }
  if ('nome' in b || 'paese' in b) { set.push('chiave = ?'); val.push(chiaveDi(b.nome ?? p.nome, b.paese ?? p.paese, p.org_id)); }
  if (set.length) esegui(`UPDATE partner SET ${set.join(', ')}, aggiornato = date('now') WHERE id = ?`, ...val, p.id);
  return partnerDa(p.id);
});

r('DELETE', '/api/partner/:id', ({ req, params }) => { soloAdminSulCatalogo(req, partnerDa(params.id)); esegui('DELETE FROM partner WHERE id = ?', params.id); return { ok: true }; });

// Contatti di persone: appartengono a un'organizzazione e non passano mai alle altre.
r('POST', '/api/partner/:id/contatti', async ({ params, corpo }) => {
  partnerDa(params.id);
  const b = await corpo(), org = orgDa(b.org).id;
  if (!b.nome?.trim()) throw new Errore(400, 'Il nome del contatto è obbligatorio');
  if (b.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(b.email)) throw new Errore(400, 'Email non valida');
  esegui('INSERT INTO contatti_partner (partner_id, org_id, nome, ruolo, email) VALUES (?, ?, ?, ?, ?)', params.id, org, b.nome.trim(), b.ruolo || null, b.email || null);
  return contattiDi(params.id, org);
});
r('DELETE', '/api/partner/:id/contatti/:cid', ({ params, query }) => {
  const org = orgDa(query.org).id;
  esegui('DELETE FROM contatti_partner WHERE id = ? AND partner_id = ? AND org_id = ?', params.cid, params.id, org);
  return contattiDi(params.id, org);
});

function leggiRelazione(org, partner) {
  const x = org && uno('SELECT * FROM relazioni WHERE org_id = ? AND partner_id = ?', Number(org), partner);
  return x ? { ...x, stato: x.stato === 'nessuna' ? null : x.stato, storico: daJson(x.storico, []) } : null; // 'nessuna': si torna indietro senza perdere note e storico
}

// Relazione con l'organizzazione attiva: stato, progetto, prossimo passo; una nota va nello storico con la data.
r('PUT', '/api/partner/:id/relazione', async ({ params, corpo }) => {
  partnerDa(params.id);
  const b = await corpo();
  const org = orgDa(b.org);
  if (b.stato && b.stato !== 'nessuna' && !STATI.includes(b.stato)) throw new Errore(400, 'Stato non valido: ' + b.stato);
  const prima = leggiRelazione(org.id, params.id);
  const storico = prima?.storico || [];
  const era = prima ? prima.stato || 'nessuna' : null, stato = b.stato || era || 'da-contattare';
  if (prima && stato !== era) storico.unshift({ data: oggi(), nota: `Stato: ${era} → ${stato}` });
  if (b.nota?.trim()) storico.unshift({ data: oggi(), nota: b.nota.trim() });
  const contatto = b.ultimo_contatto !== undefined ? b.ultimo_contatto || null
    : (b.nota?.trim() || (prima && stato !== era && !['da-contattare', 'nessuna'].includes(stato))) ? oggi() : prima?.ultimo_contatto || null;
  esegui(`INSERT INTO relazioni (org_id, partner_id, stato, progetto, ultimo_contatto, prossimo_passo, storico) VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(org_id, partner_id) DO UPDATE SET stato = excluded.stato, progetto = excluded.progetto,
    ultimo_contatto = excluded.ultimo_contatto, prossimo_passo = excluded.prossimo_passo, storico = excluded.storico`,
    org.id, params.id, stato, b.progetto ?? prima?.progetto ?? null, contatto, b.prossimo_passo ?? prima?.prossimo_passo ?? null, json(storico));
  if (stato === 'confermato' && era !== stato) segnaMio(org.id, Number(params.id), true);
  return leggiRelazione(org.id, params.id);
});
// "I miei partner": aggiunto o tolto a mano. Un partner tolto non torna da solo.
r('PUT', '/api/partner/:id/mio', async ({ params, corpo }) => {
  const b = await corpo(), org = orgDa(b.org), p = partnerDa(params.id);
  segnaMio(org.id, p.id, Boolean(b.mio));
  return { mio: Boolean(b.mio) };
});

r('DELETE', '/api/partner/:id/relazione', ({ params, query }) => {
  esegui('DELETE FROM relazioni WHERE org_id = ? AND partner_id = ?', Number(query.org), params.id);
  return { ok: true };
});

// Bozza email con l'AI: primo contatto, invito a un progetto, follow-up. L'email non parte: la persona la copia.
const TIPI_EMAIL = {
  'primo-contatto': 'a first contact email: introduce our organisation and ask if they are open to cooperating on Erasmus+ projects',
  invito: 'an invitation to join a specific project proposal as a partner, with the role we imagine for them and the next step (a short call) before the deadline',
  'follow-up': 'a short, polite follow-up to a previous email that got no answer yet',
};
r('POST', '/api/partner/:id/bozza', async ({ params, corpo }) => {
  const p = partnerDa(params.id), b = await corpo();
  if (!TIPI_EMAIL[b.tipo]) throw new Errore(400, 'Tipo di email non valido');
  const org = orgDa(b.org);
  const bando = b.bando ? uno('SELECT titolo, azione, programma, scadenza FROM bandi WHERE id = ?', b.bando) : null;
  const rel = leggiRelazione(org.id, p.id);
  const lingua = new Intl.DisplayNames(['en'], { type: 'language' }).of(b.lingua || 'en');
  const progettiPartner = p.progetti.slice(-6).map(x => `- ${x.azione}, ${x.anno}: ${x.titolo}${x.coordinatore ? ' (coordinator)' : ''}`).join('\n');
  const out = await chiedi({
    sistema: `You write emails for an Erasmus+ project manager. Clear, warm, professional, concrete. Max 180 words in the body.
Never invent facts: use only the data given. If a detail is missing (dates, budget, names), leave a placeholder in square brackets like [date].
Reply ONLY with JSON: {"oggetto": "subject line", "testo": "email body with line breaks, greeting and signature placeholder [name]"}.`,
    testo: `Write ${TIPI_EMAIL[b.tipo]}. Language: ${lingua}.

SENDER ORGANISATION
${await contestoOrg(org, 'partner ' + p.nome)}

RECIPIENT ORGANISATION
${p.nome} (${p.tipo || 'type unknown'}), ${[p.citta, p.paese].filter(Boolean).join(', ')}
Topics: ${p.temi.slice(0, 8).join('; ') || 'unknown'}
Past Erasmus+ projects:
${progettiPartner || 'none known'}
${bando ? `\nCALL: ${bando.titolo} (${[bando.programma, bando.azione].filter(Boolean).join(', ')}), deadline ${bando.scadenza || 'unknown'}` : ''}
${b.progetto || rel?.progetto ? `\nPROJECT IDEA: ${b.progetto || rel.progetto}` : ''}
${b.note ? `\nNOTES FROM THE USER: ${b.note}` : ''}`,
    json: true, temperatura: 0.5,
  }).catch(e => { if (e.stato) throw e; throw new Errore(502, "L'AI ha risposto in un formato non valido: riprova"); });
  if (!out || typeof out.oggetto !== 'string' || typeof out.testo !== 'string' || out.testo.trim().length < 40)
    throw new Errore(502, "L'AI ha restituito una bozza incompleta: riprova o usa un modello statico");
  return { oggetto: out.oggetto.trim(), testo: out.testo.trim() };
});
