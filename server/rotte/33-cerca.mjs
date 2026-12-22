// Cerca, in alto: una parola e si guarda ovunque, in tutte le organizzazioni che chi cerca può vedere.
import { r } from '../http.mjs';
import { tutti, oggi } from '../db.mjs';
import { authAttiva, orgDi } from '../auth.mjs';
import '../scadenze.mjs'; import '../posta.mjs'; import './50-partner.mjs'; import './60-progetti.mjs';

// Senza accenti e senza l'ultima vocale: "citta" trova "città", "progetti" trova "progetto", "banche" trova "banca".
const modello = w => '%' + (w.length > 4 ? w.replace(/h?[aeiouàèéìòù]$/, '') : w).replace(/[%_\\]/g, '\\$&').replace(/[^\x00-\x7f]/g, '_') + '%';

// Tutte le parole devono esserci, in qualunque campo. Prima chi le ha nel titolo.
function trova(quanti, parole, { da, dove, titolo, campi, colonne, ordine }, ...valori) {
  const c = x => `(${x.map(k => `coalesce(${k}, '')`).join(" || ' ' || ")})`, ogni = x => parole.map(() => `${c(x)} LIKE ? ESCAPE '\\'`).join(' AND ');
  return tutti(`SELECT ${colonne} FROM ${da} WHERE ${dove} AND ${ogni([...titolo, ...campi])} ORDER BY (${ogni(titolo)}) DESC, ${ordine} LIMIT ${Number(quanti)}`, ...valori, ...parole, ...parole);
}

r('GET', '/api/cerca', ({ req, query }) => {
  const mie = authAttiva() ? orgDi(req.utente) : null;
  return cercaOvunque(tutti('SELECT id FROM organizzazioni WHERE archiviata = 0').map(o => o.id).filter(id => !mie || mie.includes(id)), req.utente, query.q);
});

export function cercaOvunque(enti, utente, q, quanti = 5) {
  q = String(q || '').trim();
  if (q.length < 2) return [];
  const parole = q.slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 8).map(modello);
  const ids = enti.map(Number).join(',') || 'NULL';
  const conOrg = t => `${t} x JOIN organizzazioni o ON o.id = x.org_id`, mia = `x.org_id IN (${ids})`;
  const voci = (gruppo, righe, fn) => righe.map(x => ({ gruppo, id: x.id, ...fn(x) }));
  return [
    ...(authAttiva() && utente?.ruolo === 'lettore' ? [] : voci('Inbox', trova(quanti, parole, { da: conOrg('posta'), dove: `${mia} AND x.stato != 'eliminata'`, titolo: ['x.oggetto', 'x.da'], campi: ['x.sintesi', 'x.testo', 'x.tradotta', 'x.allegati', '(SELECT group_concat(n.testo) FROM posta_note n WHERE n.posta_id = x.id)'],
      colonne: 'x.id, x.oggetto, x.da, x.ricevuta, o.nome AS org', ordine: "x.stato = 'scartata', x.ricevuta DESC" }), x => ({ nome: x.oggetto, sotto: [x.da.replace(/\s*<[^>]*>\s*$/, '').replaceAll('"', '') || x.da, x.org], data: x.ricevuta.slice(0, 10), a: '/posta?email=' + x.id }))),
    ...voci('Progetti', trova(quanti, parole, { da: conOrg('progetti'), dove: mia, titolo: ['x.titolo', 'x.acronimo'], campi: ['x.azione', 'x.dati'], colonne: 'x.id, x.titolo, x.acronimo, x.azione, o.nome AS org, o.slug', ordine: 'x.id DESC' }),
      x => ({ nome: x.titolo || x.acronimo, sotto: [x.acronimo !== x.titolo && x.acronimo, x.azione, x.org], a: '/progetti/' + x.id, ente: x.slug })),
    ...voci('Scadenze', trova(quanti, parole, { da: conOrg('scadenze'), dove: mia, titolo: ['x.titolo'], campi: ['x.note', 'x.tipo'], colonne: 'x.id, x.titolo, x.data, o.nome AS org, o.slug', ordine: `x.fatta, x.data < '${oggi()}', x.data` }),
      x => ({ nome: x.titolo, sotto: [x.org], data: x.data, a: '/scadenze?vista=elenco', ente: x.slug })),
    ...voci('Documenti', trova(quanti, parole, { da: conOrg('documenti'), dove: `${mia} AND x.stato != 'sparito' AND x.doppione_di IS NULL`, titolo: ['x.titolo'], campi: ['x.percorso', 'x.sintesi', 'x.testo'], colonne: 'x.id, x.titolo, x.percorso, o.nome AS org, o.slug', ordine: 'x.modificato DESC, x.id DESC' }),
      x => ({ nome: x.titolo || x.percorso.split('/').pop(), sotto: [x.org], a: `/organizzazioni/${x.slug}?vista=documenti&doc=${x.id}`, ente: x.slug })),
    ...voci('Partner', trova(quanti, parole, { da: 'partner x', dove: `(x.org_id IS NULL OR ${mia})`, titolo: ['x.nome'], campi: ['x.citta', 'x.oid', 'x.pic', 'x.sito', 'x.email_generica', 'x.note', 'x.progetti'], colonne: 'x.id, x.nome, x.citta, x.paese', ordine: `EXISTS (SELECT 1 FROM miei_partner m WHERE m.partner_id = x.id AND m.org_id IN (${ids})) DESC, x.nome` }),
      x => ({ nome: x.nome, sotto: [x.citta, x.paese], a: '/partner/' + x.id })),
    ...voci('Bandi', trova(quanti, parole, { da: 'bandi x', dove: 'x.doppione_di IS NULL', titolo: ['x.titolo', 'x.azione'], campi: ['x.ente', 'x.programma', 'x.descrizione'], colonne: 'x.id, x.titolo, x.ente, x.scadenza', ordine: `coalesce(x.scadenza, '9') < '${oggi()}', coalesce(x.scadenza, '9')` }),
      x => ({ nome: x.titolo, sotto: [x.ente], data: x.scadenza, a: '/bandi/' + encodeURIComponent(x.id) })),
    ...voci('Chat', trova(quanti, parole, { da: 'chat x', dove: 'x.utente_id = ?', titolo: ['x.titolo'], campi: ['(SELECT group_concat(m.domanda || \' \' || m.risposta) FROM chat_messaggi m WHERE m.chat_id = x.id)'], colonne: 'x.id, x.titolo, x.aggiornata', ordine: 'x.aggiornata DESC' }, utente?.id ?? 0),
      x => ({ nome: x.titolo, sotto: [], data: x.aggiornata?.slice(0, 10), a: '/assistente?chat=' + x.id })),
  ].map(v => ({ ...v, sotto: v.sotto.filter(Boolean).join(', ') }));
}
