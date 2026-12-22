// Impostazioni: il mio account (password, sessioni), preferenze, registro attività, stato delle integrazioni.
// Utenti, inviti e organizzazioni hanno già le loro rotte (00-auth, 10-organizzazioni).
import { r, Errore } from '../http.mjs';
import { tutti } from '../db.mjs';
import { aiAttiva, modelli, modelloPosta, nomeModello } from '../ai.mjs';
import { configurato, redirect } from '../google.mjs';
import { emailAttiva, mandaEmail } from '../alert/email.mjs';
import { L, linguaCasa, salvaLinguaCasa } from '../lingua.mjs';
import { authAttiva, leggiCookie, sessioniPer, chiudiSessioniDi, cambiaPassword, leggiPreferenze, salvaPreferenze, orgDi, registra } from '../auth.mjs';

const conAccount = req => { if (!req.utente) throw new Errore(400, 'Senza login non ci sono account: accendi JG_AUTH=on'); return req.utente; };

r('GET', '/api/io/preferenze', ({ req }) => leggiPreferenze(req.utente?.id));
r('PUT', '/api/io/preferenze', async ({ req, corpo }) => salvaPreferenze(req.utente?.id, await corpo()));

r('POST', '/api/io/password', async ({ req, corpo }) => {
  const u = conAccount(req), b = await corpo();
  await cambiaPassword(u, b.vecchia, b.nuova, leggiCookie(req));
  registra(u, 'Password cambiata', 'le altre sessioni sono state chiuse');
  return { ok: true };
});

r('GET', '/api/io/sessioni', ({ req }) => sessioniPer(conAccount(req), leggiCookie(req)));
r('POST', '/api/io/sessioni/esci-altre', ({ req }) => {
  const u = conAccount(req);
  chiudiSessioniDi(u.id, leggiCookie(req));
  registra(u, 'Uscita dalle altre sessioni');
  return sessioniPer(u, leggiCookie(req));
});

// Le ricerche salvate che mandano email a me: solo lettura, si cambiano negli Alert.
r('GET', '/api/io/ricerche', ({ req }) => {
  const u = conAccount(req), mie = orgDi(u);
  return tutti(`SELECT r.id, r.nome, r.frequenza, r.attiva, r.destinatari, o.id AS org_id, o.nome AS org, o.slug FROM ricerche r JOIN organizzazioni o ON o.id = r.org_id ORDER BY o.nome, r.nome`)
    .filter(x => (!mie || mie.includes(x.org_id)) && JSON.parse(x.destinatari || '[]').some(e => e.toLowerCase() === u.email))
    .map(({ destinatari, ...x }) => ({ ...x, attiva: Boolean(x.attiva) }));
});

// La lingua di email, messaggi di Jazz e AI: una per installazione. Sotto /api/integrazioni, quindi solo per chi amministra.
r('PUT', '/api/integrazioni/lingua', async ({ req, corpo }) => { salvaLinguaCasa((await corpo()).lingua); registra(req.utente, 'Lingua cambiata', linguaCasa()); return { lingua: linguaCasa() }; });

r('GET', '/api/registro', () => tutti('SELECT * FROM registro ORDER BY id DESC'));

// Solo stato. Le chiavi si cambiano in 06-ottimizzazione e non si rileggono mai.
r('GET', '/api/integrazioni', ({ req }) => ({
  auth: authAttiva(),
  ai: { attiva: aiAttiva(), modelli: modelli().map(m => m.nome) },
  email: { attiva: emailAttiva(), a: req.utente?.email || null },
  posta: modelloPosta() && nomeModello(modelloPosta().modello),
  google: { configurato: configurato(), redirect: redirect() },
}));

r('POST', '/api/integrazioni/email-prova', async ({ req, corpo }) => {
  const a = req.utente?.email || String((await corpo()).email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(a)) throw new Errore(400, 'Scrivi un indirizzo email valido');
  await mandaEmail({ a: [a], oggetto: L('JazzGrant: email di prova'), html: `<p>${L("Questa è un'email di prova di JazzGrant: la configurazione SMTP funziona.")}</p>` });
  registra(req.utente, 'Email di prova mandata', a);
  return { ok: true, a };
});
