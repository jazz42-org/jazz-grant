// Progetti e candidature: editor per sezione, AI di scrittura, valutatore, budget, esportazione.
import { schema, tutti, uno, esegui, json, daJson, oggi } from '../db.mjs';
import { r, Errore, invia } from '../http.mjs';
import { chiedi, aiAttiva } from '../ai.mjs';
import { aggiungiScadenza } from '../scadenze.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { logoHtml } from './12-logo.mjs';
import { leggiBando } from './20-bandi.mjs';
import { RIF, AZIONI, modulo, azioneDaBando } from '../progetti/moduli.mjs';
import { orgDi, registra } from '../auth.mjs';
import { lavoro } from '../lavori.mjs';
import { trovati, daMemoria, ignora, legaPartner, documentiDi, CODICE_VALIDO } from '../progetti/memoria.mjs';
import { calcolaBudget } from '../progetti/budget.mjs';
import { controlliMeccanici, promptValutazione, leggiValutazioneAI, limiteDi } from '../progetti/valutatore.mjs';

schema(`CREATE TABLE IF NOT EXISTS progetti (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, bando_id TEXT, azione TEXT NOT NULL,
  titolo TEXT NOT NULL, acronimo TEXT,
  stato TEXT DEFAULT 'idea',      -- idea | scrittura | inviato | approvato | respinto | chiuso
  lingua TEXT DEFAULT 'en',       -- en | it
  dati TEXT,                      -- JSON: partner, durata, budget, limiti
  creato TEXT DEFAULT (date('now')), aggiornato TEXT DEFAULT (date('now'))
)`);
schema(`CREATE TABLE IF NOT EXISTS sezioni (
  progetto_id INTEGER NOT NULL, chiave TEXT NOT NULL, testo TEXT DEFAULT '',
  stato TEXT DEFAULT 'bozza',     -- bozza | rivista (vuota = testo vuoto)
  aggiornata TEXT, versioni TEXT, -- JSON: le ultime 10 versioni [{ testo, data }]
  PRIMARY KEY (progetto_id, chiave)
)`);
schema(`CREATE TABLE IF NOT EXISTS valutazioni (
  id INTEGER PRIMARY KEY, progetto_id INTEGER NOT NULL, data TEXT NOT NULL, risultato TEXT
)`);

const STATI = ['idea', 'scrittura', 'inviato', 'approvato', 'respinto', 'chiuso'];
import { linguaCasa, LINGUE_CASA } from '../lingua.mjs';
const LINGUE = { en: 'English', it: 'Italian' };

const leggi = row => row && { ...row, dati: daJson(row.dati, {}) };
const scadenzaDi = id => uno("SELECT data, ora FROM scadenze WHERE progetto_id = ? AND tipo = 'candidatura' ORDER BY data LIMIT 1", id) || null;
function progettoDa(id) {
  const p = leggi(uno('SELECT * FROM progetti WHERE id = ?', +id || 0));
  if (!p) throw new Errore(404, 'Progetto non trovato');
  return p;
}
// Un progetto trovato nella memoria può avere un'azione senza modulo (KA227, KA202): si vede tutto, ma non si scrive la candidatura.
function moduloDi(p) {
  const m = modulo(p.azione);
  if (!m) throw new Errore(409, `Per l'azione ${p.azione} non c'è il modulo di candidatura: si vedono la panoramica, i partner e il rendiconto`);
  return m;
}
const sezioniDi = id => Object.fromEntries(tutti('SELECT * FROM sezioni WHERE progetto_id = ?', id)
  .map(s => [s.chiave, { ...s, versioni: daJson(s.versioni, []) }]));
const bandoDi = id => id ? leggiBando(uno('SELECT * FROM bandi WHERE id = ?', id)) : null;
const orgDiProgetto = p => orgDa(p.org_id);

r('GET', '/api/progetti/moduli', () => ({ anno: RIF.anno, nota: RIF.nota, distance_calculator: RIF.distance_calculator,
  paesi: Object.keys(RIF.supporto_individuale_gioventu.euro_giorno), azioni: AZIONI.map(modulo) }));

// Proposta per /progetti/nuovo?bando=<id>: il bando e l'azione che se ne deduce.
r('GET', '/api/progetti/proposta', ({ query }) => {
  const bando = bandoDi(query.bando);
  if (query.bando && !bando) throw new Errore(404, 'Bando non trovato');
  return { bando, azione: azioneDaBando(bando) };
});

const rendicontoDi = id => { try { return uno('SELECT id, stato FROM rnd_rendiconti WHERE progetto_id = ?', id) || null; } catch { return null; } }; // la tabella è di un altro modulo
const scadenzeDi = p => tutti('SELECT id, titolo, data, ora, tipo, fatta FROM scadenze WHERE progetto_id = ? ORDER BY data', p.id);
const enti = req => { const mie = orgDi(req.utente); return tutti('SELECT id, slug, nome FROM organizzazioni WHERE archiviata = 0 ORDER BY nome').filter(o => !mie || mie.includes(o.id)); };

// Senza ?org= tutti gli enti che chi chiede può vedere.
r('GET', '/api/progetti', ({ req, query }) => {
  const ids = query.org ? [orgDa(query.org).id] : enti(req).map(o => o.id);
  return tutti(`SELECT p.*, o.slug AS org_slug, o.nome AS org FROM progetti p JOIN organizzazioni o ON o.id = p.org_id
    WHERE p.org_id IN (${ids.join(',') || 'NULL'}) ${query.stato ? 'AND p.stato = ?' : ''} ORDER BY p.aggiornato DESC, p.id DESC`, ...(query.stato ? [query.stato] : []))
    .map(x => ({ ...leggi(x), scadenza: scadenzaDi(x.id), prossima: scadenzeDi(x).find(s => !s.fatta && s.data >= oggi()) || null, rendiconto: rendicontoDi(x.id) }));
});

// Progetti che compaiono nei documenti con il loro codice ufficiale e non sono ancora registrati.
r('GET', '/api/progetti/trovati', ({ req }) => { const o = enti(req); return trovati(o.map(x => x.id)).map(t => ({ ...t, ...(({ slug, nome }) => ({ slug, org: nome }))(o.find(x => x.id === t.org_id)) })); });
r('POST', '/api/progetti/trovati', async ({ req, corpo }) => {
  const b = await corpo(), org = orgDa(b.org);
  if (!CODICE_VALIDO.test(b.codice || '')) throw new Errore(400, 'Codice del progetto non valido');
  if (b.ignora) { ignora(org.id, b.codice); return { ok: true }; }
  if (!aiAttiva()) throw new Errore(503, "Per compilare la scheda dai documenti serve l'AI");
  const x = await daMemoria(org, b.codice, { forza: b.forza === true });
  if (x.id) registra(req.utente, 'Progetto preso dalla memoria', `${org.nome}: ${b.codice}`);
  return x;
});

r('POST', '/api/progetti', async ({ corpo }) => {
  const b = await corpo();
  const org = orgDa(b.org);
  const bando = b.bando_id ? bandoDi(b.bando_id) : null;
  if (b.bando_id && !bando) throw new Errore(404, 'Bando non trovato');
  const azione = b.azione || azioneDaBando(bando);
  if (!AZIONI.includes(azione)) throw new Errore(400, `Scegli l'azione: ${AZIONI.join(', ')}`);
  const titolo = (b.titolo || '').trim();
  if (!titolo) throw new Errore(400, 'Il titolo è obbligatorio');
  const lingua = LINGUE[b.lingua] ? b.lingua : 'en';
  const { lastInsertRowid: id } = esegui('INSERT INTO progetti (org_id, bando_id, azione, titolo, acronimo, stato, lingua, dati) VALUES (?,?,?,?,?,?,?,?)',
    org.id, bando?.id || null, azione, titolo, b.acronimo || null, 'idea', lingua, json({ partner: [], durata: null, budget: {}, limiti: {} }));
  const data = bando?.scadenza || (/^\d{4}-\d{2}-\d{2}$/.test(b.scadenza || '') ? b.scadenza : null);
  if (data) aggiungiScadenza({ org_id: org.id, progetto_id: Number(id), bando_id: bando?.id || null, titolo: `Candidatura ${azione}: ${titolo}`,
    data, ora: bando?.scadenza_ora || null, tipo: 'candidatura' });
  return { id: Number(id) };
});

r('GET', '/api/progetti/:id', ({ params }) => {
  const p = progettoDa(params.id);
  const ultima = uno('SELECT * FROM valutazioni WHERE progetto_id = ? ORDER BY id DESC LIMIT 1', p.id);
  return {
    ...p, org: orgDiProgetto(p).nome, org_slug: orgDiProgetto(p).slug, scadenze: scadenzeDi(p), rendiconto: rendicontoDi(p.id), documenti: p.dati.codice ? documentiDi(p.org_id, p.dati.codice) : [],
    scadenza: scadenzaDi(p.id), modulo: modulo(p.azione), sezioni: sezioniDi(p.id), bando: bandoDi(p.bando_id),
    budget: calcolaBudget(p.azione, p.dati.budget || {}), valutazione: ultima ? { data: ultima.data, ...daJson(ultima.risultato, {}) } : null,
  };
});

r('PATCH', '/api/progetti/:id', async ({ params, corpo }) => {
  const p = progettoDa(params.id), b = await corpo();
  const set = [], val = [];
  if ('titolo' in b) { if (!String(b.titolo).trim()) throw new Errore(400, 'Il titolo è obbligatorio'); set.push('titolo = ?'); val.push(String(b.titolo).trim()); }
  if ('acronimo' in b) { set.push('acronimo = ?'); val.push(b.acronimo || null); }
  if ('stato' in b) { if (!STATI.includes(b.stato)) throw new Errore(400, 'Stato non valido'); set.push('stato = ?'); val.push(b.stato); }
  if ('lingua' in b) { if (!LINGUE[b.lingua]) throw new Errore(400, 'Lingua non valida'); set.push('lingua = ?'); val.push(b.lingua); }
  if ('dati' in b) { set.push('dati = ?'); val.push(json({ ...p.dati, ...b.dati })); }
  if (set.length) esegui(`UPDATE progetti SET ${set.join(', ')}, aggiornato = date('now') WHERE id = ?`, ...val, p.id);
  legaPartner(progettoDa(p.id));
  return { ok: true };
});

r('DELETE', '/api/progetti/:id', ({ params }) => {
  const p = progettoDa(params.id);
  for (const t of ['sezioni', 'valutazioni', 'scadenze']) esegui(`DELETE FROM ${t} WHERE progetto_id = ?`, p.id);
  // il rendiconto collegato va via col progetto (le tabelle rnd_* esistono se il modulo rendiconto è caricato)
  try { esegui('DELETE FROM rnd_rendiconti WHERE progetto_id = ?', p.id); } catch {}
  esegui('DELETE FROM progetti WHERE id = ?', p.id);
  legaPartner({ ...p, eliminato: true });
  return { ok: true };
});

// Salva il testo di una sezione; la versione precedente va nello storico (ultime 10).
r('PUT', '/api/progetti/:id/sezioni/:chiave', async ({ params, corpo }) => {
  const p = progettoDa(params.id), b = await corpo();
  if (!moduloDi(p).sezioni.some(s => s.chiave === params.chiave)) throw new Errore(404, 'Sezione non prevista per questa azione');
  const prima = sezioniDi(p.id)[params.chiave];
  const testo = typeof b.testo === 'string' ? b.testo : prima?.testo || '';
  const stato = b.stato === 'rivista' ? 'rivista' : 'bozza';
  let versioni = prima?.versioni || [];
  if (prima && prima.testo && prima.testo !== testo) versioni = [{ testo: prima.testo, data: prima.aggiornata }, ...versioni].slice(0, 10);
  esegui(`INSERT INTO sezioni (progetto_id, chiave, testo, stato, aggiornata, versioni) VALUES (?,?,?,?,?,?)
    ON CONFLICT(progetto_id, chiave) DO UPDATE SET testo = excluded.testo, stato = excluded.stato, aggiornata = excluded.aggiornata, versioni = excluded.versioni`,
    p.id, params.chiave, testo, stato, new Date().toISOString().slice(0, 16).replace('T', ' '), json(versioni));
  if (p.stato === 'idea' && testo.trim()) esegui("UPDATE progetti SET stato = 'scrittura' WHERE id = ?", p.id);
  esegui("UPDATE progetti SET aggiornato = date('now') WHERE id = ?", p.id);
  return sezioniDi(p.id)[params.chiave];
});

const taglia = (s, max) => (s && s.length > max ? s.slice(0, max) + ' […]' : s || '');
const pulisci = s => String(s || '').replace(/^```\w*\n?|\n?```$/g, '').trim();

// AI per sezione: bozza | migliora | accorcia | traduci. Restituisce il testo proposto, non salva: decide la persona.
r('POST', '/api/progetti/:id/sezioni/:chiave/ai', async ({ params, corpo }) => {
  const p = progettoDa(params.id), { azione, testo: attuale } = await corpo();
  const mod = moduloDi(p), sez = mod.sezioni.find(s => s.chiave === params.chiave);
  if (!sez) throw new Errore(404, 'Sezione non prevista per questa azione');
  if (!['bozza', 'migliora', 'accorcia', 'traduci'].includes(azione)) throw new Errore(400, 'Azione AI sconosciuta');
  const testo = typeof attuale === 'string' ? attuale : sezioniDi(p.id)[sez.chiave]?.testo || '';
  const limite = limiteDi(p, sez);
  if (azione !== 'bozza' && !testo.trim()) throw new Errore(400, 'La sezione è vuota: scrivi o genera prima una bozza.');
  if (azione === 'accorcia' && !limite) throw new Errore(400, 'Imposta prima il limite di caratteri della sezione.');
  if (!aiAttiva()) throw new Errore(503, 'AI non configurata: aggiungi la chiave di un fornitore AI in Impostazioni, Integrazioni. Puoi scrivere la sezione a mano.');
  const lingua = LINGUE[p.lingua] || 'English';
  const regoleLim = limite ? `Hard limit: ${limite} characters including spaces.` : '';
  const sistema = `You are an experienced Erasmus+ project writer. You write in plain, concrete ${lingua} for expert assessors: specific activities, numbers, roles and results; no buzzwords, no headings in markdown, no invented facts. If information is missing, write [TO COMPLETE: what is missing] instead of inventing it.`;
  let prompt;
  if (azione === 'bozza') {
    const org = orgDiProgetto(p), bando = bandoDi(p.bando_id);
    const altre = mod.sezioni.filter(s => s.chiave !== sez.chiave).map(s => [s, sezioniDi(p.id)[s.chiave]?.testo])
      .filter(([, t]) => t?.trim()).map(([s, t]) => `### ${s.titolo_en}\n${taglia(t, 1500)}`).join('\n\n');
    prompt = `Write the section "${sez.titolo_en}" of an Erasmus+ ${p.azione} (${mod.nome_en}) application, in ${lingua}. ${regoleLim}
Guiding questions from the Programme Guide 2027 (answer all of them):
${sez.domande.map(q => '- ' + q).join('\n')}

Project: ${p.titolo}${p.acronimo ? ` (${p.acronimo})` : ''}, duration ${p.dati.durata || '[TO COMPLETE]'} months.
Partners: ${(p.dati.partner || []).map(x => `${x.nome} (${x.paese || '?'})${x.ruolo ? ': ' + x.ruolo : ''}`).join('; ') || '[TO COMPLETE]'}.
${bando ? `Call: ${bando.titolo} (${bando.azione || ''}). ${taglia(bando.descrizione, 3000)}` : ''}

Applicant organisation (facts you may use):
${await contestoOrg(org, sez.domande.join(' '))}

Sections already written (stay consistent with them):
${altre || '(none yet)'}

Return only the section text.`;
  } else if (azione === 'migliora') {
    prompt = `Improve this section "${sez.titolo_en}" of an Erasmus+ ${p.azione} application so it answers the guiding questions better, in ${lingua}. Keep every fact; do not add new facts. ${regoleLim}
Guiding questions:\n${sez.domande.map(q => '- ' + q).join('\n')}\n\nText:\n${testo}\n\nReturn only the improved text.`;
  } else if (azione === 'accorcia') {
    prompt = `Shorten this text to at most ${limite} characters including spaces (now ${testo.length}), in ${lingua}. Keep the facts that answer the assessor's questions; cut repetition first.\n\nText:\n${testo}\n\nReturn only the shortened text.`;
  } else {
    prompt = `Translate this Erasmus+ application text into ${LINGUE_CASA[linguaCasa()][2]} so the author can proofread it. Keep the meaning exact, keep names and numbers.\n\nText:\n${testo}\n\nReturn only the translation.`;
  }
  const out = pulisci(await chiedi({ sistema, testo: prompt, temperatura: azione === 'traduci' ? 0.1 : 0.5 }));
  if (!out) throw new Errore(502, 'L\'AI ha risposto vuoto: riprova.');
  const avviso = limite && azione !== 'traduci' && out.length > limite ? `Il testo proposto supera ancora il limite (${out.length} su ${limite}).` : null;
  return { testo: out, azione, avviso };
});

// Valutatore: controlli meccanici sempre, punteggio simulato per criterio se l'AI è attiva.
r('POST', '/api/progetti/:id/valuta', async ({ params }) => {
  const p = progettoDa(params.id), mod = moduloDi(p), sezioni = sezioniDi(p.id), org = orgDiProgetto(p);
  const risultato = { ...controlliMeccanici(p, mod, sezioni, org), ai: null, ai_errore: null };
  if (!aiAttiva()) risultato.ai_errore = 'AI non configurata: qui sotto ci sono solo i controlli meccanici. Per il punteggio simulato aggiungi la chiave di un fornitore AI in Impostazioni, Integrazioni.';
  else {
    try {
      const { sistema, testo } = promptValutazione(p, mod, sezioni, await contestoOrg(org));
      risultato.ai = leggiValutazioneAI(await chiedi({ sistema, testo, json: true, temperatura: 0.2 }), mod);
      for (const t of risultato.ai.incoerenze) risultato.problemi.push({ tipo: 'incoerenza', gravita: 'avviso', testo: t });
      for (const c of risultato.ai.criteri) if (c.punteggio != null && !c.sopra_soglia) {
        const def = mod.criteri.find(x => x.chiave === c.chiave);
        risultato.problemi.push({ tipo: 'criterio', gravita: 'blocca', criterio: c.chiave, testo: `"${def.titolo}" sotto soglia nel punteggio simulato: ${c.punteggio} su ${def.max}, minimo ${def.minimo}.` });
      }
    } catch (e) { risultato.ai_errore = e.message; }
  }
  esegui('INSERT INTO valutazioni (progetto_id, data, risultato) VALUES (?,?,?)', p.id, oggi(), json(risultato));
  return { data: oggi(), ...risultato };
});

// Esporta la candidatura: una pagina con tutte le sezioni, da stampare o incollare nel modulo ufficiale.
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
r('GET', '/api/progetti/:id/esporta', ({ params, query, res }) => {
  const p = progettoDa(params.id), mod = moduloDi(p), sezioni = sezioniDi(p.id);
  const testa = `${p.titolo}${p.acronimo ? ` (${p.acronimo})` : ''}`;
  const meta = [`${p.azione} ${mod.nome_en}`, p.dati.durata && `${p.dati.durata} mesi`, `esportato il ${oggi()}`].filter(Boolean).join(', ');
  if (query.formato === 'md') {
    const md = `# ${testa}\n\n${meta}\n\n` + mod.sezioni.map(s => `## ${s.titolo_en}\n\n${(sezioni[s.chiave]?.testo || '').trim() || '_(vuota)_'}\n`).join('\n');
    res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8', 'content-disposition': `attachment; filename="${p.azione}-${p.id}.md"` });
    return res.end(md);
  }
  const corpoHtml = mod.sezioni.map(s => {
    const t = (sezioni[s.chiave]?.testo || '').trim(), lim = limiteDi(p, s);
    return `<section><h2>${esc(s.titolo_en)}</h2><p class="meta">${t.length} caratteri${lim ? ` su ${esc(lim)}` : ''}</p>${t ? t.split(/\n{2,}/).map(x => `<p>${esc(x).replace(/\n/g, '<br>')}</p>`).join('') : '<p><em>Sezione vuota</em></p>'}</section>`;
  }).join('');
  invia(res, 200, `<!doctype html><html lang="${p.lingua}"><head><meta charset="utf-8"><title>${esc(testa)}</title>
<style>body{font:16px/1.6 Georgia,serif;max-width:46rem;margin:3rem auto;padding:0 1.5rem}h1{font-size:1.6rem}h2{font-size:1.15rem;margin-top:2.2rem}.meta{opacity:.65;font-size:.85rem}section{break-inside:avoid-page}</style>
</head><body>${logoHtml(orgDiProgetto(p))}<h1>${esc(testa)}</h1><p class="meta">${esc(meta)}</p>${corpoHtml}</body></html>`, 'text/html; charset=utf-8');
});

// I progetti già registrati prima di "I miei partner" entrano da soli; poi ci pensa ogni modifica.
lavoro('Partner dai progetti', 24 * 60, () => { for (const p of tutti('SELECT * FROM progetti')) legaPartner(leggi(p)); });
