// Il registro dei bandi. Le fonti (server/fonti/*.mjs) scrivono qui con salvaBandi().
import fs from 'node:fs';
import path from 'node:path';
import { schema, tutti, uno, esegui, json, daJson, oggi, ROOT } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { lavoro } from '../lavori.mjs';
import { classifica, trovaDoppioni, vecchia } from '../fonti/_comune.mjs';

schema(`CREATE TABLE IF NOT EXISTS bandi (
  id TEXT PRIMARY KEY,              -- '<fonte>:<identificativo ufficiale>'
  fonte TEXT NOT NULL,              -- sedia | erasmus-guida | erasmusplus-it | incentivi-it ...
  programma TEXT,                   -- 'Erasmus+', 'CERV', 'Europa creativa', 'ESC', 'LIFE', 'Nazionale', 'Regionale'
  azione TEXT,                      -- 'KA220', 'KA210', 'KA152', topic SEDIA...
  settore TEXT,                     -- gioventù, scuola, adulti, VET, istruzione superiore, sport, cultura...
  titolo TEXT NOT NULL, ente TEXT, url TEXT,
  apertura TEXT, scadenza TEXT, scadenza_ora TEXT,   -- YYYY-MM-DD, 'HH:MM' ora di Bruxelles
  stato TEXT,                       -- in-arrivo | aperto | chiuso
  territorio TEXT,                  -- UE, IT, nome regione
  beneficiari TEXT,                 -- JSON lista: associazioni, enti pubblici, scuole, imprese...
  importo_min REAL, importo_max REAL, dotazione REAL,
  forma TEXT,                       -- lump sum, unit cost, fondo perduto, prestito...
  descrizione TEXT,
  dati TEXT,                        -- JSON con tutto il resto della fonte
  visto_il TEXT, aggiornato TEXT
)`);
schema('CREATE INDEX IF NOT EXISTS bandi_scadenza ON bandi(scadenza)');
// Fase 10, modello BandoSubito: colonne aggiunte ai db già esistenti. Le JSON sono liste di etichette leggibili.
const NUOVE = { livello: 'comunale | provinciale | regionale | nazionale | europeo', ente_tipo: 'Regione, Comune, Camera di commercio, Fondazione...',
  regioni: 'JSON, vuota = tutta Italia o UE', province: 'JSON', natura: 'JSON: Impresa, Associazione/ETS, Ente pubblico, Scuola...',
  ateco: "JSON codici; ['tutti'] = nessuna restrizione; null = non indicato", forme: 'JSON: Fondo perduto, Garanzia...',
  doppione_di: 'id della scheda ufficiale se questa è la copia di un aggregatore', altre_fonti: 'JSON [{fonte, id, url}] delle copie collegate' };
const colonne = new Set(tutti('PRAGMA table_info(bandi)').map(c => c.name));
for (const c of Object.keys(NUOVE)) if (!colonne.has(c)) schema(`ALTER TABLE bandi ADD COLUMN ${c} TEXT`);
schema('CREATE INDEX IF NOT EXISTS bandi_doppione ON bandi(doppione_di)');
schema(`CREATE TABLE IF NOT EXISTS raccolte (fonte TEXT PRIMARY KEY, ultima TEXT, esito TEXT, nuovi INTEGER, totali INTEGER)`);

// Aperto = non nascosto dalla raccolta e non scaduto (un parametro: oggi).
const APERTI_SQL = "stato IS NOT 'chiuso' AND (scadenza IS NULL OR scadenza >= ?)";

const CAMPI = ['fonte', 'programma', 'azione', 'settore', 'titolo', 'ente', 'url', 'apertura', 'scadenza', 'scadenza_ora', 'stato', 'territorio', 'beneficiari', 'importo_min', 'importo_max', 'dotazione', 'forma', 'descrizione', 'dati', 'livello', 'ente_tipo', 'regioni', 'province', 'natura', 'ateco', 'forme'];
const JSON_CAMPI = new Set(['beneficiari', 'dati', 'regioni', 'province', 'natura', 'ateco', 'forme', 'altre_fonti']);

// Inserisce o aggiorna; restituisce gli id dei bandi nuovi (per gli alert).
export function salvaBandi(lista) {
  const nuovi = [];
  const ins = `INSERT INTO bandi (id, ${CAMPI.join(',')}, visto_il, aggiornato) VALUES (?, ${CAMPI.map(() => '?').join(',')}, ?, ?)
    ON CONFLICT(id) DO UPDATE SET ${CAMPI.map(k => `${k} = excluded.${k}`).join(', ')}, aggiornato = excluded.aggiornato`;
  for (const x of lista) {
    if (!x.id || !x.titolo) continue;
    const b = { ...x, ...classifica(x) };
    // fonti che vietano l'uso dei testi per l'AI (robots.txt "ai-train=no", termini d'uso): si tengono solo titolo, link,
    // scadenza ed ente, così il testo non può arrivare a Gemini da nessuna parte (alert, scrittura, valutatore)
    if (b.dati?.no_ai) b.descrizione = null;
    if (!uno('SELECT 1 FROM bandi WHERE id = ?', b.id)) nuovi.push(b.id);
    esegui(ins, b.id, ...CAMPI.map(k => JSON_CAMPI.has(k) ? json(b[k] ?? null) : (b[k] ?? null)), oggi(), oggi());
  }
  return nuovi;
}

export const leggiBando = row => row && { ...row, ...Object.fromEntries([...JSON_CAMPI].map(k => [k, daJson(row[k], k === 'dati' ? {} : k === 'ateco' ? null : [])])) };

// Le fonti ufficiali (portali di regioni e fondazioni) vincono sugli aggregatori: la copia resta, marcata doppione_di.
export const AGGREGATORI = ['incentivi-it'];
export function deduplica() {
  const righe = tutti(`SELECT id, fonte, titolo, url, scadenza, regioni FROM bandi WHERE ${APERTI_SQL}`, oggi())
    .map(r => ({ ...r, regioni: daJson(r.regioni, []) }));
  const coppie = trovaDoppioni(righe.filter(r => !AGGREGATORI.includes(r.fonte)), righe.filter(r => AGGREGATORI.includes(r.fonte)));
  const perId = Object.fromEntries(righe.map(r => [r.id, r]));
  const altre = {};
  for (const [copia, ufficiale] of coppie) (altre[ufficiale] ||= []).push({ fonte: perId[copia].fonte, id: copia, url: perId[copia].url });
  esegui('UPDATE bandi SET doppione_di = NULL, altre_fonti = NULL WHERE doppione_di IS NOT NULL OR altre_fonti IS NOT NULL');
  for (const [copia, ufficiale] of coppie) esegui('UPDATE bandi SET doppione_di = ? WHERE id = ?', ufficiale, copia);
  for (const [id, l] of Object.entries(altre)) esegui('UPDATE bandi SET altre_fonti = ? WHERE id = ?', json(l), id);
  return coppie.length;
}

// Ogni fonte esporta { nome, ogniOre, raccogli() } e viene raccolta dal lavoro periodico.
const fonti = [];
for (const f of fs.readdirSync(path.join(ROOT, 'server/fonti')).filter(f => f.endsWith('.mjs') && !f.startsWith('_') && !f.includes('.test.')))
  fonti.push(await import('../fonti/' + f));

// Salva una raccolta riuscita. Le misure vecchie non entrano (regola vecchia() in _comune.mjs); quello che la fonte
// non dà più (chiuso, tolto dal portale o diventato vecchio) si nasconde con stato 'chiuso': resta per i progetti che lo citano.
export function registra(fonte, raccolti) {
  const lista = raccolti.filter(b => !vecchia(b, oggi()));
  const nuovi = salvaBandi(lista);
  esegui(`UPDATE bandi SET stato = 'chiuso' WHERE fonte = ? AND ${APERTI_SQL} AND id NOT IN (SELECT value FROM json_each(?))`,
    fonte, oggi(), json(lista.map(b => b.id)));
  return { lista, nuovi };
}

export const ascoltatoriNuovi = [];   // gli alert si registrano qui
export async function raccogli(nome) {
  for (const f of fonti) {
    if (nome && f.nome !== nome) continue;
    const ultima = uno('SELECT ultima FROM raccolte WHERE fonte = ? AND esito = ?', f.nome, 'ok')?.ultima;
    if (!nome && f.ogniOre && ultima && Date.now() - new Date(ultima) < f.ogniOre * 36e5 * 0.95) continue; // la fonte decide ogni quanto
    try {
      const { lista, nuovi } = registra(f.nome, await f.raccogli());
      esegui('INSERT OR REPLACE INTO raccolte VALUES (?, ?, ?, ?, ?)', f.nome, new Date().toISOString(), 'ok', nuovi.length, lista.length);
      if (nuovi.length) for (const a of ascoltatoriNuovi) await a(nuovi);
    } catch (e) {
      esegui('INSERT OR REPLACE INTO raccolte VALUES (?, ?, ?, 0, 0)', f.nome, new Date().toISOString(), 'errore: ' + e.message);
      console.error(`[fonte ${f.nome}]`, e.message);
    }
  }
  deduplica();
}
lavoro('raccolta bandi', 6 * 60, () => raccogli());

// Filtri di /api/bandi, usati anche dalle ricerche salvate degli alert. Le copie degli aggregatori non si mostrano.
export const FILTRI_BANDI = ['q', 'programma', 'azione', 'settore', 'fonte', 'stato', 'territorio', 'livello', 'ente_tipo', 'regione', 'natura', 'forma_aiuto', 'ateco'];
const tanti = v => [].concat(v ?? []).filter(Boolean), segni = l => l.map(() => '?').join(', '); // ogni filtro accetta un valore o un elenco
const contiene = (col, l) => `EXISTS (SELECT 1 FROM json_each(${col}) WHERE value IN (${segni(l)}))`;
const parola = '(titolo LIKE ? OR descrizione LIKE ? OR azione LIKE ?)';
export function filtriSql(q = {}) {
  const dove = ['doppione_di IS NULL'], p = [];
  const f = Object.fromEntries(Object.entries(q).map(([k, v]) => [k, tanti(v)])), tre = l => l.flatMap(x => Array(3).fill(`%${x}%`));
  if (f.q?.length) { dove.push(`(${f.q.map(() => parola).join(' OR ')})`); p.push(...tre(f.q)); }
  if (f.senza?.length) { dove.push(`NOT coalesce(${f.senza.map(() => parola).join(' OR ')}, 0)`); p.push(...tre(f.senza)); }
  for (const k of ['programma', 'settore', 'fonte', 'stato', 'livello', 'ente_tipo']) if (f[k]?.length) { dove.push(`${k} IN (${segni(f[k])})`); p.push(...f[k]); }
  // Con più programmi scelti, le azioni restringono solo i programmi che le hanno: "Erasmus+ KA220 e tutta CERV".
  if (f.azione?.length) {
    const misti = f.programma?.length > 1;
    dove.push(`(azione IN (${segni(f.azione)})${misti ? ` OR programma NOT IN (SELECT programma FROM bandi WHERE programma IS NOT NULL AND azione IN (${segni(f.azione)}))` : ''})`);
    p.push(...f.azione, ...(misti ? f.azione : []));
  }
  // un bando nazionale (IT) o UE vale anche in ogni regione
  if (f.territorio?.length) { const l = f.territorio.some(t => t !== 'IT' && t !== 'UE') ? [...f.territorio, 'IT', 'UE'] : f.territorio; dove.push(`territorio IN (${segni(l)})`); p.push(...l); }
  if (f.regione?.length) { dove.push(`(regioni IS NULL OR regioni = '[]' OR ${contiene('regioni', f.regione)})`); p.push(...f.regione); }
  if (f.natura?.length) { dove.push(contiene('natura', f.natura)); p.push(...f.natura); }
  if (f.forma_aiuto?.length) { dove.push(contiene('forme', f.forma_aiuto)); p.push(...f.forma_aiuto); }
  // ATECO: il codice cercato o un suo livello superiore (56.10 trova 56 e 56.1), più i bandi aperti a tutti i settori
  if (q.ateco) {
    const livelli = String(q.ateco).trim().split('.').map((_, i, a) => a.slice(0, i + 1).join('.'));
    dove.push(`EXISTS (SELECT 1 FROM json_each(ateco) WHERE value = 'tutti' OR value IN (${livelli.map(() => '?').join(',')}) OR value LIKE ?)`);
    p.push(...livelli, String(q.ateco).trim() + '.%');
  }
  if (q.chiusi !== '1') { dove.push(APERTI_SQL); p.push(oggi()); }
  return { dove: dove.join(' AND '), p };
}

// L'elenco non porta dati e descrizione: erano l'80% dei byte letti, convertiti e spediti. Ci sono nel singolo bando.
export const COLONNE_ELENCO = ['id', ...CAMPI.filter(k => k !== 'dati' && k !== 'descrizione'), 'altre_fonti', 'visto_il', 'aggiornato'].join(', ');
r('GET', '/api/bandi', ({ query }) => {
  const { dove, p } = filtriSql(query);
  return tutti(`SELECT ${COLONNE_ELENCO} FROM bandi WHERE ${dove} ORDER BY scadenza IS NULL, scadenza LIMIT 500`, ...p).map(leggiBando).map(({ dati, ...b }) => b);
});
const APERTI = APERTI_SQL + ' AND doppione_di IS NULL';
r('GET', '/api/bandi/facette', () => ({
  ...Object.fromEntries(['programma', 'azione', 'settore', 'fonte', 'territorio', 'livello', 'ente_tipo'].map(k =>
    [k, tutti(`SELECT ${k} AS v, COUNT(*) AS n${k === 'azione' ? ', min(programma) AS programma' : ''} FROM bandi WHERE ${k} IS NOT NULL AND ${APERTI} GROUP BY ${k} ORDER BY n DESC`, oggi())])),
  // regione, natura, forma: dalle liste JSON
  ...Object.fromEntries([['regione', 'regioni'], ['natura', 'natura'], ['forma_aiuto', 'forme']].map(([k, col]) =>
    [k, tutti(`SELECT j.value AS v, COUNT(*) AS n FROM bandi, json_each(bandi.${col}) j WHERE ${APERTI} GROUP BY j.value ORDER BY ${k === 'regione' ? 'v' : 'n DESC'}`, oggi())])),
}));
r('GET', '/api/bandi/raccolte', () => tutti('SELECT * FROM raccolte'));
r('POST', '/api/bandi/raccogli', async ({ query }) => { await raccogli(query.fonte); return tutti('SELECT * FROM raccolte'); });
r('GET', '/api/bandi/:id', ({ params }) => {
  const b = leggiBando(uno('SELECT * FROM bandi WHERE id = ?', params.id));
  if (!b) throw new Errore(404, 'Bando non trovato');
  return b;
});
