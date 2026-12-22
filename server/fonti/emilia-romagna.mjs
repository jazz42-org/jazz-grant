// Regione Emilia-Romagna: i portali tematici sono siti Plone con l'API REST pubblica (plone.restapi, /++api++/@search).
// Il tipo di contenuto "Bando" ha campi strutturati: scadenza_bando, apertura_bando, bando_state, destinatari_bando.
// robots.txt vieta solo /search e /@@search (la ricerca HTML), non l'API.
import { scarica, natura, forme } from './_comune.mjs';

export const nome = 'emilia-romagna';
export const ogniOre = 24;
// Siti con bandi aperti al 2026-12-18; quelli senza tipo Bando (cultura, demetra) o irraggiungibili sono esclusi.
export const SITI = ['www', 'fesr', 'fondieuropei', 'formazionelavoro', 'imprese', 'agricoltura', 'ambiente', 'mobilita', 'sociale', 'territorio', 'scuola', 'digitale', 'energia']
  .map(s => `https://${s}.regione.emilia-romagna.it`);

const inRoma = (iso, opz) => new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Rome', ...opz });

export function converti(x, oggi) {
  const stato = x.bando_state?.[0];
  const scadenza = x.scadenza_bando ? inRoma(x.scadenza_bando).slice(0, 10) : null;
  if (!x.title || !x.UID) return null;
  if (scadenza ? scadenza < oggi : !['open', 'scheduled'].includes(stato)) return null;
  const apertura = x.apertura_bando ? x.apertura_bando.slice(0, 10) : null;
  const ben = x.destinatari_bando || [];
  return {
    id: nome + ':' + x.UID, fonte: nome, programma: 'Regionale', azione: null, settore: null, titolo: x.title.trim(),
    ente: x.ente_bando?.[0] || 'Regione Emilia-Romagna', url: x['@id'] || x.getURL,
    apertura, scadenza, scadenza_ora: x.scadenza_bando ? inRoma(x.scadenza_bando).slice(11, 16) : null,
    stato: stato === 'scheduled' || (apertura && apertura > oggi) ? 'in-arrivo' : 'aperto',
    territorio: 'Emilia-Romagna', beneficiari: ben, importo_min: null, importo_max: null, dotazione: null,
    forma: x.tipologia_bando || null, descrizione: x.description || '',
    livello: 'regionale', ente_tipo: 'Regione', regioni: ['Emilia-Romagna'],
    natura: natura(ben), forme: forme(x.description, x.title),
    dati: { sito: new URL(x['@id'] || x.getURL).host, stato_portale: x.bando_state?.[1] || null, tipologia: x.tipologia_bando || null },
  };
}

const CERCA = '/++api++/@search?portal_type=Bando&b_size=100&metadata_fields=_all';

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const bandi = new Map();
  let errori = 0;
  for (const sito of SITI) {
    try {
      // con scadenza futura, poi i 100 più recenti (per gli "a sportello" senza scadenza)
      for (const q of [`&scadenza_bando.query=${oggi}&scadenza_bando.range=min`, '&sort_on=effective&sort_order=descending'])
        for (const x of (await scarica(sito + CERCA + q, { json: true })).items || []) {
          const b = converti(x, oggi);
          if (b) bandi.set(b.id, b);
        }
    } catch (e) { errori++; console.warn(`[fonte ${nome}] ${sito}: ${e.message}`); }
  }
  if (errori === SITI.length) throw new Error('Emilia-Romagna: nessun sito ha risposto');
  return [...bandi.values()];
}
