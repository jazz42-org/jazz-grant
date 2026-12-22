// Contratto condiviso: il testo del brain di un'organizzazione da dare all'AI.
// Firma stabile: contestoOrg(org, domanda?) -> Promise<string>. Anagrafica + index.md + schede più pertinenti.
import fs from 'node:fs';
import path from 'node:path';
import { DATI } from '../db.mjs';
import { CATEGORIE, parole } from './regole.mjs';
import { pifDi } from './pif-ente.mjs';

const MAX = 12_000;

export async function contestoOrg(org, domanda = '') {
  const anagrafica = [
    `Organizzazione: ${org.nome} (${org.tipo || 'tipo non indicato'}), ${org.citta || ''} ${org.paese || ''}`.trim(),
    org.sito && `Sito: ${org.sito}`,
    org.descrizione && `Descrizione: ${org.descrizione}`,
    org.settori?.length && `Settori: ${org.settori.join(', ')}`,
    org.temi?.length && `Temi: ${org.temi.join(', ')}`,
    org.target?.length && `Target: ${org.target.join(', ')}`,
  ].filter(Boolean).join('\n');

  const brain = path.join(DATI, 'org', org.slug || '', 'brain');
  const leggi = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return ''; } };
  const cerca = parole(domanda);
  // Dei PIF vale solo l'attuale: quelli degli anni prima hanno dati superati.
  const vecchi = new Set((org.id ? pifDi(org) : []).map(d => d.scheda).filter(Boolean).slice(1).map(s => s.slice(0, -3)));
  let indice = leggi(path.join(brain, 'index.md')).trim().split('\n').filter(l => !vecchi.has(l.match(/^- \[\[([^\]|]+)/)?.[1])).join('\n');
  // Un brain grande ha un indice lungo: se supera un terzo dello spazio, restano profilo e righe che toccano la domanda.
  if (indice.length > MAX / 3) {
    const righe = indice.split('\n').filter(l => l.startsWith('- [['));
    const basso = l => l.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    let corto = `Indice del brain (${righe.length} schede, qui solo le più pertinenti):`;
    for (const l of [...righe.filter(l => /\[\[(profilo|pif)\//.test(l)), ...righe.filter(l => !/\[\[(profilo|pif)\//.test(l) && cerca.some(w => basso(l).includes(w)))])
      if (corto.length + l.length < MAX / 3) corto += '\n' + l;
    indice = corto;
  }
  let out = anagrafica + (indice ? '\n\n' + indice : '');

  // Ricerca semplice: punteggio = parole della domanda trovate nella scheda; senza domanda vince il profilo.
  const schede = [];
  for (const cat of CATEGORIE) {
    const dir = path.join(brain, cat);
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.md') && !vecchi.has(`${cat}/${f.slice(0, -3)}`))) {
      const testo = leggi(path.join(dir, f)).replace(/^---[\s\S]*?---\s*/, '');
      const basso = testo.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
      const punti = cerca.reduce((n, w) => n + (basso.includes(w) ? 1 : 0), 0) + (cat === 'profilo' || cat === 'pif' ? 0.5 : cat === 'esperienza' ? 0.2 : 0);
      schede.push({ punti, testo: `\n\n--- Scheda ${cat}/${f.slice(0, -3)} ---\n${testo.trim()}` });
    }
  }
  for (const s of schede.sort((a, b) => b.punti - a.punti)) {
    if (cerca.length && s.punti < 1) break; // con una domanda, solo le schede che la toccano
    if (out.length + s.testo.length > MAX) continue;
    out += s.testo;
  }
  return out;
}
