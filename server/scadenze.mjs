// Contratto condiviso: ogni modulo che crea una scadenza (progetti, rendiconto) passa da qui.
import { schema, esegui, tutti } from './db.mjs';

schema(`CREATE TABLE IF NOT EXISTS scadenze (
  id INTEGER PRIMARY KEY, org_id INTEGER NOT NULL, progetto_id INTEGER, bando_id TEXT,
  titolo TEXT NOT NULL, data TEXT NOT NULL, ora TEXT,
  tipo TEXT,            -- candidatura | esito | avvio | report-intermedio | report-finale | pagamento | altro
  fatta INTEGER DEFAULT 0, note TEXT, creata TEXT DEFAULT (date('now')),
  UNIQUE (org_id, progetto_id, tipo, data)
)`);

export function aggiungiScadenza({ org_id, progetto_id = null, bando_id = null, titolo, data, ora = null, tipo = 'altro', note = null }) {
  esegui(`INSERT OR IGNORE INTO scadenze (org_id, progetto_id, bando_id, titolo, data, ora, tipo, note) VALUES (?,?,?,?,?,?,?,?)`,
    org_id, progetto_id, bando_id, titolo, data, ora, tipo, note);
}
export const scadenzeOrg = org_id => tutti('SELECT * FROM scadenze WHERE org_id = ? ORDER BY data', org_id);
