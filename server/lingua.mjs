// La lingua dell'installazione: quella delle email di servizio, dei messaggi di Jazz e di ciò che l'AI scrive da sola (sintesi, traduzioni).
// L'interfaccia invece è nella lingua di chi guarda. Si sceglie creando l'amministratore, poi in Impostazioni, Tema e preferenze.
import fs from 'node:fs';
import path from 'node:path';
import { schema, uno, esegui, json, daJson, ROOT } from './db.mjs';

schema('CREATE TABLE IF NOT EXISTS opzioni (chiave TEXT PRIMARY KEY, valore TEXT)');
// [come si dice all'AI, formato delle date, nome in inglese per i prompt in inglese]
export const LINGUE_CASA = { it: ['in italiano', 'it-IT', 'Italian'], en: ['in inglese', 'en-GB', 'English'], fr: ['in francese', 'fr-FR', 'French'], es: ['in spagnolo', 'es-ES', 'Spanish'], pt: ['in portoghese', 'pt-PT', 'Portuguese'], de: ['in tedesco', 'de-DE', 'German'] };
export const linguaCasa = () => { const l = daJson(uno("SELECT valore FROM opzioni WHERE chiave = 'lingua'")?.valore, null) || process.env.JG_LINGUA; return Object.hasOwn(LINGUE_CASA, l) ? l : 'it'; };
export function salvaLinguaCasa(l) {
  if (!Object.hasOwn(LINGUE_CASA, l)) throw Object.assign(new Error('Lingua non disponibile'), { stato: 400 });
  esegui("INSERT INTO opzioni (chiave, valore) VALUES ('lingua', ?) ON CONFLICT (chiave) DO UPDATE SET valore = excluded.valore", json(l));
}
const testi = Object.fromEntries(Object.keys(LINGUE_CASA).filter(l => l !== 'it').map(l => [l, JSON.parse(fs.readFileSync(path.join(ROOT, 'lingue', l + '.json'), 'utf8'))]));

// L`Scade il ${data}` oppure L('Fonte ufficiale'): la frase italiana è la chiave, come nell'interfaccia.
export function L(frase, ...v) {
  const chiave = Array.isArray(frase) ? frase.map((x, i) => x + (i < v.length ? `{${i}}` : '')).join('') : frase;
  return (testi[linguaCasa()]?.[chiave] ?? chiave).replace(/\{(\d)\}/g, (_, n) => v[n]);
}
export const dataLunga = d => d ? new Date(d + 'T12:00:00Z').toLocaleDateString(LINGUE_CASA[linguaCasa()][1], { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }) : L("senza scadenza");
// Le istruzioni per l'AI sono in italiano; qui si dice in che lingua deve scrivere e che l'ente può essere di un altro paese.
export const istruzioniIn = s => linguaCasa() === 'it' ? s : s.replace(/in italiano/g, LINGUE_CASA[linguaCasa()][0]).replace(/(associazion[ei]) italian[ae]/g, '$1').replace(/termini ufficiali italiani/g, 'termini ufficiali');
