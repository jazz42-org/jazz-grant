// Chiamate all'API locale. Gli errori arrivano in italiano dal server: tr() li porta nella lingua dell'interfaccia.
import { tr } from './lingua.js';
export async function api(percorso, { metodo = 'GET', dati, file } = {}) {
  const opz = { method: metodo, headers: {} };
  if (file) { opz.body = file; opz.headers['content-type'] = file.type || 'application/octet-stream'; }
  else if (dati !== undefined) { opz.body = JSON.stringify(dati); opz.headers['content-type'] = 'application/json'; }
  const r = await fetch('/api' + percorso, opz);
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(tr(d.errore) || `Errore ${r.status}`);
  return d;
}
