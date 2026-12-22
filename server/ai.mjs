// Un solo punto per l'AI. Funziona con il fornitore che uno ha: Gemini, Claude, OpenAI, OpenRouter, o un servizio compatibile con OpenAI
// (Ollama, LM Studio, Mistral…) indicato con AI_URL. Se ce n'è più di uno, ogni richiesta va al modello che per quella richiesta costa meno.
// Un modello si scrive "fornitore/modello", per esempio claude/claude-haiku-5-5 o openrouter/mistralai/mistral-small.
import { istruzioniIn } from './lingua.mjs';
const env = process.env;
const FORNITORI = {
  claude: { nome: 'Claude', chiave: () => env.ANTHROPIC_API_KEY },
  openai: { nome: 'OpenAI', chiave: () => env.OPENAI_API_KEY },
  openrouter: { nome: 'OpenRouter', chiave: () => env.OPENROUTER_API_KEY },
  altro: { nome: 'Il servizio AI', chiave: () => env.AI_URL && (env.AI_CHIAVE || 'nessuna') },
  gemini: { nome: 'Gemini', chiave: () => env.GEMINI_API_KEY_A_PAGAMENTO || env.GEMINI_API_KEY },
};
// Prezzi in dollari per milione di token [entrata, uscita], dalle pagine ufficiali del 2026-12-19. oltre: [token in entrata, prezzi da lì in su].
// Cambiano: AI_PREZZI li corregge e aggiunge quelli di altri modelli, per esempio "openrouter/acme/mini=0.05/0.2".
const MODELLI = {
  'claude/claude-haiku-5-5': { nome: 'Claude Haiku 5.5', prezzo: [0.1, 0.5], oltre: [100_000, [0.5, 2.5]] },
  'openai/gpt-6-luna': { nome: 'GPT-6 Luna', prezzo: [0.1, 0.5] },
  'gemini/gemini-3.1-flash-lite': { nome: 'Gemini 3.1 Flash-Lite', prezzo: [0.25, 1.5] },
  'gemini/gemini-3.8-flash': { nome: 'Gemini 3.8 Flash', prezzo: [1.5, 7.5] },
  'openai/gpt-6.1-terra': { nome: 'GPT-6.1 Terra', prezzo: [1, 5] },
  'claude/claude-sonnet-5-5': { nome: 'Claude Sonnet 5.5', prezzo: [2, 10] },
};
const dividi = m => { const i = m.indexOf('/'); return i < 0 ? ['gemini', m] : [m.slice(0, i), m.slice(i + 1)]; };
const conChiave = m => Boolean(FORNITORI[dividi(m)[0]]?.chiave());
// Col piano gratuito di Gemini Google può usare i testi: si usa solo quando non c'è nient'altro, e mai per la posta.
const gratuito = m => dividi(m)[0] === 'gemini' && !env.GEMINI_API_KEY_A_PAGAMENTO;
const disponibili = () => { const s = (env.AI_MODELLI || '').split(',').map(x => x.trim()).filter(Boolean).filter(conChiave); return s.length ? s : Object.keys(MODELLI).filter(conChiave); };
// Tutti i modelli che si possono scegliere: i noti dei fornitori con la chiave, più quelli aggiunti a mano.
export const catalogo = () => { const d = disponibili(); return [...new Set([...d, ...Object.keys(MODELLI).filter(conChiave)])].map(id => ({ id, nome: nomeModello(id), fornitore: FORNITORI[dividi(id)[0]].nome, prezzo: prezzoDi(id), attivo: d.includes(id) })); };
const aPagamento = () => disponibili().filter(m => !gratuito(m));

function prezzoDi(m, entrata = 0) {
  const mio = (env.AI_PREZZI || '').split(',').map(x => x.trim().split('=')).find(([id]) => id === m)?.[1]?.split('/').map(Number);
  const x = MODELLI[m];
  return mio?.length === 2 && mio.every(n => n >= 0) ? mio : x?.oltre && entrata > x.oltre[0] ? x.oltre[1] : x?.prezzo || null;
}
function costo(m, entrata, uscita) {
  const p = prezzoDi(m, entrata);
  return p ? (entrata * p[0] + uscita * p[1]) / 1e6 : Infinity; // senza prezzo non si sa quanto costa
}
// I modelli da provare per una richiesta, dal più economico. Si conta la lunghezza del testo: per alcuni i testi lunghi costano di più.
// Da soli non si passa mai a un modello senza prezzo o oltre cinque volte più caro: quelli li sceglie una persona.
export function inOrdine(caratteri, veloce = false) {
  const pagati = aPagamento();
  if (!pagati.length) return env.GEMINI_API_KEY ? ['gemini/' + (veloce ? env.GEMINI_MODEL_VELOCE || 'gemini-flash-lite-latest' : env.GEMINI_MODEL || 'gemini-flash-latest')] : [];
  const entrata = caratteri / 3.5, uscita = veloce ? 1500 : 4000;
  const x = pagati.map(m => ({ m, c: costo(m, entrata, uscita) })).filter(y => y.c < Infinity).sort((a, b) => a.c - b.c), tetto = 5 * (x.find(y => y.c > 0)?.c || 0);
  return x.length ? x.filter(y => y.c <= tetto).map(y => y.m) : pagati.slice(0, 1);
}

export const nomeModello = id => id === 'auto' ? 'Automatico, il più economico' : MODELLI[id]?.nome || dividi(id)[1];
// Le scelte dell'assistente: i modelli con la chiave (AI_MODELLI decide quali) e, se sono più di uno, "Automatico" per primo.
export function modelli() {
  const d = disponibili();
  return (d.length > 1 ? ['auto', ...d] : d).map(id => ({ id, nome: nomeModello(id) }));
}
export const aiAttiva = () => disponibili().length > 0;
// Per la posta, con email di terzi, la chiave gratuita di Gemini non si usa mai: senza un modello a pagamento la posta resta senza AI.
export function modelloPosta() {
  const s = env.AI_MODELLO_POSTA, p = aPagamento();
  if (s && conChiave(s) && !gratuito(s)) return { modello: s };
  return p.length ? { modello: p.length > 1 ? 'auto' : p[0] } : null;
}

const errore = (stato, msg) => Object.assign(new Error(msg), { stato });

// Per ogni fornitore: come si chiede e come si legge la risposta. schemaJson: un JSON Schema, per chi sa garantirlo.
const compatibileOpenai = (url, stretto) => ({ chiave, m, sistema, testo, json, schemaJson }) => ({
  url, headers: { authorization: 'Bearer ' + chiave },
  body: { model: m, messages: [...(sistema ? [{ role: 'system', content: sistema }] : []), { role: 'user', content: testo }],
    ...(json ? { response_format: stretto && schemaJson ? { type: 'json_schema', json_schema: { name: 'risposta', strict: true, schema: schemaJson } } : { type: 'json_object' } } : {}) },
  leggi: d => d.choices?.[0]?.message?.content || '',
});
const RICHIESTA = {
  altro: x => compatibileOpenai(env.AI_URL.replace(/\/+$/, '') + '/chat/completions', false)(x),
  gemini: ({ chiave, m, sistema, testo, json, temperatura }) => ({
    url: `https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`, headers: { 'x-goog-api-key': chiave },
    body: { contents: [{ role: 'user', parts: [{ text: testo }] }], generationConfig: { temperature: temperatura, ...(json ? { responseMimeType: 'application/json' } : {}) },
      ...(sistema ? { systemInstruction: { parts: [{ text: sistema }] } } : {}) },
    leggi: d => d.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '',
  }),
  // Claude non accetta temperature; pensa prima di rispondere, e quei token stanno dentro max_tokens.
  claude: ({ chiave, m, sistema, testo, schemaJson, veloce }) => ({
    url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': chiave, 'anthropic-version': '2026-10-21' },
    body: { model: m, max_tokens: 16_000, ...(sistema ? { system: sistema } : {}), messages: [{ role: 'user', content: testo }],
      output_config: { effort: veloce ? 'low' : 'medium', ...(schemaJson ? { format: { type: 'json_schema', schema: schemaJson } } : {}) } },
    leggi: d => {
      if (d.stop_reason === 'refusal') throw errore(502, 'Claude ha rifiutato questa richiesta');
      if (d.stop_reason === 'max_tokens') throw errore(502, 'La risposta di Claude è stata troncata: riprova con un testo più corto');
      return (d.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    },
  }),
  openai: compatibileOpenai('https://api.openai.com/v1/chat/completions', true),
  openrouter: compatibileOpenai('https://openrouter.ai/api/v1/chat/completions', false),
};

// Controlla una chiave con una richiesta che non consuma token.
export async function provaServizio(id) {
  const gemini = k => ['https://generativelanguage.googleapis.com/v1beta/models', { 'x-goog-api-key': k }];
  const x = { claude: () => ['https://api.anthropic.com/v1/models', { 'x-api-key': env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21' }],
    openai: () => ['https://api.openai.com/v1/models', { authorization: 'Bearer ' + env.OPENAI_API_KEY }],
    openrouter: () => ['https://openrouter.ai/api/v1/key', { authorization: 'Bearer ' + env.OPENROUTER_API_KEY }],
    gemini: () => gemini(env.GEMINI_API_KEY_A_PAGAMENTO), 'gemini-gratis': () => gemini(env.GEMINI_API_KEY),
    altro: () => [(env.AI_URL || '').replace(/\/+$/, '') + '/models', env.AI_CHIAVE ? { authorization: 'Bearer ' + env.AI_CHIAVE } : {}] }[id];
  if (!x) throw errore(400, 'Questo servizio non si controlla da qui');
  const [url, headers] = x();
  let risposta;
  try { risposta = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(15_000) }); await risposta.body?.cancel(); }
  catch { throw errore(502, 'Il servizio non risponde: controlla l\'indirizzo o riprova tra poco'); }
  if ([401, 403].includes(risposta.status) || (risposta.status === 400 && id.startsWith('gemini'))) throw errore(400, 'Il servizio rifiuta questa chiave: controllala o creane una nuova');
  if (!risposta.ok) throw errore(502, `Il servizio ha risposto con un errore (${risposta.status}): riprova tra poco`);
  return { ok: true };
}

// chiedi({ sistema, testo, json, temperatura, veloce, modello }) -> stringa o oggetto
// modello: uno preciso, oppure niente (o "auto") per il più economico. veloce: lavoro semplice, basta poco ragionamento.
export async function chiedi(o) {
  const prova = o.modello && o.modello !== 'auto' ? [o.modello] : inOrdine((o.sistema || '').length + o.testo.length, o.veloce);
  if (!prova.length) throw errore(503, 'AI non configurata: aggiungi la chiave di un fornitore AI in Impostazioni, Integrazioni');
  for (const [i, m] of prova.entries()) {
    try { return await chiediA(m, o); }
    catch (e) { if (i === prova.length - 1) throw e; console.error('[ai]', m, e.message, '- provo', prova[i + 1]); } // uno è giù o senza credito: il prossimo
  }
}

async function chiediA(spec, { sistema = '', testo, json = false, schemaJson, temperatura = 0.4, veloce = false }) {
  const [f, m] = dividi(spec), chiave = FORNITORI[f]?.chiave();
  if (!chiave) throw errore(503, `Manca la chiave per usare ${nomeModello(spec)}`);
  const nome = FORNITORI[f].nome, q = RICHIESTA[f]({ chiave, m, sistema: istruzioniIn(sistema), testo, json, schemaJson, temperatura, veloce });
  let stato;
  for (let tentativo = 0; tentativo < 3; tentativo++) {
    const r = await fetch(q.url, { method: 'POST', signal: AbortSignal.timeout(120_000), headers: { 'content-type': 'application/json', ...q.headers }, body: JSON.stringify(q.body) });
    stato = r.status;
    // La quota giornaliera e il credito non tornano riprovando: i dettagli dell'errore lo dicono.
    if (stato === 429) {
      const perche = await r.text();
      if (/PerDay/i.test(perche)) throw errore(429, `${nome}: finite le richieste gratuite di oggi per questo modello, riprova domani`);
      if (/insufficient_quota/.test(perche)) throw errore(429, `${nome}: credito finito, ricaricalo sul sito del fornitore`);
    }
    if (stato === 429 || stato >= 500) { await new Promise(ok => setTimeout(ok, 4000 * (tentativo + 1))); continue; }
    const d = await r.json();
    if (!r.ok) throw errore(502, `${nome}: ${d.error?.message || r.status}`);
    const out = q.leggi(d);
    if (!json) return out;
    try { return JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1)); } // qualche modello incornicia il JSON o ci scrive intorno
    catch { throw errore(502, `${nome} ha risposto in un formato non valido: riprova`); }
  }
  throw errore(429, stato === 429 ? `${nome}: troppe richieste in poco tempo${f === 'gemini' ? ' per il piano gratuito' : ''}, riprova tra un minuto` : `${nome} non risponde in questo momento, riprova tra un minuto`); // 429: il brain ritenta solo questi
}
