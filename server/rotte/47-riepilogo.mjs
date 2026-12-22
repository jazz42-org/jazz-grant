// Riepilogo settimanale delle scadenze: il lunedì mattina ogni utente riceve le scadenze dei prossimi 30 giorni
// delle sue organizzazioni. Si spegne nelle Preferenze (email_scadenze). Parte solo se c'è almeno una scadenza.
import { schema, tutti, uno, esegui, oggi } from '../db.mjs';
import { lavoro } from '../lavori.mjs';
import { emailAttiva, baseUrl, mandaEmail } from '../alert/email.mjs';
import { L, dataLunga, linguaCasa } from '../lingua.mjs';
import { leggiPreferenze, registra } from '../auth.mjs';
import '../scadenze.mjs'; // la tabella scadenze

schema('CREATE TABLE IF NOT EXISTS riepiloghi_inviati (utente_id INTEGER NOT NULL, settimana TEXT NOT NULL, PRIMARY KEY (utente_id, settimana))');

const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Le organizzazioni dell'utente: l'admin le vede tutte; le archiviate no.
const orgUtente = u => u.ruolo === 'admin'
  ? tutti('SELECT id, nome, slug FROM organizzazioni WHERE archiviata = 0')
  : tutti('SELECT o.id, o.nome, o.slug FROM organizzazioni o JOIN utenti_org x ON x.org_id = o.id WHERE x.utente_id = ? AND o.archiviata = 0', u.id);

// { oggetto, html, scadenze } oppure null se non c'è niente da mandare.
export function componiRiepilogo(u, da = oggi()) {
  const org = orgUtente(u);
  if (!org.length) return null;
  const scadenze = tutti(`SELECT s.titolo, s.data, s.ora, s.tipo, o.nome AS org, o.slug FROM scadenze s JOIN organizzazioni o ON o.id = s.org_id
    WHERE s.fatta = 0 AND s.data >= ? AND s.data <= date(?, '+30 days') AND s.org_id IN (${org.map(() => '?').join(',')})
    ORDER BY s.data, s.ora, o.nome`, da, da, ...org.map(o => o.id));
  if (!scadenze.length) return null;
  const base = baseUrl(), piuOrg = org.length > 1;
  const voci = scadenze.map(s => `
    <tr><td style="padding:12px 0;border-bottom:1px solid #d9e2dc">
      <div style="font-size:13px;color:#4d6b60">${h(dataLunga(s.data))}${s.ora ? h(L` alle ${s.ora}`) : ''}${piuOrg ? ', ' + h(s.org) : ''}</div>
      <div style="font-size:15px;font-weight:600;margin-top:2px">${h(s.titolo)}</div>
    </td></tr>`).join('');
  const n = scadenze.length;
  return {
    scadenze,
    oggetto: L`JazzGrant: ${n === 1 ? L('una scadenza') : L`${n} scadenze`} nei prossimi 30 giorni`,
    html: `<!DOCTYPE html><html lang="${linguaCasa()}"><head><meta charset="utf-8"><title>${L('Scadenze della settimana')}</title></head>
<body style="margin:0;background:#f7f5ef;font-family:Arial,Helvetica,sans-serif;color:#17241f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;padding:24px">
<tr><td>
  <div style="font-size:13px;color:#4d6b60">${h(L`JazzGrant, riepilogo del ${dataLunga(da)}`)}</div>
  <h1 style="font-size:22px;margin:6px 0 4px">${L('Le scadenze dei prossimi 30 giorni')}</h1>
  <p style="font-size:14px;margin:0 0 8px">${h(L`Ciao ${u.nome}, ecco le scadenze aperte di ${org.length === 1 ? org[0].nome : L('tutte le tue organizzazioni')}.`)}</p>
</td></tr>
${voci}
<tr><td style="padding-top:16px;font-size:12px;color:#4d6b60"><a href="${h(base + '/scadenze?vista=elenco')}" style="color:#0f5c43">${L('Le scadenze in JazzGrant')}</a>. ${L('Ricevi questa email ogni lunedì: per non riceverla più spegnila nelle preferenze.')} <a href="${h(base + '/impostazioni?sezione=preferenze')}" style="color:#0f5c43">${L('Preferenze')}</a></td></tr>
</table></td></tr></table></body></html>`,
  };
}

// Lunedì dalle 7 (ora di Roma): un riepilogo per utente per settimana, segnato in riepiloghi_inviati.
export async function giroRiepilogo(adesso = new Date(), manda = mandaEmail) {
  const roma = { timeZone: 'Europe/Rome' };
  if (adesso.toLocaleDateString('en-US', { ...roma, weekday: 'short' }) !== 'Mon') return 0;
  if (Number(adesso.toLocaleString('en-GB', { ...roma, hour: '2-digit', hour12: false })) < 7) return 0;
  const settimana = adesso.toLocaleDateString('sv-SE', roma);
  let mandati = 0;
  for (const u of tutti('SELECT id, email, nome, ruolo FROM utenti WHERE attivo = 1')) {
    if (!leggiPreferenze(u.id).email_scadenze) continue;
    if (uno('SELECT 1 FROM riepiloghi_inviati WHERE utente_id = ? AND settimana = ?', u.id, settimana)) continue;
    const r = componiRiepilogo(u, settimana);
    if (r) { await manda({ a: [u.email], oggetto: r.oggetto, html: r.html }); mandati++; registra(null, 'Riepilogo scadenze mandato', `${u.nome}: ${r.scadenze.length}`); }
    esegui('INSERT OR IGNORE INTO riepiloghi_inviati (utente_id, settimana) VALUES (?, ?)', u.id, settimana);
  }
  return mandati;
}

lavoro('Riepilogo scadenze', 60, async () => { if (emailAttiva()) await giroRiepilogo(); });
