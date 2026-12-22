// Schermate senza sessione: accesso, primo amministratore, accetta invito.
import { useState } from 'react';
import { api } from './api.js';
import { Link, usePercorso } from './router.jsx';
import { useDati, Stati, Campo, CampoPassword, Disco, dataBreve } from './ui.jsx';
import { lingua, scegliLingua, LINGUE_APP } from './lingua.js';
import './styles/accesso.css';

// Dopo l'accesso si ricarica tutto: l'app riparte con la sessione nuova.
const entra = () => { location.href = ['/invito', '/reimposta', '/password'].includes(location.pathname) ? '/bandi' : location.pathname.replace(/^\/+/, '/') + location.search; };

function Pagina({ titolo, sotto, children }) {
  return (
    <main className="accesso">
      <div className="accesso__copertina" aria-hidden="true"><img src="/copertina-grant.webp" alt="" width="572" height="572" /></div>
      <div className="accesso__foglio">
        <p className="accesso__marchio"><Disco className="accesso__disco" /><span>JazzGrant</span><span className="catalogo">JAZZ 003</span></p>
        <h1>{titolo}</h1>
        {sotto && <p className="accesso__sotto">{sotto}</p>}
        {children}
        <label className="accesso__lingua"><span className="visually-hidden">Lingua</span>
          <select value={lingua} onChange={e => scegliLingua(e.target.value)}>{LINGUE_APP.map(([k, n]) => <option key={k} value={k} lang={k}>{n}</option>)}</select></label>
      </div>
    </main>);
}

// Modulo con invio, stato di attesa ed errore; campi = [nome, etichetta, tipo, attributi]
// spunta = [nome, etichetta]: casella accesa di partenza. dopo: cosa fare se è andata bene (di norma si entra)
function Modulo({ campi, bottone, invia, aiuti = {}, spunta, dopo = entra }) {
  const [v, setV] = useState(spunta ? { [spunta[0]]: true } : {});
  const [errore, setErrore] = useState('');
  const [attesa, setAttesa] = useState(false);
  const [vuoti, setVuoti] = useState({});
  const manda = async e => {
    e.preventDefault(); setErrore('');
    // campi vuoti: si dice sul campo, senza chiamare il server (e senza consumare tentativi)
    const mancano = Object.fromEntries(campi.filter(([k]) => !String(v[k] || '').trim()).map(([k, , tipo]) =>
      [k, tipo === 'email' ? "Scrivi l'email" : tipo === 'password' ? 'Scrivi la password' : 'Compila questo campo']));
    setVuoti(mancano);
    if (!Object.keys(mancano).length && 'conferma' in v && v.conferma !== v.password) { mancano.conferma = 'Le due password non sono uguali'; setVuoti(mancano); }
    if (Object.keys(mancano).length) { e.target.elements[Object.keys(mancano)[0]]?.focus(); return; }
    setAttesa(true);
    try { await invia(v); dopo(v); } catch (err) { setErrore(err.message); setAttesa(false); }
  };
  return (
    <form className="accesso__modulo" onSubmit={manda} noValidate>
      {campi.map(([k, etichetta, tipo, attr]) => {
        const dentro = { name: k, required: true, value: v[k] || '', 'aria-invalid': errore || vuoti[k] ? 'true' : undefined,
          onChange: e => { setV({ ...v, [k]: e.target.value }); setVuoti({ ...vuoti, [k]: '' }); }, ...attr };
        const manca = vuoti[k] && <span className="errore-campo" role="alert">{vuoti[k]}</span>;
        return tipo === 'password' ? <CampoPassword key={k} etichetta={etichetta} aiuto={aiuti[k]} {...dentro}>{manca}</CampoPassword>
          : <Campo key={k} etichetta={etichetta} aiuto={aiuti[k]}><input type={tipo} {...dentro} />{manca}</Campo>;
      })}
      {spunta && <label className="accesso__spunta"><input type="checkbox" name={spunta[0]} checked={v[spunta[0]]} onChange={e => setV({ ...v, [spunta[0]]: e.target.checked })} /> {spunta[1]}</label>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button className="btn btn--primario" disabled={attesa} aria-busy={attesa}>{attesa ? 'Un momento…' : bottone}</button>
    </form>);
}

const PASSWORD_NUOVA = min => [['password', 'Password', 'password', { minLength: min, autoComplete: 'new-password' }], ['conferma', 'Conferma la password', 'password', { autoComplete: 'new-password' }]];

export function AccettaInvito() {
  const { parametri } = usePercorso();
  const t = parametri.get('t') || '';
  const inv = useDati(t ? '/auth/invito/' + encodeURIComponent(t) : null, [t]);
  if (!t || (!inv.caricamento && !inv.dati && !inv.errore)) return (
    <Pagina titolo="Invito non trovato" sotto="Il link è incompleto. Copialo per intero dall'email o dal messaggio che hai ricevuto." />);
  if (inv.errore) return (
    <Pagina titolo="Invito non valido">
      <p className="accesso__sotto" role="alert">{inv.errore}</p>
      <a className="btn" href="/">Vai all'accesso</a>
    </Pagina>);
  return (
    <Pagina titolo="Accetta l'invito" sotto="Scegli come ti chiami e una password: poi entri subito.">
      <Stati stato={inv} righe={3} vuoto={null}>
        {d => <>
          <dl className="dl accesso__dl"><dt>Email</dt><dd>{d.email}</dd><dt>Ruolo</dt><dd>{{ admin: 'Amministratore', membro: 'Membro', lettore: 'Lettore' }[d.ruolo]}</dd><dt>Valido fino al</dt><dd>{dataBreve(d.scade)}</dd></dl>
          <Modulo bottone="Crea l'account ed entra" aiuti={{ password: `Almeno ${d.password_min} caratteri. Una frase lunga va benissimo.` }}
            campi={[['nome', 'Nome e cognome', 'text', { autoComplete: 'name' }], ...PASSWORD_NUOVA(d.password_min)]}
            invia={v => api('/auth/invito/' + encodeURIComponent(t), { metodo: 'POST', dati: v })} />
        </>}
      </Stati>
    </Pagina>);
}

export function PasswordDimenticata() {
  const [mandata, setMandata] = useState('');
  return mandata
    ? <Pagina titolo="Controlla la posta" sotto={`Se ${mandata} ha un account, tra poco arriva un'email con il link per scegliere una password nuova. Vale un'ora. Guarda anche nello spam.`}><Link className="btn" a="/">Torna all'accesso</Link></Pagina>
    : <Pagina titolo="Password dimenticata" sotto="Scrivi l'email del tuo account: ti mandiamo un link per scegliere una password nuova.">
      <Modulo bottone="Manda il link" campi={[['email', 'Email', 'email', { autoComplete: 'username', autoFocus: true }]]}
        invia={v => api('/auth/dimenticata', { metodo: 'POST', dati: v })} dopo={v => setMandata(v.email.trim())} />
      <Link className="accesso__altro" a="/">Torna all'accesso</Link>
    </Pagina>;
}

export function Reimposta() {
  const { parametri } = usePercorso();
  const t = parametri.get('t') || '';
  const io = useDati('/auth/io');
  if (!t) return <Pagina titolo="Link incompleto" sotto="Copialo per intero dall'email che hai ricevuto."><Link className="btn" a="/password">Chiedi un link nuovo</Link></Pagina>;
  return (
    <Pagina titolo="Scegli una password nuova" sotto="Poi entri subito. Gli altri dispositivi collegati al tuo account vengono disconnessi.">
      <Modulo bottone="Salva la password ed entra" aiuti={{ password: io.dati ? `Almeno ${io.dati.password_min} caratteri. Una frase lunga va benissimo.` : '' }}
        campi={PASSWORD_NUOVA(io.dati?.password_min)} invia={v => api('/auth/reimposta', { metodo: 'POST', dati: { ...v, token: t } })} />
      <Link className="accesso__altro" a="/password">Chiedi un link nuovo</Link>
    </Pagina>);
}

export default function Accesso({ io }) {
  if (io.da_configurare) return (
    <Pagina titolo="Crea l'amministratore" sotto="Primo avvio: nessun utente ancora. Il codice di configurazione è scritto nel registro del server (docker logs), oppure è il valore di JG_SETUP_TOKEN.">
      <Modulo bottone="Crea l'amministratore"
        aiuti={{ password: `Almeno ${io.password_min} caratteri.`, token: 'Lo stampa il server all\'avvio, finché non c\'è un amministratore.' }}
        campi={[['token', 'Codice di configurazione', 'password', { autoComplete: 'off' }], ['nome', 'Nome e cognome', 'text', { autoComplete: 'name' }],
          ['email', 'Email', 'email', { autoComplete: 'email' }], ...PASSWORD_NUOVA(io.password_min)]}
        invia={v => api('/auth/primo-admin', { metodo: 'POST', dati: { ...v, lingua } })} />
    </Pagina>);
  return (
    <Pagina titolo="Accedi" sotto="Per entrare serve un account: chi non lo ha chiede un invito all'amministratore.">
      <Modulo bottone="Accedi"
        campi={[['email', 'Email', 'email', { autoComplete: 'username', autoFocus: true }], ['password', 'Password', 'password', { autoComplete: 'current-password' }]]}
        spunta={['resta', 'Resta connesso su questo dispositivo']}
        invia={v => api('/auth/accedi', { metodo: 'POST', dati: v })} />
      <Link className="accesso__altro" a="/password">Password dimenticata?</Link>
    </Pagina>);
}
