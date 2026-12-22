// Calcoli del rendiconto: scadenze, lump sum per work package, unit cost dalle mobilità registrate, checklist.
// Le regole vengono da riferimenti/rendiconto-erasmus.json; le tariffe dal calcolatore dei progetti (budget.mjs).
import fs from 'node:fs';
import path from 'node:path';
import { unitCost, fasciaViaggio } from '../progetti/budget.mjs';

export const REGOLE = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, '../../riferimenti/rendiconto-erasmus.json'), 'utf8'));

const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
const arrotonda = v => Math.round(v * 100) / 100;
const iso = d => d.toISOString().slice(0, 10);
export const piuGiorni = (data, g) => { const d = new Date(data + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + g); return iso(d); };
const valida = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '');

// Le scadenze di un rendiconto: report intermedio (stima a metà), report finale, saldo al più tardi.
export function calcolaScadenze({ titolo, inizio, fine, data_intermedio }, regole = REGOLE) {
  if (!valida(fine)) return [];
  const out = [];
  const r = regole.report;
  const intermedio = valida(data_intermedio) ? data_intermedio
    : valida(inizio) && fine > inizio ? iso(new Date((new Date(inizio + 'T12:00:00Z').getTime() + new Date(fine + 'T12:00:00Z').getTime()) / 2)) : null;
  if (intermedio) out.push({ tipo: 'report-intermedio', data: intermedio, titolo: `Report intermedio: ${titolo}`,
    note: valida(data_intermedio) ? null : r.intermedio.nota });
  const finale = piuGiorni(fine, r.finale.giorni_dopo_fine);
  out.push({ tipo: 'report-finale', data: finale, titolo: `Report finale: ${titolo}`, note: `${r.finale.giorni_dopo_fine} giorni dalla fine del progetto. ${r.finale.nota}` });
  out.push({ tipo: 'pagamento', data: piuGiorni(finale, r.pagamento_saldo.giorni_dopo_report), titolo: `Saldo, al più tardi: ${titolo}`, note: r.pagamento_saldo.nota });
  return out;
}

// Anni di conservazione dei documenti dal saldo (3 anni fino a 60.000 €, altrimenti 5).
export function conservazione(importo, regole = REGOLE) {
  const c = regole.conservazione;
  return n(importo) && n(importo) <= c.soglia_euro ? c.anni_sotto_soglia : c.anni;
}

// Lump sum: quota di ogni work package, attività per stato, prove, completezza.
// wp: [{ id, nome, importo, gestione, attivita: [{ id, stato }] }], prove: [{ wp_id, attivita_id }]
export function lumpSumRendiconto(importo, wp, prove) {
  const tot = n(importo);
  const conProva = new Set(prove.map(p => p.attivita_id).filter(Boolean));
  const avvisi = [];
  const righe = wp.map(w => {
    const att = w.attivita || [];
    const proveWp = prove.filter(p => p.wp_id === w.id || att.some(a => a.id === p.attivita_id)).length;
    const conta = s => att.filter(a => a.stato === s).length;
    const fatte = conta('fatta') + conta('documentata');
    const completo = att.length > 0 && fatte === att.length && proveWp > 0;
    if (!proveWp) avvisi.push(`"${w.nome || 'Work package senza nome'}" non ha ancora prove collegate.`);
    else if (att.some(a => a.stato !== 'pianificata' && !conProva.has(a.id))) avvisi.push(`"${w.nome}": ci sono attività fatte senza una prova collegata.`);
    if (conta('pianificata')) avvisi.push(`"${w.nome || 'Work package senza nome'}": ${conta('pianificata')} attività ancora da fare o da giustificare nel report.`);
    return {
      id: w.id, nome: w.nome, gestione: Boolean(w.gestione), importo: n(w.importo), quota: tot ? arrotonda(n(w.importo) / tot * 100) : null,
      attivita: att.length, pianificate: conta('pianificata'), fatte: conta('fatta'), documentate: conta('documentata'), prove: proveWp, completo,
    };
  });
  const somma = arrotonda(righe.reduce((t, w) => t + w.importo, 0));
  if (tot && righe.length && somma !== tot) avvisi.push(`I work package sommano ${somma.toLocaleString('it-IT', { useGrouping: 'always' })} €, l'importo concesso è ${tot.toLocaleString('it-IT', { useGrouping: 'always' })} €.`);
  return { tipo: 'lump-sum', importo: tot, wp: righe, somma_wp: somma, completo: arrotonda(righe.filter(w => w.completo).reduce((t, w) => t + w.importo, 0)), avvisi };
}

// Unit cost: si raggruppano le mobilità per paese e giorni e si riusa il calcolatore dei progetti.
// mobilita: [{ a (paese dell'attività), giorni, da, km, verde, partecipanti, accompagnatori, meno_opportunita, giorni_extra_verde }]
export function unitCostRendiconto(azione, mobilita, extra = {}, spese = []) {
  const voci = { viaggio: 0, individuale: 0, organizzativo: 0, inclusione: 0, gestione: 0, coaching: 0, eventi: 0 };
  const avvisi = [];
  const gruppi = new Map();
  for (const m of mobilita) {
    const k = `${m.a || ''}|${n(m.giorni)}`;
    if (!gruppi.has(k)) gruppi.set(k, { paese: m.a, giorni: n(m.giorni), flussi: [] });
    gruppi.get(k).flussi.push(m);
  }
  let calcolabile = ['KA152', 'KA154'].includes(azione);
  if (calcolabile) {
    let primo = true;
    for (const g of gruppi.values()) {
      const r = unitCost(azione, { ...g, ...(primo ? extra : {}) });
      primo = false;
      for (const k in voci) voci[k] += r.voci[k] || 0;
      for (const p of r.problemi) if (!avvisi.includes(p)) avvisi.push(p);
    }
    if (!gruppi.size && azione === 'KA154') for (const k in voci) voci[k] += unitCost(azione, extra).voci[k] || 0;
  } else {
    // shortcut: per KA122 le tariffe giornaliere le fissa l'AN, qui si calcola solo il viaggio; aggiungere le tariffe AN quando servono.
    for (const m of mobilita) voci.viaggio += (n(m.partecipanti) + n(m.accompagnatori)) * fasciaViaggio(n(m.km), Boolean(m.verde));
    avvisi.push(`Per ${azione || 'questa azione'} il calcolatore conta solo il viaggio: le tariffe giornaliere le fissa l'Agenzia nazionale.`);
  }
  for (const m of mobilita) if (!n(m.km)) { avvisi.push('Ci sono mobilità senza distanza: usa il distance calculator.'); break; }
  const eccezionali = arrotonda(spese.reduce((t, s) => t + n(s.importo), 0));
  const totale = arrotonda(Object.values(voci).reduce((t, v) => t + v, 0) + eccezionali);
  const persone = mobilita.reduce((t, m) => t + n(m.partecipanti) + n(m.accompagnatori), 0);
  const meno = mobilita.reduce((t, m) => t + Math.min(n(m.meno_opportunita), n(m.partecipanti)), 0);
  return { tipo: 'unit-cost', calcolabile, voci, eccezionali, totale, persone, meno_opportunita: meno, avvisi };
}

// Quota delle cose da provare che hanno almeno una prova: attività (lump sum) o mobilità (unit cost).
export function percentualeProve(elementi, prove, chiave) {
  if (!elementi.length) return null;
  const con = new Set(prove.map(p => p[chiave]).filter(Boolean));
  return Math.round(elementi.filter(e => con.has(e.id)).length / elementi.length * 100);
}

// Checklist audit: voci per tipo di finanziamento, stato scelto dalla persona, prove dei tipi pertinenti contate.
export function checklist(finanziamento, stati = {}, prove = [], regole = REGOLE) {
  const voci = regole.checklist.filter(v => v.per.includes(finanziamento)).map(v => ({
    chiave: v.chiave, testo: v.testo, stato: stati[v.chiave] || 'da-fare',
    prove: prove.filter(p => v.tipi.includes(p.tipo)).length,
  }));
  const valide = voci.filter(v => v.stato !== 'non-applicabile');
  const percento = valide.length ? Math.round(valide.filter(v => v.stato === 'fatto').length / valide.length * 100) : 100;
  return { voci, percento };
}
