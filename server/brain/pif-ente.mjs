// I PIF dell'ente, dal più recente. Il primo è quello attuale: si allega alle email e fa da fonte per tutto il resto.
import { tutti } from '../db.mjs';

// L'anno scelto da una persona, poi quello scritto nel nome del file o nel titolo, poi la data del file (stimato).
export function annoPif(d, adesso = new Date().getFullYear()) {
  if (d.pif_anno) return { anno: d.pif_anno, stimato: false };
  for (const t of [d.percorso.split('/').pop(), d.titolo || '']) {
    const anni = [...t.matchAll(/(?<!\d)20\d\d(?!\d)/g)].map(Number).filter(a => a <= adesso + 1);
    if (anni.length) return { anno: Math.max(...anni), stimato: false };
  }
  return { anno: Number(String(d.modificato || d.creato || adesso).slice(0, 4)), stimato: true };
}

// Quelli caricati come tali e quelli col nome dell'ente che l'ingest aveva messo nel profilo.
export const pifDi = o => tutti(`SELECT id, org_id, titolo, percorso, categoria, stato, scheda, testo, creato, modificato, fonte, rif, mime, dimensione, pif_anno, pif_nome FROM documenti
  WHERE org_id = ? AND stato NOT IN ('sparito', 'saltato') AND doppione_di IS NULL AND (categoria = 'pif'
  OR (categoria = 'profilo' AND stato = 'letto' AND (titolo LIKE '%PIF%' OR percorso LIKE '%PIF%') AND instr(lower(titolo), lower(?)) > 0))`, o.id, o.nome)
  .map(d => ({ ...d, ...annoPif(d) }))
  .sort((a, b) => b.anno - a.anno || String(b.modificato || b.creato).slice(0, 10).localeCompare(String(a.modificato || a.creato).slice(0, 10)) || b.id - a.id)
  .map((d, i) => ({ ...d, attuale: i === 0 }));

// Il nome con cui il file parte: quello scelto da una persona, altrimenti quello originale.
export const nomeFile = d => { const f = d.percorso.split('/').pop(); return d.pif_nome ? d.pif_nome + (f.match(/\.[a-z0-9]+$/i)?.[0] || '') : f; };
