// Pezzi comuni a tutti i moduli: stati dei dati, etichetta di scadenza, campi, organizzazione attiva.
import { createContext, useCallback, useContext, useEffect, useState, useId } from 'react';
import { api } from './api.js';
import { tr, locale } from './lingua.js';
import './styles/pif.css';

// Carica dati e tiene i quattro stati: caricamento, errore, vuoto, pieno.
export function useDati(percorso, dipendenze = []) {
  const [stato, setStato] = useState({ caricamento: true, dati: null, errore: null });
  const ricarica = useCallback(() => {
    if (!percorso) return setStato({ caricamento: false, dati: null, errore: null });
    setStato(s => ({ ...s, caricamento: true, errore: null }));
    api(percorso).then(dati => setStato({ caricamento: false, dati, errore: null }),
      e => setStato({ caricamento: false, dati: null, errore: e.message }));
  }, [percorso, ...dipendenze]);
  useEffect(ricarica, [ricarica]);
  return { ...stato, ricarica };
}

export function Stati({ stato, vuoto, righe = 6, children }) {
  if (stato.errore) return (
    <div className="avviso" role="alert">
      <p><strong>Non sono riuscito a caricare i dati.</strong> {stato.errore}</p>
      <button type="button" className="btn btn--piccolo" onClick={stato.ricarica}>Riprova</button>
    </div>);
  if (stato.caricamento && !stato.dati) return (
    <div className="scheletro" aria-busy="true" aria-label="Caricamento">
      {Array.from({ length: righe }, (_, i) => <span key={i} />)}
    </div>);
  const d = stato.dati;
  if (!d || (Array.isArray(d) && d.length === 0)) return <div className="vuoto">{vuoto}</div>;
  return children(d);
}

const MESI = Array.from({ length: 12 }, (_, m) => new Date(2026, m, 15).toLocaleDateString(locale, { month: 'short' }).replace('.', ''));
export const dataBreve = d => { if (!d) return ''; const [a, m, g] = d.split('-'); return `${+g} ${MESI[+m - 1]} ${a}`; };
export const oggiISO = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
export const giorniA = d => d ? Math.round((new Date(d) - new Date(oggiISO())) / 864e5) : null;
export const euro = n => n == null ? '' : new Intl.NumberFormat(locale, { style: 'currency', currency: 'EUR', maximumFractionDigits: 0, useGrouping: 'always' }).format(n);

// Etichetta di scadenza: urgente entro 7 giorni (DESIGN.md, stati), sempre con la parola accanto.
export function Etichetta({ data, ora, chi, compatta }) {
  if (!data) return <span className="etichetta etichetta--muta">Senza scadenza</span>;
  const g = giorniA(data);
  const quando = g < 0 ? tr('chiuso') : g === 0 ? tr('oggi') : g === 1 ? tr('domani') : `tra ${g} giorni`;
  return (
    <span className={'etichetta' + (g >= 0 && g <= 7 ? ' etichetta--urgente' : g < 0 ? ' etichetta--chiusa' : '') + (compatta ? ' etichetta--compatta' : '')}>
      <span className="etichetta__data">{dataBreve(data)}{ora ? ` ${ora}` : ''}</span>
      <span className="etichetta__resto">{quando}{chi && !compatta ? `, ${chi}` : ''}</span>
    </span>);
}

// Il disco della famiglia Jazz: vinile, etichetta crema, centro blu dell'app (stesso SVG del favicon).
export function Disco({ className }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="23.5" fill="#0b1a33" /><circle cx="24" cy="24" r="21" fill="none" stroke="#fff" strokeOpacity=".12" />
      <circle cx="24" cy="24" r="18.5" fill="none" stroke="#fff" strokeOpacity=".12" /><circle cx="24" cy="24" r="12.5" fill="#f4efe3" />
      <circle cx="24" cy="24" r="9" fill="#13284a" /><circle cx="24" cy="24" r="2.2" fill="#f4efe3" />
    </svg>);
}

// Il logo dell'organizzazione, se c'è. Il nome del file cambia a ogni caricamento, quindi l'indirizzo è nuovo.
export const Logo = ({ org, className = '', alt = '' }) => org?.logo
  ? <img className={`logo ${org.logo_fondo === 'scuro' ? 'logo--scuro ' : ''}${className}`} src={`/api/organizzazioni/${org.slug}/logo?v=${org.logo}`} alt={alt} /> : null;

export function Campo({ etichetta, aiuto, children }) {
  return <label className="campo"><span className="campo__etichetta">{etichetta}</span>{children}<span className="campo__aiuto">{aiuto}</span></label>;
}

// Password con "Mostra": il pulsante sta fuori dall'etichetta, così il nome del campo resta pulito.
export function CampoPassword({ etichetta, aiuto, children, ...attr }) {
  const id = useId();
  const [vedi, setVedi] = useState(false);
  return (
    <div className="campo"><label className="campo__etichetta" htmlFor={id}>{etichetta}</label>
      <span className="campo__password"><input id={id} {...attr} type={vedi ? 'text' : 'password'} autoCapitalize="none" spellCheck={false} />
        <button type="button" className="btn btn--testo btn--piccolo" aria-pressed={vedi} aria-label="Mostra la password" onClick={() => setVedi(!vedi)}>{vedi ? 'Nascondi' : 'Mostra'}</button></span>
      {children}<span className="campo__aiuto">{aiuto}</span></div>);
}

// Una finestra si chiude toccando fuori. Conta anche dove si è premuto: selezionare un testo e uscire col mouse non la chiude.
const fuori = e => { const r = e.currentTarget.getBoundingClientRect(); return e.target === e.currentTarget && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom); };
export const chiudiFuori = { onPointerDown: e => { e.currentTarget.premutoFuori = fuori(e); }, onClick: e => { if (e.currentTarget.premutoFuori && fuori(e)) e.currentTarget.close(); } };

// L'organizzazione su cui si lavora: scelta in alto, ricordata nel browser.
const OrgCtx = createContext(null);
export function OrgProvider({ predefinita, children }) {
  const elenco = useDati('/organizzazioni');
  // All'apertura vince l'organizzazione predefinita delle preferenze, poi l'ultima scelta.
  const [attiva, setAttiva] = useState(() => (predefinita ? '' : localStorage.getItem('jg-org') || ''));
  const scegli = s => { localStorage.setItem('jg-org', s || ''); setAttiva(s || ''); };
  const org = elenco.dati?.find(o => o.slug === attiva) || elenco.dati?.find(o => o.id === predefinita) || elenco.dati?.[0] || null;
  return <OrgCtx.Provider value={{ org, elenco, scegli }}>{children}</OrgCtx.Provider>;
}
export const useOrg = () => useContext(OrgCtx);

export function Testata({ titolo, sotto, azioni }) {
  return (
    <header className="testata">
      <div><h1>{titolo}</h1>{sotto && <p className="testata__sotto">{sotto}</p>}</div>
      {azioni && <div className="testata__azioni">{azioni}</div>}
    </header>);
}

// --- Chi può scrivere (2026-12-18) ---
// Una regola sola per tutti i moduli: senza login tutti; il lettore mai; il membro sulle sue organizzazioni
// (le altre non gli arrivano nemmeno); certe cose (catalogo partner) solo l'admin. Finché non si sa, no.
// Il server resta la vera barriera (403): qui si evita di mostrare azioni che fallirebbero.
let ioCache = null, ioPromessa = null; // /auth/io si legge una volta: dopo accesso e uscita la pagina si ricarica
export function useIo() {
  const [io, setIo] = useState(ioCache);
  useEffect(() => { if (!io) (ioPromessa ||= api('/auth/io').then(d => (ioCache = d))).then(setIo, () => {}); }, []);
  return io;
}
export function usePuoScrivere({ soloAdmin = false } = {}) {
  const io = useIo();
  if (!io) return false;
  if (!io.auth) return true;
  const ruolo = io.utente?.ruolo;
  return soloAdmin ? ruolo === 'admin' : ruolo === 'admin' || ruolo === 'membro';
}
// Avvolge pulsanti, moduli e menu che scrivono: per chi non può, non c'è niente.
export function Scrive({ soloAdmin, se = true, altrimenti = null, children }) {
  return usePuoScrivere({ soloAdmin }) && se ? children : altrimenti;
}
