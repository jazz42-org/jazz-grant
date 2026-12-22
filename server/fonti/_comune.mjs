// Pezzi comuni alle fonti italiane: richieste educate, classificazione (livello, ente, natura, forma) e deduplica.
// Il prefisso _ esclude il file dal caricamento automatico delle fonti in 20-bandi.mjs.

export const UA = 'Mozilla/5.0 (compatible; JazzGrant open source)';
const PAUSA_MS = 1100;   // massimo una richiesta al secondo per sito (sop/fonti-bandi)
let ultima = 0;

// fetch con user agent generico, pausa tra le richieste e timeout; restituisce testo o JSON.
export async function scarica(url, { json = false, metodo = 'GET', corpo, intestazioni = {} } = {}) {
  const attesa = ultima + PAUSA_MS - Date.now();
  if (attesa > 0) await new Promise(ok => setTimeout(ok, attesa));
  ultima = Date.now();
  const r = await fetch(url, {
    method: metodo, body: corpo, signal: AbortSignal.timeout(60_000),
    headers: { 'User-Agent': UA, ...(json ? { Accept: 'application/json' } : {}), ...intestazioni },
  });
  if (!r.ok) throw new Error(`${new URL(url).host} HTTP ${r.status}`);
  const parti = []; let n = 0;
  for await (const p of r.body) { if ((n += p.length) > 30 * 1024 * 1024) throw new Error(`${new URL(url).host}: risposta oltre 30 MB`); parti.push(p); }
  const t = Buffer.concat(parti).toString('utf8');
  return json ? JSON.parse(t) : t;
}

const ENTITA = { amp: '&', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', ndash: '–', mdash: '—', hellip: '…', egrave: 'è', eacute: 'é', agrave: 'à', ograve: 'ò', ugrave: 'ù', igrave: 'ì', lt: '<', gt: '>', euro: '€', deg: '°', laquo: '«', raquo: '»' };
export const entita = s => String(s ?? '').replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e) =>
  e[0] === '#' ? (n => n <= 0x10ffff ? String.fromCodePoint(n) : m)(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENTITA[e.toLowerCase()] ?? m);
// HTML -> testo su una riga per blocco.
export const testo = html => entita(String(html || '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
  .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr)[^>]*>/gi, '\n').replace(/<[^>]+>/g, ' ')).replace(/[ \t ]+/g, ' ').replace(/\n\s+/g, '\n').trim();

const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
// Tutte le date "10 settembre 2026", "1° febbraio 2027", "10/09/2026" nel testo, come YYYY-MM-DD.
export function dateIt(t) {
  const out = [];
  for (const m of String(t).matchAll(new RegExp(`\\b(\\d{1,2})°?\\s+(${MESI.join('|')})\\s+(20\\d\\d)\\b`, 'gi')))
    out.push(`${m[3]}-${String(MESI.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  for (const m of String(t).matchAll(/\b(\d{1,2})[/.-](\d{1,2})[/.-](20\d\d)\b/g))
    out.push(`${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`);
  return out.filter(d => !isNaN(new Date(d)));
}

// Scadenza letta nel testo di un bando: solo le date dopo "entro il", "entro e non oltre le ore … del", "fino al", "scadenza":
// le altre (delibere, eventi) non sono termini. La più lontana, perché le proroghe si aggiungono al testo.
export const scadenzaDa = t => dateIt((String(t).match(/(?:\bentro,? (?:e non oltre,? )?(?:il|le ore)|\bfino al|\bscadenz\w*)[^;\n]{0,90}/gi) || []).join(' | ')).sort().at(-1) || null;

// Misura vecchia: aperta o pubblicata più di 2 anni fa e senza una scadenza futura (sportelli "eterni" dei portali).
// Una misura a sportello recente resta. Date di riferimento: apertura o dati.pubblicato (la più recente).
export function vecchia(b, oggi) {
  if (b.scadenza && b.scadenza >= oggi) return false;
  const rif = [b.apertura, b.dati?.pubblicato].filter(Boolean).sort().at(-1);
  return !!rif && rif < (+oggi.slice(0, 4) - 2) + oggi.slice(4);
}

// Scheda con tutti i campi a null, per le fonti che ne danno pochi.
export const nuovoBando = campi => ({ programma: null, azione: null, settore: null, ente: null, url: null, apertura: null, scadenza: null, scadenza_ora: null,
  stato: 'aperto', territorio: 'IT', beneficiari: [], importo_min: null, importo_max: null, dotazione: null, forma: null, descrizione: '', dati: {}, ...campi });

// Fondazioni su WordPress: un post dell'API REST -> scheda, con la scadenza letta nel testo. Senza un termine leggibile si scarta,
// tranne i post degli ultimi 60 giorni (bando appena uscito, la scadenza sta spesso solo nel PDF).
export function bandoWp(x, oggi, { fonte, ente, regioni = [], natura = ['Associazione/ETS'] }) {
  const corpo = testo(x.content?.rendered);
  const scadenza = scadenzaDa(corpo);
  const recente = x.date && (new Date(oggi) - new Date(x.date.slice(0, 10))) / 864e5 <= 60;
  if (scadenza ? scadenza < oggi : !recente) return null;
  return nuovoBando({ id: fonte + ':' + x.id, fonte, programma: 'Fondazioni', titolo: testo(x.title?.rendered), ente, url: x.link,
    apertura: x.date?.slice(0, 10) || null, scadenza, territorio: regioni.length === 1 ? regioni[0] : 'IT', forma: 'contributo',
    descrizione: corpo.slice(0, 4000), livello: regioni.length ? 'regionale' : 'nazionale', ente_tipo: 'Fondazione', regioni, natura, forme: ['Fondo perduto'] });
}

export const REGIONI = ['Abruzzo', 'Basilicata', 'Calabria', 'Campania', 'Emilia-Romagna', 'Friuli-Venezia Giulia', 'Lazio', 'Liguria', 'Lombardia', 'Marche', 'Molise', 'Piemonte', 'Puglia', 'Sardegna', 'Sicilia', 'Toscana', 'Trentino-Alto Adige', 'Umbria', "Valle d'Aosta", 'Veneto'];

// Natura del beneficiario, etichette leggibili (sono anche i valori dei filtri).
const NATURE = [
  ['Associazione/ETS', /associazion|terzo settore|\bets\b|onlus|non profit|volontariato|cooperativ[ae] social|impresa sociale|enti? del terzo|fondazion/i],
  ['Ente pubblico', /ente pubblic|enti pubblic|enti locali|comun[ei]\b|unioni? (dei|di) comuni|provinc|ambiti? territorial|pubblica amministrazione|aziende? sanitari|asl\b/i],
  ['Scuola', /scuol|istitut[oi] scolastic|istituzioni scolastiche|\bcpia\b/i],
  ['Università e ricerca', /universit|ricerca|\bits\b|alta formazione|\bafam\b/i],
  ['Impresa', /impres|\bpmi\b|aziend[ae](?! sanitari)|cooperativ|consorzi|rete d.impresa|start.?up|commercian|artigian|agricolt/i],
  ['Professionista', /professionist|lavorator[ei] autonom/i],
  ['Ente di formazione', /enti? di formazione|organismi? di formazione|soggetti accreditati|accreditat/i],
  ['Persona', /cittadin|person[ae] fisic|famigli|student|giovani\b|disoccupat|lavorator[ei](?! autonom)|destinatari finali/i],
];
export const natura = (...testi) => {
  const t = testi.flat().filter(Boolean).join(' | ');
  return NATURE.filter(([, re]) => re.test(t)).map(([n]) => n);
};

// Forma dell'aiuto, etichette leggibili.
const FORME = [
  ['Fondo perduto', /fondo perduto|contribut|sovvenzion|grant|lump sum|unit cost/i],
  ['Finanziamento agevolato', /prestit|finanziament[oi] agevolat|anticipo rimborsabile|mutu|conto interessi/i],
  ['Garanzia', /garanzi/i],
  ['Agevolazione fiscale', /fiscal|credito d.imposta/i],
  ['Capitale di rischio', /capitale di rischio|equity/i],
  ['Voucher', /voucher|buon[oi] serviz/i],
  ['Borsa di studio', /borsa di studio|borse di studio/i],
  ['Premio', /\bpremi[oa]?\b/i],
  ['Riduzione contributi', /riduzione dei contributi/i],
];
export const forme = (...testi) => {
  const t = testi.flat().filter(Boolean).join(' | ');
  return FORME.filter(([, re]) => re.test(t)).map(([n]) => n);
};

// Tipo di ente erogatore dal nome.
export function tipoEnte(nome, fonte) {
  const n = String(nome || '');
  if (fonte === 'sedia' || /commissione europea|eacea|\bue\b/i.test(n)) return 'Istituzione UE';
  if (/camera di commercio|cciaa/i.test(n)) return 'Camera di commercio';
  if (/fondazion/i.test(n)) return 'Fondazione';
  if (/^\s*(comune|unione dei comuni|citt[aà] di)\b/i.test(n)) return 'Comune';
  if (/citt[aà] metropolitana|provincia/i.test(n)) return 'Provincia';
  if (/^\s*gal\b|gruppo di azione locale/i.test(n)) return 'GAL';
  if (/regione|regionale|lazio innova|sviluppo campania|finlombarda|art-er|\bdg \d/i.test(n)) return 'Regione';
  if (/minister|presidenza del consiglio|invitalia|inps|inail|agenzia (nazionale|delle)|indire|inapp|dipartimento|simest|sace|cassa depositi|\bmimit\b|\bmur\b|\bmase\b|commissario/i.test(n)) return 'Amministrazione centrale';
  return n ? 'Altro ente' : null;
}

// "CAMERA DI COMMERCIO ... DI SALERNO", "Provincia di Lecco" -> ['Salerno'], ['Lecco']
export function provinceDa(nome) {
  const m = String(nome || '').match(/(?:camera di commercio|provincia(?: autonoma)?|citt[aà] metropolitana)\b.*?\bd[ie](?:l(?:la)?)?\s+([A-Za-zÀ-ÿ' -]+?)\s*$/i);
  if (!m) return [];
  const p = m[1].trim().toLowerCase().replace(/(^|[\s'-])\p{L}/gu, c => c.toUpperCase());
  return /industria|artigianato|agricoltura/i.test(p) ? [] : [p];
}

// Campi del modello BandoSubito, derivati da quelli che ogni fonte già scrive. Una fonte può darli lei: vincono i suoi.
export function classifica(b) {
  const ente_tipo = b.ente_tipo ?? tipoEnte(b.ente, b.fonte);
  const regioni = b.regioni ?? (REGIONI.includes(b.territorio) ? [b.territorio] : []);
  const livello = b.livello ?? (
    b.territorio === 'UE' || ['sedia', 'erasmus-guida'].includes(b.fonte) ? 'europeo'
      : ente_tipo === 'Comune' ? 'comunale'
        : ente_tipo === 'Provincia' || ente_tipo === 'Camera di commercio' ? 'provinciale'
          : regioni.length === 1 ? 'regionale' : 'nazionale');
  return {
    livello, ente_tipo, regioni,
    province: b.province ?? provinceDa(b.ente),
    natura: b.natura ?? natura(b.beneficiari || []),
    ateco: b.ateco ?? null,
    forme: b.forme ?? forme(b.forma),
  };
}

// --- Deduplica ---
const PAROLE_VUOTE = new Set(['della', 'delle', 'dello', 'degli', 'nella', 'nelle', 'nello', 'negli', 'alla', 'alle', 'allo', 'agli', 'dalla', 'dalle', 'sulla', 'sulle', 'per', 'con', 'tra', 'fra', 'una', 'uno', 'gli', 'dei', 'del', 'nel', 'dal', 'sul', 'avviso', 'pubblico', 'bando', 'anno', 'anni', 'edizione', 'regione', 'regionale', 'contributi', 'contributo', 'concessione', 'favore', 'sostegno']);
export const parole = s => new Set(String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !PAROLE_VUOTE.has(w)));
const pulisciUrl = u => String(u || '').toLowerCase().replace(/^https?:\/\/(www\.)?/, '').replace(/[?#].*$/, '').replace(/\/+$/, '');

// Due schede descrivono lo stesso bando? Stessa pagina e almeno una parola in comune (alcuni portali rimandano
// molti bandi alla stessa pagina generica), oppure titoli quasi uguali e scadenze compatibili.
export function stessoBando(a, b) {
  const pa = parole(a.titolo), pb = parole(b.titolo);
  const comuni = [...pa].filter(w => pb.has(w)).length;
  if (a.url && b.url && pulisciUrl(a.url) === pulisciUrl(b.url) && comuni) return true;
  if (a.scadenza && b.scadenza && a.scadenza !== b.scadenza) return false;
  if (pa.size < 2 || pb.size < 2) return false;
  return comuni / Math.min(pa.size, pb.size) >= 0.8 && comuni / Math.max(pa.size, pb.size) >= 0.6;
}

// ufficiali: schede dei portali degli enti; altre: aggregatori (incentivi-it). Tutte con regioni[] (vuota = tutta Italia):
// si confrontano le schede che condividono una regione, o due schede nazionali (Invitalia, fondazioni).
// Restituisce [idAggregatore, idUfficiale]: l'aggregatore diventa un doppione collegato alla scheda ufficiale.
export function trovaDoppioni(ufficiali, altre) {
  const coppie = [];
  for (const x of altre) {
    const u = ufficiali.find(u => (u.regioni.length || x.regioni.length ? u.regioni.some(r => x.regioni.includes(r)) : true) && stessoBando(u, x));
    if (u) coppie.push([x.id, u.id]);
  }
  return coppie;
}
