// Messaggi di Jazz: li scrive JazzGrant, non arrivano da fuori. Ognuno ha i suoi, con letto e non letto.
import { schema, tutti, uno, esegui } from './db.mjs';
import { authAttiva, orgDi, leggiPreferenze } from './auth.mjs';
import { L } from './lingua.mjs';

schema(`CREATE TABLE IF NOT EXISTS avvisi (
  id INTEGER PRIMARY KEY, utente_id INTEGER NOT NULL, -- 0 = istanza locale senza login
  org_id INTEGER REFERENCES organizzazioni(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL, -- benvenuto | nota | alert | scadenza | collegamento
  titolo TEXT NOT NULL, testo TEXT, link TEXT, creato TEXT NOT NULL, letto TEXT);
CREATE INDEX IF NOT EXISTS avvisi_utente ON avvisi (utente_id, creato)`);

// Chi lavora a un'organizzazione: amministratori e membri suoi. Chi ha la sola lettura non vede l'Inbox.
export const persone = orgId => (authAttiva()
  ? tutti("SELECT id, nome, email FROM utenti u WHERE attivo = 1 AND (ruolo = 'admin' OR (ruolo = 'membro' AND EXISTS (SELECT 1 FROM utenti_org x WHERE x.utente_id = u.id AND x.org_id = ?))) ORDER BY nome", orgId)
  : []);

// a: id degli utenti; se manca, tutti quelli dell'organizzazione. Uno uguale ancora da leggere non si ripete.
export function messaggioJazz({ a, org_id = null, tipo, titolo, testo = '', link = null }) {
  for (const id of a || (authAttiva() ? persone(org_id).map(p => p.id) : [0]))
    if (tipo === 'scadenza' && !leggiPreferenze(id).inbox_scadenze) continue; // spento nelle Preferenze
    else if (!uno('SELECT 1 FROM avvisi WHERE utente_id = ? AND titolo = ? AND testo = ? AND link IS ? AND letto IS NULL', id, titolo, testo, link))
      esegui('INSERT INTO avvisi (utente_id, org_id, tipo, titolo, testo, link, creato) VALUES (?, ?, ?, ?, ?, ?, ?)', id, org_id, tipo, titolo, testo, link, new Date().toISOString());
}

export function avvisiDi(utente) {
  const id = utente?.id ?? 0, mie = orgDi(utente);
  if (!uno("SELECT 1 FROM avvisi WHERE utente_id = ? AND tipo = 'benvenuto'", id))
    messaggioJazz({ a: [id], tipo: 'benvenuto', titolo: L('Benvenuto in JazzGrant'), testo: L('Qui arrivano i messaggi di Jazz: bandi trovati dai tuoi alert, scadenze vicine, note in cui ti menzionano e collegamenti da sistemare.') });
  esegui("DELETE FROM avvisi WHERE utente_id = ? AND tipo != 'benvenuto' AND creato < ?", id, new Date(Date.now() - 180 * 864e5).toISOString());
  return tutti('SELECT a.id, a.org_id, a.tipo, a.titolo, a.testo, a.link, a.creato, a.letto, o.nome AS org FROM avvisi a LEFT JOIN organizzazioni o ON o.id = a.org_id WHERE a.utente_id = ? ORDER BY a.creato DESC, a.id DESC LIMIT 200', id)
    .filter(x => !x.org_id || !mie || mie.includes(x.org_id)).map(({ org_id, ...x }) => x); // tolto l'accesso a un ente, tolti i suoi messaggi
}
export const segnaLetti = (utente, id) => esegui(`UPDATE avvisi SET letto = ? WHERE utente_id = ? AND letto IS NULL ${id ? 'AND id = ?' : ''}`, new Date().toISOString(), utente?.id ?? 0, ...(id ? [id] : []));
