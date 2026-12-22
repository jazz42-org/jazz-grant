// Telegram e WhatsApp in Inbox: un messaggio scritto al bot o al numero dell'ente diventa una voce come un'email, con la sua bozza.
import { esegui, json } from './db.mjs';
import { canaliInbox, novita, segnaLetti, segnaErroreCanale } from './canali.mjs';
import { leggiPosta } from './posta.mjs';
import { lavoro } from './lavori.mjs';

const salva = (c, { id, chat, nome, testo, quando }) => Number(esegui(`INSERT OR IGNORE INTO posta (org_id, canale_id, fonte, gmail_id, thread_id, da, rispondi_a, indirizzo, oggetto, ricevuta, testo, allegati)
  VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, c.org_id, c.id, c.tipo, `${c.tipo}:${chat}:${id}`, `${c.tipo}:${c.id}:${chat}`, nome || String(chat), String(chat), c.nome,
  testo.split('\n')[0].slice(0, 80), new Date(quando * 1000).toISOString(), testo.slice(0, 20_000), json([])).changes);

// Solo chat private di altre persone: quella che riceve gli avvisi e i gruppi no.
export async function leggiTelegram() {
  let nuovi = 0;
  for (const c of canaliInbox().filter(c => c.tipo === 'telegram')) {
    try {
      const u = await novita(c);
      for (const { message: m } of u) {
        if (m?.chat?.type !== 'private' || m.chat.id === c.dati.chat || m.text?.startsWith('/start')) continue;
        nuovi += salva(c, { id: m.message_id, chat: m.chat.id, nome: [m.from?.first_name, m.from?.last_name].filter(Boolean).join(' '), quando: m.date, testo: m.text || m.caption || 'Ha mandato un file o un vocale: si apre in Telegram.' });
      }
      if (u.length) segnaLetti(c, u.at(-1).update_id + 1);
    } catch (e) { segnaErroreCanale(c, e.message); console.error('[telegram]', c.id, e.message); }
  }
  if (nuovi) leggiPosta().catch(e => console.error('[posta]', e.message));
  return nuovi;
}
lavoro('Messaggi di Telegram', 1, leggiTelegram);

// Ciò che manda Meta al webhook, già controllato nella firma.
export function riceviWhatsApp(c, corpo) {
  let nuovi = 0;
  for (const v of (corpo.entry || []).flatMap(e => e.changes || []).map(x => x.value || {})) {
    if (v.metadata?.phone_number_id !== c.dati.telefono_id) continue;
    for (const m of v.messages || []) nuovi += salva(c, { id: m.id, chat: m.from, nome: v.contacts?.find(x => x.wa_id === m.from)?.profile?.name, quando: Number(m.timestamp), testo: m.text?.body || 'Ha mandato un file o un vocale: si apre in WhatsApp.' });
  }
  if (nuovi) leggiPosta().catch(e => console.error('[posta]', e.message));
  return nuovi;
}
