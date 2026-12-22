// Calcoli di budget: lump sum (KA210, KA220) e unit cost (KA152, KA154). Tutti i valori vengono dal JSON di riferimento.
import { RIF } from './moduli.mjs';

const n = v => (Number.isFinite(+v) && +v > 0 ? +v : 0);
const arrotonda = v => Math.round(v * 100) / 100;

// Contributo di viaggio a persona per la fascia del distance calculator. Sotto i 10 km: niente.
export function fasciaViaggio(km, verde, rif = RIF) {
  const f = rif.fasce_viaggio.fasce.find(f => km >= f.da && (f.a == null || km <= f.a));
  return f ? (verde ? f.verde : f.non_verde) : 0;
}

// budget = { importo, wp: [{ nome, importo, gestione }], partner: [{ nome, importo }] }
export function lumpSum(azione, budget = {}, rif = RIF) {
  const regole = rif.azioni[azione]?.budget;
  if (regole?.tipo !== 'lump-sum') return null;
  const importo = n(budget.importo);
  const wp = (budget.wp || []).map(w => ({ nome: w.nome || '', importo: n(w.importo), gestione: Boolean(w.gestione) }));
  const partner = (budget.partner || []).map(p => ({ nome: p.nome || '', importo: n(p.importo) }));
  const somma = l => arrotonda(l.reduce((t, x) => t + x.importo, 0));
  const quota = x => (importo ? arrotonda(x.importo / importo * 100) : null);
  const problemi = [];
  if (!regole.importi.includes(importo))
    problemi.push(`Il lump sum deve essere uno degli importi ammessi: ${regole.importi.map(e => e.toLocaleString('it-IT') + ' €').join(', ')}.`);
  if (importo && wp.length && somma(wp) !== importo)
    problemi.push(`La ripartizione per work package fa ${somma(wp).toLocaleString('it-IT')} €, il lump sum è ${importo.toLocaleString('it-IT')} €.`);
  if (importo && partner.length && somma(partner) !== importo)
    problemi.push(`La ripartizione per partner fa ${somma(partner).toLocaleString('it-IT')} €, il lump sum è ${importo.toLocaleString('it-IT')} €.`);
  if (regole.gestione_max_percento && importo) {
    const gestione = somma(wp.filter(w => w.gestione));
    if (gestione > importo * regole.gestione_max_percento / 100)
      problemi.push(`La gestione del progetto supera il ${regole.gestione_max_percento}% del totale (${quota({ importo: gestione })}%).`);
    if (wp.length && !wp.some(w => w.gestione)) problemi.push('Manca il work package di gestione del progetto.');
  }
  if (regole.wp_attuazione_consigliati_max && wp.filter(w => !w.gestione).length > regole.wp_attuazione_consigliati_max)
    problemi.push(`La Guida consiglia al massimo ${regole.wp_attuazione_consigliati_max} work package di attuazione.`);
  return {
    tipo: 'lump-sum', importo, ammessi: regole.importi,
    wp: wp.map(w => ({ ...w, quota: quota(w) })), partner: partner.map(p => ({ ...p, quota: quota(p) })),
    somma_wp: somma(wp), somma_partner: somma(partner), problemi,
  };
}

// budget = { paese, giorni, mesi, coaching_giorni, eventi_persone,
//   flussi: [{ da, km, verde, partecipanti, accompagnatori, meno_opportunita, giorni_extra_verde }] }
export function unitCost(azione, budget = {}, rif = RIF) {
  const regole = rif.azioni[azione]?.budget;
  if (regole?.tipo !== 'unit-cost' || !['KA152', 'KA154'].includes(azione)) return null;
  const ind = rif.supporto_individuale_gioventu;
  const tariffa = ind.euro_giorno[budget.paese] || 0;
  const problemi = [];
  if (!tariffa) problemi.push('Scegli il paese dove si svolge l\'attività: serve per il supporto individuale.');
  const voci = { viaggio: 0, individuale: 0, organizzativo: 0, inclusione: 0, gestione: 0, coaching: 0, eventi: 0 };
  const flussi = (budget.flussi || []).map(f => {
    const persone = n(f.partecipanti) + n(f.accompagnatori);
    const extra = f.verde ? Math.min(n(f.giorni_extra_verde), ind.giorni_extra_verde_max) : 0;
    const giorni = n(budget.giorni) ? n(budget.giorni) + ind.giorni_viaggio + extra : 0;
    const r = {
      ...f, persone, giorni,
      viaggio: persone * fasciaViaggio(n(f.km), Boolean(f.verde), rif),
      individuale: persone * giorni * tariffa,
      organizzativo: azione === 'KA152' ? n(f.partecipanti) * regole.supporto_organizzativo_per_partecipante : 0,
      inclusione: Math.min(n(f.meno_opportunita), n(f.partecipanti)) * regole.inclusione_organizzazioni_per_partecipante,
    };
    for (const k of ['viaggio', 'individuale', 'organizzativo', 'inclusione']) voci[k] += r[k];
    return r;
  });
  if (azione === 'KA154') {
    voci.gestione = n(budget.mesi) * regole.gestione_per_mese;
    const giorniCoach = Math.min(n(budget.coaching_giorni), regole.coaching_giorni_max);
    const gruppo = Object.values(regole.coaching_per_giorno).find(g => g.paesi.includes(budget.paese));
    if (n(budget.coaching_giorni) && !gruppo) problemi.push('Il coaching non ha una tariffa per questo paese nella Guida.');
    if (n(budget.coaching_giorni) > regole.coaching_giorni_max) problemi.push(`Il coaching si paga al massimo ${regole.coaching_giorni_max} giorni.`);
    voci.coaching = giorniCoach * (gruppo?.euro || 0);
    voci.eventi = n(budget.eventi_persone) * regole.eventi_per_persona;
    if (!n(budget.mesi)) problemi.push('Indica la durata in mesi: serve per la gestione del progetto.');
  }
  if (azione === 'KA152') {
    const partecipanti = flussi.reduce((t, f) => t + n(f.partecipanti), 0);
    const p = rif.azioni.KA152.partecipanti;
    if (flussi.length && (partecipanti < p.min || partecipanti > p.max))
      problemi.push(`Uno scambio giovanile ha da ${p.min} a ${p.max} partecipanti (leader esclusi): ora sono ${partecipanti}.`);
  }
  const totale = Object.values(voci).reduce((t, v) => t + v, 0);
  if (regole.massimo_progetto && totale > regole.massimo_progetto)
    problemi.push(`Il totale supera il massimo per progetto (${regole.massimo_progetto.toLocaleString('it-IT')} €).`);
  return { tipo: 'unit-cost', tariffa_giorno: tariffa, flussi, voci, totale, problemi };
}

export const calcolaBudget = (azione, budget) => lumpSum(azione, budget) || unitCost(azione, budget);
