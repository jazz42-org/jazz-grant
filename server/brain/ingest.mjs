// Ingest dei documenti: tre sorgenti (caricato, cartella locale collegata, Google Drive), una coda nel database,
// schede Markdown e index.md. I file collegati si leggono dove stanno: in dati/ restano solo testo, schede e indice.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { toMarkdownBytes } from '@firecrawl/anydoc';
import { db, schema, tutti, uno, esegui, oggi, slug, DATI } from '../db.mjs';
import { chiedi, aiAttiva } from '../ai.mjs';
import { scaricaDrive } from './drive.mjs';
import { CATEGORIE, TESTO, MAX_BYTE, estensione, tipoDi, oscura, categoriaDaNome, titoloDa, schedaSenzaAi, schedaMd, validaClassifica, paroleUguali, normaNome } from './regole.mjs';
import { aggiungiMiei } from '../partner/miei.mjs';

schema(`CREATE TABLE IF NOT EXISTS documenti (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  percorso TEXT NOT NULL, titolo TEXT, categoria TEXT DEFAULT 'altro', sintesi TEXT, testo TEXT,
  stato TEXT DEFAULT 'in-coda', scheda TEXT, errore TEXT, creato TEXT DEFAULT (date('now')),
  UNIQUE (org_id, percorso)
)`);
// Colonne della seconda versione: sorgente, riferimento, impronta per i doppioni, AI o regole.
const esistenti = new Set(tutti('PRAGMA table_info(documenti)').map(c => c.name));
for (const [n, def] of [['fonte', "TEXT DEFAULT 'caricato'"], ['rif', 'TEXT'], ['link', 'TEXT'], ['mime', 'TEXT'], ['dimensione', 'INTEGER'],
  ['modificato', 'TEXT'], ['hash', 'TEXT'], ['doppione_di', 'INTEGER'], ['ai', 'INTEGER DEFAULT 0'], ['rivedere', 'INTEGER DEFAULT 0'], ['ocr', 'TEXT'],
  ['impronta', 'TEXT'], ['da_org', 'INTEGER'], ['pif_anno', 'INTEGER'], ['pif_nome', 'TEXT']]) // impronta: delle parole, per i doppioni con un file diverso; da_org: organizzazione da cui il documento è stato spostato; pif_*: anno e nome scelti da una persona
  if (!esistenti.has(n)) schema(`ALTER TABLE documenti ADD COLUMN ${n} ${def}`);
schema(`CREATE INDEX IF NOT EXISTS documenti_rif ON documenti (org_id, fonte, rif);
CREATE INDEX IF NOT EXISTS documenti_hash ON documenti (org_id, hash);
CREATE INDEX IF NOT EXISTS documenti_impronta ON documenti (org_id, impronta);
CREATE INDEX IF NOT EXISTS documenti_stato ON documenti (stato);
CREATE TABLE IF NOT EXISTS documenti_tolti (org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE, fonte TEXT NOT NULL, rif TEXT NOT NULL, PRIMARY KEY (org_id, fonte, rif)); -- eliminati da una persona: la rilettura di Drive non li riporta
CREATE TABLE IF NOT EXISTS cartelle_collegate (org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE,
  percorso TEXT NOT NULL, ultima TEXT, esito TEXT, PRIMARY KEY (org_id, percorso))`);

export const cartellaBrain = slugOrg => path.join(DATI, 'org', slugOrg, 'brain');

// Percorso relativo sicuro: niente "..", niente caratteri vietati su Windows.
export function percorsoSicuro(p) {
  const parti = String(p || '').replace(/\\/g, '/').split('/')
    .map(s => s.replace(/[<>:"|?*\x00-\x1f]/g, '_').trim()).filter(s => s && s !== '.' && s !== '..');
  return parti.join('/');
}

// Caricamento dall'interfaccia: qui il file si copia in originali/. pif: { anno, nome } del PIF dell'organizzazione, la categoria è decisa.
export function salva(org, percorso, buf, { pif = null } = {}) {
  if (pif) { // un PIF nuovo non sostituisce mai il file di un altro
    const f = percorso.split('/').pop(); let n = 2; percorso = `PIF/${pif.anno}/${f}`;
    while (uno('SELECT 1 FROM documenti WHERE org_id = ? AND percorso = ?', org.id, percorso)) percorso = `PIF/${pif.anno}/${f.replace(/(\.[^./]+)?$/, ` (${n++})$1`)}`;
  }
  const categoria = pif ? 'pif' : categoriaDaNome(percorso, org.nome);
  const file = path.join(cartellaBrain(org.slug), 'originali', percorso);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, buf);
  const titolo = pif?.nome || titoloDa(percorso);
  const ext = estensione(percorso);
  const [stato, sintesi] = TESTO.includes(ext) ? ['in-coda', null] : ['saltato', `${tipoDi(ext)}: salvato negli originali, non letto`];
  const prima = uno('SELECT id FROM documenti WHERE org_id = ? AND percorso = ?', org.id, percorso);
  let id = prima?.id;
  if (prima) esegui(`UPDATE documenti SET stato = ?, sintesi = ?, errore = NULL, titolo = ?, categoria = ?, doppione_di = NULL, dimensione = ? WHERE id = ?`, stato, sintesi, titolo, categoria, buf.length, id);
  else id = Number(esegui(`INSERT INTO documenti (org_id, percorso, titolo, categoria, fonte, dimensione, stato, sintesi) VALUES (?, ?, ?, ?, 'caricato', ?, ?, ?)`,
    org.id, percorso, titolo, categoria, buf.length, stato, sintesi).lastInsertRowid);
  if (pif) esegui('UPDATE documenti SET pif_anno = ?, pif_nome = ? WHERE id = ?', pif.anno, pif.nome || null, id);
  sveglia();
  return id;
}

// Registra un file di una sorgente esterna senza copiarlo. Chiave: fonte + rif; cambia solo se cambiano dimensione o data.
// Esito: 'nuovo' | 'modificato' | 'invariato'.
export function registra(org, f) {
  const prima = uno('SELECT id, dimensione, modificato, stato FROM documenti WHERE org_id = ? AND fonte = ? AND rif = ?', org.id, f.fonte, f.rif);
  if (prima && prima.dimensione === f.dimensione && prima.modificato === f.modificato && prima.stato !== 'sparito') return 'invariato';
  if (!prima && uno('SELECT 1 FROM documenti_tolti WHERE org_id = ? AND fonte = ? AND rif = ?', org.id, f.fonte, f.rif)) return 'invariato';
  // Spostato in un'altra organizzazione: una nuova importazione non lo riporta qui.
  if (!prima && uno('SELECT 1 FROM documenti WHERE da_org = ? AND fonte = ? AND rif = ?', org.id, f.fonte, f.rif)) return 'invariato';
  const ext = estensione(f.percorso);
  const motivo = !TESTO.includes(ext) ? `${tipoDi(ext)}: registrato, non letto` : f.dimensione > MAX_BYTE ? 'Oltre 50 MB: registrato, non letto' : null;
  const stato = motivo ? 'saltato' : 'in-coda';
  if (prima) {
    esegui(`UPDATE documenti SET dimensione = ?, modificato = ?, link = ?, mime = ?, stato = ?, sintesi = ?, errore = NULL, doppione_di = NULL, ocr = NULL WHERE id = ?`,
      f.dimensione, f.modificato, f.link || null, f.mime || null, stato, motivo, prima.id);
    return 'modificato';
  }
  let percorso = f.percorso, n = 2; // stesso nome da due posti diversi: si numera, non si sovrascrive
  while (uno('SELECT 1 FROM documenti WHERE org_id = ? AND percorso = ?', org.id, percorso)) percorso = f.percorso.replace(/(\.[^./]+)?$/, ` (${n++})$1`);
  esegui(`INSERT INTO documenti (org_id, percorso, titolo, categoria, fonte, rif, link, mime, dimensione, modificato, stato, sintesi)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, org.id, percorso, titoloDa(percorso), categoriaDaNome(percorso, org.nome),
    f.fonte, f.rif, f.link || null, f.mime || null, f.dimensione, f.modificato, stato, motivo);
  return 'nuovo';
}

const SCARTA = /^(~\$|\.~lock|thumbs\.db$|desktop\.ini$|\.ds_store$)/i;

// Cartella del computer: scansione ricorsiva, un documento per file. La seconda scansione aggiunge solo nuovi e modificati
// e segna "sparito" ciò che non c'è più.
export function scansionaCartella(org, radice) {
  radice = path.resolve(radice);
  if (!fs.existsSync(radice) || !fs.statSync(radice).isDirectory()) throw Object.assign(new Error('Cartella non trovata: ' + radice), { stato: 400 });
  const conta = { nuovi: 0, modificati: 0, invariati: 0, spariti: 0, file: 0, perTipo: {} };
  const visti = new Set();
  const base = path.basename(radice);
  db.exec('BEGIN');
  try {
    const giro = dir => {
      let voci;
      try { voci = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
      for (const v of voci) {
        const p = path.join(dir, v.name);
        if (v.isDirectory()) { giro(p); continue; }
        if (!v.isFile() || SCARTA.test(v.name)) continue;
        let st; try { st = fs.statSync(p); } catch { continue; }
        visti.add(p);
        conta.file++;
        const ext = estensione(v.name) || '?';
        conta.perTipo[ext] = (conta.perTipo[ext] || 0) + 1;
        const esito = registra(org, { fonte: 'locale', rif: p, dimensione: st.size, modificato: new Date(st.mtimeMs).toISOString(),
          percorso: base + '/' + path.relative(radice, p).split(path.sep).join('/') });
        conta[{ nuovo: 'nuovi', modificato: 'modificati', invariato: 'invariati' }[esito]]++;
      }
    };
    giro(radice);
    const dentro = radice.endsWith(path.sep) ? radice : radice + path.sep;
    for (const d of tutti(`SELECT id, rif, scheda FROM documenti WHERE org_id = ? AND fonte = 'locale' AND stato <> 'sparito' AND substr(rif, 1, ?) = ?`, org.id, dentro.length, dentro)) {
      if (visti.has(d.rif)) continue;
      if (d.scheda) fs.rmSync(path.join(cartellaBrain(org.slug), d.scheda), { force: true });
      esegui(`UPDATE documenti SET stato = 'sparito', scheda = NULL, sintesi = 'Il file non è più nella cartella.' WHERE id = ?`, d.id);
      conta.spariti++;
    }
    esegui(`INSERT INTO cartelle_collegate (org_id, percorso, ultima, esito) VALUES (?, ?, datetime('now'), ?)
      ON CONFLICT (org_id, percorso) DO UPDATE SET ultima = excluded.ultima, esito = excluded.esito`, org.id, radice, JSON.stringify(conta));
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  if (conta.spariti) rigeneraIndice(org.slug, org.nome);
  sveglia();
  return conta;
}

// ---- Coda: lo stato vive nel database, così un riavvio (o il server principale) riprende da dove era.
// Prima i documenti "in-coda"; quando sono finiti, e se l'AI è libera, le schede a regole da rivedere.
let attivo = false;
let prossimaAi = 0;   // pausa di circa 6 s tra due chiamate (piano gratuito di Gemini)
let pausaAiFino = 0;  // dopo un 429 l'AI si riprova più tardi; nel frattempo si lavora a regole
const PAUSA_TRA_CHIAMATE = 6_000, PAUSA_429 = 15 * 60_000, LIMITE_CHIAMATA = 90_000;
const dormi = ms => new Promise(ok => setTimeout(ok, Math.max(0, ms)));
export const statoAi = () => ({ attiva: aiAttiva(), pausaFino: pausaAiFino > Date.now() ? new Date(pausaAiFino).toISOString() : null });

export function sveglia() { if (!attivo) giro(); }
async function giro() {
  attivo = true;
  try {
    for (;;) {
      let d = uno(`SELECT id FROM documenti WHERE stato = 'in-coda' ORDER BY id LIMIT 1`), revisione = false;
      if (!d && aiAttiva() && Date.now() >= pausaAiFino) { d = uno(`SELECT id FROM documenti WHERE rivedere = 1 AND stato = 'letto' ORDER BY id LIMIT 1`); revisione = true; }
      if (!d) break;
      try { revisione ? await rivedi(d.id) : await elabora(d.id); } catch (e) {
        console.error('[brain]', d.id, e.message);
        esegui(`UPDATE documenti SET stato = 'errore', errore = ?, rivedere = 0 WHERE id = ?`, String(e.message).slice(0, 300), d.id);
      }
    }
  } finally { attivo = false; }
}
// JG_LAVORI=off: istanza di prova, niente coda né lavori periodici (evita chiamate AI doppie)
if (process.env.JG_LAVORI !== 'off') {
setTimeout(() => { const n = unisciDoppioni().length; if (n) console.log(`[brain] ${n} doppioni tolti dalle schede`); sveglia(); }, 2000).unref();
setInterval(sveglia, 60_000).unref(); // riprende le revisioni AI finita la pausa
}

export async function byteDi(d, brain) {
  if (d.fonte === 'drive') return scaricaDrive(d.org_id, d.rif, d.mime);
  const file = d.fonte === 'locale' ? d.rif : path.join(brain, 'originali', d.percorso);
  if (fs.statSync(file).size > MAX_BYTE) throw new Error('File oltre i 50 MB');
  return fs.readFileSync(file);
}

export async function estrai(buf, ext) {
  if (ext === 'txt' || ext === 'md') return buf.toString('utf8');
  return toMarkdownBytes(buf, ext === 'csv' ? 'csv' : undefined);
}

export const conOrg = id => uno('SELECT d.*, o.slug AS org_slug, o.nome AS org_nome FROM documenti d JOIN organizzazioni o ON o.id = d.org_id WHERE d.id = ?', id);

async function elabora(id) {
  const d = conOrg(id);
  if (!d || d.stato !== 'in-coda') return;
  const brain = cartellaBrain(d.org_slug);
  let buf;
  try { buf = await byteDi(d, brain); } catch (e) {
    if (e.code === 'ENOENT') return esegui(`UPDATE documenti SET stato = 'sparito', sintesi = 'Il file non è più al suo posto.' WHERE id = ?`, id);
    throw e;
  }
  // Doppioni: stesso contenuto già nel brain = un rimando, niente seconda scheda.
  const hash = crypto.createHash('sha1').update(buf).digest('hex');
  const gemello = !d.pif_anno && uno(`SELECT id, titolo FROM documenti WHERE org_id = ? AND hash = ? AND id <> ? AND doppione_di IS NULL AND stato NOT IN ('doppione', 'sparito', 'in-coda') ORDER BY id LIMIT 1`, d.org_id, hash, id);
  if (gemello) {
    if (d.scheda) fs.rmSync(path.join(brain, d.scheda), { force: true });
    esegui(`UPDATE documenti SET stato = 'doppione', hash = ?, doppione_di = ?, scheda = NULL, testo = NULL, rivedere = 0, sintesi = ? WHERE id = ?`,
      hash, gemello.id, `Stesso contenuto di "${gemello.titolo}".`, id);
    if (d.scheda) rigeneraIndice(d.org_slug, d.org_nome);
    return;
  }
  let testo;
  try { testo = await estrai(buf, estensione(d.percorso)); } catch (e) {
    if (e.code === 'needsOcr') // regola del proprietario: nessun OCR esterno per i documenti delle organizzazioni
      return esegui(`UPDATE documenti SET stato = 'scansione', hash = ?, ocr = NULL, sintesi = 'Scansione, testo non letto.' WHERE id = ?`, hash, id);
    esegui('UPDATE documenti SET hash = ? WHERE id = ?', hash, id);
    throw new Error(e.code === 'encrypted' ? 'File protetto da password' : e.code === 'unsupported' ? 'Formato non leggibile' : e.message);
  }
  testo = oscura(testo).slice(0, 100_000);
  if (testo.replace(/\s/g, '').length < 20)
    return esegui(`UPDATE documenti SET stato = 'scansione', hash = ?, ocr = NULL, sintesi = 'Scansione, testo non letto.' WHERE id = ?`, hash, id);
  esegui('UPDATE documenti SET hash = ? WHERE id = ?', hash, id);
  await scriviScheda(d, testo);
}

// Revisione con AI di una scheda fatta a regole: riparte dal testo già estratto, senza rileggere il file.
async function rivedi(id) {
  const d = conOrg(id);
  if (!d?.testo) return esegui('UPDATE documenti SET rivedere = 0 WHERE id = ?', id);
  await scriviScheda(d, d.testo);
}

const SISTEMA = `Ordini i documenti di un'organizzazione non profit nel suo archivio per la progettazione europea.
Rispondi solo con un oggetto JSON:
{"categoria": una tra ${CATEGORIE.map(c => `"${c}"`).join(', ')},
 "titolo": "titolo breve e chiaro del documento, in italiano",
 "description": "una riga sotto gli 85 caratteri che dica cos'è e perché serve",
 "sintesi": "4-6 frasi in italiano su cosa contiene",
 "partner": [{"nome": "nome ufficiale di ogni altra organizzazione che in questo documento è partner o coordinatore di un progetto insieme all'organizzazione dell'archivio, o che propone una collaborazione", "paese": "codice ISO a due lettere, o vuoto"}],
 "fatti": ["fatti utili per scrivere candidature: anni, programma e azione (es. Erasmus+ KA210-VET), ruolo dell'organizzazione, partner e paesi, numeri (partecipanti, budget), risultati, competenze"]}
Categorie: profilo = identità, missione, attività, numeri dell'organizzazione; pif = il PIF (Partner Information Form) dell'organizzazione stessa; esperienza = un progetto svolto o candidato; persone = ruoli e competenze dello staff (anche dai CV, solo ruolo e competenze); partner = organizzazioni partner (PIF di altri enti, lettere); amministrazione = statuto, bilanci, contratti, mandati, accreditamenti, certificati, documenti d'identità; altro = guide, manuali, materiale generico.
Mai codici fiscali, IBAN, numeri di documento, date di nascita, indirizzi email o telefoni nella risposta. Non inventare: se un fatto non c'è nel testo, non scriverlo.`;

// { c: classificazione valida o null, riprova: true se l'AI era al limite (429) e va ritentata più tardi }
async function classificaAi(d, testo) {
  if (!aiAttiva()) return { c: null, riprova: false };
  if (Date.now() < pausaAiFino) return { c: null, riprova: true };
  await dormi(prossimaAi - Date.now());
  const inizio = Date.now();
  let timer;
  try {
    // Una risposta che non arriva non deve fermare la coda: dopo 90 s si va a regole e si riprova più tardi.
    const scade = new Promise((_, ko) => { timer = setTimeout(() => ko(Object.assign(new Error('Gemini non risponde da 90 secondi'), { stato: 429 })), LIMITE_CHIAMATA); });
    const c = validaClassifica(await Promise.race([chiedi({ sistema: SISTEMA, json: true, temperatura: 0.2, veloce: true,
      testo: `Organizzazione: ${d.org_nome}\nFile: ${d.percorso}\n\nTesto:\n${testo.slice(0, 15_000)}` }), scade])); // 15.000 caratteri: meno token per minuto sul piano gratuito
    console.log(`[brain] AI ${d.id} in ${Math.round((Date.now() - inizio) / 1000)} s${c ? '' : ', risposta non valida'}`);
    return { c, riprova: false };
  } catch (e) {
    if (e.stato === 429) { pausaAiFino = Date.now() + PAUSA_429; console.error(`[brain] ${e.message}: schede a regole fino alle`, new Date(pausaAiFino).toLocaleTimeString('it-IT')); }
    else console.error('[brain] AI non riuscita, uso le regole:', e.message);
    return { c: null, riprova: e.stato === 429 };
  } finally { clearTimeout(timer); prossimaAi = Date.now() + PAUSA_TRA_CHIAMATE; }
}

function fonteDi(d) {
  if (d.fonte === 'locale') return { fonte: d.rif, originale: d.rif };
  if (d.fonte === 'drive') return { fonte: d.link || 'Google Drive: ' + d.percorso, originale: d.link ? `[apri su Google Drive](${d.link})` : d.percorso };
  return { fonte: 'originali/' + d.percorso, originale: `[${d.percorso.split('/').pop()}](../originali/${d.percorso.split('/').map(encodeURIComponent).join('/')})` };
}

// Testo di una scansione letto dall'OCR locale: entra nel flusso normale (redazione, scheda, indice).
export async function testoDaOcr(id, { testo, lette, totali }) {
  const d = conOrg(id);
  if (!d || d.stato !== 'scansione') return 'saltato';
  const pulito = oscura(testo || '').slice(0, 100_000);
  if (pulito.replace(/\s/g, '').length < 20) {
    esegui(`UPDATE documenti SET ocr = 'vuoto', sintesi = 'Scansione: l''OCR locale non ha trovato testo.' WHERE id = ?`, id);
    return 'vuoto';
  }
  esegui(`UPDATE documenti SET ocr = 'letto' WHERE id = ?`, id);
  await scriviScheda(d, `[Testo letto con OCR locale${totali > lette ? `: prime ${lette} pagine su ${totali}` : ''}]\n` + pulito);
  return 'letto';
}

// Doppione = stesse parole, stesso nome (a parte "(1)" e "copia") e stessa dimensione: firme, foto e numeri nel nome fanno due documenti.
const improntaDi = (testo, percorso) => { const p = paroleUguali(testo), n = normaNome(percorso); return p && n && crypto.createHash('sha1').update(n + '|' + p).digest('hex'); };
const stessaMisura = (a, b) => a > 0 && b > 0 && Math.abs(a - b) <= 0.02 * Math.max(a, b);
function segnaDoppione(d, gemello) {
  if (d.scheda) fs.rmSync(path.join(cartellaBrain(d.org_slug), d.scheda), { force: true });
  esegui("UPDATE documenti SET stato = 'doppione', doppione_di = ?, scheda = NULL, testo = NULL, rivedere = 0, sintesi = ? WHERE id = ?", gemello.id, `Stesso contenuto di "${gemello.titolo}".`, d.id);
}

// Toglie dalle schede le copie di un documento già letto. Il file resta dov'è, e la riga rimanda a quello tenuto.
// Si tiene la scheda fatta con l'AI, poi la più vecchia. prova: dice cosa farebbe senza farlo.
export function unisciDoppioni({ prova = false } = {}) {
  for (const d of tutti("SELECT id, testo, percorso FROM documenti WHERE stato = 'letto' AND impronta IS NULL AND testo IS NOT NULL")) esegui('UPDATE documenti SET impronta = ? WHERE id = ?', improntaDi(d.testo, d.percorso) || '', d.id);
  const coppie = [], toccati = new Map();
  for (const g of tutti("SELECT org_id, impronta FROM documenti WHERE stato = 'letto' AND impronta <> '' AND pif_anno IS NULL GROUP BY org_id, impronta HAVING count(*) > 1")) {
    const [tieni, ...altri] = tutti("SELECT id, titolo, dimensione FROM documenti WHERE org_id = ? AND impronta = ? AND stato = 'letto' AND pif_anno IS NULL ORDER BY ai DESC, id", g.org_id, g.impronta);
    for (const a of altri.filter(x => stessaMisura(x.dimensione, tieni.dimensione))) {
      const d = conOrg(a.id);
      coppie.push({ org: d.org_nome, tolto: d.percorso, tenuto: tieni.titolo });
      if (!prova) { segnaDoppione(d, tieni); toccati.set(d.org_slug, d.org_nome); }
    }
  }
  for (const [s, n] of toccati) rigeneraIndice(s, n);
  return coppie;
}

async function scriviScheda(d, tutto) {
  // Copia di un documento già letto (in un'altra cartella, o salvata di nuovo): un rimando, niente seconda scheda.
  const impronta = improntaDi(tutto, d.percorso);
  const gemello = impronta && !d.pif_anno && tutti("SELECT id, titolo, dimensione FROM documenti WHERE org_id = ? AND impronta = ? AND id <> ? AND stato = 'letto' ORDER BY ai DESC, id", d.org_id, impronta, d.id)
    .find(x => stessaMisura(x.dimensione, d.dimensione));
  esegui('UPDATE documenti SET impronta = ? WHERE id = ?', impronta || '', d.id);
  if (gemello) { segnaDoppione(d, gemello); if (d.scheda) rigeneraIndice(d.org_slug, d.org_nome); return; }
  // La prima riga "[Testo letto con OCR …]" resta nel testo salvato (serve alle revisioni) e diventa una nota della scheda.
  const nota = tutto.match(/^\[(Testo letto con OCR[^\]]*)\]\n/);
  const testo = nota ? tutto.slice(nota[0].length) : tutto;
  const { c, riprova } = await classificaAi(d, testo);
  const titolo = c?.titolo || titoloDa(d.percorso);
  const categoria = d.categoria === 'pif' ? 'pif' : c?.categoria || categoriaDaNome(d.percorso, d.org_nome); // il PIF resta PIF
  const { fonte, originale } = fonteDi(d);
  const out = c
    ? { description: c.description, sintesi: c.sintesi, md: schedaMd({ titolo, categoria, description: c.description, fonte, originale, sintesi: c.sintesi, fatti: c.fatti, data: oggi(), nota: nota?.[1] }) }
    : schedaSenzaAi({ titolo, categoria, fonte, originale, testo, data: oggi(), nota: nota?.[1] });
  const brain = cartellaBrain(d.org_slug);
  // Nome della scheda: dal titolo; se lo usa un altro documento, si aggiunge un numero.
  let nome = slug(titolo), n = 2;
  while (uno('SELECT 1 FROM documenti WHERE org_id = ? AND scheda = ? AND id <> ?', d.org_id, `${categoria}/${nome}.md`, d.id)) nome = slug(titolo) + '-' + n++;
  const rel = `${categoria}/${nome}.md`;
  if (!uno('SELECT 1 FROM documenti WHERE id = ?', d.id)) return; // eliminato nel frattempo
  fs.mkdirSync(path.join(brain, categoria), { recursive: true });
  fs.writeFileSync(path.join(brain, rel), out.md);
  if (d.scheda && d.scheda !== rel) fs.rmSync(path.join(brain, d.scheda), { force: true }); // una scheda per documento
  esegui(`UPDATE documenti SET stato = 'letto', testo = ?, titolo = coalesce(pif_nome, ?), categoria = ?, sintesi = ?, scheda = ?, errore = NULL, ai = ?, rivedere = ? WHERE id = ?`,
    tutto, titolo, categoria, out.sintesi, rel, c ? 1 : 0, riprova ? 1 : 0, d.id);
  if (c?.partner.length) aggiungiMiei(d.org_id, c.partner, { tipo: 'documento', id: d.id, nome: titolo });
  rigeneraIndice(d.org_slug, d.org_nome);
}

// Il pulsante "Rivedi con AI": segna le schede a regole; la coda le riprende una alla volta.
export function segnaDaRivedere(org) {
  const n = esegui(`UPDATE documenti SET rivedere = 1 WHERE org_id = ? AND stato = 'letto' AND ai = 0 AND testo IS NOT NULL`, org.id).changes;
  sveglia();
  return Number(n);
}

// index.md: una riga per scheda, letta dal frontmatter.
export function rigeneraIndice(slugOrg, nome) {
  const brain = cartellaBrain(slugOrg);
  const righe = [];
  for (const cat of CATEGORIE) {
    const dir = path.join(brain, cat);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.md')).sort()) {
      const desc = fs.readFileSync(path.join(dir, f), 'utf8').match(/^description: "(.*)"$/m)?.[1] || '';
      righe.push(`- [[${cat}/${f.slice(0, -3)}]] · ${desc}`);
    }
  }
  fs.mkdirSync(brain, { recursive: true });
  fs.writeFileSync(path.join(brain, 'index.md'), `# Brain di ${nome}\n\nUna riga per scheda. Aggiornato il ${oggi()}.\n\n${righe.join('\n')}\n`);
}

// Elimina il documento dal brain. Il file originale si cancella solo se era una copia caricata: mai quelli collegati.
export function elimina(org, id) {
  const d = uno('SELECT * FROM documenti WHERE id = ? AND org_id = ?', id, org.id);
  if (!d) return false;
  const brain = cartellaBrain(org.slug);
  if (d.scheda) fs.rmSync(path.join(brain, d.scheda), { force: true });
  if (d.fonte === 'caricato') fs.rmSync(path.join(brain, 'originali', d.percorso), { force: true });
  esegui('DELETE FROM documenti WHERE id = ?', id);
  // I suoi doppioni tornano in coda: uno di loro diventerà il documento principale.
  esegui(`UPDATE documenti SET stato = 'in-coda', doppione_di = NULL WHERE doppione_di = ?`, id);
  rigeneraIndice(org.slug, org.nome);
  sveglia();
  return true;
}

// OCR locale delle scansioni: gira in un suo ciclo, dopo che questo modulo è pronto.
import './ocr.mjs';
