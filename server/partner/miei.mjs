// "I miei partner": gli enti con cui un'organizzazione lavora davvero. Si riempie da sola da progetti, documenti e posta;
// chi toglie un partner non se lo vede tornare. Il catalogo pubblico non cambia: si aggiunge solo il legame.
import { schema, tutti, uno, esegui, json, daJson } from '../db.mjs';
import { chiaveOrg } from './prp.mjs';

schema(`CREATE TABLE IF NOT EXISTS miei_partner (
  org_id INTEGER NOT NULL REFERENCES organizzazioni(id) ON DELETE CASCADE, partner_id INTEGER NOT NULL REFERENCES partner(id) ON DELETE CASCADE,
  origini TEXT NOT NULL,             -- JSON: [{ tipo: progetto | documento | posta | mano, id, nome }]
  tolto INTEGER NOT NULL DEFAULT 0, aggiunto TEXT DEFAULT (date('now')), PRIMARY KEY (org_id, partner_id))`);

// "Polonia", "Poland" e "PL" diventano PL; ciò che non è un paese diventa null.
const PAESI = new Map([['uk', 'GB'], ['el', 'GR'], ['turkey', 'TR'], ['czech republic', 'CZ'], ['repubblica ceca', 'CZ'], ['holland', 'NL'], ['olanda', 'NL'], ['north macedonia', 'MK'], ['macedonia', 'MK']]);
for (const l of ['it', 'en']) {
  const n = new Intl.DisplayNames([l], { type: 'region', fallback: 'none' });
  for (let a = 65; a < 91; a++) for (let b = 65; b < 91; b++) { 
    const c = String.fromCharCode(a, b), v = n.of(c);
    if (!v || ['EU', 'UN', 'ZZ'].includes(c) || new Intl.Locale('und-' + c).region !== c) continue; // le sigle di paesi che non ci sono più, come DD, valgono la nuova
    for (const k of [v.toLowerCase(), c.toLowerCase()]) if (!PAESI.has(k)) PAESI.set(k, c);
  }
}
export const siglaPaese = s => PAESI.get(String(s || '').trim().toLowerCase()) || null;

const norma = s => chiaveOrg(s, '').slice(0, -1);
// Un nome dentro l'altro, a parole intere: "Step to Europe" è "Stowarzyszenie Step to Europe PL". Le sigle corte non bastano.
const dentro = (a, b) => { const [c, l] = a.length < b.length ? [a, b] : [b, a]; return c.length >= 8 && ` ${l} `.includes(` ${c} `); };

function trova(orgId, nome, paese) {
  const n = norma(nome);
  const candidati = tutti(`SELECT p.id, p.nome, p.paese, m.partner_id IS NOT NULL AS mio FROM partner p LEFT JOIN miei_partner m ON m.partner_id = p.id AND m.org_id = ?
    WHERE (p.org_id IS NULL OR p.org_id = ?) AND (? IS NULL OR p.paese IS NULL OR p.paese = ?)`, orgId, orgId, paese, paese);
  const uguali = candidati.filter(c => norma(c.nome) === n);
  if (uguali.length) return uguali.find(c => c.mio) || (uguali.length === 1 || paese ? uguali[0] : null);
  return candidati.find(c => c.mio && dentro(norma(c.nome), n)) || null; // i nomi simili si uniscono solo tra i miei partner
}

// "Libera Associazione Giovani Europei" è LAGE: il nome esteso ha per iniziali la nostra sigla.
const iniziali = n => n.split(' ').map(p => p[0]).join('');

// enti: [{ nome, paese }]. origine: da dove lo sappiamo. Restituisce quanti legami nuovi.
export function aggiungiMiei(orgId, enti, origine) {
  const nostri = tutti('SELECT nome FROM organizzazioni').map(o => norma(o.nome)).filter(Boolean);
  let nuovi = 0;
  for (const e of enti || []) {
    const nome = String(e?.nome || '').replace(/\s+/g, ' ').trim().slice(0, 200), n = norma(nome), paese = siglaPaese(e?.paese);
    if (n.length < 3 || siglaPaese(nome)) continue; // a volte l'AI scrive il paese al posto dell'ente
    if (nostri.some(x => ` ${n} `.includes(` ${x} `) || (x.length >= 4 && iniziali(n).startsWith(x)))) continue; // noi stessi non siamo un nostro partner
    let id = trova(orgId, nome, paese)?.id;
    if (!id) {
      const chiave = chiaveOrg(nome, paese) + '|org' + orgId;
      id = uno('SELECT id FROM partner WHERE chiave = ?', chiave)?.id
        ?? Number(esegui("INSERT INTO partner (chiave, org_id, nome, paese, settori, temi, lingue, progetti, fonte) VALUES (?, ?, ?, ?, '[]', '[]', '[]', '[]', 'memoria')", chiave, orgId, nome, paese).lastInsertRowid);
    } else if (paese) esegui('UPDATE partner SET paese = ? WHERE id = ? AND org_id = ? AND paese IS NULL', paese, id, orgId);
    const riga = uno('SELECT origini FROM miei_partner WHERE org_id = ? AND partner_id = ?', orgId, id), origini = daJson(riga?.origini, []);
    const gia = origini.find(o => o.tipo === origine.tipo && o.id === origine.id);
    if (gia) { if (gia.nome === origine.nome) continue; gia.nome = origine.nome; } else origini.unshift(origine);
    esegui('INSERT INTO miei_partner (org_id, partner_id, origini) VALUES (?, ?, ?) ON CONFLICT (org_id, partner_id) DO UPDATE SET origini = excluded.origini', orgId, id, json(origini.slice(0, 20)));
    if (!riga) nuovi++;
  }
  return nuovi;
}

// Aggiunta o tolta a mano: la scelta della persona vince su ciò che arriva da solo.
export function segnaMio(orgId, partnerId, dentroElenco) {
  esegui(`INSERT INTO miei_partner (org_id, partner_id, origini, tolto) VALUES (?, ?, ?, ?) ON CONFLICT (org_id, partner_id) DO UPDATE SET tolto = excluded.tolto`,
    orgId, partnerId, json(dentroElenco ? [{ tipo: 'mano', id: 0, nome: '' }] : []), dentroElenco ? 0 : 1);
}
