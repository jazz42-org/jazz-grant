// Brain dell'organizzazione: documenti (caricati, cartelle collegate, Google Drive), schede, profilo rapido dal sito o dai documenti.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { tutti, uno, esegui } from '../db.mjs';
import { r, Errore } from '../http.mjs';
import { apriPubblico } from '../rete.mjs';
import { chiedi, aiAttiva } from '../ai.mjs';
import { orgDi, authAttiva } from '../auth.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { salva, elimina, percorsoSicuro, cartellaBrain, scansionaCartella, segnaDaRivedere, statoAi } from '../brain/ingest.mjs';
import { importaCartella, importaCondivisi, avanzamento, togliFonte } from '../brain/drive.mjs';
import { contestoOrg } from '../brain/contesto.mjs';
import { aggiornaPifNelleBozze } from '../allegati-posta.mjs';
import { pifDi, annoPif } from '../brain/pif-ente.mjs';
import { TESTO, IMMAGINI, MAX_BYTE, estensione, tipoDi, oscura, testoHtml, validaProposta, taglia, parole } from '../brain/regole.mjs';

// Le cartelle del computer si collegano solo quando JazzGrant gira sul computer di chi lo usa, non su un server.
const inLocale = () => !process.argv.includes('--produzione') && process.env.NODE_ENV !== 'production';

// L'elenco lascia fuori i file solo registrati (video, immagini, archivi): stanno nel riepilogo.
r('GET', '/api/organizzazioni/:id/documenti', ({ params, query }) => {
  const o = orgDa(params.id);
  return tutti(`SELECT id, percorso, titolo, categoria, substr(sintesi, 1, 240) AS sintesi, stato, scheda, errore, creato, fonte, ai, rivedere, doppione_di
    FROM documenti WHERE org_id = ? ${query.tutti ? '' : "AND stato NOT IN ('saltato', 'sparito')"} ORDER BY categoria, titolo`, o.id);
});

r('GET', '/api/organizzazioni/:id/documenti/riepilogo', ({ params }) => {
  const o = orgDa(params.id);
  const perStato = Object.fromEntries(tutti('SELECT stato, count(*) AS n FROM documenti WHERE org_id = ? GROUP BY stato', o.id).map(x => [x.stato, x.n]));
  const saltati = {};
  for (const { percorso, sintesi } of tutti(`SELECT percorso, sintesi FROM documenti WHERE org_id = ? AND stato = 'saltato'`, o.id)) {
    const t = sintesi?.startsWith('Oltre') ? 'oltre 50 MB' : tipoDi(estensione(percorso)); saltati[t] = (saltati[t] || 0) + 1;
  }
  const schede = uno(`SELECT sum(ai = 1) AS ai, sum(ai = 0) AS regole, sum(rivedere = 1) AS rivedere FROM documenti WHERE org_id = ? AND stato = 'letto'`, o.id);
  return { perStato, saltati, schede: { ai: schede.ai || 0, regole: schede.regole || 0, rivedere: schede.rivedere || 0 }, ai: statoAi(), locale: inLocale(),
    cartelle: tutti('SELECT percorso, ultima, esito FROM cartelle_collegate WHERE org_id = ? ORDER BY percorso', o.id).map(c => ({ ...c, esito: JSON.parse(c.esito || '{}') })) };
});

r('GET', '/api/organizzazioni/:id/documenti/:doc', ({ params }) => {
  const o = orgDa(params.id);
  const d = uno(`SELECT id, percorso, titolo, categoria, sintesi, stato, scheda, errore, creato, fonte, rif, link, ai, rivedere, doppione_di, length(testo) AS caratteri
    FROM documenti WHERE id = ? AND org_id = ?`, Number(params.doc), o.id);
  if (!d) throw new Errore(404, 'Documento non trovato');
  let md = '';
  if (d.scheda) try { md = fs.readFileSync(path.join(cartellaBrain(o.slug), d.scheda), 'utf8'); } catch {}
  return { ...d, md, apribile: d.fonte === 'locale' && inLocale() && process.platform === 'win32' };
});

// Ricerca su tutti gli enti che l'utente può vedere: la conoscenza condivisa. Vince chi contiene più parole, poi chi le ha nel titolo.
r('GET', '/api/brain/cerca', ({ req, query }) => {
  const q = parole(query.q).slice(0, 8), mie = query.org ? [orgDa(query.org).id] : orgDi(req.utente);
  if (!q.length) return [];
  const tiene = "(coalesce(d.titolo, '') || ' ' || coalesce(d.sintesi, '') || ' ' || d.percorso || ' ' || coalesce(d.testo, ''))";
  return tutti(`SELECT d.id, d.titolo, d.categoria, substr(d.sintesi, 1, 240) AS sintesi, d.percorso, d.link, o.slug, o.nome AS org,
      ${q.map(() => `(${tiene} LIKE ?)`).join(' + ')} AS punti, ${q.map(() => '(d.titolo LIKE ?)').join(' + ')} AS nel_titolo
    FROM documenti d JOIN organizzazioni o ON o.id = d.org_id
    WHERE d.stato = 'letto' AND o.archiviata = 0 ${mie ? `AND d.org_id IN (${mie.map(Number).join(',') || 'NULL'})` : ''} AND punti > 0
    ORDER BY punti DESC, nel_titolo DESC, d.id DESC LIMIT 60`, ...q.map(w => `%${w}%`), ...q.map(w => `%${w}%`));
});

// Collega una cartella del computer: niente copie, si legge dove sta. Una nuova scansione aggiunge solo nuovi e modificati.
r('POST', '/api/organizzazioni/:id/cartelle', async ({ req, params, corpo }) => {
  if (!inLocale()) throw new Errore(403, 'Le cartelle del computer si collegano solo con JazzGrant in locale');
  if (authAttiva() && req.utente?.ruolo !== 'admin') throw new Errore(403, 'Le cartelle del computer le collega un amministratore');
  const o = orgDa(params.id), b = await corpo();
  const p = String(b.percorso || '').trim().replace(/^"|"$/g, '');
  if (!path.isAbsolute(p)) throw new Errore(400, 'Scrivi il percorso completo della cartella, per esempio C:\\Users\\nome\\Documenti\\Associazione');
  try { return scansionaCartella(o, p); } catch (e) { throw new Errore(e.stato || 500, e.message); }
});

r('POST', '/api/organizzazioni/:id/cartelle/riscansiona', ({ params }) => {
  if (!inLocale()) throw new Errore(403, 'Le cartelle del computer si collegano solo con JazzGrant in locale');
  const o = orgDa(params.id);
  return tutti('SELECT percorso FROM cartelle_collegate WHERE org_id = ?', o.id).map(c => {
    try { return { percorso: c.percorso, ...scansionaCartella(o, c.percorso) }; } catch (e) { return { percorso: c.percorso, errore: e.message }; }
  });
});

r('POST', '/api/organizzazioni/:id/documenti/rivedi-ai', ({ params }) => {
  if (!aiAttiva()) throw new Errore(503, 'AI non configurata: aggiungi la chiave di un fornitore AI in Impostazioni, Integrazioni');
  return { segnati: segnaDaRivedere(orgDa(params.id)) };
});

// Apre Esplora risorse sul file collegato (solo Windows, solo in locale).
r('POST', '/api/organizzazioni/:id/documenti/:doc/apri', ({ params }) => {
  const o = orgDa(params.id);
  const d = uno(`SELECT rif FROM documenti WHERE id = ? AND org_id = ? AND fonte = 'locale'`, Number(params.doc), o.id);
  if (!d || !inLocale() || process.platform !== 'win32') throw new Errore(400, 'Questo documento non si apre dal computer');
  if (!fs.existsSync(d.rif)) throw new Errore(404, 'Il file non è più al suo posto');
  spawn('explorer.exe', ['/select,', d.rif], { detached: true, stdio: 'ignore' }).unref();
  return { ok: true };
});

// Google Drive: i collegamenti sono in 15-collegamenti.mjs, qui l'import senza copie su disco.
r('POST', '/api/organizzazioni/:id/drive/cartella', async ({ params, corpo }) => importaCartella(orgDa(params.id), await corpo()));
r('DELETE', '/api/organizzazioni/:id/drive/fonti/:fid', ({ params }) => { togliFonte(orgDa(params.id).id, params.fid); return { ok: true }; });
r('POST', '/api/organizzazioni/:id/drive/condivisi', async ({ params, corpo }) => importaCondivisi(orgDa(params.id), (await corpo()).email));
r('GET', '/api/organizzazioni/:id/drive/avanzamento', ({ params }) => avanzamento(orgDa(params.id).slug) || {});

// Anno e nome di un PIF, scritti da una persona. Il nome diventa anche quello del file mandato.
const annoScelto = v => { const a = Number(v); if (!Number.isInteger(a) || a < 2000 || a > new Date().getFullYear() + 1) throw new Errore(400, `L'anno va da 2000 a ${new Date().getFullYear() + 1}`); return a; };
const nomeScelto = v => String(v ?? '').replace(/\.(pdf|docx?)$/i, '').replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
r('PATCH', '/api/organizzazioni/:id/documenti/:doc', async ({ params, corpo }) => {
  const o = orgDa(params.id), b = await corpo(), pif = pifDi(o), prima = pif[0]?.id, d = pif.find(x => x.id === Number(params.doc));
  if (!d) throw new Errore(404, 'PIF non trovato');
  const nome = nomeScelto(b.nome), anno = annoScelto(b.anno);
  if (!nome) throw new Errore(400, 'Il nome è obbligatorio');
  esegui('UPDATE documenti SET pif_nome = ?, titolo = ?, pif_anno = ? WHERE id = ?', nome, nome, anno, d.id);
  aggiornaPifNelleBozze(o, prima);
  return { ok: true };
});

// Il corpo è il file così com'è; il percorso relativo (anche di una cartella) arriva in query string.
r('POST', '/api/organizzazioni/:id/documenti', async ({ req, params, query, corpo }) => {
  const o = orgDa(params.id);
  const percorso = percorsoSicuro(query.percorso);
  if (!percorso) throw new Errore(400, 'Manca il nome del file');
  const ext = estensione(percorso);
  if (percorso.split('/').pop().startsWith('~$')) throw new Errore(415, 'File temporaneo di Office: saltato');
  if (![...TESTO, ...IMMAGINI].includes(ext)) throw new Errore(415, `Tipo .${ext || '?'} non accettato: carica PDF, Office, OpenDocument, testo o immagini`);
  const pif = query.categoria === 'pif';
  if (pif && !['pdf', 'docx', 'doc'].includes(ext)) throw new Errore(415, 'Il PIF deve essere un file PDF o Word');
  const scelti = pif && { anno: annoScelto(query.anno ?? annoPif({ percorso }).anno), nome: nomeScelto(query.nome) };
  if (Number(req.headers['content-length']) > MAX_BYTE) throw new Errore(413, 'File oltre i 50 MB');
  const buf = await corpo();
  if (!Buffer.isBuffer(buf) || !buf.length) throw new Errore(400, 'File vuoto');
  if (buf.length > MAX_BYTE) throw new Errore(413, 'File oltre i 50 MB');
  const prima = pif && pifDi(o)[0]?.id, id = salva(o, percorso, buf, { pif: scelti || null });
  if (pif) aggiornaPifNelleBozze(o, prima);
  return { id, percorso };
});

r('DELETE', '/api/organizzazioni/:id/documenti/:doc', ({ params }) => {
  const o = orgDa(params.id), d = uno('SELECT fonte, rif FROM documenti WHERE id = ? AND org_id = ?', Number(params.doc), o.id), prima = pifDi(o)[0]?.id;
  if (!elimina(o, Number(params.doc))) throw new Errore(404, 'Documento non trovato');
  if (d.rif) esegui('INSERT OR IGNORE INTO documenti_tolti (org_id, fonte, rif) VALUES (?, ?, ?)', o.id, d.fonte, d.rif);
  aggiornaPifNelleBozze(o, prima);
  return { ok: true };
});

const SISTEMA_PROFILO = `Proponi l'anagrafica di un'organizzazione per la progettazione europea, partendo dai testi forniti.
Rispondi solo con un oggetto JSON:
{"descrizione": "missione e attività in 3-5 frasi in italiano",
 "tipo": "uno tra Associazione, APS, ODV, Impresa sociale, Cooperativa sociale, Fondazione, Ente pubblico, Comune, Scuola, Università, Ente di formazione, Impresa, Gruppo informale di giovani; vuoto se non si capisce",
 "settori": ["settori Erasmus+ e affini: gioventù, educazione degli adulti, istruzione e formazione professionale (VET), scuola, sport, cultura"],
 "temi": ["temi: inclusione, ambiente, digitale, patrimonio culturale, imprenditorialità…"],
 "target": ["a chi si rivolge: giovani, adulti over 55, migranti, studenti…"],
 "citta": "città della sede", "regione": "regione della sede, in italiano", "paese": "codice ISO a due lettere", "sito": "sito web dell'organizzazione", "oid": "Organisation ID: E e 8 cifre", "pic": "PIC: 9 cifre"}
Città, sito, OID e PIC devono essere di questa organizzazione, non di un partner: se non ci sono o non sei sicuro, lascia vuoto.
Al massimo 6 voci per lista. Usa solo ciò che c'è nei testi: non inventare. Mai dati personali.`;

async function pagina(url) {
  const r = await apriPubblico(url, { headers: { 'user-agent': 'JazzGrant (strumento open source)' }, signal: AbortSignal.timeout(15_000) });
  if (!r.ok || !(r.headers.get('content-type') || '').includes('html')) throw new Error(`${url}: ${r.status}`);
  return { url: r.url || url, html: await r.text() };
}

r('POST', '/api/organizzazioni/:id/profilo-dal-sito', async ({ params }) => {
  const o = orgDa(params.id);
  if (!o.sito) throw new Errore(400, 'Manca il sito: aggiungilo nell\'anagrafica');
  let casa;
  try { casa = await pagina(/^https?:\/\//.test(o.sito) ? o.sito : 'https://' + o.sito); } catch (e) { throw new Errore(502, 'Non riesco ad aprire il sito: ' + e.message); }
  // Fino a 3 pagine interne che parlano dell'organizzazione.
  const base = new URL(casa.url);
  const interne = [...new Set([...casa.html.matchAll(/href=["']([^"'#]+)["']/gi)].map(m => { try { return new URL(m[1], base).href; } catch { return null; } })
    .filter(u => u && new URL(u).hostname === base.hostname && u !== base.href
      && /chi-?siamo|about|progett|project|mission|storia|who-we-are|attivit|associazione/i.test(new URL(u).pathname)))].slice(0, 3);
  const pagine = [casa, ...(await Promise.all(interne.map(u => pagina(u).catch(() => null)))).filter(Boolean)];
  const testi = pagine.map(p => `## ${p.url}\n${taglia(testoHtml(p.html), 8000)}`).join('\n\n');
  const meta = casa.html.match(/<meta[^>]+(?:name|property)=["'](?:og:)?description["'][^>]*content=["']([^"']+)/i)?.[1];
  const lette = pagine.map(p => p.url);
  if (!aiAttiva()) // senza AI: solo la descrizione che il sito dichiara di sé
    return { ai: false, pagine: lette, proposta: { descrizione: taglia((meta || testoHtml(casa.html)).replace(/\s+/g, ' ').trim(), 600), tipo: '', settori: [], temi: [], target: [] } };
  const p = validaProposta(await chiedi({ sistema: SISTEMA_PROFILO, json: true, temperatura: 0.2, testo: `Organizzazione: ${o.nome}\n\n${oscura(testi)}` }));
  if (!p) throw new Errore(502, 'L\'AI non ha dato una proposta valida: riprova');
  return { ai: true, pagine: lette, proposta: p };
});

r('POST', '/api/organizzazioni/:id/profilo-dai-documenti', async ({ params }) => {
  const o = orgDa(params.id);
  if (!uno(`SELECT 1 FROM documenti WHERE org_id = ? AND stato = 'letto' AND scheda IS NOT NULL`, o.id)) throw new Errore(400, 'Nessun documento letto: carica prima qualche file');
  // I PIF dell'ente hanno già sede, codici e presentazione: il più recente per primo.
  const pif = pifDi(o).filter(d => d.stato === 'letto').slice(0, 3);
  const contesto = oscura(`${await contestoOrg(o, 'profilo missione attività settori target giovani adulti formazione inclusione')}\n\n${pif.map(d => `--- ${d.titolo} ---\n${taglia(d.testo || '', 7000)}`).join('\n\n')}`);
  const p = validaProposta(await chiedi({ sistema: SISTEMA_PROFILO, json: true, temperatura: 0.2, testo: contesto }));
  // Un codice che nei testi non c'è è inventato.
  if (p) for (const k of ['oid', 'pic']) if (p[k] && !contesto.includes(p[k])) delete p[k];
  if (!p) throw new Errore(502, 'L\'AI non ha dato una proposta valida: riprova');
  return { ai: true, pagine: [], proposta: p };
});
