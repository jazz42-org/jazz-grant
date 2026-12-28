// Impostazioni, alla Notion: una pagina, le sezioni a schede. Account e preferenze per tutti; il resto per l'admin.
// Senza login (JG_AUTH=off, in locale) restano Preferenze e Integrazioni.
import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { usePercorso, impostaParametro, Link } from '../router.jsx';
import { useDati, useOrg, Stati, Testata, Campo, CampoPassword, dataBreve, usePuoScrivere } from '../ui.jsx';
import Utenti from './Utenti.jsx';
import Collegamenti from './Collegamenti.jsx';
import { Servizio, Ottimizzazione } from './Servizi.jsx';
import { lingua, scegliLingua, LINGUE_APP } from '../lingua.js';
import '../styles/impostazioni.css';

const quando = iso => { if (!iso) return ''; const t = new Date(iso).toLocaleString('sv-SE', { timeZone: 'Europe/Rome' }); return `${dataBreve(t.slice(0, 10))} ${t.slice(11, 16)}`; };
const NOMI_RUOLO = { admin: 'Amministratore', membro: 'Membro', lettore: 'Lettore' };

// Applica il tema: "sistema" segue il sistema operativo. La scelta resta anche in jazz-tema.
export function applicaTema(t) {
  localStorage.setItem('jazz-tema', t);
  document.documentElement.dataset.tema = t === 'sistema' ? (matchMedia('(prefers-color-scheme: dark)').matches ? 'scuro' : 'chiaro') : t;
  dispatchEvent(new Event('jazz-tema')); // chi mostra il tema si aggiorna
}

// Esito breve di un'azione: "Salvato" o l'errore.
function useEsito() {
  const [esito, setEsito] = useState(null);
  const prova = async fn => { setEsito(null); try { await fn(); setEsito({ ok: true }); } catch (e) { setEsito({ errore: e.message }); } };
  const Mostra = ({ ok = 'Salvato' }) => esito && (esito.errore
    ? <p className="errore-campo" role="alert">{esito.errore}</p> : <p className="conta" role="status">{ok}</p>);
  return [prova, Mostra];
}

function Account({ io }) {
  const u = io.utente;
  const sessioni = useDati('/io/sessioni');
  const [v, setV] = useState({ vecchia: '', nuova: '', conferma: '' });
  const diverse = v.conferma !== '' && v.conferma !== v.nuova;
  const [provaD, EsitoD] = useEsito();
  const [prova, Esito] = useEsito();
  const [provaS, EsitoS] = useEsito();
  const cambia = e => { e.preventDefault(); if (v.conferma === v.nuova) prova(async () => { await api('/io/password', { metodo: 'POST', dati: { vecchia: v.vecchia, nuova: v.nuova } }); setV({ vecchia: '', nuova: '', conferma: '' }); sessioni.ricarica(); }); };
  const altre = () => confirm('Uscire da tutti i tuoi altri dispositivi? Resti dentro solo qui.') && provaS(async () => { await api('/io/sessioni/esci-altre', { metodo: 'POST' }); sessioni.ricarica(); });
  return (
    <>
      <section className="sezione">
        <h2>Il mio account</h2>
        <dl className="dl"><dt>Nome</dt><dd>{u.nome}</dd><dt>Email</dt><dd>{u.email}</dd><dt>Ruolo</dt><dd>{NOMI_RUOLO[u.ruolo]}</dd></dl>
      </section>
      <section className="sezione">
        <h2>Cambia password</h2>
        <form className="imp-modulo" onSubmit={cambia}>
          <CampoPassword etichetta="Password attuale" required autoComplete="current-password" value={v.vecchia} onChange={e => setV({ ...v, vecchia: e.target.value })} />
          <CampoPassword etichetta="Nuova password" aiuto={`Almeno ${io.password_min} caratteri. Gli altri dispositivi escono.`} required minLength={io.password_min} autoComplete="new-password" value={v.nuova} onChange={e => setV({ ...v, nuova: e.target.value })} />
          <CampoPassword etichetta="Conferma la nuova password" required autoComplete="new-password" aria-invalid={diverse || undefined} value={v.conferma} onChange={e => setV({ ...v, conferma: e.target.value })}>
            {diverse && <span className="errore-campo" role="alert">Le due password non sono uguali</span>}</CampoPassword>
          <button className="btn btn--primario" disabled={diverse}>Cambia password</button>
        </form>
        <button type="button" className="btn btn--testo imp-azione" onClick={() => provaD(() => api('/auth/dimenticata', { metodo: 'POST', dati: { email: u.email } }))}>Password dimenticata? Mandami un link per email</button>
        <EsitoD ok={`Tra poco arriva un'email a ${u.email} con il link per scegliere una password nuova. Vale un'ora.`} />
        <Esito ok="Password cambiata: gli altri dispositivi sono usciti." />
      </section>
      <section className="sezione">
        <h2>Sessioni attive</h2>
        {u.ruolo === 'admin' && <p className="campo__aiuto">Chi è entrato in JazzGrant e non è ancora uscito. Chi non amministra vede solo le proprie.</p>}
        <Stati stato={sessioni} righe={2} vuoto={<p>Nessuna sessione attiva.</p>}>
          {l => <>
            <div className="imp-scorre"><table className="tabella">
              <thead><tr><th>Chi</th><th>Dispositivo</th><th>Ultimo uso</th><th>Entrato il</th></tr></thead>
              <tbody>{l.map(s => <tr key={s.id}><td>{s.nome}<div className="tabella__meta">{s.email}</div></td><td>{s.dispositivo || 'Sconosciuto'}{s.questa && <span className="tag imp-questa">Questo</span>}</td><td>{quando(s.ultimo_uso) || 'non registrato'}{s.ora && <span className="tag tag--fatto imp-questa">In uso ora</span>}</td><td>{quando(s.creata) || 'non registrato'}</td></tr>)}</tbody>
            </table></div>
            {l.filter(s => s.mia).length > 1 && <button type="button" className="btn imp-azione" onClick={altre}>Esci dai miei altri dispositivi</button>}
          </>}
        </Stati>
        <EsitoS ok="Fatto: il tuo account resta aperto solo qui." />
      </section>
    </>);
}

// Sole e luna, come nella pagina di Jazz Open Source: si vede il tema a cui si passa.
function SoleLuna({ scegli }) {
  const leggi = () => document.documentElement.dataset.tema || 'chiaro';
  const [tema, setTema] = useState(leggi);
  useEffect(() => { const f = () => setTema(leggi()); addEventListener('jazz-tema', f); return () => removeEventListener('jazz-tema', f); }, []);
  const altro = tema === 'scuro' ? 'chiaro' : 'scuro';
  return (
    <button type="button" className="imp-tema" aria-label={`Passa al tema ${altro}`} title={`Passa al tema ${altro}`} onClick={() => scegli(altro)}>
      <svg viewBox="0 0 20 20" aria-hidden="true">{altro === 'scuro' ? <path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z" />
        : <><circle cx="10" cy="10" r="3.5" /><path d="M10 1.5v2M10 16.5v2M1.5 10h2M16.5 10h2M4 4l1.4 1.4M14.6 14.6 16 16M4 16l1.4-1.4M14.6 5.4 16 4" /></>}</svg>
    </button>);
}

function Preferenze({ io }) {
  const { elenco } = useOrg();
  const p = useDati('/io/preferenze');
  const ricerche = useDati(io.utente ? '/io/ricerche' : null);
  const [prova, Esito] = useEsito();
  const salva = dati => prova(async () => { await api('/io/preferenze', { metodo: 'PUT', dati }); if (dati.tema) applicaTema(dati.tema); p.ricarica(); });
  return (
    <Stati stato={p} righe={4}>
      {pr => <>
        <section className="sezione">
          <h2>Aspetto e lingua</h2>
          <div className="imp-riga"><span className="campo__etichetta">Tema</span><SoleLuna scegli={tema => salva({ tema })} /></div>
          <Campo etichetta="Lingua dell'interfaccia" aiuto="Vale su questo dispositivo.">
            <select value={lingua} onChange={e => scegliLingua(e.target.value)}>{LINGUE_APP.map(([k, n]) => <option key={k} value={k} lang={k}>{n}</option>)}</select></Campo>
          {(io.utente?.ruolo === 'admin' || !io.auth) && <Campo etichetta="Lingua di email, messaggi di Jazz e AI" aiuto="Una per tutta l'installazione: inviti, alert, riepiloghi, avvisi e testi che l'AI scrive da sola.">
            <select value={io.lingua_casa || 'it'} onChange={e => prova(async () => { await api('/integrazioni/lingua', { metodo: 'PUT', dati: { lingua: e.target.value } }); location.reload(); })}>
              {LINGUE_APP.map(([k, n]) => <option key={k} value={k} lang={k}>{n}</option>)}</select></Campo>}
        </section>
        <section className="sezione">
          <h2>All'apertura</h2>
          <Campo etichetta="Organizzazione predefinita" aiuto="Quella su cui ti trovi ogni volta che apri JazzGrant.">
            <select value={pr.org_predefinita || ''} onChange={e => salva({ org_predefinita: e.target.value || null })}>
              <option value="">L'ultima che hai scelto</option>
              {(elenco.dati || []).map(o => <option key={o.id} value={o.id}>{o.nome}</option>)}
            </select>
          </Campo>
        </section>
        {(io.utente?.ruolo === 'admin' || !io.auth) && io.preferenze?.primi_passi === false && <section className="sezione">
          <h2>Primi passi</h2>
          <button type="button" className="btn" onClick={() => prova(async () => { await api('/io/preferenze', { metodo: 'PUT', dati: { primi_passi: true } }); location.href = '/inizio'; })}>Mostra di nuovo i primi passi</button>
        </section>}
        {io.utente && <section className="sezione">
          <h2>Email</h2>
          <label className="imp-spunta"><input type="checkbox" checked={pr.email_alert} onChange={e => salva({ email_alert: e.target.checked })} /> Ricevo gli alert dei bandi delle ricerche salvate</label>
          <p className="conta">Gli alert arrivano a {io.utente.email} se sei tra i destinatari di una ricerca salvata. Spento qui, non arrivano più a te; gli altri destinatari li ricevono lo stesso.</p>
          <Stati stato={ricerche} righe={2} vuoto={<p>Non sei tra i destinatari di nessuna ricerca salvata. Aggiungiti dagli <Link a="/alert?vista=ricerche">Alert</Link>.</p>}>
            {l => <ul className="imp-elenco">{l.map(r => <li key={r.id}><Link a={`/alert?vista=ricerche&ricerca=${r.id}`}>{r.nome}</Link> <span className="tabella__meta">{r.org}, {r.frequenza}{r.attiva ? '' : ', in pausa'}</span></li>)}</ul>}
          </Stati>
          <label className="imp-spunta"><input type="checkbox" checked={pr.email_scadenze} onChange={e => salva({ email_scadenze: e.target.checked })} /> Ricevo il riepilogo delle scadenze ogni lunedì</label>
          <p className="conta">Il lunedì mattina, le scadenze aperte dei prossimi 30 giorni delle tue organizzazioni. Se non ce ne sono, non arriva nulla.</p>
          <label className="imp-spunta"><input type="checkbox" checked={pr.inbox_scadenze} onChange={e => salva({ inbox_scadenze: e.target.checked })} /> Ricevo nell'Inbox i messaggi sulle scadenze vicine</label>
          <p className="conta">Un messaggio di Jazz 7 giorni prima, il giorno prima e il giorno stesso. Le scadenze restano in Scadenze e nel calendario.</p>
        </section>}
        <Esito />
      </>}
    </Stati>);
}

function Organizzazioni() {
  const org = useDati('/organizzazioni?archiviate=1');
  const { elenco } = useOrg();
  const [nome, setNome] = useState('');
  const [prova, Esito] = useEsito();
  const crea = e => { e.preventDefault(); prova(async () => { await api('/organizzazioni', { metodo: 'POST', dati: { nome } }); setNome(''); org.ricarica(); elenco.ricarica(); }); };
  // Eliminare chiede il nome scritto per intero: toglie anche documenti, progetti e collegamenti.
  const elimina = o => { const n = prompt(`Eliminare ${o.nome} e tutto ciò che contiene: documenti, progetti, scadenze, posta, partner suoi e collegamenti? Non si può annullare. Per confermare scrivi il nome dell'organizzazione.`); if (n !== null) prova(async () => { await api('/organizzazioni/' + o.slug, { metodo: 'DELETE', dati: { nome: n } }); org.ricarica(); elenco.ricarica(); }); };
  const archivia = o => (!o.archiviata ? confirm(`Archiviare ${o.nome}? Sparisce dal selettore per tutti; i dati restano e la puoi riattivare.`) : true)
    && prova(async () => { await api('/organizzazioni/' + o.slug, { metodo: 'PATCH', dati: { archiviata: !o.archiviata } }); org.ricarica(); elenco.ricarica(); });
  return (
    <>
      <section className="sezione">
        <h2>Nuova organizzazione</h2>
        <form className="imp-modulo imp-modulo--riga" onSubmit={crea}>
          <Campo etichetta="Nome"><input required value={nome} onChange={e => setNome(e.target.value)} autoComplete="organization" /></Campo>
          <button className="btn btn--primario">Crea</button>
        </form>
        <p className="conta">L'anagrafica e la memoria si completano dalla vista <Link a="/organizzazioni">Organizzazione</Link>. Archiviare nasconde e tiene i dati; eliminare toglie tutto.</p>
      </section>
      <section className="sezione">
        <h2>Tutte le organizzazioni</h2>
        <Stati stato={org} righe={3} vuoto={<p>Nessuna organizzazione: creane una qui sopra.</p>}>
          {l => <div className="imp-scorre"><table className="tabella">
            <thead><tr><th>Nome</th><th>Stato</th><th>Creata</th><th><span className="visually-hidden">Azioni</span></th></tr></thead>
            <tbody>{l.map(o => <tr key={o.id} className={o.archiviata ? 'utenti-spento' : undefined}><td>{o.nome}<span className="tabella__meta">{[o.tipo, o.citta].filter(Boolean).join(', ')}</span></td>
              <td>{o.archiviata ? 'Archiviata' : 'Attiva'}</td><td>{dataBreve(o.creata)}</td>
              <td className="imp-azioni"><button type="button" className="btn btn--piccolo" onClick={() => archivia(o)}>{o.archiviata ? 'Riattiva' : 'Archivia'}</button>
                <button type="button" className="btn btn--piccolo btn--testo" onClick={() => elimina(o)}>Elimina<span className="visually-hidden"> {o.nome}</span></button></td></tr>)}</tbody>
          </table></div>}
        </Stati>
        <Esito />
      </section>
    </>);
}

function Integrazioni({ io }) {
  const s = useDati('/integrazioni');
  const { org } = useOrg();
  const ics = useDati(org && `/organizzazioni/${org.slug}/ics`, [org?.slug]);
  const [email, setEmail] = useState('');
  const [prova, Esito] = useEsito();
  const [copiato, setCopiato] = useState(false);
  const manda = () => prova(() => api('/integrazioni/email-prova', { metodo: 'POST', dati: { email } }));
  const servizi = useDati('/integrazioni/servizi');
  const collegabili = quali => <ul className="servizi">{(servizi.dati || []).filter(quali).map(x => <Servizio key={x.id} s={x} onCambio={() => { servizi.ricarica(); s.ricarica(); }} />)}</ul>;
  return (
    <>
      <p className="conta">Collega i servizi che vuoi usare. Le chiavi restano sul server: dopo il salvataggio non si rileggono, si possono solo cambiare o togliere.</p>
      <Stati stato={s} righe={4}>
        {d => <>
          <section className="sezione">
            <h2>Modelli AI</h2>
            <p className="conta">Ne basta uno. Quali modelli usare e quanto consumare si decide in <Link a="/impostazioni?sezione=ottimizzazione">Ottimizzazione</Link>.{d.ai.attiva && !d.posta && ' Per la posta serve un fornitore a pagamento.'}</p>
            {collegabili(x => x.ai)}
          </section>
          <section className="sezione">
            <h2>Email</h2>
            <p className="conta">Serve per mandare inviti, alert e riepiloghi.</p>
            {collegabili(x => x.id === 'email')}
            {d.email.attiva && <div className="imp-modulo imp-modulo--riga imp-azione">
              {!d.email.a && <Campo etichetta="Indirizzo per la prova"><input type="email" value={email} onChange={e => setEmail(e.target.value)} /></Campo>}
              <button type="button" className="btn" onClick={manda}>Manda un'email di prova {d.email.a ? 'a me' : ''}</button>
            </div>}
            <Esito ok={`Email partita${d.email.a ? ' a ' + d.email.a : ''}: controlla la casella, anche lo spam.`} />
          </section>
          <section className="sezione">
            <h2>Google</h2>
            <p className="conta">Il client si crea in Google Cloud, con questo URI di reindirizzamento: <code>{d.google.redirect}</code>. Gli account si collegano in <Link a="/impostazioni?sezione=collegamenti">Collegamenti</Link>.</p>
            {collegabili(x => x.id === 'google')}
          </section>
          <section className="sezione">
            <h2>Microsoft</h2>
            <p className="conta">Per Outlook l'app si registra in Microsoft Entra, Registrazioni app, per account di qualsiasi organizzazione e account Microsoft personali. URI di reindirizzamento, tipo Web: <code>{d.google.redirect}</code>. Permessi delegati di Microsoft Graph: Mail.ReadWrite, Mail.Send, User.Read. Gli account si collegano in <Link a="/impostazioni?sezione=collegamenti">Collegamenti</Link>.</p>
            {collegabili(x => x.id === 'microsoft')}
          </section>
          <section className="sezione">
            <h2>Calendario delle scadenze</h2>
            {!org ? <p>Crea prima un'organizzazione: ognuna ha il suo calendario.</p>
              : <Stati stato={ics} righe={1}>{c => <>
                <p className="conta">Link ICS di {org.nome}: incollalo in Google Calendar, "Aggiungi da URL". Chi ha il link vede le scadenze.</p>
                <div className="utenti-link">
                  <input readOnly value={c.url} aria-label="Link del calendario" onFocus={e => e.target.select()} />
                  <button type="button" className="btn btn--piccolo" onClick={() => navigator.clipboard.writeText(c.url).then(() => setCopiato(true))}>{copiato ? 'Copiato' : 'Copia il link'}</button>
                </div></>}</Stati>}
          </section>
        </>}
      </Stati>
      {!io.auth && <p className="conta">Senza login (JG_AUTH spento) questa pagina la vede chiunque apra JazzGrant su questo computer.</p>}
    </>);
}

// Le licenze dei dati aperti chiedono di dire da dove vengono: questa pagina serve a quello.
function Fonti() {
  return (
    <section className="sezione imp-fonti">
      <p className="conta">Da dove vengono i bandi e con che licenza si usano. Chi pubblica dati aperti chiede di essere citato: per questo la pagina c'è.</p>
<ul>
      <li>Bandi europei: EU Funding &amp; Tenders Portal, Guida al programma Erasmus+, agenzie nazionali Erasmus+.</li>
      <li>Bandi italiani: Incentivi Italia, open data del Ministero delle Imprese e del Made in Italy (licenza CC BY 4.0); Invitalia; portali bandi di Regione Lombardia, Regione Emilia-Romagna, Regione Toscana, Lazio Europa, PR FSE+ Regione Campania, Finpiemonte; fondazioni: Fondazione con il Sud, Con i Bambini, Compagnia di San Paolo, Fondazione CRT, Fondazione Cariparo, Fondazione Banco di Napoli, Otto per mille della Chiesa Valdese.</li>
      <li>Fa fede sempre la fonte ufficiale di ogni bando.</li>
      <li>Codice: licenza MIT. I marchi dei servizi (Google, Claude, OpenAI, OpenRouter, Telegram, WhatsApp, Slack) sono dei rispettivi proprietari e servono solo a riconoscerli.</li>
      <li>Caratteri: Instrument Sans e IBM Plex Mono, licenza SIL Open Font.</li>
    </ul>
    </section>);
}

function Registro() {
  const r = useDati('/registro');
  return (
    <section className="sezione">
      <p className="conta">Accessi, inviti, ruoli, permessi e Google Drive: le ultime 500 voci.</p>
      <Stati stato={r} vuoto={<p>Ancora niente: la prima voce arriva col prossimo accesso.</p>}>
        {l => <div className="imp-scorre"><table className="tabella">
          <thead><tr><th>Quando</th><th>Chi</th><th>Cosa</th></tr></thead>
          <tbody>{l.map(v => <tr key={v.id}><td className="imp-quando">{quando(v.quando)}</td><td>{v.chi || 'Senza sessione'}</td><td>{v.azione}{v.dettaglio && <span className="tabella__meta">{v.dettaglio}</span>}</td></tr>)}</tbody>
        </table></div>}
      </Stati>
    </section>);
}

export default function Impostazioni({ io }) {
  const { parametri } = usePercorso();
  const admin = io.utente?.ruolo === 'admin', scrive = usePuoScrivere();
  const sezioni = [
    io.utente && ['account', 'Account e password', Account],
    ['preferenze', 'Tema e preferenze', Preferenze],
    admin && ['utenti', 'Accessi e permessi', Utenti],
    admin && ['organizzazioni', 'Organizzazioni', Organizzazioni],
    scrive && ['collegamenti', 'Collegamenti', Collegamenti],
    (admin || !io.auth) && ['integrazioni', 'Integrazioni', Integrazioni],
    (admin || !io.auth) && ['ottimizzazione', 'Ottimizzazione', Ottimizzazione],
    admin && ['registro', 'Registro attività', Registro],
    ['fonti', 'Fonti e licenze', Fonti],
  ].filter(Boolean);
  const [chiave, , S] = sezioni.find(s => s[0] === parametri.get('sezione')) || sezioni[0];
  return (
    <>
      <Testata titolo="Impostazioni" sotto={io.utente ? `${io.utente.nome}, ${NOMI_RUOLO[io.utente.ruolo].toLowerCase()}` : 'JazzGrant in locale, senza login'} />
      <div className="schede" role="tablist" aria-label="Sezioni delle impostazioni">
        {sezioni.map(([k, n]) => <button key={k} type="button" role="tab" className="scheda" aria-selected={k === chiave} onClick={() => impostaParametro('sezione', k)}>{n}</button>)}
      </div>
      <div role="tabpanel" aria-label={sezioni.find(s => s[0] === chiave)[1]}><S io={io} /></div>
    </>);
}
