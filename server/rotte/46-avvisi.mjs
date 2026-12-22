// Messaggi di Jazz, persone di un'organizzazione e note interne sulle email.
import { r, Errore } from '../http.mjs';
import { tutti, uno, esegui, json, daJson } from '../db.mjs';
import { authAttiva } from '../auth.mjs';
import { orgDa } from './10-organizzazioni.mjs';
import { avvisiDi, segnaLetti, persone, messaggioJazz } from '../avvisi.mjs';
import { L } from '../lingua.mjs';
import '../posta.mjs'; // le tabelle posta e posta_note

const controlla = req => { if (authAttiva() && req.utente.ruolo === 'lettore') throw new Errore(403, "Non si vede con l'accesso in sola lettura"); };

r('GET', '/api/io/avvisi', ({ req }) => { controlla(req); return avvisiDi(req.utente); });
r('POST', '/api/io/avvisi/letti', async ({ req, corpo }) => { controlla(req); segnaLetti(req.utente, Number((await corpo()).id) || null); return { ok: true }; });

r('GET', '/api/organizzazioni/:id/persone', ({ req, params }) => { controlla(req); return persone(orgDa(params.id).id); });

// Note: le vede chi lavora all'ente. Non escono mai con la risposta e non vanno all'AI.
const email = (req, params) => {
  controlla(req);
  const o = orgDa(params.id), p = uno("SELECT id, oggetto FROM posta WHERE id = ? AND org_id = ? AND stato != 'eliminata'", Number(params.pid) || 0, o.id);
  if (!p) throw new Errore(404, 'Email non trovata');
  return { o, p };
};
const leggi = (req, o, p) => ({ persone: persone(o.id).filter(x => x.id !== req.utente?.id).map(({ id, nome }) => ({ id, nome })),
  note: tutti('SELECT * FROM posta_note WHERE posta_id = ? ORDER BY id', p.id).map(n => ({ id: n.id, autore: n.autore, testo: n.testo, menzioni: daJson(n.menzioni, []), creata: n.creata, modificata: n.modificata, mia: (n.autore_id ?? 0) === (req.utente?.id ?? 0) })) });
// Si menziona solo chi può aprire l'email, e solo se il suo nome è ancora nel testo.
const contenuto = (o, b) => {
  const testo = String(b.testo || '').trim();
  if (!testo) throw new Errore(400, 'Scrivi la nota');
  if (testo.length > 5000) throw new Errore(400, 'Nota troppo lunga: al massimo 5000 caratteri');
  const ids = new Set((Array.isArray(b.menzioni) ? b.menzioni : []).map(Number));
  return { testo, menzioni: persone(o.id).filter(x => ids.has(x.id) && testo.includes('@' + x.nome)).map(({ id, nome }) => ({ id, nome })) };
};
const avvisa = (req, o, p, testo, nuovi) => messaggioJazz({ a: nuovi.map(x => x.id).filter(id => id !== req.utente?.id), org_id: o.id, tipo: 'nota', titolo: L`${req.utente?.nome || L('Qualcuno')} ti ha menzionato in una nota`, testo: `${p.oggetto}: ${testo.slice(0, 300)}`, link: '/posta?email=' + p.id });
const nota = (req, p, id) => {
  const n = uno('SELECT * FROM posta_note WHERE id = ? AND posta_id = ?', Number(id) || 0, p.id);
  if (!n) throw new Errore(404, 'Nota non trovata');
  if ((n.autore_id ?? 0) !== (req.utente?.id ?? 0)) throw new Errore(403, "Una nota la cambia solo chi l'ha scritta");
  return n;
};

r('GET', '/api/organizzazioni/:id/posta/:pid/note', ({ req, params }) => { const { o, p } = email(req, params); return leggi(req, o, p); });
r('POST', '/api/organizzazioni/:id/posta/:pid/note', async ({ req, params, corpo }) => {
  const { o, p } = email(req, params), c = contenuto(o, await corpo());
  esegui('INSERT INTO posta_note (posta_id, autore_id, autore, testo, menzioni, creata) VALUES (?, ?, ?, ?, ?, ?)', p.id, req.utente?.id ?? 0, req.utente?.nome || 'Tu', c.testo, json(c.menzioni), new Date().toISOString());
  avvisa(req, o, p, c.testo, c.menzioni);
  return leggi(req, o, p);
});
r('PATCH', '/api/organizzazioni/:id/posta/:pid/note/:nid', async ({ req, params, corpo }) => {
  const { o, p } = email(req, params), n = nota(req, p, params.nid), c = contenuto(o, await corpo()), prima = daJson(n.menzioni, []).map(x => x.id);
  esegui('UPDATE posta_note SET testo = ?, menzioni = ?, modificata = ? WHERE id = ?', c.testo, json(c.menzioni), new Date().toISOString(), n.id);
  avvisa(req, o, p, c.testo, c.menzioni.filter(x => !prima.includes(x.id)));
  return leggi(req, o, p);
});
r('DELETE', '/api/organizzazioni/:id/posta/:pid/note/:nid', ({ req, params }) => {
  const { o, p } = email(req, params);
  esegui('DELETE FROM posta_note WHERE id = ?', nota(req, p, params.nid).id);
  return leggi(req, o, p);
});
