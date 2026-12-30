// Il valutatore: controlli meccanici (sempre) e punteggio simulato per criterio con l'AI (se c'è la chiave).
import { calcolaBudget } from './budget.mjs';

// Il limite è sempre un numero: quello scelto per il progetto, se è un numero valido, altrimenti quello del modulo.
const numero = v => (typeof v === 'number' || (typeof v === 'string' && v.trim() !== '')) && Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.round(Number(v)) : null;
export const limiteDi = (progetto, sezione) => numero(progetto.dati?.limiti?.[sezione.chiave]) ?? numero(sezione.limite);

// progetto: { azione, dati: { durata, partner: [{ nome, paese }], budget, limiti } }, org: { paese }
// sezioni: { chiave: { testo } }  ->  { criteri, problemi }
export function controlliMeccanici(progetto, mod, sezioni, org = {}) {
  const problemi = [];
  const testo = k => (sezioni[k]?.testo || '').trim();
  for (const s of mod.sezioni) {
    const t = testo(s.chiave), lim = limiteDi(progetto, s);
    if (!t) problemi.push({ tipo: 'vuota', gravita: 'blocca', sezione: s.chiave, testo: `La sezione "${s.titolo}" è vuota.` });
    else if (lim && t.length > lim) problemi.push({ tipo: 'limite', gravita: 'blocca', sezione: s.chiave, testo: `"${s.titolo}" supera il limite: ${t.length} caratteri su ${lim}.` });
  }
  const criteri = mod.criteri.map(c => {
    const sue = mod.sezioni.filter(s => s.criterio === c.chiave);
    const scritte = sue.filter(s => testo(s.chiave)).length;
    if (sue.length && !scritte)
      problemi.push({ tipo: 'criterio', gravita: 'blocca', criterio: c.chiave, testo: `"${c.titolo}" è sotto soglia: nessuna sezione scritta (minimo ${c.minimo} su ${c.max}).` });
    return { chiave: c.chiave, titolo: c.titolo, max: c.max, minimo: c.minimo, sezioni: sue.length, scritte };
  });
  const d = progetto.dati || {};
  if (mod.durata_mesi && d.durata && (d.durata < mod.durata_mesi.min || d.durata > mod.durata_mesi.max))
    problemi.push({ tipo: 'regola', gravita: 'blocca', testo: `La durata di ${d.durata} mesi è fuori dall'intervallo ${mod.durata_mesi.min}-${mod.durata_mesi.max} mesi.` });
  if (!d.durata) problemi.push({ tipo: 'regola', gravita: 'avviso', testo: 'Manca la durata del progetto in mesi.' });
  if (mod.partner_minimi) {
    const partner = d.partner || [];
    const paesi = new Set([org.paese, ...partner.map(p => p.paese)].filter(Boolean).map(p => p.trim().toLowerCase()));
    if (partner.length + 1 < mod.partner_minimi.organizzazioni || paesi.size < mod.partner_minimi.paesi)
      problemi.push({ tipo: 'regola', gravita: 'blocca', testo: `Servono almeno ${mod.partner_minimi.organizzazioni} organizzazioni di ${mod.partner_minimi.paesi} paesi diversi, candidato compreso: ora ${partner.length + 1} organizzazioni di ${paesi.size} paesi.` });
  }
  const b = calcolaBudget(progetto.azione, d.budget || {});
  for (const t of b?.problemi || []) problemi.push({ tipo: 'budget', gravita: 'blocca', testo: t });
  return { criteri, problemi };
}

// Il prompt per il punteggio simulato. Rubrica: la Guida, criterio per criterio.
export function promptValutazione(progetto, mod, sezioni, contesto) {
  const criteri = mod.criteri.map(c => `- ${c.chiave} "${c.titolo_en}" (max ${c.max}, minimum ${c.minimo}):\n${c.domande.map(q => '  * ' + q).join('\n')}`).join('\n');
  const testi = mod.sezioni.map(s => `### ${s.titolo_en} [${s.chiave}]\n${(sezioni[s.chiave]?.testo || '').trim() || '(EMPTY)'}`).join('\n\n');
  return {
    sistema: 'You are an experienced Erasmus+ expert assessor. You score applications strictly against the official award criteria of the Programme Guide 2027. You never invent facts about the applicant. Answer only with JSON.',
    testo: `Action: ${mod.azione} ${mod.nome_en}. Total threshold ${mod.soglia_totale}/100.
Award criteria (score each with whole points, 0 to max; empty or vague sections score low):
${criteri}

Applicant context (from the organisation's own documents):
${contesto || '(none)'}

Project: ${progetto.titolo}${progetto.acronimo ? ` (${progetto.acronimo})` : ''}, duration ${progetto.dati?.durata || '?'} months.
Partners: ${(progetto.dati?.partner || []).map(p => `${p.nome} (${p.paese || '?'})`).join(', ') || 'none listed'}.

Application text:
${testi}

Return JSON:
{"criteri":[{"chiave":"<criterion key>","punteggio":<int>,"forza":"<one strength, Italian>","segnalazioni":["<what an assessor would flag, Italian>"]}],
 "miglioramenti":[{"azione":"<concrete change, Italian>","sezione":"<section key>","criterio":"<criterion key>","guadagno":<estimated points gained, number>}],
 "incoerenze":["<contradiction between sections, Italian>"]}`,
  };
}

// Controlla l'output dell'AI: chiavi note, punteggi interi entro il massimo, miglioramenti ordinati per guadagno.
export function leggiValutazioneAI(out, mod) {
  if (!out || !Array.isArray(out.criteri)) throw Object.assign(new Error('L\'AI ha risposto in un formato inatteso: riprova.'), { stato: 502 });
  const sezioni = new Set(mod.sezioni.map(s => s.chiave));
  const criteri = mod.criteri.map(c => {
    const r = out.criteri.find(x => x?.chiave === c.chiave);
    const p = Number(r?.punteggio);
    const punteggio = Number.isFinite(p) ? Math.max(0, Math.min(c.max, Math.round(p))) : null;
    return {
      chiave: c.chiave, punteggio, sopra_soglia: punteggio != null && punteggio >= c.minimo,
      forza: typeof r?.forza === 'string' ? r.forza : '',
      segnalazioni: Array.isArray(r?.segnalazioni) ? r.segnalazioni.filter(s => typeof s === 'string').slice(0, 6) : [],
    };
  });
  const miglioramenti = (Array.isArray(out.miglioramenti) ? out.miglioramenti : [])
    .filter(m => typeof m?.azione === 'string' && m.azione.trim())
    .map(m => ({ azione: m.azione, sezione: sezioni.has(m.sezione) ? m.sezione : null, criterio: m.criterio || null, guadagno: Math.max(0, Number(m.guadagno) || 0) }))
    .sort((a, b) => b.guadagno - a.guadagno).slice(0, 10);
  const incoerenze = (Array.isArray(out.incoerenze) ? out.incoerenze : []).filter(s => typeof s === 'string' && s.trim()).slice(0, 8);
  const totale = criteri.every(c => c.punteggio != null) ? criteri.reduce((t, c) => t + c.punteggio, 0) : null;
  return { criteri, miglioramenti, incoerenze, totale, sopra_soglia: totale != null && totale >= mod.soglia_totale && criteri.every(c => c.sopra_soglia) };
}
