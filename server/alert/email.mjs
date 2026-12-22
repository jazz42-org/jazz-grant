// Digest email degli alert: HTML semplice, nella lingua dell'installazione, e invio via SMTP del .env.
import nodemailer from 'nodemailer';
import { L, dataLunga, linguaCasa } from '../lingua.mjs';

export const emailAttiva = () => Boolean(process.env.SMTP_HOST);
export const baseUrl = () => (process.env.JG_URL || 'http://localhost:5190').replace(/\/$/, '');

const h = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// bandi: [{ ...bando, punteggio, motivi }]
export function htmlDigest({ ricerca, org, bandi }) {
  const base = baseUrl();
  const voci = bandi.map(b => `
    <tr><td style="padding:14px 0;border-bottom:1px solid #d9e2dc">
      <div style="font-size:13px;color:#4d6b60">${h(L`Scade il ${dataLunga(b.scadenza)}`)}${b.scadenza_ora ? h(L` alle ${b.scadenza_ora} (Bruxelles)`) : ''}, ${L('punteggio')} ${b.punteggio}/100</div>
      <div style="font-size:16px;font-weight:600;margin:4px 0"><a href="${h(base + '/bandi/' + encodeURIComponent(b.id))}" style="color:#0f5c43">${h(b.titolo)}</a></div>
      <div style="font-size:13px;color:#2c3d37">${h([b.programma, b.azione, b.ente].filter(Boolean).join(', '))}</div>
      <div style="font-size:13px;color:#4d6b60;margin-top:4px">${h((b.motivi || []).filter(m => !m.endsWith('+0')).join('; '))}</div>
      ${b.url ? `<div style="font-size:13px;margin-top:4px"><a href="${h(b.url)}" style="color:#0f5c43">${L('Fonte ufficiale')}</a></div>` : ''}
    </td></tr>`).join('');
  return `<!DOCTYPE html><html lang="${linguaCasa()}"><head><meta charset="utf-8"><title>${h(ricerca.nome)}</title></head>
<body style="margin:0;background:#f7f5ef;font-family:Arial,Helvetica,sans-serif;color:#17241f">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:24px">
<table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;padding:24px">
<tr><td>
  <div style="font-size:13px;color:#4d6b60">${h(L`JazzGrant, alert per ${org.nome}`)}</div>
  <h1 style="font-size:22px;margin:6px 0 4px">${h(ricerca.nome)}</h1>
  <p style="font-size:14px;margin:0 0 8px">${bandi.length === 1 ? L('Un bando nuovo adatto alla ricerca salvata.') : L`${bandi.length} bandi nuovi adatti alla ricerca salvata.`}</p>
</td></tr>
${voci || `<tr><td style="padding:14px 0;font-size:14px">${L('Nessun bando nuovo da segnalare.')}</td></tr>`}
<tr><td style="padding-top:16px;font-size:12px;color:#4d6b60">${h(L`Ricevi questa email perché sei tra i destinatari della ricerca "${ricerca.nome}". Per cambiare frequenza o destinatari:`)} <a href="${h(base + '/alert?ricerca=' + ricerca.id)}" style="color:#0f5c43">${L('Alert in JazzGrant')}</a>.</td></tr>
</table></td></tr></table></body></html>`;
}

export const oggettoDigest = (ricerca, n) => L`JazzGrant: ${n === 1 ? L('un bando nuovo') : L`${n} bandi nuovi`} per "${ricerca.nome}"`;

export async function mandaEmail({ a, oggetto, html }) {
  if (!emailAttiva()) throw Object.assign(new Error('Email non configurata: aggiungi SMTP_HOST, SMTP_USER, SMTP_PASS e SMTP_FROM nel file .env'), { stato: 503 });
  const porta = Number(process.env.SMTP_PORT || 587);
  const t = nodemailer.createTransport({
    host: process.env.SMTP_HOST, port: porta, secure: porta === 465,
    auth: process.env.SMTP_USER ? { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS } : undefined,
  });
  await t.sendMail({ from: process.env.SMTP_FROM || process.env.SMTP_USER, to: a.join(', '), subject: oggetto, html });
}
