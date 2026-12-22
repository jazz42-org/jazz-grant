// Feed iCalendar (RFC 5545) delle scadenze di un'organizzazione, per abbonarsi da Google Calendar.

const escape = s => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
// Righe al massimo di 75 ottetti: si spezzano con CRLF + spazio.
function piega(riga) {
  const out = [];
  let pezzo = '', byte = 0;
  for (const c of riga) {
    const n = Buffer.byteLength(c);
    if (byte + n > (out.length ? 74 : 75)) { out.push(pezzo); pezzo = ''; byte = 0; }
    pezzo += c; byte += n;
  }
  out.push(pezzo);
  return out.join('\r\n ');
}
const giorno = d => d.replaceAll('-', '');
const dopo = d => { const x = new Date(d + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10).replaceAll('-', ''); };

const VTIMEZONE = ['BEGIN:VTIMEZONE', 'TZID:Europe/Brussels',
  'BEGIN:DAYLIGHT', 'TZOFFSETFROM:+0100', 'TZOFFSETTO:+0200', 'TZNAME:CEST', 'DTSTART:19700329T020000', 'RRULE:FREQ=YEARLY;BYMONTH=3;BYDAY=-1SU', 'END:DAYLIGHT',
  'BEGIN:STANDARD', 'TZOFFSETFROM:+0200', 'TZOFFSETTO:+0100', 'TZNAME:CET', 'DTSTART:19701025T030000', 'RRULE:FREQ=YEARLY;BYMONTH=10;BYDAY=-1SU', 'END:STANDARD',
  'END:VTIMEZONE'];

const TIPI = { candidatura: 'Scadenza candidatura', esito: 'Esito atteso', avvio: 'Avvio progetto', 'report-intermedio': 'Report intermedio', 'report-finale': 'Report finale', pagamento: 'Pagamento', altro: 'Scadenza' };

// scadenze: righe della tabella scadenze; baseUrl: per il link a JazzGrant nella descrizione.
export function creaIcs({ nomeOrg, scadenze, baseUrl = '', adesso = new Date() }) {
  const stamp = adesso.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const righe = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//JazzGrant//Scadenze//IT', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${escape('JazzGrant, ' + nomeOrg)}`, 'X-WR-TIMEZONE:Europe/Brussels', ...VTIMEZONE];
  for (const s of scadenze) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s.data || '')) continue;
    const quando = /^\d{2}:\d{2}$/.test(s.ora || '')
      ? [`DTSTART;TZID=Europe/Brussels:${giorno(s.data)}T${s.ora.replace(':', '')}00`, 'DURATION:PT1H']
      : [`DTSTART;VALUE=DATE:${giorno(s.data)}`, `DTEND;VALUE=DATE:${dopo(s.data)}`];
    const descr = [TIPI[s.tipo] || TIPI.altro, s.note, s.bando_id && baseUrl && `Bando: ${baseUrl}/bandi/${encodeURIComponent(s.bando_id)}`].filter(Boolean).join('\n');
    righe.push('BEGIN:VEVENT', `UID:scadenza-${s.id}@jazzgrant`, `DTSTAMP:${stamp}`, ...quando,
      `SUMMARY:${escape((s.fatta ? 'Fatta: ' : '') + s.titolo)}`, `DESCRIPTION:${escape(descr)}`,
      'STATUS:CONFIRMED','TRANSP:TRANSPARENT', 'END:VEVENT');
  }
  righe.push('END:VCALENDAR');
  return righe.map(piega).join('\r\n') + '\r\n';
}
