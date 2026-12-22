// Rendicontazione dei progetti approvati o passati: work package, attività, mobilità, prove, spese, checklist audit, report finale.
import { schema, tutti, uno, esegui, json, daJson, oggi } from '../db.mjs';
import { r, Errore, invia } from '../http.mjs';
import { chiedi, aiAttiva } from '../ai.mjs';
import { aggiungiScadenza } from '../scadenze.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { linguaCasa, LINGUE_CASA } from '../lingua.mjs';
import { logoHtml } from './12-logo.mjs';
import { RIF } from '../progetti/moduli.mjs';
import { REGOLE, calcolaScadenze, conservazione, lumpSumRendiconto, unitCostRendiconto, percentualeProve, checklist } from '../rendiconto/calcoli.mjs';

schema(`CREATE TABLE IF NOT EXISTS rnd_rendiconti (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, progetto_id INTEGER,   -- progetto_id: dalla tabella progetti, vuoto per i progetti passati
  titolo TEXT NOT NULL, acronimo TEXT, azione TEXT,
  periodo TEXT DEFAULT '2021-2027-an',  -- 2021-2027-an | 2021-2027-eacea | 2014-2020
  finanziamento TEXT NOT NULL,          -- lump-sum | unit-cost
  ruolo TEXT DEFAULT 'coordinatore',    -- coordinatore | partner
  inizio TEXT, fine TEXT, convenzione TEXT,
  importo REAL, prefinanziamento REAL, saldo REAL,
  stato TEXT DEFAULT 'in-corso',        -- in-corso | chiuso
  dati TEXT,                            -- JSON: checklist, report, scadenze create, importo_totale, ka154, data_intermedio
  creato TEXT DEFAULT (date('now')), aggiornato TEXT DEFAULT (date('now'))
);
CREATE TABLE IF NOT EXISTS rnd_wp (id INTEGER PRIMARY KEY, rendiconto_id INTEGER NOT NULL REFERENCES rnd_rendiconti(id) ON DELETE CASCADE,
  nome TEXT NOT NULL, importo REAL, gestione INTEGER DEFAULT 0, descrizione TEXT, ordine INTEGER DEFAULT 0);
CREATE TABLE IF NOT EXISTS rnd_attivita (id INTEGER PRIMARY KEY, rendiconto_id INTEGER NOT NULL REFERENCES rnd_rendiconti(id) ON DELETE CASCADE,
  wp_id INTEGER REFERENCES rnd_wp(id) ON DELETE CASCADE, titolo TEXT NOT NULL, data TEXT,
  stato TEXT DEFAULT 'pianificata',     -- pianificata | fatta | documentata
  risultati TEXT, note TEXT);
CREATE TABLE IF NOT EXISTS rnd_mobilita (id INTEGER PRIMARY KEY, rendiconto_id INTEGER NOT NULL REFERENCES rnd_rendiconti(id) ON DELETE CASCADE,
  attivita_id INTEGER REFERENCES rnd_attivita(id) ON DELETE SET NULL, da TEXT, a TEXT, km INTEGER, verde INTEGER DEFAULT 0, giorni INTEGER,
  partecipanti INTEGER DEFAULT 0, accompagnatori INTEGER DEFAULT 0, meno_opportunita INTEGER DEFAULT 0, giorni_extra_verde INTEGER DEFAULT 0,
  nominativi TEXT,                      -- facoltativo, resta nel db locale: mai all'AI né nelle esportazioni
  note TEXT);
CREATE TABLE IF NOT EXISTS rnd_prove (id INTEGER PRIMARY KEY, rendiconto_id INTEGER NOT NULL REFERENCES rnd_rendiconti(id) ON DELETE CASCADE,
  wp_id INTEGER REFERENCES rnd_wp(id) ON DELETE SET NULL, attivita_id INTEGER REFERENCES rnd_attivita(id) ON DELETE SET NULL,
  mobilita_id INTEGER REFERENCES rnd_mobilita(id) ON DELETE SET NULL,
  tipo TEXT DEFAULT 'altro', documento_id INTEGER, url TEXT, descrizione TEXT, creata TEXT DEFAULT (date('now')));
CREATE TABLE IF NOT EXISTS rnd_spese (id INTEGER PRIMARY KEY, rendiconto_id INTEGER NOT NULL REFERENCES rnd_rendiconti(id) ON DELETE CASCADE,
  voce TEXT NOT NULL, importo REAL, data TEXT, prova_id INTEGER REFERENCES rnd_prove(id) ON DELETE SET NULL, note TEXT);`);

const PERIODI = Object.keys(REGOLE.periodi);
const FINANZIAMENTI = ['lump-sum', 'unit-cost'];
const TIPI_PROVA = REGOLE.tipi_prova.map(t => t.chiave);
const STATI_CHECK = ['da-fare', 'fatto', 'non-applicabile'];
const data = v => (/^\d{4}-\d{2}-\d{2}$/.test(v || '') ? v : null);
const numero = v => (v === '' || v == null || !Number.isFinite(+v) ? null : +v);
const testo = v => (v == null ? null : String(v).trim() || null);

const leggi = row => row && { ...row, dati: daJson(row.dati, {}) };
function rendicontoDa(id) {
  const x = leggi(uno('SELECT * FROM rnd_rendiconti WHERE id = ?', +id || 0));
  if (!x) throw new Errore(404, 'Rendiconto non trovato');
  return x;
}

// Le parti di un rendiconto in un colpo solo, con i titoli dei documenti della memoria collegati.
function parti(rd) {
  const wp = tutti('SELECT * FROM rnd_wp WHERE rendiconto_id = ? ORDER BY ordine, id', rd.id);
  const attivita = tutti('SELECT * FROM rnd_attivita WHERE rendiconto_id = ? ORDER BY data IS NULL, data, id', rd.id);
  const mobilita = tutti('SELECT * FROM rnd_mobilita WHERE rendiconto_id = ? ORDER BY id', rd.id);
  const prove = tutti(`SELECT p.*, d.titolo AS doc_titolo, d.percorso AS doc_percorso FROM rnd_prove p
    LEFT JOIN documenti d ON d.id = p.documento_id AND d.org_id = ? WHERE p.rendiconto_id = ? ORDER BY p.id`, rd.org_id, rd.id);
  const spese = tutti('SELECT * FROM rnd_spese WHERE rendiconto_id = ? ORDER BY data, id', rd.id);
  return { wp: wp.map(w => ({ ...w, attivita: attivita.filter(a => a.wp_id === w.id) })), attivita, mobilita, prove, spese };
}

function calcoli(rd, p) {
  const calc = rd.finanziamento === 'lump-sum'
    ? lumpSumRendiconto(rd.importo, p.wp, p.prove)
    : unitCostRendiconto(rd.azione, p.mobilita, rd.dati.ka154 || {}, p.spese);
  const prove = rd.finanziamento === 'lump-sum' ? percentualeProve(p.attivita, p.prove, 'attivita_id') : percentualeProve(p.mobilita, p.prove, 'mobilita_id');
  return { calc, percento_prove: prove, checklist: checklist(rd.finanziamento, rd.dati.checklist || {}, p.prove), conservazione_anni: conservazione(rd.importo) };
}

// Le scadenze create da questo rendiconto, lette dal calendario (lo stato "fatta" lo decide la persona là).
const scadenzeDi = rd => (rd.dati.scadenze || []).map(s => uno('SELECT * FROM scadenze WHERE org_id = ? AND tipo = ? AND data = ? AND titolo = ?', rd.org_id, s.tipo, s.data, s.titolo)).filter(Boolean);
function creaScadenze(rd) {
  for (const s of scadenzeDi(rd)) esegui('DELETE FROM scadenze WHERE id = ?', s.id);
  const nuove = calcolaScadenze({ titolo: rd.acronimo || rd.titolo, inizio: rd.inizio, fine: rd.fine, data_intermedio: rd.dati.data_intermedio });
  for (const s of nuove) {
    aggiungiScadenza({ org_id: rd.org_id, progetto_id: rd.progetto_id, ...s });
    // Un progetto passato: le scadenze già trascorse entrano nel calendario come fatte.
    if (s.data < oggi()) esegui('UPDATE scadenze SET fatta = 1 WHERE org_id = ? AND tipo = ? AND data = ? AND titolo = ?', rd.org_id, s.tipo, s.data, s.titolo);
  }
  esegui('UPDATE rnd_rendiconti SET dati = ? WHERE id = ?', json({ ...rd.dati, scadenze: nuove.map(({ tipo, data, titolo }) => ({ tipo, data, titolo })) }), rd.id);
}

r('GET', '/api/rendiconti/regole', () => ({ ...REGOLE, finanziamenti_azioni: Object.fromEntries(Object.entries(RIF.azioni).map(([k, a]) => [k, a.budget?.tipo])) }));

r('GET', '/api/rendiconti', ({ query }) => {
  const org = orgDa(query.org);
  const rendiconti = tutti('SELECT * FROM rnd_rendiconti WHERE org_id = ? ORDER BY stato, fine DESC, id DESC', org.id).map(leggi).map(rd => {
    const p = parti(rd), c = calcoli(rd, p);
    const prossima = scadenzeDi(rd).filter(s => !s.fatta).sort((a, b) => a.data.localeCompare(b.data))[0] || null;
    return { id: rd.id, titolo: rd.titolo, acronimo: rd.acronimo, azione: rd.azione, periodo: rd.periodo, finanziamento: rd.finanziamento, ruolo: rd.ruolo,
      inizio: rd.inizio, fine: rd.fine, stato: rd.stato, importo: rd.importo, percento_prove: c.percento_prove, checklist: c.checklist.percento, prossima };
  });
  const da_avviare = tutti(`SELECT id, titolo, acronimo, azione FROM progetti WHERE org_id = ? AND stato = 'approvato'
    AND id NOT IN (SELECT progetto_id FROM rnd_rendiconti WHERE progetto_id IS NOT NULL) ORDER BY aggiornato DESC`, org.id);
  return { rendiconti, da_avviare };
});

// Avvio: da un progetto approvato (porta con sé work package e flussi del budget) oppure a mano per un progetto passato.
r('POST', '/api/rendiconti', async ({ corpo }) => {
  const b = await corpo();
  const org = orgDa(b.org);
  let prog = null;
  if (b.progetto_id) {
    prog = uno('SELECT * FROM progetti WHERE id = ? AND org_id = ?', +b.progetto_id, org.id);
    if (!prog) throw new Errore(404, 'Progetto non trovato');
    if (prog.stato !== 'approvato' && prog.stato !== 'chiuso') throw new Errore(400, 'Si rendiconta un progetto approvato: cambia prima lo stato nella scheda del progetto.');
    if (uno('SELECT 1 FROM rnd_rendiconti WHERE progetto_id = ?', prog.id)) throw new Errore(409, 'Questo progetto ha già un rendiconto.');
    prog.dati = daJson(prog.dati, {});
  }
  const titolo = testo(b.titolo) || prog?.titolo;
  if (!titolo) throw new Errore(400, 'Il titolo è obbligatorio');
  const azione = testo(b.azione) || prog?.azione || null;
  const finanziamento = FINANZIAMENTI.includes(b.finanziamento) ? b.finanziamento : RIF.azioni[azione]?.budget?.tipo;
  if (!FINANZIAMENTI.includes(finanziamento)) throw new Errore(400, 'Scegli il tipo di finanziamento: lump sum o unit cost.');
  const inizio = data(b.inizio), fine = data(b.fine);
  if (!inizio || !fine) throw new Errore(400, 'Servono le date di inizio e fine del progetto (dalla convenzione).');
  if (fine < inizio) throw new Errore(400, 'La fine del progetto è prima dell\'inizio.');
  const budget = prog?.dati.budget || {};
  const importo = numero(b.importo) ?? numero(budget.importo);
  const { lastInsertRowid } = esegui(`INSERT INTO rnd_rendiconti (org_id, progetto_id, titolo, acronimo, azione, periodo, finanziamento, ruolo, inizio, fine, convenzione, importo, prefinanziamento, saldo, stato, dati)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, org.id, prog?.id || null, titolo, testo(b.acronimo) || prog?.acronimo || null, azione,
    PERIODI.includes(b.periodo) ? b.periodo : '2021-2027-an', finanziamento, b.ruolo === 'partner' ? 'partner' : 'coordinatore', inizio, fine,
    testo(b.convenzione), importo, numero(b.prefinanziamento), numero(b.saldo), fine < oggi() ? 'chiuso' : 'in-corso',
    json({ importo_totale: numero(b.importo_totale), ka154: budget.mesi ? { mesi: budget.mesi, coaching_giorni: budget.coaching_giorni, eventi_persone: budget.eventi_persone } : undefined }));
  const id = Number(lastInsertRowid);
  (budget.wp || []).forEach((w, i) => w.nome && esegui('INSERT INTO rnd_wp (rendiconto_id, nome, importo, gestione, ordine) VALUES (?,?,?,?,?)', id, w.nome, numero(w.importo), w.gestione ? 1 : 0, i));
  for (const f of budget.flussi || []) esegui(`INSERT INTO rnd_mobilita (rendiconto_id, da, a, km, verde, giorni, partecipanti, accompagnatori, meno_opportunita, giorni_extra_verde, note)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`, id, f.da || null, budget.paese || null, numero(f.km), f.verde ? 1 : 0, numero(budget.giorni), numero(f.partecipanti) || 0,
    numero(f.accompagnatori) || 0, numero(f.meno_opportunita) || 0, numero(f.giorni_extra_verde) || 0, 'Previsto nella candidatura: aggiorna con i numeri reali');
  creaScadenze(rendicontoDa(id));
  return { id };
});

r('GET', '/api/rendiconti/:id', ({ params }) => {
  const rd = rendicontoDa(params.id), p = parti(rd);
  const org = orgDa(rd.org_id);
  return { ...rd, org_slug: org.slug, ...p, ...calcoli(rd, p), scadenze: scadenzeDi(rd), regole_periodo: REGOLE.periodi[rd.periodo] };
});

const CAMPI_RD = { titolo: testo, acronimo: testo, azione: testo, convenzione: testo, inizio: data, fine: data, importo: numero, prefinanziamento: numero, saldo: numero };
r('PATCH', '/api/rendiconti/:id', async ({ params, corpo }) => {
  const rd = rendicontoDa(params.id), b = await corpo();
  const set = [], val = [];
  for (const [k, f] of Object.entries(CAMPI_RD)) if (k in b) { set.push(`${k} = ?`); val.push(f(b[k])); }
  if ('titolo' in b && !testo(b.titolo)) throw new Errore(400, 'Il titolo è obbligatorio');
  if ('periodo' in b) { if (!PERIODI.includes(b.periodo)) throw new Errore(400, 'Periodo non valido'); set.push('periodo = ?'); val.push(b.periodo); }
  if ('finanziamento' in b) { if (!FINANZIAMENTI.includes(b.finanziamento)) throw new Errore(400, 'Finanziamento non valido'); set.push('finanziamento = ?'); val.push(b.finanziamento); }
  if ('ruolo' in b) { set.push('ruolo = ?'); val.push(b.ruolo === 'partner' ? 'partner' : 'coordinatore'); }
  if ('stato' in b) { set.push('stato = ?'); val.push(b.stato === 'chiuso' ? 'chiuso' : 'in-corso'); }
  if (b.checklist) for (const [k, v] of Object.entries(b.checklist)) if (!STATI_CHECK.includes(v)) throw new Errore(400, 'Stato della checklist non valido');
  const dati = { ...rd.dati };
  if (b.checklist) dati.checklist = { ...(rd.dati.checklist || {}), ...b.checklist };
  if ('importo_totale' in b) dati.importo_totale = numero(b.importo_totale);
  if ('data_intermedio' in b) dati.data_intermedio = data(b.data_intermedio);
  if (b.ka154) dati.ka154 = { mesi: numero(b.ka154.mesi), coaching_giorni: numero(b.ka154.coaching_giorni), eventi_persone: numero(b.ka154.eventi_persone) };
  set.push('dati = ?'); val.push(json(dati));
  const nuovo = { ...rd, ...Object.fromEntries(Object.keys(CAMPI_RD).filter(k => k in b).map(k => [k, CAMPI_RD[k](b[k])])) };
  if (nuovo.inizio && nuovo.fine && nuovo.fine < nuovo.inizio) throw new Errore(400, 'La fine del progetto è prima dell\'inizio.');
  esegui(`UPDATE rnd_rendiconti SET ${set.join(', ')}, aggiornato = date('now') WHERE id = ?`, ...val, rd.id);
  if (['inizio', 'fine', 'data_intermedio', 'titolo', 'acronimo'].some(k => k in b)) creaScadenze(rendicontoDa(rd.id));
  return { ok: true };
});

r('DELETE', '/api/rendiconti/:id', ({ params }) => {
  const rd = rendicontoDa(params.id);
  for (const s of scadenzeDi(rd)) esegui('DELETE FROM scadenze WHERE id = ?', s.id);
  esegui('DELETE FROM rnd_rendiconti WHERE id = ?', rd.id); // il resto va via con ON DELETE CASCADE
  return { ok: true };
});

// Parti del rendiconto: un solo gestore con i campi ammessi per tabella. I riferimenti devono stare nello stesso rendiconto.
const PARTI = {
  wp: { tab: 'rnd_wp', campi: { nome: testo, importo: numero, gestione: v => (v ? 1 : 0), descrizione: testo, ordine: numero }, obbligo: 'nome' },
  attivita: { tab: 'rnd_attivita', campi: { wp_id: numero, titolo: testo, data, stato: v => (['pianificata', 'fatta', 'documentata'].includes(v) ? v : 'pianificata'), risultati: testo, note: testo }, obbligo: 'titolo' },
  mobilita: { tab: 'rnd_mobilita', campi: { attivita_id: numero, da: testo, a: testo, km: numero, verde: v => (v ? 1 : 0), giorni: numero, partecipanti: v => numero(v) || 0,
    accompagnatori: v => numero(v) || 0, meno_opportunita: v => numero(v) || 0, giorni_extra_verde: v => numero(v) || 0, nominativi: testo, note: testo } },
  prove: { tab: 'rnd_prove', campi: { wp_id: numero, attivita_id: numero, mobilita_id: numero, tipo: v => (TIPI_PROVA.includes(v) ? v : 'altro'), documento_id: numero, url: testo, descrizione: testo } },
  spese: { tab: 'rnd_spese', campi: { voce: testo, importo: numero, data, prova_id: numero, note: testo }, obbligo: 'voce' },
};
const RIFERIMENTI = { wp_id: 'rnd_wp', attivita_id: 'rnd_attivita', mobilita_id: 'rnd_mobilita', prova_id: 'rnd_prove' };
function pulisciParte(rd, tipo, b, parziale) {
  const def = PARTI[tipo];
  if (!def) throw new Errore(404, 'Parte del rendiconto sconosciuta');
  const v = {};
  for (const [k, f] of Object.entries(def.campi)) if (k in b) v[k] = f(b[k]);
  if (def.obbligo && (!parziale || def.obbligo in v) && !v[def.obbligo]) throw new Errore(400, `Il campo "${def.obbligo}" è obbligatorio`);
  for (const [k, tab] of Object.entries(RIFERIMENTI))
    if (v[k] && !uno(`SELECT 1 FROM ${tab} WHERE id = ? AND rendiconto_id = ?`, v[k], rd.id)) throw new Errore(400, 'Collegamento a un elemento di un altro rendiconto');
  if (v.documento_id && !uno('SELECT 1 FROM documenti WHERE id = ? AND org_id = ?', v.documento_id, rd.org_id)) throw new Errore(400, 'Documento non trovato nella memoria di questa organizzazione');
  if (tipo === 'prove' && !parziale && !v.documento_id && !v.url) throw new Errore(400, 'Collega un documento della memoria oppure indica un percorso o un link.');
  if (tipo === 'mobilita' && v.km != null && v.km < 0) throw new Errore(400, 'La distanza non può essere negativa');
  return v;
}

// Cerca nella memoria dell'organizzazione i documenti da collegare come prova (anche foto e scansioni, che non hanno testo).
r('GET', '/api/rendiconti/:id/documenti', ({ params, query }) => {
  const rd = rendicontoDa(params.id);
  const parole = String(query.q || '').trim().split(/\s+/).filter(Boolean).slice(0, 5);
  if (!parole.length) return [];
  return tutti(`SELECT id, titolo, percorso, categoria, stato FROM documenti WHERE org_id = ? AND stato != 'sparito'
    ${parole.map(() => 'AND (percorso LIKE ? OR titolo LIKE ?)').join(' ')} ORDER BY stato = 'doppione', percorso LIMIT 30`,
  rd.org_id, ...parole.flatMap(w => ['%' + w + '%', '%' + w + '%']));
});

// Il materiale per l'AI e per l'esportazione: niente nominativi, niente note interne delle mobilità.
function sintesi(rd, p, c) {
  const eur = v => (v == null ? '[TO COMPLETE]' : `EUR ${Number(v).toLocaleString('en-GB')}`);
  const stato = { pianificata: 'planned', fatta: 'done', documentata: 'done and documented' };
  const tipiProva = Object.fromEntries(REGOLE.tipi_prova.map(t => [t.chiave, t.nome]));
  const righe = [
    `Project: ${rd.titolo}${rd.acronimo ? ` (${rd.acronimo})` : ''}. Action: ${rd.azione || '[TO COMPLETE]'}. Period: ${REGOLE.periodi[rd.periodo]?.nome}.`,
    `Grant agreement: ${rd.convenzione || '[TO COMPLETE]'}. Dates: ${rd.inizio} to ${rd.fine}. Role of the organisation: ${rd.ruolo === 'partner' ? 'partner' : 'coordinator'}.`,
    `Grant managed by the organisation: ${eur(rd.importo)}${rd.dati.importo_totale ? `; total project grant ${eur(rd.dati.importo_totale)}` : ''}. Funding model: ${rd.finanziamento}.`,
    '', 'Work packages and activities:',
    ...p.wp.flatMap(w => [`- ${w.nome}${w.importo ? ` (${eur(w.importo)})` : ''}${w.descrizione ? ': ' + w.descrizione : ''}`,
      ...w.attivita.map(a => `  - ${a.titolo}${a.data ? ', ' + a.data : ''}, ${stato[a.stato]}${a.risultati ? '. Results: ' + a.risultati : ''}`)]),
    ...p.attivita.filter(a => !a.wp_id).map(a => `- (no work package) ${a.titolo}, ${stato[a.stato]}${a.risultati ? '. Results: ' + a.risultati : ''}`),
  ];
  if (p.mobilita.length) righe.push('', 'Mobilities (counts only):', ...p.mobilita.map(m => `- ${m.da || '?'} to ${m.a || '?'}: ${m.partecipanti} participants, ${m.accompagnatori} leaders/companions, ${m.meno_opportunita} with fewer opportunities, ${m.giorni || '?'} days, ${m.km || '?'} km${m.verde ? ', green travel' : ''}`));
  righe.push('', 'Evidence collected:', ...(p.prove.length ? p.prove.map(x => `- ${tipiProva[x.tipo] || x.tipo}: ${x.descrizione || x.doc_titolo || x.url || ''}`) : ['- none recorded yet']));
  if (c.calc.tipo === 'unit-cost') righe.push('', `Eligible amount recalculated from mobilities: ${eur(c.calc.totale)} (${c.calc.persone} people).`);
  return righe.join('\n');
}

const pulisci = s => String(s || '').replace(/^```\w*\n?|\n?```$/g, '').trim();
// Gemini lento o senza quota: messaggi chiari invece di un errore interno.
async function chiediAI(o) {
  try { return await chiedi(o); } catch (e) {
    if (e.name === 'TimeoutError' || /aborted/i.test(e.message)) throw new Errore(504, "L'AI non ha risposto entro 2 minuti: riprova più tardi oppure scrivi il report a mano.");
    throw e;
  }
}

r('POST', '/api/rendiconti/:id/report', async ({ params, corpo }) => {
  const rd = rendicontoDa(params.id), { azione } = await corpo();
  if (!['bozza', 'traduci'].includes(azione)) throw new Errore(400, 'Azione AI sconosciuta');
  if (!aiAttiva()) throw new Errore(503, 'AI non configurata: aggiungi la chiave di un fornitore AI in Impostazioni, Integrazioni. Puoi scrivere il report a mano.');
  const report = rd.dati.report || {};
  let out;
  if (azione === 'traduci') {
    if (!report.testo?.trim()) throw new Errore(400, 'Il report è vuoto: genera o scrivi prima la bozza.');
    out = pulisci(await chiediAI({ testo: `Translate this Erasmus+ final report into ${LINGUE_CASA[linguaCasa()][2]} so the author can proofread it. Keep headings (lines starting with ##), names, numbers and [TO COMPLETE] markers exactly.\n\n${report.testo}\n\nReturn only the translation.`, temperatura: 0.1 }));
  } else {
    const p = parti(rd), c = calcoli(rd, p), org = orgDa(rd.org_id);
    const sistema = 'You are an experienced Erasmus+ project manager writing the final beneficiary report for the National Agency. Plain, concrete English for expert assessors; facts, numbers and evidence; no buzzwords; never invent facts, numbers, partners or results. Where data is missing write [TO COMPLETE: what is missing].';
    const prompt = `Write the draft final report of this Erasmus+ project using only the facts below and the organisation profile.
Use exactly these sections, each starting with a line "## <title>":
## Project summary
## Activities carried out (one paragraph per work package: what was done, when, by whom, with which evidence)
## Objectives achieved (quantitative evidence: numbers of participants, outputs, events; qualitative evidence: feedback, quality of results)
## Impact (on participants, on the organisations, at local, national and European level)
## Dissemination and use of results
## Results on the Erasmus+ Project Results Platform (which results were or must be uploaded)
## Lessons learnt and problems encountered
Planned activities not yet done must be reported as not completed with [TO COMPLETE: justification]. Qualitative claims (feedback, interest, competences gained) only if the data below supports them; otherwise write [TO COMPLETE: evidence of ...].

PROJECT DATA
${sintesi(rd, p, c)}

ORGANISATION (facts you may use)
${await contestoOrg(org, [rd.titolo, ...p.wp.map(w => w.nome)].join(' '))}

Return only the report text.`;
    out = pulisci(await chiediAI({ sistema, testo: prompt, temperatura: 0.4 }));
  }
  if (!out) throw new Errore(502, 'L\'AI ha risposto vuoto: riprova.');
  const nuovo = azione === 'bozza' ? { testo: out, data: oggi(), traduzione: null } : { ...report, traduzione: out };
  esegui('UPDATE rnd_rendiconti SET dati = ? WHERE id = ?', json({ ...rd.dati, report: nuovo }), rd.id);
  return nuovo;
});

r('PUT', '/api/rendiconti/:id/report', async ({ params, corpo }) => {
  const rd = rendicontoDa(params.id), { testo: t } = await corpo();
  if (typeof t !== 'string') throw new Errore(400, 'Manca il testo del report');
  const nuovo = { ...(rd.dati.report || {}), testo: t, data: oggi() };
  esegui('UPDATE rnd_rendiconti SET dati = ? WHERE id = ?', json({ ...rd.dati, report: nuovo }), rd.id);
  return nuovo;
});

// Esportazione stampabile: panoramica, work package, mobilità, prove, checklist e report. Senza nominativi.
const esc = s => String(s ?? '').replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[ch]);
const euroIt = v => (v == null ? '' : Number(v).toLocaleString('it-IT', { maximumFractionDigits: 2, useGrouping: 'always' }) + ' €');
r('GET', '/api/rendiconti/:id/esporta', ({ params, res }) => {
  const rd = rendicontoDa(params.id), p = parti(rd), c = calcoli(rd, p);
  const STATO = { pianificata: 'pianificata', fatta: 'fatta', documentata: 'documentata' };
  const tab = (testa, righe) => `<table><thead><tr>${testa.map(t => `<th>${esc(t)}</th>`).join('')}</tr></thead><tbody>${righe.map(r => `<tr>${r.map(x => `<td>${esc(x)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
  const report = (rd.dati.report?.testo || '').trim();
  const html = `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>Rendiconto ${esc(rd.acronimo || rd.titolo)}</title>
<style>body{font:15px/1.55 Georgia,serif;max-width:52rem;margin:2.5rem auto;padding:0 1.5rem}h1{font-size:1.6rem}h2{font-size:1.15rem;margin-top:2rem}table{width:100%;border-collapse:collapse;font-size:.9rem}th,td{border-bottom:1px solid #ccc;padding:.35rem .5rem;text-align:left;vertical-align:top}.meta{opacity:.7;font-size:.85rem}section{break-inside:avoid-page}</style></head><body>
${logoHtml(orgDa(rd.org_id))}<h1>${esc(rd.titolo)}${rd.acronimo ? ` (${esc(rd.acronimo)})` : ''}</h1>
<p class="meta">${esc([rd.azione, REGOLE.periodi[rd.periodo]?.nome, rd.convenzione && 'convenzione ' + rd.convenzione, `dal ${rd.inizio} al ${rd.fine}`, `esportato il ${oggi()}`].filter(Boolean).join(', '))}</p>
<section><h2>Panoramica</h2>${tab(['Voce', 'Valore'], [['Importo concesso', euroIt(rd.importo)], ['Prefinanziamento ricevuto', euroIt(rd.prefinanziamento)], ['Saldo ricevuto', euroIt(rd.saldo)],
  ...(c.calc.tipo === 'lump-sum' ? [['Work package completi con prove', euroIt(c.calc.completo)]] : [['Totale ammissibile dalle mobilità', euroIt(c.calc.totale)], ['Persone in mobilità', c.calc.persone]]),
  ['Elementi con almeno una prova', c.percento_prove == null ? '' : c.percento_prove + '%'], ['Checklist audit', c.checklist.percento + '%'], ['Conservazione documenti', `${c.conservazione_anni} anni dal saldo`]])}</section>
${p.wp.length ? `<section><h2>Work package</h2>${tab(['Work package', 'Importo', 'Attività', 'Prove'], (c.calc.wp || p.wp).map((w, i) => [w.nome, euroIt(w.importo), p.wp[i].attivita.map(a => `${a.titolo} (${STATO[a.stato]})`).join('; '), w.prove ?? '']))}</section>` : ''}
${p.mobilita.length ? `<section><h2>Mobilità</h2>${tab(['Da', 'A', 'Km', 'Giorni', 'Partecipanti', 'Accompagnatori', 'Minori opportunità'], p.mobilita.map(m => [m.da, m.a, m.km, m.giorni, m.partecipanti, m.accompagnatori, m.meno_opportunita]))}</section>` : ''}
${p.spese.length ? `<section><h2>Costi eccezionali (costi reali)</h2>${tab(['Voce', 'Data', 'Importo'], p.spese.map(s => [s.voce, s.data, euroIt(s.importo)]))}</section>` : ''}
<section><h2>Prove</h2>${p.prove.length ? tab(['Tipo', 'Prova', 'Dove si trova'], p.prove.map(x => [REGOLE.tipi_prova.find(t => t.chiave === x.tipo)?.nome || x.tipo, x.descrizione || x.doc_titolo || x.url, x.doc_percorso || x.url || ''])) : '<p>Nessuna prova registrata.</p>'}</section>
<section><h2>Checklist audit</h2>${tab(['Voce', 'Stato', 'Prove pertinenti'], c.checklist.voci.map(v => [v.testo, v.stato.replace('-', ' '), v.prove]))}</section>
<section><h2>Report finale (bozza)</h2>${report ? report.split(/\n{2,}/).map(x => x.startsWith('## ') ? `<h3>${esc(x.slice(3).split('\n')[0])}</h3>${x.includes('\n') ? `<p>${esc(x.slice(x.indexOf('\n') + 1)).replace(/\n/g, '<br>')}</p>` : ''}` : `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('') : '<p>Non ancora scritto.</p>'}</section>
</body></html>`;
  invia(res, 200, html, 'text/html; charset=utf-8');
});

// Le rotte generiche delle parti vanno per ultime: /report e /documenti hanno la precedenza.
r('POST', '/api/rendiconti/:id/:tipo', async ({ params, corpo }) => {
  const rd = rendicontoDa(params.id), v = pulisciParte(rd, params.tipo, await corpo(), false);
  const k = Object.keys(v);
  const { lastInsertRowid } = esegui(`INSERT INTO ${PARTI[params.tipo].tab} (rendiconto_id${k.map(x => ', ' + x).join('')}) VALUES (?${k.map(() => ', ?').join('')})`, rd.id, ...Object.values(v));
  esegui("UPDATE rnd_rendiconti SET aggiornato = date('now') WHERE id = ?", rd.id);
  return { id: Number(lastInsertRowid) };
});

r('PATCH', '/api/rendiconti/:id/:tipo/:cid', async ({ params, corpo }) => {
  const rd = rendicontoDa(params.id), v = pulisciParte(rd, params.tipo, await corpo(), true);
  const tab = PARTI[params.tipo].tab;
  if (!uno(`SELECT 1 FROM ${tab} WHERE id = ? AND rendiconto_id = ?`, +params.cid, rd.id)) throw new Errore(404, 'Elemento non trovato');
  if (Object.keys(v).length) esegui(`UPDATE ${tab} SET ${Object.keys(v).map(k => k + ' = ?').join(', ')} WHERE id = ?`, ...Object.values(v), +params.cid);
  return { ok: true };
});

r('DELETE', '/api/rendiconti/:id/:tipo/:cid', ({ params }) => {
  const rd = rendicontoDa(params.id);
  if (!PARTI[params.tipo]) throw new Errore(404, 'Parte del rendiconto sconosciuta');
  esegui(`DELETE FROM ${PARTI[params.tipo].tab} WHERE id = ? AND rendiconto_id = ?`, +params.cid, rd.id);
  return { ok: true };
});
