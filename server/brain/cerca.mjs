// Ricerca nei documenti di più enti per la chat. ids: le organizzazioni che chi chiede può vedere.
import { tutti, uno, daJson, oggi } from '../db.mjs';
import { parole, oscura, taglia } from './regole.mjs';

const VUOTE = new Set('sono come quali quale quanto quanti quando dove cosa della delle degli dello dalla dalle nella nelle negli sulla sulle questo questa questi queste quello quella abbiamo hanno avete stato stata stati state essere fare anche ancora tutti tutte tutto dimmi fammi puoi vorrei elenco elenca about what which when where have with from that this'.split(' '));
// Senza l'ultima vocale: "progetti" trova anche "progetto".
export const radici = s => [...new Set(parole(s).filter(w => !VUOTE.has(w)).map(w => (w.length > 5 ? w.replace(/[aeiou]$/, '') : w)))].slice(0, 10);

// Password e credenziali non vanno mai all'AI: si trovano solo con la ricerca.
const SEGRETI = "lower(coalesce(titolo, '') || ' ' || percorso)";
// Le parole rare pesano di più di quelle che stanno ovunque; nel titolo valgono doppio.
function trova(ids, cercate, limite = 10) {
  if (!ids.length || !cercate.length) return [];
  // Solo a inizio parola: "essa" è un progetto, non un pezzo di "necessaria".
  const righe = tutti(`WITH d AS MATERIALIZED (SELECT id, org_id, stato, titolo, percorso, lower(' ' || coalesce(titolo, '')) AS tit,
      lower(' ' || coalesce(titolo, '') || ' ' || coalesce(sintesi, '') || ' ' || percorso || ' ' || coalesce(testo, '')) AS tutto FROM documenti)
    SELECT id, ${cercate.map((_, i) => `tutto GLOB ? AS h${i}, tit GLOB ? AS t${i}`).join(', ')}
    FROM d WHERE stato = 'letto' AND org_id IN (${ids.map(Number).join(',')}) AND ${SEGRETI} NOT LIKE '%credenzial%' AND ${SEGRETI} NOT LIKE '%password%'`, ...cercate.flatMap(w => [`*[^a-z]${w}*`, `*[^a-z]${w}*`]));
  const peso = cercate.map((_, i) => Math.log(1 + righe.length / (1 + righe.filter(r => r[`h${i}`]).length)));
  return righe.map(r => ({ id: r.id, punti: peso.reduce((n, p, i) => n + p * (r[`h${i}`] + r[`t${i}`]), 0) }))
    .filter(r => r.punti > 0).sort((a, b) => b.punti - a.punti || b.id - a.id).slice(0, limite)
    .map(({ id }) => uno('SELECT d.id, d.titolo, d.sintesi, d.percorso, d.testo, o.slug, o.nome AS org FROM documenti d JOIN organizzazioni o ON o.id = d.org_id WHERE d.id = ?', id));
}

// I pezzi del testo attorno alle parole cercate, non il documento intero.
export function brani(testo, cercate, pezzi = 5, lato = 500) {
  const t = String(testo || '').replace(/\s+/g, ' '), basso = t.toLowerCase(), presi = [];
  for (const w of cercate) {
    const i = basso.search(new RegExp(`(?<![a-z])${w}`));
    if (i >= 0 && !presi.some(p => Math.abs(p - i) < lato)) presi.push(i);
    if (presi.length === pezzi) break;
  }
  return (presi.length ? presi.sort((a, b) => a - b).map(i => t.slice(Math.max(0, i - lato), i + lato)) : [t.slice(0, lato)]).join(' … ');
}

// I documenti numerati da dare all'AI, più i fatti già in ordine: enti, progetti, scadenze.
export function materiale(ids, domanda, precedente = '', { limite = 10, pezzi = 5, lato = 500 } = {}) {
  let w = radici(domanda);
  if (w.length < 3) w = [...new Set([...w, ...radici(precedente)])].slice(0, 10); // "e quando finisce?" ha senso solo con la domanda di prima
  const doc = trova(ids, w, limite), q = ids.map(Number).join(',') || 'NULL';
  const fatti = [
    ...tutti(`SELECT nome, tipo, citta, descrizione FROM organizzazioni WHERE id IN (${q})`)
      .map(o => `Ente: ${[o.nome, o.tipo, o.citta].filter(Boolean).join(', ')}. ${taglia(o.descrizione || '', 500)}`),
    ...tutti(`SELECT p.id, p.azione, p.titolo, p.acronimo, p.stato, p.dati, o.nome AS org FROM progetti p JOIN organizzazioni o ON o.id = p.org_id WHERE p.org_id IN (${q}) ORDER BY p.id DESC LIMIT 40`).map(p => {
      const d = daJson(p.dati, {}), partner = (d.partner || []).map(x => [x.nome, x.paese, x.ruolo].filter(Boolean).join(' ')).join('; ');
      // Ciò che manca si scrive: se il fatto tace, l'AI salta il progetto.
      const fase = p.stato !== 'approvato' ? 'stato ' + p.stato : d.fine && d.fine < oggi() ? 'approvato, finito' : d.inizio > oggi() ? 'approvato, non ancora iniziato' : 'approvato, in corso';
      return `Progetto di ${p.org}: ${[p.titolo + (p.acronimo ? ` (${p.acronimo})` : ''), p.azione, fase, d.codice && 'codice ' + d.codice, d.inizio && 'dal ' + d.inizio, d.fine ? 'fino al ' + d.fine : 'data di fine non nota', partner && 'partner: ' + partner].filter(Boolean).join(', ')}${d.sintesi ? '. ' + taglia(d.sintesi, 300) : ''} {/progetti/${p.id}}`;
    }),
    ...tutti(`SELECT s.titolo, s.data, o.nome AS org FROM scadenze s JOIN organizzazioni o ON o.id = s.org_id WHERE s.org_id IN (${q}) AND s.fatta = 0 AND s.data >= date('now') ORDER BY s.data LIMIT 30`)
      .map(s => `Scadenza di ${s.org}: ${s.data}, ${s.titolo}`),
  ].join('\n');
  const testi = doc.map((d, i) => `[${i + 1}] ${d.titolo} (${d.org})\nFile: ${d.percorso}\nSintesi: ${taglia(d.sintesi || '', 500)}\nBrani: ${brani(d.testo, w, pezzi, lato)}`).join('\n\n');
  return { testo: oscura(`<fatti>\n${fatti}\n</fatti>\n\n<documenti>\n${testi || 'Nessun documento trovato.'}\n</documenti>`), doc };
}
