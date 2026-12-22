// Outlook (Outlook.com e Microsoft 365) con Microsoft Graph: le stesse cose che posta.mjs fa con Gmail, con gli stessi nomi.
// Le email arrivano nella forma di Gmail, così leggiMessaggio, i filtri e lo smistamento restano uno solo.
import { gapi } from './google.mjs';

const dal = giorni => new Date(Date.now() - giorni * 864e5).toISOString();
const chi = r => r?.emailAddress?.address ? (r.emailAddress.name ? `${r.emailAddress.name} <${r.emailAddress.address}>` : r.emailAddress.address) : '';
const elenco = l => (l || []).map(chi).filter(Boolean).join(', ');
const CAMPI = 'internetMessageHeaders,body,conversationId,receivedDateTime,hasAttachments,from,toRecipients,ccRecipients,replyTo,subject,internetMessageId';
const allegatiDi = async (c, id) => (await gapi(c, `me/messages/${id}/attachments`, { params: { $select: 'id,name' } })).value || [];
const errore = (stato, msg) => Object.assign(new Error(msg), { stato });

// Un messaggio di Graph nella forma di Gmail: intestazioni, corpo e nomi degli allegati, nello stesso ordine in cui si riprendono.
export function comeGmail(m, allegati = []) {
  const base = [['From', chi(m.from)], ['To', elenco(m.toRecipients)], ['Cc', elenco(m.ccRecipients)], ['Reply-To', elenco(m.replyTo)], ['Subject', m.subject], ['Message-ID', m.internetMessageId]]
    .filter(([, v]) => v).map(([name, value]) => ({ name, value }));
  const headers = [...base, ...(m.internetMessageHeaders || []).filter(x => !base.some(b => b.name.toLowerCase() === x.name.toLowerCase()))];
  return { id: m.id, threadId: m.conversationId, internalDate: String(Date.parse(m.receivedDateTime)), labelIds: [],
    payload: { headers, parts: [{ mimeType: m.body?.contentType === 'text' ? 'text/plain' : 'text/html', body: { data: Buffer.from(m.body?.content || '').toString('base64url') } },
      ...allegati.map(a => ({ filename: a.name, body: {} }))] } };
}

// Graph accetta un'email in MIME fino a 4 MB, in base64.
// shortcut: oltre i 4 MB servirebbe la bozza con createReply e gli allegati a pezzi (upload session); si fa se gli allegati pesano di più.
function mime(raw) {
  const b = raw.toString('base64');
  if (b.length > 4e6) throw errore(413, 'Con Outlook una risposta può pesare al massimo 3 MB, allegati compresi: togli un allegato o mandalo da Outlook');
  return b;
}

export const OUTLOOK = {
  nome: 'Outlook',
  // La ricerca di Gmail (q) qui non c'è: si prendono le email arrivate in Posta in arrivo, e leggiMessaggio tiene solo quelle dell'ente.
  // shortcut: solo Posta in arrivo, non le sottocartelle; se le regole di Outlook spostano la posta altrove, va letta anche lì.
  cerca: async (c, q, giorni, max) => (await gapi(c, 'me/mailFolders/inbox/messages', { params: {
    $filter: `receivedDateTime ge ${dal(giorni)}`, $orderby: 'receivedDateTime desc', $select: 'id', $top: max } })).value || [],
  scarica: async (c, id) => {
    const m = await gapi(c, `me/messages/${id}`, { params: { $select: CAMPI } });
    return comeGmail(m, m.hasAttachments ? await allegatiDi(c, id) : []);
  },
  allegato: async (c, id, n) => {
    const a = (await allegatiDi(c, id))[n];
    if (!a) throw new Error('allegato non trovato');
    return Buffer.from(await (await gapi(c, `me/messages/${id}/attachments/${a.id}/$value`, { grezzo: true })).arrayBuffer());
  },
  // Graph non dice il codice dell'email inviata: si usa il Message-ID scritto nell'email, che Outlook conserva.
  invia: async (c, threadId, raw) => { await gapi(c, 'me/sendMail', { metodo: 'POST', testo: mime(raw) }); return raw.toString().match(/^Message-ID:\s*(<[^>\r\n]+>)/mi)?.[1] || null; },
  // Un'email in MIME mandata a /me/messages diventa una bozza, tra le Bozze. La conversazione la tengono In-Reply-To e References.
  bozza: (c, threadId, raw) => gapi(c, 'me/messages', { metodo: 'POST', testo: mime(raw) }),
  inviate: async (c, giorni) => ((await gapi(c, 'me/mailFolders/sentitems/messages', { params: {
    $filter: `sentDateTime ge ${dal(giorni)}`, $orderby: 'sentDateTime desc', $select: 'conversationId,sentDateTime,internetMessageId', $top: 100 } })).value || [])
    .map(m => ({ id: m.internetMessageId, threadId: m.conversationId, quando: new Date(m.sentDateTime).toISOString() })),
  scrittoA: async (c, indirizzo) => Boolean((await gapi(c, 'me/mailFolders/sentitems/messages', { params: { $search: `"to:${indirizzo}"`, $select: 'id', $top: 1 } })).value?.length),
  // Graph non dà le firme di Outlook: si sceglie quella scritta in JazzGrant, o nessuna.
  indirizzi: async c => [{ sendAsEmail: c.email, isPrimary: true, signature: '' }],
  // Se l'indirizzo non è della casella, lo dice Microsoft al momento dell'invio.
  puoScrivereDa: () => true,
};
