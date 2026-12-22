// Doppioni tra la cartella del computer (fonte 'locale') e Google Drive (fonte 'drive'): stesso documento, byte diversi
// (un Word sul PC e un Google Doc o un .docx su Drive), quindi lo sha1 non li vede. Si confrontano nome e testo.
// Per ogni coppia certa resta il documento di Drive; il locale diventa un rimando, come i doppioni sha1 di ingest.mjs.
// Uso: node server/brain/doppioni.mjs --db <file> --dati <cartella> [--applica]   (senza --applica è solo una prova)
import fs from 'node:fs';
import path from 'node:path';

const cli = process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename;
const arg = n => { const i = process.argv.indexOf(n); return i > 0 ? process.argv[i + 1] : undefined; };
if (cli) {
  if (!arg('--db') || !arg('--dati')) { console.error('Uso: node server/brain/doppioni.mjs --db <file> --dati <cartella> [--applica]'); process.exit(2); }
  // db.mjs legge l'ambiente quando si carica: va impostato prima dell'import
  process.env.JG_DB = path.resolve(arg('--db'));
  process.env.JG_DATI = path.resolve(arg('--dati'));
  process.env.JG_LAVORI = 'off'; // niente coda né OCR in questo processo
}
const { db, tutti, uno, esegui } = await import('../db.mjs');
const { cartellaBrain, rigeneraIndice } = await import('./ingest.mjs');

// Certo: testo quasi identico, oppure stesso nome e testo locale tutto dentro quello di Drive (Drive è la versione estesa,
// il locale non ha nulla in più). Una bozza con anche una sola frase sua resta fuori: finisce tra gli incerti.
export const SOGLIE = { testo: 0.9, contenuto: 0.97, incertoNome: 0.3, incertoTesto: 0.6 };

import { normaNome } from './regole.mjs';
export { normaNome };

// Shingle di 5 parole, come numeri (FNV-1a 32 bit) per stare leggeri in memoria.
export function shingle(testo, k = 5) {
  const p = String(testo || '').replace(/^\[Testo letto con OCR[^\]]*\]\n/, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
  const s = new Set();
  for (let i = 0; i + k <= p.length; i++) {
    let h = 0x811c9dc5;
    for (const c of p.slice(i, i + k).join(' ')) h = Math.imul(h ^ c.charCodeAt(0), 0x01000193) >>> 0;
    s.add(h);
  }
  if (!s.size && p.length) s.add(p.join(' ').length); // testi sotto le 5 parole: quasi mai, basta non dividere per zero
  return s;
}

const documenti = (org, fonte) => tutti(`SELECT id, percorso, titolo, stato, testo, scheda, dimensione, ai, doppione_di FROM documenti
  WHERE org_id = ? AND fonte = ? AND stato NOT IN ('doppione', 'sparito', 'in-coda')`, org, fonte);

// { certe: [{ locale, drive, motivo, sim }], incerte: [...] } per un'organizzazione. Nessuna scrittura.
export function trovaDoppioni(orgId) {
  const certe = [], incerte = [];
  // 1. Drive già segnati doppioni sha1 di un locale: stesso contenuto, si inverte il verso.
  // Dopo l'inversione quei Drive avranno il testo del locale: entrano subito tra i candidati (un solo Drive per locale).
  const giaFatti = new Set(), invertiti = [];
  for (const r of tutti(`SELECT d.id, d.percorso, d.dimensione, l.id AS locale, l.percorso AS pl, l.testo FROM documenti d
      JOIN documenti l ON l.id = d.doppione_di WHERE d.org_id = ? AND d.fonte = 'drive' AND d.stato = 'doppione'
      AND l.fonte = 'locale' AND l.stato <> 'doppione' ORDER BY d.id`, orgId)) {
    if (giaFatti.has(r.locale)) continue;
    giaFatti.add(r.locale);
    certe.push({ locale: { id: r.locale, percorso: r.pl }, drive: { id: r.id, percorso: r.percorso }, motivo: 'sha1', sim: 1 });
    invertiti.push(r);
  }

  const locali = documenti(orgId, 'locale').filter(d => !giaFatti.has(d.id));
  const drive = [...documenti(orgId, 'drive'), ...invertiti];
  const perNome = new Map();
  for (const d of drive) { d.nome = normaNome(d.percorso); if (d.nome) perNome.set(d.nome, [...(perNome.get(d.nome) || []), d]); }

  // Indice inverso shingle -> documenti Drive; gli shingle comuni a troppi documenti (moduli, intestazioni) non contano.
  const indice = new Map();
  for (const d of drive) if (d.testo) { d.sh = shingle(d.testo); for (const h of d.sh) { const v = indice.get(h); v ? v.push(d) : indice.set(h, [d]); } }

  for (const l of locali) {
    l.nome = normaNome(l.percorso);
    const omonimi = l.nome ? perNome.get(l.nome) || [] : [];
    let best = null;
    if (l.testo) {
      const sh = shingle(l.testo), comuni = new Map();
      for (const h of sh) { const v = indice.get(h); if (v && v.length <= 30) for (const d of v) comuni.set(d, (comuni.get(d) || 0) + 1); }
      for (const d of omonimi) if (d.sh && !comuni.has(d)) comuni.set(d, 0);
      for (const [d, n] of comuni) {
        const sim = n / (sh.size + d.sh.size - n), dentro = n / sh.size;
        const stesso = d.nome === l.nome;
        // a parità di somiglianza vince l'omonimo
        if (!best || sim > best.sim || (sim === best.sim && stesso && !best.stesso)) best = { d, sim, stesso, dentro };
      }
    }
    const coppia = (d, motivo, sim) => ({ locale: { id: l.id, percorso: l.percorso }, drive: { id: d.id, percorso: d.percorso }, motivo, sim: Math.round(sim * 1000) / 1000 });
    if (best && (best.sim >= SOGLIE.testo || (best.stesso && best.dentro >= SOGLIE.contenuto))) {
      certe.push(coppia(best.d, best.stesso ? 'nome e testo' : 'testo', best.sim)); continue;
    }
    if (best && (best.stesso ? best.sim >= SOGLIE.incertoNome : best.sim >= SOGLIE.incertoTesto)) {
      incerte.push(coppia(best.d, best.stesso ? 'stesso nome, testo diverso' : 'testo simile, nome diverso', best.sim)); continue;
    }
    // Senza testo da confrontare (immagini, video, scansioni, file non letti): stesso nome e stessa dimensione in byte.
    const senzaTesto = omonimi.filter(d => !l.testo || !d.testo);
    const gemello = senzaTesto.find(d => l.dimensione > 0 && d.dimensione === l.dimensione);
    if (gemello) certe.push(coppia(gemello, 'nome e dimensione', 1));
    else if (senzaTesto.length && (l.testo || senzaTesto.some(d => d.testo))) incerte.push(coppia(senzaTesto[0], 'stesso nome, dimensione diversa, testo solo da una parte', 0));
  }
  return { certe, incerte };
}

const fonteDrive = d => ({ fonte: d.link || 'Google Drive: ' + d.percorso, originale: d.link ? `[apri su Google Drive](${d.link})` : d.percorso });
const virgolette = s => '"' + String(s).replace(/"/g, "'").replace(/\s+/g, ' ') + '"';

// Unisce una coppia: prima porta sul Drive quello che ha solo il locale (testo, scheda AI), poi segna il locale doppione.
function unisciCoppia(brain, lId, dId) {
  const l = uno('SELECT * FROM documenti WHERE id = ?', lId);
  let d = uno('SELECT * FROM documenti WHERE id = ?', dId);
  if (d?.stato === 'doppione' && d.doppione_di && d.doppione_di !== lId) d = uno('SELECT * FROM documenti WHERE id = ?', d.doppione_di); // niente catene
  if (!l || !d || d.fonte !== 'drive' || l.stato === 'doppione') return null;
  const daSpostare = l.stato === 'letto' && l.scheda && (d.stato !== 'letto' || !d.scheda || (l.ai && !d.ai));
  if (daSpostare) {
    // la scheda resta con il suo nome; cambia solo la fonte, che ora è Drive
    const file = path.join(brain, l.scheda);
    if (fs.existsSync(file)) {
      const { fonte, originale } = fonteDrive(d);
      fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^fonte: .*$/m, () => `fonte: ${virgolette(fonte)}`)
        .replace(/^Originale: .*$/m, () => `Originale: ${originale}`));
    }
    if (d.scheda && d.scheda !== l.scheda) fs.rmSync(path.join(brain, d.scheda), { force: true });
    esegui(`UPDATE documenti SET stato = 'letto', testo = COALESCE(?, testo), titolo = ?, categoria = ?, sintesi = ?, scheda = ?, ai = ?,
      rivedere = ?, ocr = COALESCE(?, ocr), errore = NULL, doppione_di = NULL WHERE id = ?`,
      d.testo && d.stato === 'letto' ? null : l.testo, l.titolo, l.categoria, l.sintesi, l.scheda, l.ai, l.rivedere, l.ocr, d.id);
  } else if (l.scheda) fs.rmSync(path.join(brain, l.scheda), { force: true });
  const titolo = daSpostare ? l.titolo : d.titolo;
  esegui(`UPDATE documenti SET stato = 'doppione', doppione_di = ?, scheda = NULL, testo = NULL, rivedere = 0, sintesi = ? WHERE id = ?`,
    d.id, `Stesso documento di "${titolo}" su Google Drive.`, l.id);
  // chi rimandava al locale ora rimanda al Drive: niente catene
  esegui('UPDATE documenti SET doppione_di = ? WHERE doppione_di = ? AND id <> ?', d.id, l.id, d.id);
  return { spostato: !!daSpostare };
}

// Applica le coppie certe di un'organizzazione in una transazione, poi rigenera l'indice.
export function unisci(org, certe) {
  const brain = cartellaBrain(org.slug);
  let unite = 0, spostate = 0;
  db.exec('BEGIN');
  try {
    for (const c of certe) { const r = unisciCoppia(brain, c.locale.id, c.drive.id); if (r) { unite++; if (r.spostato) spostate++; } }
    db.exec('COMMIT');
  } catch (e) { db.exec('ROLLBACK'); throw e; }
  rigeneraIndice(org.slug, org.nome);
  return { unite, spostate };
}

if (cli) {
  const applica = process.argv.includes('--applica');
  const letti = () => uno(`SELECT count(*) AS n FROM documenti WHERE stato = 'letto'`).n;
  const prima = letti();
  for (const org of tutti('SELECT id, slug, nome FROM organizzazioni ORDER BY id')) {
    const { certe, incerte } = trovaDoppioni(org.id);
    if (!certe.length && !incerte.length) continue;
    const perMotivo = certe.reduce((m, c) => ({ ...m, [c.motivo]: (m[c.motivo] || 0) + 1 }), {});
    console.log(`\n== ${org.nome} (${org.slug}): ${certe.length} coppie certe ${JSON.stringify(perMotivo)}, ${incerte.length} casi incerti`);
    for (const c of certe) console.log(`  UNIRE [${c.motivo} ${c.sim}] #${c.locale.id} ${c.locale.percorso}\n      -> #${c.drive.id} ${c.drive.percorso}`);
    for (const c of incerte) console.log(`  INCERTO [${c.motivo} ${c.sim}] #${c.locale.id} ${c.locale.percorso}\n      ?> #${c.drive.id} ${c.drive.percorso}`);
    if (applica) console.log('  applicato:', unisci(org, certe));
  }
  console.log(`\nDocumenti 'letto': ${prima}${applica ? ` prima, ${letti()} dopo` : ''}. ${applica ? 'Scritto.' : 'Prova: nulla è stato scritto (aggiungi --applica).'}`);
}
