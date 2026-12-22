// Inbox: i messaggi che scrive Jazz e le note interne sulle email, con @ per chiamare un collega.
import { useId, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { vai } from '../router.jsx';
import { useDati, Stati, Disco, usePuoScrivere } from '../ui.jsx';

const quando = d => new Date(d).toLocaleString(locale, { timeZone: 'Europe/Rome', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function MessaggiJazz({ avvisi }) {
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function letti(dati) {
    setErrore('');
    try { await api('/io/avvisi/letti', { metodo: 'POST', dati }); window.dispatchEvent(new Event('jazz-avvisi')); } catch (e) { setErrore(e.message); }
  }
  return (
    <section aria-labelledby="jazz-titolo">
      <div className="posta__blocco"><h2 id="jazz-titolo" className="jazz__titolo">Messaggi di Jazz</h2>
        {avvisi.dati?.some(a => !a.letto) && <button type="button" className="btn btn--piccolo" onClick={() => letti({})}>Segna tutti come letti</button>}</div>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <Stati stato={avvisi} vuoto={<div className="vuoto"><p>Nessun messaggio.</p></div>}>
        {l => <ul className="posta__elenco">{l.map(a => (
          <li key={a.id}><button type="button" className="posta__voce" onClick={() => { if (!a.letto) letti({ id: a.id }); if (a.link) vai(a.link); }}>
            <span className="posta__testa"><span className="posta__da"><Disco className="jazz__disco" />Jazz</span><span className="tabella__meta">{quando(a.creato)}</span></span>
            <span className={'posta__oggetto' + (a.letto ? '' : ' jazz__nuovo')}>{a.titolo}</span>
            {a.testo && <span className="posta__sintesi jazz__testo">{a.testo}</span>}
            {(a.org || !a.letto) && <span className="tags">{!a.letto && <span className="tag tag--attivo">Da leggere</span>}{a.org && <span className="tag">{a.org}</span>}</span>}
          </button></li>))}</ul>}
      </Stati>
    </section>);
}

// Il testo di una nota: scrivendo @ compaiono le persone (frecce e Invio, oppure clic).
function CampoNota({ persone, iniziale = '', menzionati = [], etichetta, azione, salva, annulla }) {
  const [testo, setTesto] = useState(iniziale);
  const [scelti, setScelti] = useState(menzionati);
  const [cerca, setCerca] = useState(null); // { da, q }: il pezzo dopo @ che si sta scrivendo
  const [attivo, setAttivo] = useState(0);
  const [lavoro, setLavoro] = useState(false);
  const area = useRef(null), id = useId();
  const q = cerca?.q.toLowerCase();
  const proposte = cerca ? persone.filter(p => p.nome.toLowerCase().startsWith(q) || p.nome.toLowerCase().split(/\s+/).some(x => x.startsWith(q))).slice(0, 6) : [];
  function scrivi(valore, cursore) {
    const m = valore.slice(0, cursore).match(/(^|\s)@([^\s@]{0,30}(?: [^\s@]{0,30})?)$/);
    setTesto(valore); setAttivo(0); setCerca(m ? { da: cursore - m[2].length - 1, q: m[2] } : null);
  }
  function scegli(p) {
    const fine = cerca.da + 1 + cerca.q.length, pos = cerca.da + p.nome.length + 2;
    setTesto(`${testo.slice(0, cerca.da)}@${p.nome} ${testo.slice(fine)}`);
    setScelti([...new Set([...scelti, p.id])]); setCerca(null);
    requestAnimationFrame(() => { area.current?.focus(); area.current?.setSelectionRange(pos, pos); });
  }
  async function manda(e) {
    e.preventDefault(); setLavoro(true);
    if (await salva({ testo, menzioni: scelti })) { setTesto(''); setScelti([]); }
    setLavoro(false);
  }
  return (
    <form className="nota__modulo" onSubmit={manda}>
      <div className="campo"><label className="campo__etichetta" htmlFor={id}>{etichetta}</label>
        <textarea ref={area} id={id} rows={3} required maxLength={5000} value={testo} role="combobox" aria-expanded={proposte.length > 0} aria-controls={id + '-elenco'} aria-autocomplete="list"
          aria-activedescendant={proposte.length ? `${id}-${attivo}` : undefined} onChange={e => scrivi(e.target.value, e.target.selectionStart)} onBlur={() => setCerca(null)}
          onKeyDown={e => {
            if (!proposte.length) return;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); setAttivo((attivo + (e.key === 'ArrowDown' ? 1 : proposte.length - 1)) % proposte.length); }
            else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); scegli(proposte[attivo]); }
            else if (e.key === 'Escape') { e.preventDefault(); setCerca(null); }
          }} />
        {proposte.length > 0 && <ul id={id + '-elenco'} className="nota__persone" role="listbox" aria-label="Persone da menzionare">{proposte.map((p, i) => (
          <li key={p.id} id={`${id}-${i}`} role="option" aria-selected={i === attivo} onMouseDown={e => { e.preventDefault(); scegli(p); }}>@{p.nome}</li>))}</ul>}
        <span className="campo__aiuto">{persone.length ? 'Scrivi @ per menzionare un collega: riceve un messaggio di Jazz nella sua Inbox.' : 'Quando altre persone entrano in questa organizzazione, puoi menzionarle con @.'}</span></div>
      <div className="zona__azioni"><button type="submit" className="btn btn--piccolo" disabled={lavoro || !testo.trim()}>{azione}</button>
        {annulla && <button type="button" className="btn btn--testo btn--piccolo" onClick={annulla}>Annulla</button>}</div>
    </form>);
}

// I nomi menzionati in evidenza nel testo.
function conMenzioni(testo, nomi) {
  if (!nomi.length) return testo;
  const re = new RegExp(`(${[...nomi].sort((a, b) => b.length - a.length).map(n => '@' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`);
  return testo.split(re).map((x, i) => (i % 2 ? <strong key={i}>{x}</strong> : x));
}

export function Note({ url, onCambio }) {
  const d = useDati(url, [url]);
  const [modifica, setModifica] = useState(0);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function fai(indirizzo, metodo, dati) {
    setErrore('');
    try { await api(indirizzo, { metodo, dati }); setModifica(0); d.ricarica(); onCambio(); return true; } catch (e) { setErrore(e.message); return false; }
  }
  return (
    <section className="note" aria-labelledby="note-titolo">
      <h3 id="note-titolo">Note interne</h3>
      <p className="campo__aiuto">Le vede solo chi lavora a questa organizzazione. Non partono con la risposta.</p>
      <Stati stato={d} righe={2} vuoto={null}>
        {x => <>
          {x.note.length > 0 && <ul className="note__elenco">{x.note.map(n => <li key={n.id}>
            {modifica === n.id ? <CampoNota persone={x.persone} iniziale={n.testo} menzionati={n.menzioni.map(m => m.id)} etichetta="Modifica la nota" azione="Salva" annulla={() => setModifica(0)} salva={dati => fai(`${url}/${n.id}`, 'PATCH', dati)} />
              : <><div className="coll__riga"><strong>{n.autore}</strong><span className="tabella__meta">{quando(n.creata)}{n.modificata && ', ' + tr('modificata')}</span>
                {n.mia && <span className="note__azioni"><button type="button" className="btn btn--testo btn--piccolo" onClick={() => setModifica(n.id)}>Modifica</button>
                  <button type="button" className="btn btn--pericolo btn--piccolo" onClick={() => confirm('Eliminare questa nota?') && fai(`${url}/${n.id}`, 'DELETE')}>Elimina</button></span>}</div>
                <p className="note__testo">{conMenzioni(n.testo, n.menzioni.map(m => m.nome))}</p></>}</li>)}</ul>}
          <CampoNota persone={x.persone} etichetta="Nuova nota" azione="Aggiungi la nota" salva={dati => fai(url, 'POST', dati)} />
        </>}
      </Stati>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}
