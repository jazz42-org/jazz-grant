// Azioni Erasmus+ decentrate (Agenzie nazionali): non sono in SEDIA. Fonte "riferimento": nessuna rete,
// legge riferimenti/erasmus-2027.json, controllato a mano sulla Guida al programma.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, oggi } from '../db.mjs';

export const nome = 'erasmus-guida';
export const FILE = path.join(ROOT, 'riferimenti/erasmus-2027.json');

// Un record bando per ogni azione e per ogni scadenza non ancora passata.
export function converti(rif, giorno) {
  const bandi = [];
  for (const a of rif.azioni || []) {
    for (const s of a.scadenze || []) {
      if (!s.data || s.data < giorno) continue;
      bandi.push({
        id: `erasmus-guida:${a.codice}-${s.data}`, fonte: nome, programma: 'Erasmus+', azione: a.codice, settore: a.settore,
        titolo: `${a.codice} ${a.titolo}${s.round ? ` (${s.round})` : ''}`, ente: a.agenzia, url: a.agenzia_url || a.guida_url,
        apertura: rif.pubblicazione || null, scadenza: s.data, scadenza_ora: s.ora || '12:00', stato: s.stato || 'aperto',
        territorio: 'IT', beneficiari: a.beneficiari || [],
        importo_min: a.importi?.length ? Math.min(...a.importi) : null, importo_max: a.importi?.length ? Math.max(...a.importi) : null,
        dotazione: null, forma: a.forma, descrizione: a.descrizione,
        dati: {
          call_id: a.call_id || null, invito: rif.invito, round: s.round || null, nota: s.nota || null,
          verificato: !!s.verificato, fonte_data: s.fonte, importi: a.importi || [], chi: a.chi,
          guida_url: a.guida_url, agenzia_url: a.agenzia_url,
        },
      });
    }
  }
  return bandi;
}

export async function raccogli() {
  return converti(JSON.parse(fs.readFileSync(FILE, 'utf8')), oggi());
}
