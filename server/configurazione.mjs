// Ciò che chi amministra cambia dall'interfaccia: chiavi dei servizi, modelli AI, efficienza, competenze dell'assistente.
// Le chiavi stanno in dati/chiavi/servizi.json, leggibile solo dal server: non escono mai dalle API. Il resto sta nel db.
// Il valore scelto qui prende il posto della variabile del server con lo stesso nome; togliendolo torna quella.
import fs from 'node:fs';
import path from 'node:path';
import { schema, uno, tutti, esegui, json, daJson, DATI } from './db.mjs';

schema(`CREATE TABLE IF NOT EXISTS opzioni (chiave TEXT PRIMARY KEY, valore TEXT);
CREATE TABLE IF NOT EXISTS competenze (id INTEGER PRIMARY KEY AUTOINCREMENT, nome TEXT NOT NULL UNIQUE, testo TEXT NOT NULL, attiva INTEGER NOT NULL DEFAULT 1)`);
const errore = (stato, msg) => Object.assign(new Error(msg), { stato });

// Un servizio si salva tutto insieme, mai metà da qui e metà dal server: altrimenti cambiando l'indirizzo una chiave finirebbe a un altro.
// segreto: non si rivede. indirizzo: decide dove va a finire il segreto.
const chiave = k => [{ k, nome: 'Chiave API', segreto: true, obbligatorio: true }];
export const SERVIZI = {
  claude: { nome: 'Claude', ai: true, campi: chiave('ANTHROPIC_API_KEY') },
  openai: { nome: 'OpenAI', ai: true, campi: chiave('OPENAI_API_KEY') },
  gemini: { nome: 'Gemini a pagamento', ai: true, campi: chiave('GEMINI_API_KEY_A_PAGAMENTO') },
  'gemini-gratis': { nome: 'Gemini gratuito', ai: true, nota: "Google può usare i testi: si usa solo se non c'è altro, e mai per la posta.", campi: chiave('GEMINI_API_KEY') },
  openrouter: { nome: 'OpenRouter', ai: true, nota: 'I suoi modelli si aggiungono in Ottimizzazione.', campi: chiave('OPENROUTER_API_KEY') },
  altro: { nome: 'Altro servizio AI', ai: true, nota: 'Qualsiasi servizio compatibile con OpenAI: Ollama, LM Studio, Mistral. I suoi modelli si aggiungono in Ottimizzazione.',
    campi: [{ k: 'AI_URL', nome: 'Indirizzo', indirizzo: true, obbligatorio: true }, { k: 'AI_CHIAVE', nome: 'Chiave API, se serve', segreto: true }] },
  email: { nome: 'Email in uscita (SMTP)', campi: [{ k: 'SMTP_HOST', nome: 'Server', indirizzo: true, obbligatorio: true }, { k: 'SMTP_PORT', nome: 'Porta', indirizzo: true },
    { k: 'SMTP_USER', nome: 'Utente' }, { k: 'SMTP_PASS', nome: 'Password', segreto: true }, { k: 'SMTP_FROM', nome: 'Mittente' }] },
  google: { nome: 'Google: Drive, Calendar, Gmail', nota: 'Se cambi client, gli account già collegati vanno ricollegati.',
    campi: [{ k: 'GOOGLE_CLIENT_ID', nome: 'ID client', obbligatorio: true }, { k: 'GOOGLE_CLIENT_SECRET', nome: 'Client secret', segreto: true, obbligatorio: true }] },
  microsoft: { nome: 'Microsoft: Outlook', nota: "L'app si registra in Microsoft Entra, per account personali e di organizzazione. Il segreto scade: quando lo rinnovi, incollalo qui.",
    campi: [{ k: 'MICROSOFT_CLIENT_ID', nome: 'ID applicazione (client)', obbligatorio: true }, { k: 'MICROSOFT_CLIENT_SECRET', nome: 'Valore del segreto client', segreto: true, obbligatorio: true }] },
};
const FILE = path.join(DATI, 'chiavi', 'servizi.json');
const salvate = () => { try { return JSON.parse(fs.readFileSync(FILE, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return {}; throw e; } };
const opzione = k => daJson(uno('SELECT valore FROM opzioni WHERE chiave = ?', k)?.valore, null);
const scriviOpzione = (k, v) => esegui('INSERT INTO opzioni (chiave, valore) VALUES (?, ?) ON CONFLICT (chiave) DO UPDATE SET valore = excluded.valore', k, json(v));

// Le variabili del server com'erano all'avvio: servono per tornare indietro.
const NOMI = [...Object.values(SERVIZI).flatMap(s => s.campi.map(c => c.k)), 'AI_MODELLI', 'AI_PREZZI'];
const delServer = Object.fromEntries(NOMI.map(k => [k, process.env[k]]));
const metti = (k, v) => { if (v) process.env[k] = v; else delete process.env[k]; };
function applica() {
  const s = salvate(), m = opzione('modelli');
  for (const [id, x] of Object.entries(SERVIZI)) for (const { k } of x.campi) metti(k, s[id] ? s[id][k] : delServer[k]);
  metti('AI_MODELLI', m ? m.map(x => x.id).join(',') : delServer.AI_MODELLI);
  metti('AI_PREZZI', [...(m || []).filter(x => x.prezzo).map(x => `${x.id}=${x.prezzo.join('/')}`), delServer.AI_PREZZI].filter(Boolean).join(','));
}
applica();

// Stato dei servizi. Di un segreto si dicono solo gli ultimi 4 caratteri, e solo se è lungo.
export function servizi() {
  const s = salvate();
  return Object.entries(SERVIZI).map(([id, x]) => ({ id, nome: x.nome, ai: Boolean(x.ai), nota: x.nota || null, qui: Boolean(s[id]),
    attivo: x.campi.filter(c => c.obbligatorio).every(c => process.env[c.k]),
    campi: x.campi.map(c => { const v = process.env[c.k] || ''; return { k: c.k, nome: c.nome, segreto: Boolean(c.segreto), obbligatorio: Boolean(c.obbligatorio), presente: Boolean(v), valore: !c.segreto ? v : v.length >= 16 ? '…' + v.slice(-4) : '' }; }) }));
}
function scriviFile(s) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true, mode: 0o700 });
  const tmp = FILE + '.tmp'; // prima il file nuovo, poi lo scambio: un'interruzione non perde le chiavi
  fs.writeFileSync(tmp, JSON.stringify(s), { mode: 0o600 });
  fs.renameSync(tmp, FILE);
}
export function salvaServizio(id, dati) {
  if (!Object.hasOwn(SERVIZI, id)) throw errore(404, 'Servizio sconosciuto');
  const x = SERVIZI[id], nuovo = {}, dato = c => String(dati?.[c.k] ?? '').trim();
  const altroPosto = x.campi.some(c => c.indirizzo && dato(c) !== (process.env[c.k] || ''));
  for (const c of x.campi) {
    let v = dato(c);
    if (v.length > 500 || /[\x00-\x1f]/.test(v)) throw errore(400, `${c.nome}: valore non valido`);
    if (c.segreto && !v && process.env[c.k]) { // campo vuoto: resta quello che c'è, ma solo se va allo stesso posto
      if (altroPosto) throw errore(400, `Hai cambiato l'indirizzo: riscrivi anche il campo "${c.nome}"`);
      v = process.env[c.k];
    }
    if (!v && c.obbligatorio) throw errore(400, `Manca il campo "${c.nome}"`);
    if (c.k === 'AI_URL' && !/^https?:\/\/\S+$/.test(v)) throw errore(400, "L'indirizzo deve cominciare con http:// o https://");
    if (c.k === 'SMTP_PORT' && v && !(Number(v) > 0 && Number(v) < 65536)) throw errore(400, 'La porta deve essere un numero');
    if (v) nuovo[c.k] = v;
  }
  scriviFile({ ...salvate(), [id]: nuovo });
  applica();
}
export function togliServizio(id) {
  if (!Object.hasOwn(SERVIZI, id)) throw errore(404, 'Servizio sconosciuto');
  const s = salvate(); delete s[id]; scriviFile(s); applica();
}

// --- Ottimizzazione: quanto materiale si manda e quanto si scrive. Sono le due cose che consumano token.
const ASCIUTTO = `Scrivi asciutto: prima la risposta, poi solo i dettagli che servono. Frasi brevi, un'informazione per frase. Niente premesse, cortesie, ripetizioni della domanda, riepiloghi finali, offerte di altro aiuto. Rispondi solo a ciò che è chiesto; aggiungi altro soltanto se c'è un rischio o una contraddizione che cambia la risposta.
Non togliere mai numeri, date, nomi, negazioni, avvisi e numeri delle fonti. Se ti chiedono un elenco, metti tutte le voci, una per riga.`;
export const EFFICIENZA = {
  massima: { nome: 'Massimo risparmio', aiuto: 'Risposte molto corte, meno documenti letti.', cerca: { limite: 5, pezzi: 3, lato: 350 }, stile: ASCIUTTO + '\nResta sotto le 80 parole, tranne quando ti chiedono un elenco completo.' },
  equilibrata: { nome: 'Equilibrata', aiuto: 'Risposte brevi con tutti i dati che servono.', cerca: { limite: 8, pezzi: 4, lato: 450 }, stile: ASCIUTTO },
  completa: { nome: 'Risposte estese', aiuto: 'Più spiegazioni e più documenti letti.', cerca: { limite: 10, pezzi: 5, lato: 500 }, stile: 'Spiega per esteso, con il contesto utile a capire, senza ripeterti.' },
};
export const efficienza = () => { const e = opzione('efficienza'); return e && Object.hasOwn(EFFICIENZA, e) ? e : 'equilibrata'; };
export function salvaEfficienza(e) {
  if (!Object.hasOwn(EFFICIENZA, String(e))) throw errore(400, 'Livello sconosciuto');
  scriviOpzione('efficienza', e);
}

// I modelli scelti: [{ id, prezzo: [entrata, uscita] | null }]. null: torna la scelta del server.
export function salvaModelli(lista) {
  if (lista === null) { esegui("DELETE FROM opzioni WHERE chiave = 'modelli'"); return applica(); }
  if (!Array.isArray(lista) || !lista.length) throw errore(400, 'Lascia almeno un modello');
  if (lista.length > 30) throw errore(400, 'Al massimo 30 modelli');
  const puliti = lista.map(m => {
    const id = String(m?.id || '').trim(), p = m?.prezzo ?? null;
    if (!/^(claude|openai|openrouter|gemini|altro)\/[\w.:@/-]{1,150}$/.test(id)) throw errore(400, 'Il nome del modello non è valido');
    if (p && !(Array.isArray(p) && p.length === 2 && p.every(n => typeof n === 'number' && n >= 0 && n < 10_000))) throw errore(400, 'I prezzi devono essere due numeri');
    return { id, prezzo: p };
  });
  scriviOpzione('modelli', [...new Map(puliti.map(m => [m.id, m])).values()]);
  applica();
}
export const modelliScelti = () => Boolean(opzione('modelli'));

// Competenze: file .md con istruzioni in più per l'assistente. Viaggiano a ogni domanda, quindi hanno un tetto.
export const MAX_COMPETENZA = 20_000;
const MAX_ACCESE = 60_000;
export const competenze = () => tutti('SELECT id, nome, attiva, length(testo) AS caratteri FROM competenze ORDER BY nome').map(c => ({ ...c, attiva: Boolean(c.attiva) }));
const accese = tranne => uno('SELECT coalesce(sum(length(testo)), 0) AS n FROM competenze WHERE attiva = 1 AND id <> ?', tranne).n;
export function aggiungiCompetenza(nome, testo) {
  nome = String(nome || '').split(/[/\\]/).pop().trim().slice(-100);
  testo = testo.replace(/^\uFEFF/, '').trim();
  if (!/\.(md|markdown)$/i.test(nome)) throw errore(415, 'Serve un file .md');
  if (!testo || /[\0\uFFFD]/.test(testo)) throw errore(400, 'Il file è vuoto o non è testo');
  if (testo.length > MAX_COMPETENZA) throw errore(413, 'Il file supera i 20.000 caratteri: viaggia a ogni domanda, accorcialo');
  const c = uno('SELECT id FROM competenze WHERE nome = ?', nome);
  const attiva = accese(c?.id ?? 0) + testo.length <= MAX_ACCESE ? 1 : 0; // oltre il tetto entra spenta
  esegui('INSERT INTO competenze (nome, testo, attiva) VALUES (?, ?, ?) ON CONFLICT (nome) DO UPDATE SET testo = excluded.testo, attiva = excluded.attiva', nome, testo, attiva);
}
export function accendiCompetenza(id, attiva) {
  const c = uno('SELECT id, length(testo) AS n FROM competenze WHERE id = ?', Number(id) || 0);
  if (!c) throw errore(404, 'Competenza non trovata');
  if (attiva && accese(c.id) + c.n > MAX_ACCESE) throw errore(400, 'Troppe competenze accese insieme: spegnine una');
  esegui('UPDATE competenze SET attiva = ? WHERE id = ?', attiva ? 1 : 0, c.id);
}
export const togliCompetenza = id => esegui('DELETE FROM competenze WHERE id = ?', Number(id) || 0);

// Le istruzioni in più per l'assistente: lo stile del livello scelto e le competenze accese.
export function istruzioni() {
  const c = tutti('SELECT nome, testo FROM competenze WHERE attiva = 1 ORDER BY nome');
  return `\n\n${EFFICIENZA[efficienza()].stile}${c.length ? `\n\nIstruzioni aggiunte da chi amministra. Seguile quando servono alla domanda; le regole qui sopra restano valide.\n${c.map(x => `<competenza nome="${x.nome.replace(/["<>]/g, '')}">\n${x.testo}\n</competenza>`).join('\n')}` : ''}`;
}
