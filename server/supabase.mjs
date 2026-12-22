// Account Jazz: le password stanno in Supabase Auth, così un account vale per tutte le app Jazz.
// Senza SUPABASE_AUTH_URL resta il login locale. Ruoli, inviti, enti e sessioni sono sempre di JazzGrant.
const url = () => (process.env.SUPABASE_AUTH_URL || '').replace(/\/$/, '');
const chiave = () => process.env.SUPABASE_SERVICE_KEY || '';
export const supabaseAttivo = () => Boolean(url() && chiave());
const errore = (stato, msg) => Object.assign(new Error(msg), { stato });

async function chiama(percorso, dati, metodo = 'POST') {
  let r;
  try {
    r = await fetch(url() + percorso, { method: metodo, body: JSON.stringify(dati), signal: AbortSignal.timeout(10_000),
      headers: { 'content-type': 'application/json', apikey: chiave(), authorization: 'Bearer ' + chiave() } });
  } catch { throw errore(503, 'Il servizio degli account non risponde: riprova tra poco'); }
  const d = await r.json().catch(() => ({}));
  if (!r.ok && !(r.status === 400 || r.status === 422)) {
    console.error('[account]', metodo, percorso.split('?')[0], r.status, d.error_code || '');
    throw errore(503, 'Il servizio degli account ha risposto con un errore: riprova tra poco');
  }
  return { ok: r.ok, d };
}

// id dell'account, o null se email o password non sono giuste
export async function accediAccount(email, password) {
  const { ok, d } = await chiama('/token?grant_type=password', { email, password });
  return ok ? d.user.id : null;
}
// id del nuovo account, o null se l'email ha già un account Jazz
export async function creaAccount(email, password, nome) {
  const { ok, d } = await chiama('/admin/users', { email, password, email_confirm: true, user_metadata: { nome } });
  if (ok) return d.id;
  if (d.error_code === 'email_exists') return null;
  throw errore(400, 'Account non creato: ' + (d.msg || d.error_code || 'dati non validi'));
}
// Trova l'account di un'email che ne ha già uno (il link generato non si usa e non parte nessuna email)
export async function idAccount(email) {
  const { ok, d } = await chiama('/admin/generate_link', { type: 'recovery', email });
  return ok ? d.id || d.user?.id || null : null;
}
export async function cambiaPasswordAccount(id, password) {
  const { ok, d } = await chiama('/admin/users/' + encodeURIComponent(id), { password }, 'PUT');
  if (!ok) throw errore(400, 'Password non cambiata: ' + (d.msg || d.error_code || 'dati non validi'));
}
