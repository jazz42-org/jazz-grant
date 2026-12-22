// Google Calendar: gli eventi degli account collegati si vedono accanto alle scadenze; le scadenze vanno in un calendario
// "JazzGrant" creato da noi nell'account collegato. Degli altri calendari non si tocca nulla.
import { r } from '../http.mjs';
import { tutti, uno } from '../db.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import '../scadenze.mjs'; // la tabella delle scadenze
import { lavoro } from '../lavori.mjs';
import { baseUrl } from '../alert/email.mjs';
import { collegamentiDi, collegamentiTutti, gapi, salvaDati, segnaErrore } from '../google.mjs';

const MESE = /^\d{4}-(0[1-9]|1[0-2])$/;
const giornoRoma = iso => new Date(iso).toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
const oraRoma = iso => new Date(iso).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hour: '2-digit', minute: '2-digit' });

// Eventi del mese, letti al momento: non si salvano. Quelli segnati privati su Google si vedono solo come "Occupato".
r('GET', '/api/organizzazioni/:id/eventi', async ({ params, query }) => {
  const o = orgDa(params.id), mese = MESE.test(query.mese || '') ? query.mese : new Date().toISOString().slice(0, 7);
  const [a, m] = mese.split('-').map(Number);
  // un giorno di margine ai due lati per il fuso orario: l'interfaccia mostra comunque solo i giorni del mese
  const timeMin = new Date(Date.UTC(a, m - 1, 0)).toISOString(), timeMax = new Date(Date.UTC(a, m, 2)).toISOString();
  const eventi = [], errori = [];
  for (const c of collegamentiDi(o.id, 'calendario')) try {
    const d = await gapi(c, 'calendar/v3/calendars/primary/events', { params: { timeMin, timeMax, singleEvents: true, orderBy: 'startTime', maxResults: 250 } });
    for (const e of d.items || []) if (e.status !== 'cancelled' && e.start) eventi.push({
      id: c.id + ':' + e.id, titolo: ['private', 'confidential'].includes(e.visibility) ? 'Occupato' : e.summary || 'Senza titolo',
      data: e.start.date || giornoRoma(e.start.dateTime), ora: e.start.dateTime ? oraRoma(e.start.dateTime) : null, link: e.htmlLink, account: c.email });
  } catch (e) { errori.push(e.message); }
  return { eventi, errori };
});

const dopo = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10); };
export function eventoDa(s) {
  const quando = { dateTime: `${s.data}T${s.ora}:00`, timeZone: 'Europe/Brussels' };
  return {
    id: 'scad' + String(s.id).padStart(4, '0'), // Google accetta solo a-v e 0-9, almeno 5 caratteri: un id fisso evita i doppioni
    summary: (s.fatta ? 'Fatta: ' : '') + s.titolo, description: [s.note, baseUrl() + '/scadenze'].filter(Boolean).join('\n'),
    status: 'confirmed', transparency: 'transparent',
    ...(/^\d{2}:\d{2}$/.test(s.ora || '') ? { start: quando, end: quando } : { start: { date: s.data }, end: { date: dopo(s.data) } }),
  };
}

// Porta il calendario JazzGrant di un account allo stato delle scadenze. dati.inviati = { id evento: ultimo invio }.
export async function sincronizza(c, chiama = gapi) {
  const org = uno('SELECT nome FROM organizzazioni WHERE id = ?', c.org_id);
  if (!c.dati.calendario) {
    const nuovo = await chiama(c, 'calendar/v3/calendars', { metodo: 'POST', dati: { summary: 'JazzGrant, ' + org.nome, timeZone: 'Europe/Rome' } });
    salvaDati(c, { calendario: nuovo.id, inviati: {} });
  }
  const calendario = 'calendar/v3/calendars/' + encodeURIComponent(c.dati.calendario), base = calendario + '/events';
  const inviati = { ...c.dati.inviati };
  const voluti = new Map(tutti('SELECT * FROM scadenze WHERE org_id = ?', c.org_id).map(eventoDa).map(e => [e.id, e]));
  try {
    for (const [id, e] of voluti) {
      const testo = JSON.stringify(e);
      if (inviati[id] === testo) continue;
      // PUT su un evento cancellato lo riporta in vita; se non è mai esistito, si crea
      try { await chiama(c, `${base}/${id}`, { metodo: 'PUT', dati: e }); }
      catch (x) { if (x.google !== 404) throw x; await chiama(c, base, { metodo: 'POST', dati: e }); }
      inviati[id] = testo;
    }
    for (const id of Object.keys(inviati)) if (!voluti.has(id)) {
      await chiama(c, `${base}/${id}`, { metodo: 'DELETE' }).catch(x => { if (![404, 410].includes(x.google)) throw x; });
      delete inviati[id];
    }
  } catch (x) {
    // Calendario cancellato a mano su Google: al prossimo giro se ne crea uno nuovo
    if (x.google === 404) return salvaDati(c, { calendario: null, inviati: {} });
    salvaDati(c, { inviati }); throw x;
  }
  salvaDati(c, { inviati });
}

lavoro('calendario', 10, async () => {
  for (const c of collegamentiTutti('calendario')) try { await sincronizza(c); segnaErrore(c, null); }
  catch (e) { segnaErrore(c, e.message); console.error('[calendario]', c.id, e.message); }
});
