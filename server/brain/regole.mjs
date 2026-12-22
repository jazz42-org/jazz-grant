// Regole pure del brain: categorie, dati sensibili, schede senza AI. Nessun accesso a file o database.
export const CATEGORIE = ['profilo', 'pif', 'esperienza', 'persone', 'partner', 'amministrazione', 'altro'];
export const TESTO = ['pdf', 'doc', 'docx', 'odt', 'ods', 'odp', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv'];
const VIDEO = ['mov', 'mp4', 'avi', 'mkv', 'm4v', 'wmv', 'webm', '3gp'];
const ARCHIVI = ['zip', 'rar', '7z', 'tar', 'gz'];
// Come si chiama nel riepilogo un file che si registra senza leggerlo.
export const tipoDi = ext => VIDEO.includes(ext) ? 'video' : IMMAGINI.includes(ext) ? 'immagine' : ARCHIVI.includes(ext) ? 'archivio' : ext ? 'file .' + ext : 'senza estensione';
export const IMMAGINI = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic'];
export const MAX_BYTE = 50 * 1024 * 1024;
export const estensione = p => (String(p).match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

// Dati sensibili: si tolgono prima di scrivere una scheda e prima di mandare testo all'AI.
const SENSIBILI = [
  [/\b[A-Z]{6}\d{2}[A-EHLMPR-T]\d{2}[A-Z]\d{3}[A-Z]\b/gi, '[codice fiscale omesso]'],
  // IBAN: due lettere, due cifre, poi almeno 11 caratteri; deve essere fatto soprattutto di cifre.
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b/g, m => (m.replace(/\D/g, '').length >= 10 ? '[IBAN omesso]' : m)],
  [/\b(?:IT)?\d{11}\b/g, '[codice omesso]'], // partita IVA o codice fiscale numerico
  [/[\w.+-]+@[\w-]+\.[\w.-]+/g, '[email omessa]'],
  [/\+\d{2,3}[\s.]?\d[\d\s.]{7,12}\d\b/g, '[telefono omesso]'],
  [/\b(?:C[A-Z]\d{5}[A-Z]{2}|[A-Z]{2}\d{7})\b/g, '[numero di documento omesso]'], // carta d'identità, passaporto
  [/\b(?:passaporto|passport|carta d['’]identit[aà]|identity card|id card|document(?:o)? n[or°.]*)\s*[:n°.]*\s*[A-Z0-9]{5,}\b/gi, '[numero di documento omesso]'],
];
export const oscura = t => SENSIBILI.reduce((s, [re, sost]) => s.replace(re, sost), String(t || ''));

// Classificazione senza AI: parole chiave nel nome del file, poi nel percorso. Vince la prima regola.
const PAROLE = [
  ['persone', /\bcv\b|curricul|organi[sz]ation chart|organigramma|\bstaff\b|\bteam\b/],
  ['amministrazione', /statuto|statute|bilancio|budget|contrat|contract|grant agreement|mandat|pe.nomocnictwo|\batto\b|verbale|accredit|bonifico|\bbanca\b|\bbank\b|rendicont|fattur|\boid\b|\bpic\b/],
  ['partner', /\bpif\b|\bpartners?\b|partenari|lettera di intent|letter of intent/],
  ['profilo', /presentazione|presentation|chi siamo|about us|profilo|profile|brochure|previous projects|background|europrogettazione/],
  ['esperienza', /progett|project|\bka\s?[12]\d{0,3}\b|erasmus|submitted|application|proposal|concept note|creative europe|europa creativa|summary|\bwp\s?\d|workshop|training|corso/],
];
// Il PIF che porta il nome dell'organizzazione è il suo, non quello di un partner.
export function categoriaDaNome(percorso, nomeOrg = '') {
  const p = String(percorso).toLowerCase().replace(/[_]+/g, ' ');
  const nome = p.split('/').pop();
  for (const testo of [nome, p]) for (const [cat, re] of PAROLE) if (re.test(testo))
    return cat === 'partner' && nomeOrg && nome.includes(nomeOrg.toLowerCase()) ? (/\bpif\b/.test(nome) ? 'pif' : 'profilo') : cat;
  return 'altro';
}

export const titoloDa = percorso => String(percorso).split('/').pop().replace(/\.[a-z0-9]+$/i, '')
  .replace(/[_]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Documento';

export const taglia = (s, n) => (s.length <= n ? s : s.slice(0, n - 1).trimEnd() + '…');

// Fatti che servono ai bandi, presi dal testo con espressioni regolari.
export function fattiDaTesto(testo) {
  const unici = a => [...new Set(a)];
  const tutti = testo.match(/\b20[0-3]\d\b/g) || [];
  const anni = unici(tutti).sort();
  const frequente = anni.reduce((a, b) => (tutti.filter(x => x === b).length > tutti.filter(x => x === a).length ? b : a), anni[0]);
  const azioni = unici((testo.match(/\bKA\s?\d{1,3}(?:-[A-Z]{3})?\b|Creative Europe|Europa Creativa|Horizon(?: Europe)?|CERV|ESC\b|Corpo europeo di solidariet[aà]|PNRR|Interreg/gi) || [])
    .map(s => s.replace(/\s+/, '').toUpperCase().replace('CREATIVEEUROPE', 'Creative Europe').replace('EUROPACREATIVA', 'Europa Creativa')));
  const codici = unici(testo.match(/\b20\d{2}-\d-[A-Z]{2}\d{2}-KA\d{3}-[A-Z]{3}-\d{6,9}\b/g) || []);
  return { anni, frequente, azioni: azioni.slice(0, 12), codici: codici.slice(0, 6) };
}

// Le prime righe leggibili del testo: niente tabelle vuote, immagini o intestazioni ripetute.
export function primeRighe(testo, max = 700) {
  const righe = [];
  let n = 0;
  for (const r of String(testo).split(/\r?\n/)) {
    const pulita = r.replace(/!\[[^\]]*\]\([^)]*\)|\[\^\d+\]|<[^>]+>|\*+/g, ' ').replace(/^[#>\-*\s|]+/, '').replace(/\|/g, ' ').replace(/\s+/g, ' ').trim();
    if (pulita.length < 3 || /^[-:\s]+$/.test(pulita)) continue;
    righe.push(pulita); n += pulita.length;
    if (n >= max) break;
  }
  return taglia(righe.join(' '), max);
}

const virgolette = s => '"' + String(s).replace(/"/g, "'").replace(/\s+/g, ' ') + '"';

// Scheda Markdown con frontmatter. fatti è un elenco di righe già scritte.
// fonte: da dove viene il documento (percorso, link); originale: la riga che lo apre; aRegole: scheda senza AI.
export function schedaMd({ titolo, categoria, description, fonte, originale, sintesi, fatti, data, aRegole, nota }) {
  return [
    '---', 'status: emergent', `description: ${virgolette(taglia(description, 89))}`, `categoria: ${categoria}`,
    `fonte: ${virgolette(fonte)}`, ...(aRegole ? ['revisione: "a regole, da rivedere con AI"'] : []), `last-reviewed: ${data}`, '---', '',
    `# ${titolo}`, '', '## Sintesi', '', oscura(sintesi || 'Testo non disponibile.'), '', ...(nota ? [`Nota: ${nota}.`, ''] : []),
    '## Fatti utili per i bandi', '', ...(fatti.length ? fatti.map(f => '- ' + oscura(f)) : ['- Nessun fatto estratto.']), '',
    `Originale: ${originale || fonte}`, '',
  ].join('\n');
}

export function schedaSenzaAi({ titolo, categoria, fonte, originale, testo, data, nota }) {
  const f = fattiDaTesto(testo);
  const fatti = [
    f.anni.length && 'Anni citati: ' + f.anni.join(', '),
    f.azioni.length && 'Programmi e azioni: ' + f.azioni.join(', '),
    f.codici.length && 'Codici di progetto: ' + f.codici.join(', '),
  ].filter(Boolean);
  const anno = titolo.match(/\b20[0-3]\d\b/)?.[0] || f.frequente; // l'anno del titolo vale più di quelli citati
  const extra = [f.azioni.slice(0, 2).join(', '), anno].filter(Boolean).join(', ');
  const etichetta = categoria === 'pif' ? 'PIF' : categoria[0].toUpperCase() + categoria.slice(1);
  const description = `${etichetta}: ${titolo}${extra ? ` (${extra})` : ''}`;
  const sintesi = primeRighe(oscura(testo));
  return { description: taglia(description, 89), sintesi, md: schedaMd({ titolo, categoria, description, fonte, originale, sintesi, fatti, data, aRegole: true, nota }) };
}

// Controllo della risposta AI di classificazione: tutto o niente.
export function validaClassifica(o) {
  if (!o || typeof o !== 'object') return null;
  const s = v => (typeof v === 'string' ? v.trim() : '');
  const categoria = CATEGORIE.includes(s(o.categoria)) ? s(o.categoria) : null;
  if (!categoria || !s(o.description) || !s(o.sintesi)) return null;
  const fatti = Array.isArray(o.fatti) ? o.fatti.map(s).filter(Boolean).slice(0, 20) : [];
  return { categoria, titolo: s(o.titolo) || null, description: taglia(s(o.description), 89), sintesi: taglia(s(o.sintesi), 1500), fatti,
    partner: (Array.isArray(o.partner) ? o.partner : []).slice(0, 30).map(p => ({ nome: s(p?.nome), paese: s(p?.paese) })).filter(p => p.nome) };
}

// Proposta di anagrafica: solo i campi attesi, nei tipi attesi.
export function validaProposta(o) {
  if (!o || typeof o !== 'object') return null;
  const lista = v => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string').map(x => x.trim()).filter(Boolean))].slice(0, 8) : []);
  const p = {
    descrizione: typeof o.descrizione === 'string' ? taglia(o.descrizione.trim(), 1200) : '',
    tipo: typeof o.tipo === 'string' ? o.tipo.trim().slice(0, 60) : '',
    settori: lista(o.settori), temi: lista(o.temi), target: lista(o.target),
  };
  const s = k => (typeof o[k] === 'string' ? o[k].trim().slice(0, 120) : '');
  for (const [k, re] of [['citta', /^\p{L}/u], ['regione', /^\p{L}/u], ['paese', /^[A-Z]{2}$/], ['sito', /^(https?:\/\/)?[\w-]+(\.[\w-]+)+(\/\S*)?$/i], ['oid', /^E\d{8}$/], ['pic', /^\d{9}$/]]) if (re.test(s(k))) p[k] = s(k);
  return Object.values(p).some(v => v.length) ? p : null;
}

// Nome confrontabile: senza cartella, estensione, accenti, punteggiatura e suffissi da copia.
export function normaNome(percorso) {
  return String(percorso).split('/').pop().replace(/\.[a-z0-9]{1,5}$/i, '')
    .normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\(\d+\)|\bcopia( di)?\b|\bcopy( of)?\b|\bfinal[ei]?\b/g, ' ')
    .replace(/[^a-z0-9]+/g, '');
}

// Le parole di un documento, in ordine. Da sole non bastano a dire "doppione": otto biglietti o un modulo firmato e uno in bianco hanno le stesse parole.
// null = non si può dire con certezza: troppo corto, tagliato, letto a metà, o con codici omessi che potrebbero essere l'unica differenza.
export function paroleUguali(testo) {
  const t = String(testo || '');
  if (t.length >= 100_000 || /\[(IBAN|codice|codice fiscale|numero di documento) omesso\]/.test(t) || /^\[Testo letto con OCR locale: prime/.test(t)) return null;
  const p = t.replace(/^\[Testo letto con OCR[^\]]*\]\n/, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  return p.length >= 40 ? p.join(' ') : null;
}

// Parole di una domanda, per la ricerca semplice nelle schede.
export const parole = s => [...new Set(String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(w => w.length >= 4))];

// Testo leggibile da una pagina HTML.
export function testoHtml(html) {
  return String(html).replace(/<(script|style|noscript|svg|nav|footer|head)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|li|h[1-6]|section|article)>/gi, '\n').replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&rsquo;|&#8217;/g, "'")
    .replace(/&[a-z#0-9]+;/gi, ' ').replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

// Quali documenti vanno all'OCR locale: scansioni PDF non ancora tentate, solo in locale e solo se c'è uv.
export const PAGINE_OCR = 15;
export function vaAllOcr(d, { produzione = false, uv = true } = {}) {
  return !produzione && uv && d?.stato === 'scansione' && !d.ocr && estensione(d.percorso) === 'pdf';
}
