// I moduli di candidatura per azione: sezioni, criteri e regole di budget da riferimenti/moduli-erasmus-2027.json.
import fs from 'node:fs';
import path from 'node:path';

const FILE = path.resolve(import.meta.dirname, '../../riferimenti/moduli-erasmus-2027.json');
export const RIF = JSON.parse(fs.readFileSync(FILE, 'utf8'));
export const AZIONI = Object.keys(RIF.azioni);

// Il modulo di un'azione con le domande guida già risolte (quelle "da criterio" prendono le domande del criterio).
export function modulo(azione) {
  const a = RIF.azioni[azione];
  if (!a) return null;
  const sezioni = a.sezioni.map(s => ({
    ...s, domande: s.domande_da_criterio ? a.criteri.find(c => c.chiave === s.criterio)?.domande || [] : s.domande || [],
  }));
  return { azione, ...a, sezioni };
}

// Dal codice del bando all'azione: 'KA210' nel testo, oppure i Call ID EACEA dei partenariati.
export function azioneDaBando(b) {
  if (!b) return null;
  const testo = [b.azione, b.titolo, b.id].filter(Boolean).join(' ').toUpperCase();
  const ka = testo.match(/KA(210|220|152|154|122)/);
  if (ka) return 'KA' + ka[1];
  if (/-SSCP\b/.test(testo) || /SMALL-SCALE PARTNERSHIP/.test(testo)) return 'KA210';
  if (/-(SCP|PCOOP)/.test(testo) || /COOPERATION PARTNERSHIP/.test(testo)) return 'KA220';
  if (/YOUTH EXCHANGE/.test(testo)) return 'KA152';
  if (/YOUTH PARTICIPATION/.test(testo)) return 'KA154';
  return null;
}
