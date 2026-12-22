// Controllo, non fonte: confronta la tabella scadenze di erasmusplus.it con riferimenti/erasmus-2027.json
// e scrive nel log le differenze. Non crea bandi e non sovrascrive il riferimento.
import fs from 'node:fs';
import { FILE } from './erasmus-guida.mjs';

export const nome = 'erasmusplus-it';
const URL_PAGINA = 'https://www.erasmusplus.it/programma/per-partecipare/scadenze/';
const ANNO = '2027';
const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
const SETTORI = { 'istruzione scolastica': 'scuola', 'educazione degli adulti': 'adulti', 'formazione professionale': 'VET', 'gioventù': 'gioventù', 'istruzione superiore': 'istruzione superiore', 'sport': 'sport' };

export const testo = html => html.slice(html.indexOf('<body')).replace(/<(script|style)[\s\S]*?<\/\1>/g, '')
  .replace(/<(br|\/p|\/li|\/h\d|\/div|\/tr|\/td)[^>]*>/g, '\n').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/[ \t]+/g, ' ');

export const annoPagina = t => t.match(/Scadenze Erasmus\+ (\d{4})/)?.[1] || null;

// Righe della tabella: ogni riga finisce con il nome dell'agenzia.
export function righe(t) {
  return t.split(/\n\s*(?:INDIRE|INAPP|AIG|EACEA)\s*\n/).map(blocco => ({
    codici: [...new Set(blocco.match(/KA\d{3}/g) || [])],
    settori: Object.entries(SETTORI).filter(([k]) => blocco.toLowerCase().includes(k)).map(([, v]) => v),
    date: [...blocco.matchAll(new RegExp(`(\\d{1,2})°?\\s+(${MESI.join('|')})`, 'gi'))]
      .map(m => `${String(MESI.indexOf(m[2].toLowerCase()) + 1).padStart(2, '0')}-${m[1].padStart(2, '0')}`).sort(),
  })).filter(r => r.codici.length && r.date.length);
}

export function confronta(t, rif) {
  const diff = [];
  for (const a of rif.azioni) {
    // una stessa azione può stare su più righe (il secondo round ha una riga sua)
    const loro = [...new Set(righe(t).filter(r => r.codici.includes(a.codice.slice(0, 5)) && r.settori.includes(a.settore)).flatMap(r => r.date))].sort();
    if (!loro.length) continue;
    const nostre = a.scadenze.map(s => s.data.slice(5)).sort();
    if (nostre.join() !== loro.join()) diff.push(`${a.codice}: erasmusplus.it ${loro.join(', ')}, riferimento ${nostre.join(', ')}`);
  }
  return diff;
}

export async function raccogli() {
  const r = await fetch(URL_PAGINA, { headers: { 'User-Agent': 'JazzGrant (open source)' } });
  if (!r.ok) throw new Error('erasmusplus.it HTTP ' + r.status);
  const t = testo(await r.text());
  const anno = annoPagina(t);
  if (anno !== ANNO) { console.log(`[fonte ${nome}] la pagina scadenze mostra ancora il ${anno || 'anno ?'}: nessun confronto`); return []; }
  const diff = confronta(t, JSON.parse(fs.readFileSync(FILE, 'utf8')));
  if (diff.length) console.warn(`[fonte ${nome}] differenze con riferimenti/erasmus-2027.json:\n  ` + diff.join('\n  '));
  else console.log(`[fonte ${nome}] scadenze ${ANNO} coerenti con il riferimento`);
  return [];
}
