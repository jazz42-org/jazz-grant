import { useEffect, useRef, useState } from 'react';
import { Link, usePercorso, vai, temaDaUrl } from './router.jsx';
import { OrgProvider, useOrg, useDati, Stati, Disco, Logo, giorniA, dataBreve, chiudiFuori } from './ui.jsx';
import { api } from './api.js';
import { LUOGHI, PAROLE_VISTE, vedeLuogo, combacia } from './luoghi.js';
import Accesso, { AccettaInvito, PasswordDimenticata, Reimposta } from './Accesso.jsx';
import Impostazioni, { applicaTema } from './moduli/Impostazioni.jsx';
import Bandi from './moduli/Bandi.jsx';
import Organizzazioni from './moduli/Organizzazioni.jsx';
import Scadenze from './moduli/Scadenze.jsx';
import Partner from './moduli/Partner.jsx';
import Progetti from './moduli/Progetti.jsx';
import Rendiconto from './moduli/Rendiconto.jsx';
import Alert from './moduli/Alert.jsx';
import Posta from './moduli/Posta.jsx';
import Memoria from './moduli/Memoria.jsx';
import Assistente from './moduli/Assistente.jsx';
import PrimiPassi from './moduli/PrimiPassi.jsx';

const SEZIONI = [
  { a: '/posta', nome: 'Inbox', C: Posta, i: 'posta', scrive: true },
  { a: '/assistente', nome: 'Assistente', C: Assistente, i: 'assistente' },
  { a: '/bandi', nome: 'Bandi', C: Bandi, i: 'bandi' },
  { a: '/progetti', nome: 'Progetti', C: Progetti, i: 'progetti' },
  { a: '/scadenze', nome: 'Scadenze', C: Scadenze, i: 'scadenze' },
  { a: '/memoria', nome: 'Memoria', C: Memoria, i: 'libro' },
  { a: '/partner', nome: 'Partner', C: Partner, i: 'partner' },
  { a: '/rendiconto', nome: 'Rendiconto', C: Rendiconto, i: 'rendiconto' },
  { a: '/alert', nome: 'Alert', C: Alert, i: 'alert' },
  { a: '/organizzazioni', nome: 'Organizzazione', C: Organizzazioni, i: 'organizzazione' },
];
const IMPOSTAZIONI = { a: '/impostazioni', nome: 'Impostazioni', C: Impostazioni, i: 'impostazioni' };
const PRIMI = { a: '/inizio', nome: 'Primi passi', C: PrimiPassi, i: 'passi' };
// I primi passi li vede chi installa: l'amministratore, o chiunque se il login è spento. Si nascondono dalle preferenze.
const vedePrimi = io => (io.utente?.ruolo === 'admin' || !io.auth) && io.preferenze?.primi_passi !== false;
const CODICE = 'https://github.com/jazz42-org/jazz-grant';
const COMANDI = 'Comandi', VEDI_TUTTO = 'Vedi tutto';

// Icone a tratto, 24x24: solo quelle che servono alla barra laterale.
const TRATTI = {
  assistente: 'M4 5h16v11H11l-5 4v-4H4zM8 9h8M8 12h5',
  cerca: 'M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14M20 20l-4-4',
  orologio: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7v5l3 2',
  bandi: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5',
  progetti: 'M3 6h6l2 2h10v11H3z',
  scadenze: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  posta: 'M3 6h18v13H3zM3 7l9 7 9-7',
  partner: 'M9 11a3.5 3.5 0 1 0 0-7a3.5 3.5 0 1 0 0 7M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2 .8 3 3 3 6',
  rendiconto: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  alert: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4',
  organizzazione: 'M4 21V5l8-2v18M12 9h8v12M8 8v1M8 12v1M8 16v1M16 13v1M16 17v1M3 21h18',
  impostazioni: 'M9.9 5.3L10.2 2.6L13.8 2.6L14.1 5.3L15.3 5.8L17.4 4.1L19.9 6.6L18.2 8.7L18.7 9.9L21.4 10.2L21.4 13.8L18.7 14.1L18.2 15.3L19.9 17.4L17.4 19.9L15.3 18.2L14.1 18.7L13.8 21.4L10.2 21.4L9.9 18.7L8.7 18.2L6.6 19.9L4.1 17.4L5.8 15.3L5.3 14.1L2.6 13.8L2.6 10.2L5.3 9.9L5.8 8.7L4.1 6.6L6.6 4.1L8.7 5.8zM12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6', // ingranaggio
  stella: 'M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z',
  libro: 'M4 5c3-1 6-1 8 1c2-2 5-2 8-1v14c-3-1-6-1-8 1c-2-2-5-2-8-1zM12 6v14',
  freccia: 'M7 10l5 5 5-5',
  menu: 'M4 7h16M4 12h16M4 17h16',
  passi: 'M5 6h2M5 12h2M5 18h2M10 6h9M10 12h9M10 18h9',
};
const Icona = ({ n }) => <svg className="icona" viewBox="0 0 24 24" aria-hidden="true"><path d={TRATTI[n]} /></svg>;

// Tema: il chiaro è il default, si cambia in Impostazioni. La scelta resta in jazz-tema (condivisa dalle app Jazz) e, per chi ha un account, sul server.
function useTema(preferito) {
  useState(() => { if (preferito && !temaDaUrl) applicaTema(preferito); }); // ?tema= vince per questa visita
  return t => { applicaTema(t); api('/io/preferenze', { metodo: 'PUT', dati: { tema: t } }).catch(() => {}); };
}

// Il cambio di spazio: disco + "Jazz". Dentro, l'organizzazione su cui lavori e il tuo account.
function Spazio({ utente }) {
  const { org, elenco, scegli } = useOrg();
  const [aperto, setAperto] = useState(false);
  const radice = useRef(null), pulsante = useRef(null);
  const { percorso } = usePercorso();
  useEffect(() => setAperto(false), [percorso]); // scelta una voce che porta altrove
  const chiudi = () => { setAperto(false); pulsante.current?.focus(); };
  useEffect(() => {
    if (!aperto) return;
    const fuori = e => { if (!radice.current?.contains(e.target)) setAperto(false); }; // il focus resta dove si è cliccato
    const tasto = e => { if (e.key === 'Escape') { e.preventDefault(); chiudi(); } };
    document.addEventListener('pointerdown', fuori); document.addEventListener('keydown', tasto);
    return () => { document.removeEventListener('pointerdown', fuori); document.removeEventListener('keydown', tasto); };
  }, [aperto]);
  const esci = async () => { await api('/auth/esci', { metodo: 'POST' }).catch(() => {}); location.href = '/'; };
  return (
    <div className="spazio" ref={radice}>
      <button type="button" ref={pulsante} className="spazio__pulsante" aria-expanded={aperto} aria-controls="spazio-menu" onClick={() => setAperto(!aperto)}>
        <Disco className="spazio__disco" /><span className="spazio__nome">Jazz<small><Logo org={org} />{org?.nome || (elenco.caricamento ? 'Organizzazione…' : 'Nessuna organizzazione')}</small></span><Icona n="freccia" /></button>
      <div className="spazio__menu" id="spazio-menu" hidden={!aperto}>
        {elenco.dati?.length
          ? <label className="campo"><span className="campo__etichetta">Organizzazione su cui lavori</span>
            <select value={org?.slug || ''} onChange={e => { const s = e.target.value; scegli(s); chiudi(); if (/^\/organizzazioni\/(?!nuova)/.test(percorso)) vai(`/organizzazioni/${s}${location.search.replace(/([?&])(doc|collegato|errore)=[^&]*/g, '$1')}`); }}>
              {elenco.dati.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}
            </select></label>
          : utente && utente.ruolo !== 'admin' ? <p className="conta">Nessuna organizzazione assegnata: chiedila all'amministratore.</p>
            : <Link a="/organizzazioni/nuova" className="btn btn--piccolo">Aggiungi un'organizzazione</Link>}
        {utente && <div className="utente"><span className="utente__nome">{utente.nome}</span>
          <button type="button" className="btn btn--testo btn--piccolo" onClick={esci}>Esci</button></div>}
      </div>
    </div>);
}

// Conteggio delle scadenze aperte entro 7 giorni (urgenti) dell'organizzazione attiva.
function InScadenza() {
  const { org } = useOrg();
  const s = useDati(org && `/organizzazioni/${org.slug}/scadenze`, [org?.slug]);
  const n = (s.dati || []).filter(x => !x.fatta && giorniA(x.data) >= 0 && giorniA(x.data) <= 7).length;
  return <Link a="/scadenze?vista=elenco" className="voce"><Icona n="orologio" />In scadenza{n > 0 && <span className="voce__n voce__n--urgente">{n}</span>}</Link>;
}

// Quanti messaggi di Jazz ci sono da leggere, accanto a Inbox.
function NuoviMessaggi() {
  const { percorso } = usePercorso();
  const d = useDati('/io/avvisi', [percorso]);
  useEffect(() => { addEventListener('jazz-avvisi', d.ricarica); return () => removeEventListener('jazz-avvisi', d.ricarica); }, [d.ricarica]);
  const n = (d.dati || []).filter(a => !a.letto).length;
  return n > 0 && <span className="voce__n" aria-label={n === 1 ? 'un messaggio di Jazz da leggere' : `${n} messaggi di Jazz da leggere`}>{n}</span>;
}

// Preferiti: gli alert, a un clic.
function Preferiti() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const r = useDati(org && `/organizzazioni/${org.slug}/ricerche`, [org?.slug]);
  const lista = r.dati || [];
  return (
    <>
      <p className="barra__gruppo">Preferiti</p>
      {lista.length
        ? lista.slice(0, 6).map(x => <Link key={x.id} a={`/alert?vista=ricerche&ricerca=${x.id}`} className="voce" aria-current={parametri.get('ricerca') === String(x.id) ? 'page' : undefined}><Icona n="stella" /><span className="voce__testo">{x.nome}</span></Link>)
        : <Link a="/alert?vista=ricerche" className="voce voce--muta"><Icona n="stella" />Crea un alert</Link>}
    </>);
}

function Barra({ io, sezioni, sez, apriCerca }) {
  const viste = sezioni.filter(s => s !== IMPOSTAZIONI && s !== PRIMI);
  const [aperta, setAperta] = useState(false);
  const { percorso } = usePercorso();
  useEffect(() => setAperta(false), [percorso]);
  return (
    <aside className="barra" aria-label="JazzGrant">
      <div className="barra__testa">
        <Spazio utente={io.utente} />
        <button type="button" className="barra__menu" aria-expanded={aperta} aria-controls="barra-corpo" onClick={() => setAperta(!aperta)}>
          <Icona n="menu" /><span className="visually-hidden">Menu</span></button>
      </div>
      <div className="barra__corpo" id="barra-corpo" data-aperta={aperta}>
        <button type="button" className="voce" onClick={apriCerca}><Icona n="cerca" />Cerca<kbd>Ctrl K</kbd></button>
        {sezioni.includes(PRIMI) && <Link a="/inizio" className="voce" aria-current={sez === PRIMI ? 'page' : undefined}><Icona n="passi" />Primi passi</Link>}
        <InScadenza />
        <Link a="/bandi" className="voce voce--app"><Disco className="voce__disco" />Grant<span className="catalogo">JAZZ 003</span></Link>
        <nav className="viste" aria-label="Viste di JazzGrant">
          {viste.map(s => <Link key={s.a} a={s.a} className="voce" aria-current={s === sez ? 'page' : undefined}><Icona n={s.i} />{s.nome}{s.a === '/posta' && <NuoviMessaggi />}</Link>)}
        </nav>
        <Preferiti />
        <div className="barra__piede">
          <Link a="/impostazioni" className="voce" aria-current={sez === IMPOSTAZIONI ? 'page' : undefined}><Icona n="impostazioni" />Impostazioni</Link>
          <a className="voce" href={CODICE}><svg className="icona" viewBox="0 0 16 16" aria-hidden="true" style={{ fill: 'currentColor', stroke: 'none' }}><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0016 8c0-4.42-3.58-8-8-8z" /></svg>GitHub</a>
        </div>
      </div>
    </aside>);
}

// Ctrl K: si scrive e si cerca ovunque, in tutte le organizzazioni: impostazioni, pagine, contenuti e comandi.
function Cerca({ dialogo, io, sezioni, scegliTema }) {
  const [q, setQ] = useState('');
  const [attiva, setAttiva] = useState(0);
  const puntatore = useRef(null);
  const { scegli, org } = useOrg();
  const t = q.trim().toLowerCase();
  const [trovati, setTrovati] = useState({ t: '', lista: [] }); // t: la ricerca a cui risponde la lista
  useEffect(() => {
    if (t.length < 2) return;
    let vale = true;
    const fine = lista => { if (vale) { setTrovati({ t, lista }); setAttiva(0); } };
    const attesa = setTimeout(() => api('/cerca?q=' + encodeURIComponent(t)).then(fine, e => fine([{ errore: e.message }])), 200);
    return () => { vale = false; clearTimeout(attesa); };
  }, [t]);
  const cerco = t.length > 1 && trovati.t !== t, errore = trovati.lista[0]?.errore;
  const contenuti = t.length < 2 || errore ? [] : trovati.lista;
  const voci = [
    ...sezioni.map(s => ({ gruppo: 'Pagine e impostazioni', nome: s.nome, altre: PAROLE_VISTE[s.a], fai: () => vai(s.a) })),
    ...LUOGHI.filter(l => t && vedeLuogo(l[3], { ...io, org })).map(([nome, a, altre]) => ({ gruppo: 'Pagine e impostazioni', nome, altre, sotto: a.startsWith('/impostazioni') ? 'Impostazioni' : sezioni.find(s => a.startsWith(s.a))?.nome, fai: () => vai(a.replace('{org}', org?.slug)) })),
    { gruppo: COMANDI, nome: 'Tema chiaro', fai: () => scegliTema('chiaro') },
    { gruppo: COMANDI, nome: 'Tema scuro', fai: () => scegliTema('scuro') },
  ].filter(v => !t || combacia(t, v.nome + ' ' + (v.altre || '')));
  // Prima chi ha la parola nel nome, poi chi l'ha tra i sinonimi.
  if (t) voci.sort((a, b) => (a.gruppo === COMANDI) - (b.gruppo === COMANDI) || combacia(t, b.nome) - combacia(t, a.nome));
  if (t) voci.push(...contenuti.map(c => ({ ...c, fai: () => { if (c.ente) scegli(c.ente); vai(c.a); } })),
    { gruppo: VEDI_TUTTO, nome: `«${q.trim()}» in tutti i bandi`, fai: () => vai('/bandi?q=' + encodeURIComponent(q.trim())) },
    { gruppo: VEDI_TUTTO, nome: `«${q.trim()}» in tutti i documenti`, fai: () => vai('/memoria?q=' + encodeURIComponent(q.trim())) });
  const esegui = v => { dialogo.current.close(); setQ(''); v.fai(); };
  const i = Math.min(attiva, voci.length - 1); // le voci sono già in ordine di gruppo
  const idVoce = n => 'cerca-voce-' + n;
  useEffect(() => { document.getElementById(idVoce(i))?.scrollIntoView({ block: 'nearest' }); }, [i]);
  const tasti = e => {
    const n = voci.length; if (!n) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setAttiva((i + 1) % n); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setAttiva((i - 1 + n) % n); }
    else if (e.key === 'Home' && !q) { e.preventDefault(); setAttiva(0); }
    else if (e.key === 'End' && !q) { e.preventDefault(); setAttiva(n - 1); }
  };
  // Il mouse sceglie solo se si muove davvero: la lista che scorre sotto un puntatore fermo non ruba la selezione.
  const muovi = (e, n) => { const p = e.clientX + ',' + e.clientY; if (puntatore.current !== null && puntatore.current !== p) setAttiva(n); puntatore.current = p; };
  return (
    <dialog ref={dialogo} className="finestra cerca" aria-label="Cerca" {...chiudiFuori} onClose={() => { setQ(''); setAttiva(0); puntatore.current = null; }}>
      <form onSubmit={e => { e.preventDefault(); if (voci[i] && !cerco) esegui(voci[i]); }}>
        <input type="text" className="cerca__campo" value={q} onChange={e => { setQ(e.target.value); setAttiva(0); }} onKeyDown={tasti}
          aria-label="Cerca ovunque" role="combobox" aria-expanded={voci.length > 0}
          aria-controls="cerca-lista" aria-autocomplete="list" aria-activedescendant={voci.length ? idVoce(i) : undefined} autoComplete="off" />
      </form>
      <div id="cerca-lista" role="listbox" aria-label="Risultati">
        {t.length > 1 && <p className="cerca__esito" role="status">{cerco ? 'Cerco…' : errore || (contenuti.length || voci.some(v => v.gruppo !== VEDI_TUTTO) ? '' : `Niente con «${q.trim()}» tra impostazioni, email, progetti, scadenze, documenti, partner e bandi.`)}</p>}
        {[...new Set(voci.map(v => v.gruppo))].map(g => voci.some(v => v.gruppo === g) && (
          <div key={g} role="group" aria-labelledby={'cerca-gruppo-' + g}>
            <p className="cerca__gruppo" id={'cerca-gruppo-' + g}>{g}</p>
            {voci.map((v, n) => v.gruppo === g && <div key={n} id={idVoce(n)} role="option" aria-selected={n === i} className="cerca__voce"
              onMouseMove={e => muovi(e, n)} onMouseDown={e => e.preventDefault()} onClick={() => esegui(v)}><span className="cerca__nome">{v.nome}</span>{(v.sotto || v.data) && <span className="cerca__sotto">{[v.sotto, dataBreve(v.data)].filter(Boolean).join(', ')}</span>}</div>)}
          </div>))}
      </div>
    </dialog>);
}

function AvvisoConfig() {
  const s = useDati('/stato');
  if (!s.dati || s.dati.ai) return null;
  return <p className="nastro" role="status">L'AI non è attiva: chi amministra può collegare un fornitore in <Link a="/impostazioni?sezione=integrazioni">Impostazioni, Integrazioni</Link>. Bandi, partner e scadenze funzionano lo stesso.</p>;
}

function Guscio({ io }) {
  const { percorso } = usePercorso();
  const scegliTema = useTema(io.preferenze?.tema);
  const cerca = useRef(null);
  const sezioni = [...SEZIONI.filter(s => !s.scrive || io.utente?.ruolo !== 'lettore'), IMPOSTAZIONI, ...(vedePrimi(io) ? [PRIMI] : [])];
  const { elenco } = useOrg();
  useEffect(() => { if (percorso === '/' && vedePrimi(io) && elenco.dati && !elenco.dati.length) vai('/inizio', { sostituisci: true }); }, [percorso, elenco.dati]); // installazione vuota: si parte da qui // la posta non è per chi ha la sola lettura
  const sez = sezioni.find(s => percorso.startsWith(s.a)) || sezioni.find(s => s.a === '/bandi');
  useEffect(() => { if (percorso.startsWith('/utenti')) vai('/impostazioni?sezione=utenti', { sostituisci: true }); if (percorso.startsWith('/brain')) vai('/memoria' + location.search, { sostituisci: true }); if (percorso === '/memoria' && /[?&]chat=/.test(location.search)) vai('/assistente' + location.search, { sostituisci: true }); }, [percorso]); // vecchi indirizzi
  const apriCerca = () => cerca.current?.showModal();
  useEffect(() => {
    const tasti = e => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); if (!cerca.current.open) apriCerca(); } };
    addEventListener('keydown', tasti);
    return () => removeEventListener('keydown', tasti);
  }, []);
  return (
    <div className="guscio">
      <a className="salta" href="#contenuto">Vai al contenuto</a>
      <Barra io={io} sezioni={sezioni} sez={sez} apriCerca={apriCerca} />
      <div className="app">
        <header className="barra-alta">
          <nav className="percorso" aria-label="Percorso"><span>Jazz</span><span aria-hidden="true">/</span><Link a="/bandi">Grant</Link><span aria-hidden="true">/</span><span aria-current="page">{sez.nome}</span></nav>
        </header>
        <AvvisoConfig />
        {io.utente?.ruolo === 'lettore' && <p className="nastro" role="status">Hai accesso in sola lettura: puoi guardare tutto, ma non cambiare nulla.</p>}
        <main id="contenuto" className="contenuto">
          <div className="pagina">
            <sez.C io={io} />
          </div>
        </main>
      </div>
      <Cerca dialogo={cerca} io={io} sezioni={sezioni} scegliTema={scegliTema} />
    </div>);
}

// Prima chi sei: senza sessione (e con l'accesso attivo) si vede solo la schermata di accesso.
export default function App() {
  const { percorso } = usePercorso();
  const io = useDati('/auth/io');
  if (percorso === '/invito') return <AccettaInvito />;
  if (percorso === '/reimposta') return <Reimposta />;
  if (!io.dati) return <main className="contenuto"><div className="pagina"><Stati stato={io} righe={3} vuoto={null}>{() => null}</Stati></div></main>;
  if (io.dati.auth && !io.dati.utente) return percorso === '/password' ? <PasswordDimenticata /> : <Accesso io={io.dati} />;
  return <OrgProvider predefinita={io.dati.preferenze?.org_predefinita}><Guscio io={io.dati} /></OrgProvider>;
}
