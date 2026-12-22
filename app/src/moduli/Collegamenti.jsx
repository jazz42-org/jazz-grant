// Impostazioni, Collegamenti: ogni account si collega una volta e si sceglie quali organizzazioni lo usano. Poi Telegram, WhatsApp e Slack per gli avvisi.
import { useState } from 'react';
import { api } from '../api.js';
import { Link, usePercorso } from '../router.jsx';
import { useDati, useOrg, Stati, Campo, usePuoScrivere } from '../ui.jsx';
import '../styles/collegamenti.css';

const GOOGLE = [
  ['drive', 'Google Drive', 'JazzGrant legge le cartelle che scegli, ordina i documenti nella memoria e torna a controllarle ogni 6 ore. Solo lettura, nessuna copia dei file.'],
  ['posta', 'Gmail', 'Le email arrivano in Inbox con una bozza di risposta. Parte solo ciò che approvi tu.'],
  ['calendario', 'Google Calendar', 'Gli eventi del calendario principale compaiono accanto alle scadenze. Le scadenze di ogni organizzazione finiscono in un calendario a parte, creato in quell\'account.'],
];
const MICROSOFT = [
  ['outlook', 'Outlook', 'Per chi usa Outlook.com o Microsoft 365 invece di Gmail. Le email arrivano in Inbox con una bozza di risposta. Parte solo ciò che approvi tu.'],
];
const PEC = [
  ['pec', 'PEC', 'La posta certificata dell\'organizzazione, di Aruba, Legalmail o un altro gestore. I messaggi arrivano in Inbox senza le ricevute del gestore; le risposte partono come PEC solo quando le approvi.'],
];
const CANALI = [
  ['telegram', 'Telegram', 'Gli avvisi arrivano in una chat Telegram, tua o di gruppo.'],
  ['whatsapp', 'WhatsApp', 'Serve un numero WhatsApp Business con le API di Meta e un messaggio modello approvato. Meta può farsi pagare i messaggi.'],
  ['slack', 'Slack', 'Gli avvisi arrivano in un canale del vostro spazio Slack.'],
];
export const NOMI = Object.fromEntries([...GOOGLE, ...MICROSOFT, ...PEC, ...CANALI].map(([k, n]) => [k, n]));
export const Marchio = ({ servizio }) => <img className={servizio === 'openai' ? 'marchio marchio--nero' : 'marchio'} src={`/servizi/${servizio}.svg`} alt="" width="24" height="24" />;

function SceltaEnti({ enti, scelti, cambia, legenda, bloccato }) {
  return (
    <fieldset className="coll__enti"><legend className="visually-hidden">{legenda}</legend>
      {enti.map(o => <label key={o.id}><input type="checkbox" checked={scelti.includes(o.id)} disabled={bloccato}
        onChange={e => cambia(e.target.checked ? [...scelti, o.id] : scelti.filter(x => x !== o.id))} /> {o.nome}</label>)}
    </fieldset>);
}

// Cosa leggere di una casella. Finché non si sceglie, non si legge niente.
function Lettura({ a, enti, proprie, onCambio }) {
  const configurata = a.righe.some(c => c.tutta || c.indirizzi.length);
  const [modo, setModo] = useState(a.righe.some(c => c.tutta) ? 'tutta' : configurata ? 'indirizzi' : '');
  // Si parte dagli indirizzi già scelti o, se non ce ne sono, dalle caselle proprie di ogni ente
  const [v, setV] = useState(() => Object.fromEntries(a.righe.map(c => [c.org_id, (c.indirizzi.length ? c.indirizzi : proprie(c.org_id)).join(', ')])));
  const [altro, setAltro] = useState(a.righe.find(c => c.altro)?.org_id || '');
  const [esito, setEsito] = useState(null);
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function salva(e) {
    e.preventDefault(); setEsito(null);
    try { await api('/collegamenti', { metodo: 'PATCH', dati: { servizio: a.servizio, email: a.email, tutta: modo === 'tutta', altro, indirizzi: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.split(/[,;\s]+/)])) } }); setEsito({ ok: 'Salvato: la posta si legge ogni 5 minuti.' }); onCambio(); }
    catch (err) { setEsito({ errore: err.message }); }
  }
  const scelta = (k, testo) => <label><input type="radio" name={'leggi-' + a.email} checked={modo === k} onChange={() => setModo(k)} /> {testo}</label>;
  return (
    <details className="coll__lettura" open={!configurata}>
      <summary>{!configurata ? 'Scegli cosa leggere: per ora non si legge nessuna email' : modo === 'tutta' ? 'Legge solo ciò che riguarda le organizzazioni' : 'Legge solo la posta mandata a certi indirizzi'}</summary>
      <form className="coll__modulo" onSubmit={salva} noValidate>
        <fieldset className="coll__modi"><legend className="visually-hidden">Cosa leggere di {a.email}</legend>
          {scelta('tutta', 'Solo ciò che riguarda le organizzazioni')}
          {scelta('indirizzi', 'Solo la posta mandata a certi indirizzi')}</fieldset>
        {modo === 'tutta' && <p className="campo__aiuto">{a.righe.length > 1 ? 'Ogni email va all\'organizzazione a cui si riferisce. ' : ''}Posta personale, spam e pubblicità restano fuori: in Inbox, Scartate si vedono per 7 giorni solo mittente e oggetto, e da lì si recuperano. Chi lavora su queste organizzazioni vede le altre email, anche quelle personali.</p>}
        {modo === 'tutta' && a.righe.length > 1 && <Campo etichetta="Email di altri lavori" aiuto="Consulenze e progetti che non riguardano le organizzazioni."><select value={altro} onChange={e => setAltro(e.target.value)}><option value="">Restano fuori</option>{a.righe.map(c => <option key={c.id} value={c.org_id}>Vanno in {enti.find(o => o.id === c.org_id)?.nome}</option>)}</select></Campo>}
        {modo === 'indirizzi' && a.righe.map(c => <Campo key={c.id} etichetta={`Indirizzi di ${enti.find(o => o.id === c.org_id)?.nome}`} aiuto="Separati da virgola. Vale anche per la posta inoltrata.">
          <input value={v[c.org_id] || ''} onChange={e => setV({ ...v, [c.org_id]: e.target.value })} autoComplete="off" spellCheck={false} /></Campo>)}
        {modo && <button type="submit" className="btn">Salva</button>}
        {esito && <p className={esito.errore ? 'errore-campo' : 'brain__nota'} role={esito.errore ? 'alert' : 'status'}>{esito.errore || esito.ok}</p>}
      </form>
    </details>);
}

function Account({ a, enti, proprie, onCambio, gestori }) {
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const puo = usePuoScrivere();
  const scelti = a.righe.map(c => c.org_id), guasto = a.righe.find(c => c.errore)?.errore;
  async function salva(nuovi) {
    const tolti = enti.filter(o => scelti.includes(o.id) && !nuovi.includes(o.id));
    if (tolti.length && !confirm(`Togliere ${NOMI[a.servizio]} (${a.email}) da ${tolti.map(o => o.nome).join(', ')}? Quello che è già in JazzGrant resta.${a.servizio === 'drive' ? ' Le cartelle scelte non si rileggono più.' : ''}`)) return;
    setErrore(''); setLavoro(true);
    try { await api('/collegamenti', { metodo: 'PUT', dati: { servizio: a.servizio, email: a.email, enti: nuovi } }); } catch (e) { setErrore(e.message); }
    setLavoro(false); onCambio();
  }
  return (
    <li>
      <div className="coll__riga"><span className="coll__email">{a.email}</span>
        <span className={'tag ' + (guasto ? 'tag--errore' : 'tag--fatto')}>{guasto ? 'Da controllare' : 'Collegato'}</span>
        {puo && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={() => salva([])}>Scollega</button>}</div>
      <SceltaEnti enti={enti} scelti={scelti} bloccato={lavoro || !puo} cambia={salva} legenda={`Organizzazioni che usano ${a.email}`} />
      {guasto && <p className="errore-campo">{guasto}</p>}
      {puo && guasto && a.servizio !== 'pec' && <a className="btn btn--piccolo" href={`/api/collegamenti/collega/${a.servizio}?enti=${scelti.join()}`}>Ricollega</a>}
      {puo && guasto && a.servizio === 'pec' && <NuovaPec enti={enti} gestori={gestori} iniziale={{ ...a.righe[0].pec, email: a.email, enti: scelti }} onFatto={onCambio} />}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      {['posta', 'outlook', 'pec'].includes(a.servizio) && <Lettura key={scelti.join()} a={a} enti={enti} proprie={proprie} onCambio={onCambio} />}
    </li>);
}

// Prima si sceglie per chi, poi si va su Google o su Microsoft.
function Nuovo({ servizio, enti, altro }) {
  const [apri, setApri] = useState(false);
  const [scelti, setScelti] = useState(enti.length === 1 ? [enti[0].id] : []);
  const puo = usePuoScrivere();
  if (!puo) return null;
  if (!apri) return <button type="button" className={'btn' + (altro ? '' : ' btn--primario')} onClick={() => setApri(true)}>{altro ? 'Collega un altro account' : 'Collega ' + NOMI[servizio]}</button>;
  return (
    <div className="coll__modulo">
      <p className="campo__etichetta">Quali organizzazioni useranno questo account?</p>
      <SceltaEnti enti={enti} scelti={scelti} cambia={setScelti} legenda="Organizzazioni che useranno il nuovo account" />
      <div className="zona__azioni">
        {scelti.length > 0 && <a className="btn btn--primario" href={`/api/collegamenti/collega/${servizio}?enti=${scelti.join()}`}>{servizio === 'outlook' ? 'Continua su Microsoft' : 'Continua su Google'}</a>}
        <button type="button" className="btn btn--testo" onClick={() => setApri(false)}>Annulla</button></div>
    </div>);
}

// La PEC si collega con indirizzo e password: si provano prima di salvarli. iniziale: per ricollegarla.
// Il punto interrogativo accanto al titolo PEC: si apre passandoci sopra, con la tastiera o con un clic (sul telefono), Esc lo chiude.
function AiutoPec() {
  const [aperto, setAperto] = useState(false);
  return (
    <span className={'aiuto' + (aperto ? ' aiuto--aperto' : '')} onKeyDown={e => e.key === 'Escape' && setAperto(false)}>
      <button type="button" className="aiuto__tasto" aria-label="Come si collega una PEC" aria-expanded={aperto} aria-controls="aiuto-pec" onClick={() => setAperto(!aperto)}>?</button>
      <span className="aiuto__testo" id="aiuto-pec" role="note">
        <strong>Come si collega una PEC</strong>
        <span><b>Gestore.</b> Scrivi l'indirizzo: il gestore si riconosce da solo. Molti venditori di PEC, per esempio certificazioneposta.it, usano i server di Aruba: in quel caso scegli Aruba.</span>
        <span><b>Password.</b> Di solito è quella della webmail. Con Aruba, se è attiva la verifica in due passaggi, serve una password a parte: su account.aruba.it/pec apri Sicurezza, «Password per programmi di posta», Attiva e Copia. Dura 6 mesi: quando scade, creane una nuova e ricollega la PEC qui.</span>
        <span><b>Nome utente.</b> Lascialo vuoto se è l'indirizzo stesso. Legalmail usa spesso un codice; le caselle Aruba «multiutente» vogliono multiutente/indirizzo.</span>
        <span><b>IMAP e SMTP.</b> Sono i due modi con cui un programma usa la casella: IMAP per leggere la posta, SMTP per inviarla. Devono essere attivi: nella webmail del gestore, in Impostazioni.</span>
        <span><b>I numeri 993, 465 e 587.</b> Sono le «porte», come i numeri di sportello dello stesso server: 993 per leggere, 465 o 587 per inviare, sempre con collegamento cifrato. JazzGrant li prova da solo, non serve sceglierli.</span>
        <span><b>Se non va.</b> Il messaggio di errore dice cosa controllare; per il resto risponde l'assistenza del gestore.</span>
      </span>
    </span>);
}

function NuovaPec({ enti, gestori, iniziale, altro, onFatto }) {
  const [apri, setApri] = useState(false);
  const [v, setV] = useState({ gestore: iniziale?.gestore || gestori[0]?.id || 'altro', email: iniziale?.email || '', utente: iniziale?.utente && iniziale.utente !== iniziale.email ? iniziale.utente : '',
    password: '', imap_host: iniziale?.gestore === 'altro' ? iniziale.imap_host : '', smtp_host: iniziale?.gestore === 'altro' ? iniziale.smtp_host : '' });
  const [scelti, setScelti] = useState(iniziale?.enti || (enti.length === 1 ? [enti[0].id] : []));
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const puo = usePuoScrivere();
  if (!puo) return null;
  if (!apri) return <button type="button" className={'btn' + (altro || iniziale ? ' btn--piccolo' : ' btn--primario')} onClick={() => setApri(true)}>{iniziale ? 'Ricollega' : altro ? 'Collega un\'altra PEC' : 'Collega una PEC'}</button>;
  const campo = (k, extra) => <input value={v[k]} autoComplete="off" spellCheck={false} onChange={e => setV({ ...v, [k]: e.target.value })} {...extra} />;
  async function salva(e) {
    e.preventDefault(); setErrore(''); setLavoro(true);
    try { await api('/collegamenti/pec', { metodo: 'POST', dati: { ...v, enti: scelti } }); setApri(false); onFatto(); }
    catch (err) { setErrore(err.message); }
    setLavoro(false);
  }
  return (
    <form className="coll__modulo" onSubmit={salva}>
      <Campo etichetta="Indirizzo PEC">{campo('email', { type: 'email', required: true, readOnly: Boolean(iniziale), onChange: e => {
        const email = e.target.value, dominio = email.split('@')[1]?.trim().toLowerCase(), noto = gestori.find(g => g.domini?.includes(dominio)); // il gestore si riconosce dall'indirizzo
        setV({ ...v, email, ...(noto ? { gestore: noto.id } : {}) });
      } })}</Campo>
      <Campo etichetta="Gestore" aiuto="Chi ha comprato la PEC da un rivenditore di Aruba, per esempio certificazioneposta.it, sceglie Aruba."><select value={v.gestore} onChange={e => setV({ ...v, gestore: e.target.value })}>{gestori.map(g => <option key={g.id} value={g.id}>{g.nome}</option>)}<option value="altro">Altro gestore</option></select></Campo>
      <Campo etichetta="Nome utente" aiuto="Solo se il gestore ne dà uno diverso dall'indirizzo, per esempio Legalmail.">{campo('utente')}</Campo>
      <Campo etichetta="Password della PEC" aiuto={[gestori.find(g => g.id === v.gestore)?.password, 'Resta solo sul server e non si rivede.'].filter(Boolean).join(' ')}>{campo('password', { type: 'password', required: true, autoComplete: 'new-password' })}</Campo>
      {v.gestore === 'altro' && <>
        <p className="campo__aiuto">I due server sono nell'email di attivazione della PEC o nell'assistenza del gestore. Si usano solo connessioni cifrate.</p>
        <Campo etichetta="Server della posta in arrivo (IMAP)">{campo('imap_host', { required: true, placeholder: 'imaps.gestore.it' })}</Campo>
        <Campo etichetta="Server della posta in uscita (SMTP)">{campo('smtp_host', { required: true, placeholder: 'smtps.gestore.it' })}</Campo></>}
      {!iniziale && <><p className="campo__etichetta">Quali organizzazioni useranno questa PEC?</p>
        <SceltaEnti enti={enti} scelti={scelti} cambia={setScelti} legenda="Organizzazioni che useranno la PEC" /></>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <div className="zona__azioni">
        <button type="submit" className="btn btn--primario" disabled={lavoro || !scelti.length} aria-busy={lavoro}>{lavoro ? 'Provo l\'accesso…' : iniziale ? 'Ricollega' : 'Collega'}</button>
        <button type="button" className="btn btn--testo" onClick={() => setApri(false)}>Annulla</button></div>
    </form>);
}

const AVVISI = [['posta', 'Nuovi messaggi a cui rispondere'], ['scadenze', 'Scadenze a 7 giorni, il giorno prima e il giorno stesso']];
const VUOTO = { token: '', telefono_id: '', numero: '', modello: '', lingua: 'it', segreto: '', webhook: '', nome: '' };

function NuovoCanale({ tipo, org, onFatto }) {
  const [v, setV] = useState(VUOTO);
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const puo = usePuoScrivere();
  if (!puo) return null;
  const c = (k, extra) => <input required value={v[k]} autoComplete="off" spellCheck={false} onChange={e => setV({ ...v, [k]: e.target.value })} {...extra} />;
  async function salva(e) {
    e.preventDefault(); setErrore(''); setLavoro(true);
    try { await api(`/organizzazioni/${org.slug}/canali`, { metodo: 'POST', dati: { tipo, ...Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim()])) } }); onFatto(); }
    catch (err) { setErrore(err.message); setLavoro(false); }
  }
  return (
    <form className="coll__modulo" onSubmit={salva}>
      {tipo === 'telegram' && <><ol><li>Su Telegram cerca <strong>@BotFather</strong>, scrivi /newbot e scegli un nome.</li><li>BotFather ti dà un token: incollalo qui.</li></ol>
        <Campo etichetta="Token del bot">{c('token', { type: 'password' })}</Campo></>}
      {tipo === 'whatsapp' && <><ol><li>Su <a href="https://developers.facebook.com/apps" target="_blank" rel="noreferrer">Meta for Developers</a> crea un'app con WhatsApp e un token permanente.</li><li>Crea un modello di messaggio della categoria Utility con un solo testo variabile, per esempio "Avviso da JazzGrant: {'{{1}}'}.", e aspetta l'approvazione.</li></ol>
        <Campo etichetta="Token">{c('token', { type: 'password' })}</Campo><Campo etichetta="ID del numero di telefono" aiuto="Nella pagina WhatsApp dell'app, non è il numero">{c('telefono_id', { inputMode: 'numeric' })}</Campo>
        <Campo etichetta="Numero che riceve gli avvisi" aiuto="Con il prefisso internazionale">{c('numero', { type: 'tel' })}</Campo><Campo etichetta="Nome del modello approvato">{c('modello')}</Campo><Campo etichetta="Lingua del modello" aiuto="Il codice scelto su Meta: it, en_US">{c('lingua')}</Campo>
        <Campo etichetta="Chiave segreta dell'app" aiuto="Facoltativa: serve solo per ricevere i messaggi in Inbox. Su Meta: Impostazioni dell'app, Di base.">{c('segreto', { type: 'password', required: false })}</Campo></>}
      {tipo === 'slack' && <><ol><li>Su <a href="https://api.slack.com/apps" target="_blank" rel="noreferrer">api.slack.com/apps</a> crea un'app e accendi Incoming Webhooks.</li><li>Scegli il canale e copia l'indirizzo del webhook.</li></ol>
        <Campo etichetta="Indirizzo del webhook">{c('webhook', { type: 'password' })}</Campo><Campo etichetta="Nome del canale" aiuto="Facoltativo, per riconoscerlo qui">{c('nome', { required: false })}</Campo></>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button type="submit" className="btn btn--primario" disabled={lavoro} aria-busy={lavoro}>Collega</button>
    </form>);
}

function Canale({ c, org, onCambio }) {
  const [msg, setMsg] = useState(null);
  const puo = usePuoScrivere();
  const url = `/organizzazioni/${org.slug}/canali/${c.id}`;
  const fai = async (metodo, coda, dati, ok) => { setMsg(null); try { await api(url + coda, { metodo, dati }); setMsg(ok ? { ok } : null); } catch (e) { setMsg({ errore: e.message }); } onCambio(); };
  const avvisi = c.dati.avvisi || [];
  return (
    <li>
      <div className="coll__riga"><span className="coll__email">{c.nome}{c.dati.con ? `, scrive a ${c.dati.con}` : ''}</span><span className="tag">{org.nome}</span>
        <span className={'tag ' + (c.errore ? 'tag--errore' : c.pronto ? 'tag--fatto' : 'tag--attivo')}>{c.errore ? 'Da controllare' : c.pronto ? 'Collegato' : 'Manca un passo'}</span>
        {puo && c.pronto && <button type="button" className="btn btn--piccolo" onClick={() => fai('POST', '/prova', undefined, 'Messaggio di prova mandato.')}>Manda una prova</button>}
        {puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => confirm(`Scollegare ${c.nome}? Gli avvisi non arrivano più lì.`) && fai('DELETE', '')}>Scollega</button>}</div>
      {puo && !c.pronto && <div className="coll__modulo"><p>Apri <a href={`https://t.me/${c.dati.bot}?start=${c.dati.codice}`} target="_blank" rel="noreferrer">la chat con {c.nome}</a> e premi Avvia. Per un gruppo: <a href={`https://t.me/${c.dati.bot}?startgroup=${c.dati.codice}`} target="_blank" rel="noreferrer">aggiungi il bot al gruppo</a>.</p>
        <button type="button" className="btn btn--primario" onClick={() => fai('POST', '/conferma', undefined, 'Collegato: gli avvisi arrivano lì.')}>Ho premuto Avvia</button></div>}
      {puo && c.pronto && <div className="coll__avvisi">{AVVISI.map(([k, n]) => <label key={k}><input type="checkbox" checked={avvisi.includes(k)} onChange={e => fai('PATCH', '', { avvisi: e.target.checked ? [...avvisi, k] : avvisi.filter(x => x !== k) })} /> {n}</label>)}
        {c.tipo !== 'slack' && (c.tipo !== 'whatsapp' || c.dati.verifica) && <label><input type="checkbox" checked={avvisi.includes('messaggi')} onChange={e => fai('PATCH', '', { avvisi: e.target.checked ? [...avvisi, 'messaggi'] : avvisi.filter(x => x !== 'messaggi') })} /> I messaggi che le persone scrivono qui arrivano in Inbox</label>}</div>}
      {puo && c.dati.verifica && <details className="coll__lettura"><summary>Ricevere i messaggi di WhatsApp in Inbox</summary><div className="coll__modulo"><p>Su Meta, nella pagina WhatsApp dell'app, apri Configurazione. Come URL di callback metti <code>{`${location.origin}/api/whatsapp/${c.id}`}</code>, come token di verifica <code>{c.dati.verifica}</code>, poi attiva il campo <strong>messages</strong>.</p></div></details>}
      {c.errore && !msg?.errore && <p className="errore-campo">{c.errore}</p>}
      {msg && <p className={msg.errore ? 'errore-campo' : 'brain__nota'} role={msg.errore ? 'alert' : 'status'}>{msg.errore || msg.ok}</p>}
    </li>);
}

// Dove arrivano gli avvisi. I messaggi delle persone arrivano in Inbox e da lì si risponde.
function Canali({ tipo, nome, testo, s, onCambio }) {
  const { org } = useOrg();
  const [apri, setApri] = useState(false);
  const [slug, setSlug] = useState(org?.slug || s.enti[0]?.slug);
  const puo = usePuoScrivere();
  const miei = s.canali.filter(c => c.tipo === tipo), ente = s.enti.find(o => o.slug === slug) || s.enti[0];
  return (
    <section className="sezione" aria-labelledby={'can-' + tipo}>
      <h2 className="coll__titolo" id={'can-' + tipo}><Marchio servizio={tipo} />{nome}</h2>
      <p className="coll__testo">{testo}</p>
      {miei.length > 0 && <ul className="coll__elenco">{miei.map(c => <Canale key={c.id} c={c} org={s.enti.find(o => o.id === c.org_id)} onCambio={onCambio} />)}</ul>}
      {apri && s.enti.length > 1 && <Campo etichetta="Avvisi di"><select value={ente.slug} onChange={e => setSlug(e.target.value)}>{s.enti.map(o => <option key={o.id} value={o.slug}>{o.nome}</option>)}</select></Campo>}
      {apri && <NuovoCanale tipo={tipo} org={ente} onFatto={() => { setApri(false); onCambio(); }} />}
      {puo && !apri && <button type="button" className="btn" onClick={() => setApri(true)}>{miei.length ? 'Collega un altro ' + nome : 'Collega ' + nome}</button>}
    </section>);
}

export default function Collegamenti() {
  const d = useDati('/collegamenti');
  const { parametri } = usePercorso();
  const collegato = parametri.get('collegato'), nonRiuscito = parametri.get('errore');
  return (
    <div className="coll">
      {NOMI[collegato] && <p className="coll__fatto" role="status">{NOMI[collegato]} collegato.{collegato === 'drive' ? ' Ora scegli le cartelle da leggere in Organizzazione, Documenti e memoria.' : ['posta', 'outlook'].includes(collegato) ? ' Ora scegli qui sotto cosa leggere della casella.' : ''}</p>}
      {nonRiuscito && <div className="avviso" role="alert"><p><strong>Collegamento non riuscito.</strong> {nonRiuscito}</p></div>}
      <Stati stato={d} righe={6} vuoto={null}>
        {s => !s.enti.length ? <div className="vuoto"><p>Serve almeno un'organizzazione: i collegamenti valgono per quelle che scegli.</p></div> : <>
          {!s.configurato && <div className="vuoto"><p>Per collegare Google serve un client OAuth: chi amministra lo aggiunge in <Link a="/impostazioni?sezione=integrazioni">Integrazioni</Link>. URI di reindirizzamento da registrare: <code>{s.redirect}</code></p></div>}
          {[...GOOGLE, ...MICROSOFT, ...PEC].map(([k, nome, testo]) => {
            const pronto = k === 'outlook' ? s.microsoft : s.configurato;
            const account = [...Map.groupBy(s.collegamenti.filter(c => c.servizio === k), c => c.email)].map(([email, righe]) => ({ servizio: k, email, righe }));
            // Le caselle usate da un ente solo: i suoi indirizzi
            const proprie = id => account.filter(a => a.righe.length === 1 && a.righe[0].org_id === id).map(a => a.email);
            return (
              <section key={k} className="sezione" aria-labelledby={'coll-' + k}>
                <h2 className="coll__titolo" id={'coll-' + k}><Marchio servizio={k} />{nome}{k === 'pec' && <AiutoPec />}</h2>
                <p className="coll__testo">{testo}</p>
                {account.length > 0 && <ul className="coll__elenco">{account.map(a => <Account key={a.email} a={a} enti={s.enti} proprie={proprie} onCambio={d.ricarica} gestori={s.gestori_pec} />)}</ul>}
                {k === 'outlook' && !pronto && <p className="brain__nota">Per collegare Outlook serve un'app registrata su Microsoft: chi amministra la aggiunge in <Link a="/impostazioni?sezione=integrazioni">Integrazioni</Link>.</p>}
                {['posta', 'outlook', 'pec'].includes(k) && account.length > 0 && !s.ai_posta && <p className="brain__nota">Le email si raccolgono, ma le bozze partono quando sul server c'è una chiave AI per la posta.</p>}
                {k === 'pec' ? <NuovaPec enti={s.enti} gestori={s.gestori_pec} altro={account.length > 0} onFatto={d.ricarica} /> : pronto && <Nuovo servizio={k} enti={s.enti} altro={account.length > 0} />}
              </section>);
          })}
          {CANALI.map(([k, nome, testo]) => <Canali key={k} tipo={k} nome={nome} testo={testo} s={s} onCambio={d.ricarica} />)}
        </>}
      </Stati>
    </div>);
}
