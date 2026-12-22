// EU Funding & Tenders Portal, Search API pubblica (chiave SEDIA del portale stesso).
// Dà le azioni centralizzate (EACEA). Le azioni Erasmus+ decentrate NON ci sono: vedi erasmus-guida.mjs.
export const nome = 'sedia';

const URL_API = 'https://api.tech.ec.europa.eu/search-api/prod/rest/search?apiKey=SEDIA&text=***';
export const PROGRAMMI = {
  '43353764': 'Erasmus+', '43251589': 'CERV', '43251814': 'Europa creativa', '43254037': 'ESC', '43252405': 'LIFE',
};
const STATI = { '31094501': 'in-arrivo', '31094502': 'aperto', '31094503': 'chiuso' };
const primo = v => Array.isArray(v) ? v[0] : v;
const data = v => primo(v)?.slice(0, 10) || null;
const testo = html => String(html || '').replace(/<(br|\/p|\/li)\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

const settoreDa = id => /YOU|YOUTH/.test(id) ? 'gioventù' : /SPORT/.test(id) ? 'sport' : /-VET|COVE/.test(id) ? 'VET' : /SCH|TEACH/.test(id) ? 'scuola' : /JMO|CBHE|EMJM|EUR-UNIV|HED/.test(id) ? 'istruzione superiore' : /ADU/.test(id) ? 'adulti' : null;

export async function pagina(n, programmi = Object.keys(PROGRAMMI)) {
  const fd = new FormData();
  const query = { bool: { must: [{ terms: { type: ['1', '2', '8'] } }, { terms: { status: ['31094501', '31094502'] } }, { terms: { frameworkProgramme: programmi } }] } };
  fd.append('query', new Blob([JSON.stringify(query)], { type: 'application/json' }));
  fd.append('languages', new Blob(['["en"]'], { type: 'application/json' }));
  const r = await fetch(`${URL_API}&pageSize=100&pageNumber=${n}`, { method: 'POST', body: fd });
  if (!r.ok) throw new Error('SEDIA HTTP ' + r.status);
  return r.json();
}

export function converti(x) {
  const m = x.metadata || {};
  const id = primo(m.identifier);
  if (!id) return null;
  let budget = {};
  try { budget = JSON.parse(primo(m.budgetOverview) || '{}'); } catch {}
  const azioni = Object.values(budget.budgetTopicActionMap || {}).flat().filter(a => a.action?.startsWith(id));
  const max = azioni.map(a => +a.maxContribution || 0).filter(Boolean);
  const min = azioni.map(a => +a.minContribution || 0).filter(Boolean);
  return {
    id: 'sedia:' + id, fonte: nome, programma: PROGRAMMI[primo(m.frameworkProgramme)] || 'UE', azione: id,
    settore: settoreDa(id), titolo: primo(m.title) || x.summary, ente: 'EACEA / Commissione europea', url: x.url,
    apertura: data(m.startDate), scadenza: data(m.deadlineDate), scadenza_ora: '17:00', stato: STATI[primo(m.status)] || null,
    territorio: 'UE', beneficiari: [], importo_min: min.length ? Math.min(...min) : null, importo_max: max.length ? Math.max(...max) : null,
    dotazione: azioni.reduce((s, a) => s + (+Object.values(a.budgetYearMap || {})[0] || 0), 0) || null,
    forma: primo(m.typesOfAction) || null,
    descrizione: testo(primo(m.descriptionByte) || primo(m.description) || ''),
    dati: { callIdentifier: primo(m.callIdentifier), deadlineModel: primo(m.deadlineModel), keywords: m.keywords || [] },
  };
}

export async function raccogli() {
  const visti = new Map();
  for (let n = 1; n <= 20; n++) {
    const d = await pagina(n);
    for (const x of d.results || []) { const b = converti(x); if (b) visti.set(b.id, b); } // deduplica per identifier
    if (n * 100 >= (d.totalResults || 0)) break;
    await new Promise(ok => setTimeout(ok, 1000));
  }
  const oggi = new Date().toISOString().slice(0, 10);
  return [...visti.values()].filter(b => !b.scadenza || b.scadenza >= oggi); // restano topic "aperti" vecchi
}
