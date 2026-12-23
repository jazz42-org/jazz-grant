// PEC (posta elettronica certificata): si legge in IMAP e si scrive in SMTP, con indirizzo e password, come in Thunderbird.
// Le stesse cose che posta.mjs fa con Gmail, con gli stessi nomi. Ciò che arriva in PEC è una busta del gestore: dentro, in postacert.eml,
// c'è l'email vera, ed è quella che si legge. Le ricevute (accettazione, consegna, errori) sono notifiche del gestore e non entrano in Inbox.
import dns from 'node:dns/promises';
import net from 'node:net';
import { ImapFlow } from 'imapflow';
import { simpleParser } from 'mailparser';
import nodemailer from 'nodemailer';
import { esegui, json } from './db.mjs';
import { collegamentiTutti, salvaDati, scriviToken, leggiToken, segnaErrore } from './google.mjs';
import { ipPrivato } from './rete.mjs';

// I gestori con i server verificati sulla loro documentazione (2026-12-22). Per gli altri: "altro", con i dati dell'email di attivazione.
export const GESTORI = {
  // domini: indirizzi che si riconoscono da soli (anche i rivenditori, es. certificazioneposta.it per Aruba); password: cosa serve se l'accesso non riesce.
  aruba: { nome: 'Aruba PEC (anche dai rivenditori)', imap: { host: 'imaps.pec.aruba.it', port: 993 }, smtp: { host: 'smtps.pec.aruba.it', port: 465 },
    domini: ['pec.it', 'arubapec.it', 'certificazioneposta.it', 'legpec.it', 'legpec.com', 'pec-pmi.it', 'pecprivati.it', 'pecplus.it', 'pec-comuni.it'],
    password: "Se la PEC ha la verifica in due passaggi, serve la «password per programmi di posta»: si crea su account.aruba.it/pec, in Sicurezza. Nella webmail, in Impostazioni, IMAP e SMTP devono essere attivi." },
  legalmail: { nome: 'Legalmail (InfoCert)', imap: { host: 'mbox.cert.legalmail.it', port: 993 }, smtp: { host: 'sendm.cert.legalmail.it', port: 465 },
    domini: ['legalmail.it'], password: 'Il nome utente di Legalmail è spesso un codice, diverso dall\'indirizzo: è nell\'email di attivazione.' },
};
const errore = (stato, msg) => Object.assign(new Error(msg), { stato });
const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}$/;
// Per le prove: un client IMAP e un trasporto SMTP finti.
export const finti = { client: null, trasporto: null };

// Il server di un gestore "altro" deve essere su internet, non nella rete del server di JazzGrant.
async function pubblico(host) {
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(host) || net.isIP(host)) throw errore(400, 'Scrivi il nome del server, per esempio imaps.gestore.it');
  const ip = await dns.lookup(host, { all: true }).catch(() => []);
  if (!ip.length) throw errore(400, `Il server ${host} non esiste: controlla il nome`);
  if (ip.some(x => ipPrivato(x.address))) throw errore(400, `${host} non è un server su internet`);
  return ip[0].address; // ci si collega a questo IP, con il nome per il certificato: un DNS che cambia risposta dopo il controllo non conta
}
const cfgDi = c => c.dati.pec;
const clientDi = (cfg, pass, ip) => finti.client?.(cfg, pass) || new ImapFlow({ host: ip || cfg.imap.host, servername: cfg.imap.host, port: cfg.imap.port, secure: true, auth: { user: cfg.utente, pass }, logger: false, socketTimeout: 120_000 });
const trasportoDi = (cfg, pass, ip) => finti.trasporto?.(cfg, pass) || nodemailer.createTransport({ host: ip || cfg.smtp.host, servername: cfg.smtp.host, port: cfg.smtp.port, secure: cfg.smtp.port === 465, requireTLS: true, auth: { user: cfg.utente, pass }, connectionTimeout: 20_000 });

// Una connessione per casella, riusata nel giro e chiusa dopo un minuto senza lavoro.
const aperte = new Map();
async function apri(c) {
  const a = aperte.get(c.id);
  if (a?.client.usable) { clearTimeout(a.timer); a.timer = setTimeout(() => chiudi(c.id), 60_000); return a.client; }
  const cfg = cfgDi(c), pass = leggiToken(c.id);
  if (!cfg || !pass) throw errore(409, `PEC (${c.email}): mancano i dati di accesso, ricollegala`);
  const client = clientDi(cfg, pass, cfg.gestore === 'altro' ? await pubblico(cfg.imap.host) : undefined);
  client.on?.('error', () => aperte.delete(c.id));
  try { await client.connect(); } catch (e) { throw errore(502, `PEC (${c.email}): ${e.authenticationFailed ? 'accesso non riuscito, controlla la password e ricollega' : 'il server non risponde'}`); }
  aperte.set(c.id, { client, timer: setTimeout(() => chiudi(c.id), 60_000) });
  return client;
}
function chiudi(id) { const a = aperte.get(id); aperte.delete(id); if (a) { clearTimeout(a.timer); a.client.logout().catch(() => {}); } }
async function inCartella(c, cartella, fn) {
  const client = await apri(c), lock = await client.getMailboxLock(cartella);
  try { return await fn(client); } finally { lock.release(); }
}
// Inviata e Bozze: si cercano per uso, poi per nome, come le chiamano i gestori italiani.
async function cartellaDi(c, uso, nome) {
  const l = await (await apri(c)).list();
  return (l.find(x => x.specialUse === uso) || l.find(x => nome.test(x.name)))?.path || null;
}

// L'email vera dentro la busta: la parte message/rfc822 (postacert.eml), cercata tra le parti MIME. mailparser la fonderebbe nel testo della busta.
export function emailNellaBusta(s) {
  s = typeof s === 'string' ? s : s.toString('latin1');
  const fine = s.search(/\r?\n\r?\n/);
  if (fine < 0) return null;
  const h = s.slice(0, fine).replace(/\r?\n[ \t]+/g, ' '), corpo = s.slice(fine).replace(/^\r?\n\r?\n/, '');
  if (/^content-type:\s*message\/rfc822/im.test(h) || /filename="?postacert\.eml/i.test(h))
    return /^content-transfer-encoding:\s*base64/im.test(h) ? Buffer.from(corpo, 'base64') : Buffer.from(corpo.replace(/\r?\n$/, ''), 'latin1');
  const b = h.match(/^content-type:\s*multipart\/[^\n]*boundary="?([^";\r\n]+)"?/im)?.[1];
  if (!b) return null;
  for (const parte of corpo.split('--' + b).slice(1)) {
    if (parte.startsWith('--')) break;
    const x = emailNellaBusta(parte.replace(/^\r?\n/, ''));
    if (x) return x;
  }
  return null;
}
const testi = l => [l].flat().filter(Boolean).map(x => x.text).join(', ');
const OPZ = { skipImageLinks: true, skipTextToHtml: true, skipHtmlToText: true }; // il testo dall'HTML lo ricava leggiMessaggio, come per Gmail
// Dall'email del server alla forma di Gmail, per leggiMessaggio. null: una ricevuta del gestore, non posta da leggere.
export async function comeGmail(id, sorgente) {
  const busta = await simpleParser(sorgente, OPZ), h = k => busta.headers.get(k);
  if (h('x-ricevuta')) return null;
  // Solo la busta "posta-certificata" contiene un messaggio certificato. Un'anomalia (mittente non PEC) resta com'è e non riceve risposte automatiche.
  const trasporto = String(h('x-trasporto') || '').toLowerCase(), anomalia = Boolean(trasporto) && trasporto !== 'posta-certificata';
  const dentro = trasporto === 'posta-certificata' && emailNellaBusta(sorgente);
  const m = dentro ? await simpleParser(dentro, OPZ) : busta;
  const grezze = (x, nomi) => x.headerLines.filter(r => nomi.includes(r.key)).map(r => ({ name: r.key, value: r.line.slice(r.line.indexOf(':') + 1).trim() }));
  const rif = [m.references].flat().filter(Boolean);
  const headers = [['From', testi(m.from)], ['To', testi(m.to)], ['Cc', testi(m.cc)], ['Reply-To', testi(m.replyTo)], ['Subject', m.subject], ['Message-ID', m.messageId], ['References', rif.join(' ')]]
    .filter(([, v]) => v).map(([name, value]) => ({ name, value }))
    .concat(grezze(m, ['list-unsubscribe', 'list-id', 'precedence', 'auto-submitted']), grezze(busta, ['delivered-to', 'x-original-to']), anomalia ? [{ name: 'auto-submitted', value: 'auto-generated' }] : []);
  const allegati = m.attachments.map((a, i) => ({ filename: a.filename || `allegato-${i + 1}`, body: {} }));
  const corpo = (tipo, t) => typeof t === 'string' && t ? [{ mimeType: tipo, body: { data: Buffer.from(t).toString('base64url') } }] : [];
  return { id, threadId: rif[0] || m.inReplyTo || m.messageId || id, internalDate: String((m.date || busta.date || new Date()).getTime()), labelIds: [],
    payload: { headers, parts: [...corpo('text/plain', m.text), ...corpo('text/html', m.html), ...allegati] }, _allegati: m.attachments };
}

// Di un messaggio enorme si leggono solo i primi 50 MB: intestazioni e testo stanno all'inizio, gli allegati si aprono dalla webmail.
export const MAX_PEC = 50 * 1024 * 1024;
// id = "uidvalidity:uid": se il server rinumera la cartella, i vecchi codici non prendono un'email diversa.
async function sorgente(c, id) {
  const [validita, uid] = String(id).split(':');
  return inCartella(c, 'INBOX', async client => String(client.mailbox.uidValidity) === validita ? (await client.fetchOne(uid, { source: { maxLength: MAX_PEC } }, { uid: true }))?.source : null);
}
const indirizzi = s => (String(s || '').match(/[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}/gi) || []).map(x => x.toLowerCase());
const indirizziRif = h => (String(h || '').match(/<[^>]+>/g) || []);
const intestazione = (raw, nome) => raw.toString().split(/\r?\n\r?\n/)[0].replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).filter(r => r.toLowerCase().startsWith(nome + ':')).join(' ');

export const PEC = {
  nome: 'PEC',
  // q (la ricerca di Gmail) qui non c'è: si prendono le email arrivate in Posta in arrivo, e leggiMessaggio tiene solo quelle dell'ente.
  cerca: (c, q, giorni, max) => inCartella(c, 'INBOX', async client => {
    const uid = (await client.search({ since: new Date(Date.now() - giorni * 864e5) }, { uid: true })) || [];
    return uid.slice(-max).reverse().map(u => ({ id: `${client.mailbox.uidValidity}:${u}` }));
  }),
  // Un messaggio che non si riesce a leggere si salta, senza fermare il resto della casella; gli errori di rete invece si riprovano al giro dopo.
  scarica: async (c, id) => { const s = await sorgente(c, id); return s ? comeGmail(id, s).catch(e => { console.error('[pec] messaggio illeggibile', c.id, id, e.message); return null; }) : null; },
  allegato: async (c, id, n) => {
    const s = await sorgente(c, id);
    if (s?.length >= MAX_PEC) throw errore(413, 'Messaggio troppo grande: apri l\'allegato dalla webmail della PEC');
    const a = s && (await comeGmail(id, s))?._allegati[n];
    if (!a) throw new Error('allegato non trovato');
    return a.content;
  },
  // Parte come PEC dal server del gestore; la copia va in Posta inviata, dove la cerca chi risponde dalla webmail.
  invia: async (c, threadId, raw) => {
    const a = [...new Set(['to', 'cc'].flatMap(n => indirizzi(intestazione(raw, n))))];
    const cfg = cfgDi(c), ip = cfg.gestore === 'altro' ? await pubblico(cfg.smtp.host) : undefined; // il nome potrebbe puntare altrove da quando è stato collegato
    await trasportoDi(cfg, leggiToken(c.id), ip).sendMail({ envelope: { from: c.email, to: a }, raw });
    const inviata = await cartellaDi(c, '\\Sent', /inviat|sent/i);
    if (inviata) await (await apri(c)).append(inviata, raw, ['\\Seen']).catch(e => console.error('[pec] copia in inviata', e.message));
    return intestazione(raw, 'message-id').match(/<[^>]+>/)?.[0] || null;
  },
  bozza: async (c, threadId, raw) => {
    const bozze = await cartellaDi(c, '\\Drafts', /bozze|draft/i);
    if (!bozze) throw errore(409, 'Questa PEC non ha una cartella Bozze: rispondi da JazzGrant con "Approva e invia"');
    await (await apri(c)).append(bozze, raw, ['\\Draft', '\\Seen']);
  },
  inviate: async (c, giorni) => {
    const inviata = await cartellaDi(c, '\\Sent', /inviat|sent/i);
    if (!inviata) return [];
    return inCartella(c, inviata, async client => {
      const uid = (await client.search({ since: new Date(Date.now() - giorni * 864e5) }, { uid: true })) || [], fuori = [];
      for await (const m of uid.length ? client.fetch(uid.slice(-100), { envelope: true, headers: ['references'] }, { uid: true }) : []) {
        const rif = indirizziRif(m.headers);
        fuori.push({ id: m.envelope.messageId, threadId: rif[0] || m.envelope.inReplyTo || m.envelope.messageId, quando: new Date(m.envelope.date || Date.now()).toISOString() });
      }
      return fuori;
    });
  },
  scrittoA: async (c, indirizzo) => {
    const inviata = await cartellaDi(c, '\\Sent', /inviat|sent/i);
    return Boolean(inviata && (await inCartella(c, inviata, client => client.search({ to: indirizzo }, { uid: true })))?.length);
  },
  // La PEC non ha firme sul server: si usa quella scritta in JazzGrant.
  indirizzi: async c => [{ sendAsEmail: c.email, isPrimary: true, signature: '' }],
  // Una PEC scrive solo da sé stessa.
  puoScrivereDa: (lista, indirizzo) => lista.some(s => s.sendAsEmail === indirizzo),
};
// Collega una PEC agli enti scelti: prima si prova l'accesso, in lettura e in invio. La password sta solo nel file del collegamento.
export async function collegaPec(b, orgs) {
  const email = String(b.email || '').trim().toLowerCase(), pass = String(b.password || ''), utente = String(b.utente || '').trim() || email;
  if (!EMAIL.test(email)) throw errore(400, "Scrivi l'indirizzo PEC");
  if (!pass || pass.length > 200) throw errore(400, 'Scrivi la password della PEC');
  let cfg, ip = {};
  if (GESTORI[b.gestore]) cfg = { gestore: b.gestore, imap: GESTORI[b.gestore].imap, smtp: GESTORI[b.gestore].smtp, utente };
  else if (b.gestore === 'altro') {
    const imap = { host: String(b.imap_host || '').trim().toLowerCase(), port: Number(b.imap_porta) || 993 }, smtp = { host: String(b.smtp_host || '').trim().toLowerCase(), port: Number(b.smtp_porta) || 465 };
    if (imap.port !== 993 || ![465, 587].includes(smtp.port)) throw errore(400, 'Porte ammesse: 993 per la posta in arrivo, 465 o 587 per quella in uscita (sempre cifrate)');
    ip = { imap: await pubblico(imap.host), smtp: await pubblico(smtp.host) };
    cfg = { gestore: 'altro', imap, smtp, utente };
  } else throw errore(400, 'Scegli il gestore della PEC');
  const client = clientDi(cfg, pass, ip.imap);
  try { await client.connect(); await client.logout(); }
  catch (e) { throw errore(400, e.authenticationFailed ? 'Accesso alla PEC non riuscito: controlla indirizzo, nome utente e password.' + (GESTORI[cfg.gestore] ? ' ' + GESTORI[cfg.gestore].password : '') : `Il server della PEC (${cfg.imap.host}) non risponde: controlla i dati del gestore`); }
  // Posta in uscita: per un altro gestore la porta si prova da sola, prima 465 poi 587.
  let uscita = false;
  for (const port of cfg.gestore === 'altro' && !b.smtp_porta ? [465, 587] : [cfg.smtp.port]) {
    cfg.smtp = { ...cfg.smtp, port };
    if ((uscita = await trasportoDi(cfg, pass, ip.smtp).verify().then(() => true, () => false))) break;
  }
  if (!uscita) throw errore(400, `La posta in uscita della PEC (${cfg.smtp.host}) non accetta l'accesso: controlla i dati del gestore`);
  for (const o of orgs) {
    esegui('INSERT OR IGNORE INTO collegamenti (org_id, servizio, email, dati) VALUES (?, ?, ?, ?)', o, 'pec', email, json({ pec: cfg }));
    const c = collegamentiTutti('pec').find(x => x.org_id === o && x.email === email);
    salvaDati(c, { pec: cfg }); scriviToken(c.id, pass); segnaErrore(c, null); chiudi(c.id);
  }
  return { email };
}
