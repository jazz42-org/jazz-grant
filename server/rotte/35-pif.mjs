// PIF dell'organizzazione: sezioni modificabili in inglese e in italiano, bozza dell'AI dal brain, pagina da stampare.
// Un PIF già pronto si carica tra i documenti con ?categoria=pif (30-brain.mjs).
import { schema, tutti, uno, esegui, json, daJson, oggi } from '../db.mjs';
import { r, Errore, invia } from '../http.mjs';
import { chiedi, aiAttiva } from '../ai.mjs';
import { oscura } from '../brain/regole.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { pifDi, nomeFile } from '../brain/pif-ente.mjs';
import { conFile, bytes } from '../allegati-posta.mjs';
import { anteprima } from '../anteprima.mjs';
import { SEZIONI, LINGUE, MANCA, sezioniFisse, promptPif, controllaPif, senzaPifAltrui, citate, senzaCitazioni } from '../brain/pif.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { logoHtml } from './12-logo.mjs';

schema(`CREATE TABLE IF NOT EXISTS pif (
  org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE, lingua TEXT NOT NULL, chiave TEXT NOT NULL,
  testo TEXT DEFAULT '', stato TEXT DEFAULT 'bozza', -- bozza | rivista
  aggiornata TEXT, versioni TEXT,                    -- JSON: le ultime 10 versioni [{ testo, data }]
  PRIMARY KEY (org_id, lingua, chiave)
)`);

const linguaDa = l => { if (!Object.hasOwn(LINGUE, l || 'en')) throw new Errore(400, 'Lingua: en o it'); return l || 'en'; };
const salvate = (org, lingua) => Object.fromEntries(tutti('SELECT * FROM pif WHERE org_id = ? AND lingua = ?', org.id, lingua).map(s => [s.chiave, { ...s, versioni: daJson(s.versioni, []) }]));

function salva(org, lingua, chiave, testo, stato) {
  const prima = salvate(org, lingua)[chiave];
  let versioni = prima?.versioni || [];
  if (prima?.testo && prima.testo !== testo) versioni = [{ testo: prima.testo, data: prima.aggiornata }, ...versioni].slice(0, 10);
  esegui('INSERT OR REPLACE INTO pif (org_id, lingua, chiave, testo, stato, aggiornata, versioni) VALUES (?, ?, ?, ?, ?, ?, ?)',
    org.id, lingua, chiave, testo, stato, new Date().toISOString().slice(0, 16).replace('T', ' '), json(versioni));
}

const nomeScheda = d => d.scheda?.replace(/\.md$/, '');

function leggi(o, lingua) {
  const s = salvate(o, lingua);
  const sezioni = SEZIONI.map(({ ai, ...x }) => ({ ...x, testo: s[x.chiave]?.testo || '', stato: s[x.chiave]?.stato || 'bozza', aggiornata: s[x.chiave]?.aggiornata || null, versioni: s[x.chiave]?.versioni || [] }));
  const schede = [...new Set(sezioni.flatMap(x => citate(x.testo)))];
  const fonti = Object.fromEntries(tutti('SELECT id, titolo, scheda FROM documenti WHERE org_id = ? AND scheda IN (SELECT value FROM json_each(?))', o.id, json(schede.map(n => n + '.md')))
    .map(d => [nomeScheda(d), { id: d.id, titolo: d.titolo }]));
  return { lingua, sezioni, fonti, ai: aiAttiva(), annoCorrente: Number(oggi().slice(0, 4)),
    caricati: pifDi(o).map(d => ({ id: d.id, titolo: d.titolo, file: nomeFile(d), anno: d.anno, stimato: d.stimato, attuale: d.attuale, stato: d.stato, fonte: d.fonte, apribile: conFile(d) })) };
}

r('GET', '/api/organizzazioni/:id/pif', ({ params, query }) => leggi(orgDa(params.id), linguaDa(query.lingua)));

const pifDa = p => { const d = pifDi(orgDa(p.id)).find(x => x.id === Number(p.doc)); if (!d) throw new Errore(404, 'PIF non trovato'); return d; };
r('GET', '/api/organizzazioni/:id/pif/file/:doc', async ({ params, res }) => {
  const d = pifDa(params);
  let buf; try { buf = await bytes(d); } catch (e) { console.error('[pif]', d.id, e.message); throw new Errore(409, "Il file non si apre: in JazzGrant c'è solo il testo"); }
  res.writeHead(200, { 'content-type': 'application/octet-stream', 'x-content-type-options': 'nosniff', 'cache-control': 'no-store', 'content-disposition': `attachment; filename*=UTF-8''${encodeURIComponent(nomeFile(d))}` });
  res.end(buf);
});
r('GET', '/api/organizzazioni/:id/pif/file/:doc/anteprima', ({ params }) => {
  const d = pifDa(params);
  return anteprima(`d${d.id}-${d.modificato}-${d.dimensione}`, () => bytes(d), d.percorso).catch(e => { console.error('[anteprima]', e.message); throw new Errore(422, "Di questo file non si può mostrare l'anteprima"); });
});

r('PUT', '/api/organizzazioni/:id/pif/:chiave', async ({ params, query, corpo }) => {
  const o = orgDa(params.id), lingua = linguaDa(query.lingua), b = await corpo();
  if (!SEZIONI.some(s => s.chiave === params.chiave)) throw new Errore(404, 'Sezione sconosciuta');
  if (typeof b.testo !== 'string') throw new Errore(400, 'Manca il testo');
  salva(o, lingua, params.chiave, b.testo.slice(0, 20_000), b.stato === 'rivista' ? 'rivista' : 'bozza');
  return leggi(o, lingua);
});

// Il materiale per l'AI, con i dati sensibili già tolti: anagrafica, schede del brain, i suoi ultimi 3 PIF e i progetti conclusi in JazzGrant.
async function fonti(o, suoi) {
  const progetti = tutti("SELECT id, azione, titolo, acronimo, stato, creato FROM progetti WHERE org_id = ? AND stato IN ('approvato', 'chiuso')", o.id)
    .map(p => `--- Scheda progetto/${p.id} ---\n${p.azione}, ${p.titolo}${p.acronimo ? ` (${p.acronimo})` : ''}, stato in JazzGrant: ${p.stato}`);
  return oscura([senzaPifAltrui('--- Scheda anagrafica ---\n' + await contestoOrg(o, 'profilo missione attività destinatari competenze staff formazione accreditamento certificazione rete'), o.slug),
    senzaPifAltrui(await contestoOrg(o, 'progetto Erasmus KA210 KA220 KA122 KA152 coordinatore partner approvato finanziato convenzione risultati'), o.slug),
    ...suoi.slice(0, 3).map(d => `--- Scheda ${nomeScheda(d)} ---\n${d.testo.slice(0, 8000)}`), ...progetti].join('\n\n'));
}

// Bozza di tutte le sezioni in una sola chiamata. Quelle segnate come riviste non si toccano; le altre vanno nello storico.
r('POST', '/api/organizzazioni/:id/pif/genera', async ({ params, corpo }) => {
  const o = orgDa(params.id), lingua = linguaDa((await corpo()).lingua);
  const suoi = pifDi(o).filter(d => d.stato === 'letto' && d.testo && d.scheda), pif = suoi[0];
  const nuove = { ...Object.fromEntries(SEZIONI.map(s => [s.chiave, MANCA])), ...sezioniFisse(o, lingua, pif && { nome: nomeScheda(pif), testo: oscura(pif.testo) }) };
  if (aiAttiva()) {
    const contesto = await fonti(o, suoi);
    let risposta;
    try { risposta = await chiedi({ ...promptPif(o, lingua, contesto), json: true, temperatura: 0.2 }); }
    catch (e) { if (e.stato) throw e; throw new Errore(502, "L'AI non ha risposto in modo leggibile: riprova"); }
    const controllate = controllaPif(risposta, contesto);
    if (!controllate) throw new Errore(502, "L'AI ha risposto in un formato inatteso: riprova");
    Object.assign(nuove, controllate);
  }
  const prima = salvate(o, lingua); // dopo l'AI: chi ha segnato una sezione come rivista nel frattempo non la perde
  const tenute = SEZIONI.filter(s => prima[s.chiave]?.stato === 'rivista' && prima[s.chiave].testo.trim()).map(s => s.chiave);
  for (const s of SEZIONI) if (!tenute.includes(s.chiave)) salva(o, lingua, s.chiave, nuove[s.chiave], 'bozza');
  return { ...leggi(o, lingua), tenute };
});

const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
r('GET', '/api/organizzazioni/:id/pif/esporta', ({ params, query, res }) => {
  const o = orgDa(params.id), lingua = linguaDa(query.lingua), { sezioni } = leggi(o, lingua);
  const testo = t => esc(senzaCitazioni(t).trim() || MANCA).replace(/\[TO COMPLETE[^\]]*\]/g, '<mark>$&</mark>')
    .split(/\n{2,}/).map(p => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  invia(res, 200, `<!doctype html><html lang="${lingua}"><head><meta charset="utf-8"><title>PIF ${esc(o.nome)}</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:46rem;margin:3rem auto;padding:0 1.5rem}h1{font-size:1.6rem}h2{font-size:1.15rem;margin-top:2rem}.meta{opacity:.65;font-size:.85rem}p{overflow-wrap:anywhere}h2{break-after:avoid}</style>
</head><body>${logoHtml(o)}<h1>Partner Information Form: ${esc(o.nome)}</h1><p class="meta">${oggi()}</p>${sezioni.map(s => `<section><h2>${esc(s[lingua])}</h2>${testo(s.testo)}</section>`).join('')}</body></html>`, 'text/html; charset=utf-8');
});
