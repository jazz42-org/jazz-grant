// La risposta da approvare: le parti tra parentesi quadre in rosso, l'avviso prima di inviare e la firma dell'indirizzo da cui parte.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { useDati, Campo, usePuoScrivere, chiudiFuori } from '../ui.jsx';

// Stessa regola del server (48-posta.mjs): parentesi quadre con almeno una parola dentro.
export const DA_COMPLETARE = /\[[^\]]*\p{L}{3,}[^\]]*\]/gu;
export const puntiAperti = t => [...t.matchAll(DA_COMPLETARE)].map(m => ({ testo: m[0], da: m.index, a: m.index + m[0].length }));

export function Segnata({ testo }) {
  const pezzi = []; let i = 0;
  for (const p of puntiAperti(testo)) { pezzi.push(testo.slice(i, p.da), <mark key={p.da} className="da-completare">{p.testo}</mark>); i = p.a; }
  return <>{pezzi}{testo.slice(i)}</>;
}

// Un riquadro di testo non può colorare una parte sola: il testo colorato sta sotto, nella stessa posizione, e quello sopra è trasparente.
export function TestoRisposta({ campo, valore, cambia, lingua }) {
  return (
    <div className="risposta__testo">
      <div aria-hidden="true" lang={lingua}><Segnata testo={valore} />{'\u200b'}</div>
      <textarea ref={campo} value={valore} onChange={e => cambia(e.target.value)} lang={lingua} />
    </div>);
}

// Prima di inviare: cosa manca, frase per frase. Da Gmail o da Outlook si può completare, quindi la copia si può fare lo stesso.
export function Avviso({ testo, vaiA, chiudi, comunque, casella = 'Gmail' }) {
  const dialogo = useRef(null), punti = puntiAperti(testo);
  useEffect(() => { dialogo.current?.showModal(); }, []);
  const frase = p => { const da = testo.lastIndexOf('\n', p.da) + 1, a = testo.indexOf('\n', p.a); return testo.slice(da, a < 0 ? undefined : a); };
  return (
    <dialog ref={dialogo} className="finestra avviso-invio" aria-labelledby="avviso-titolo" onClose={chiudi} {...chiudiFuori}>
      <h2 id="avviso-titolo">Attenzione: {punti.length === 1 ? 'c\'è una parte' : `ci sono ${punti.length} parti`} da modificare</h2>
      <p>L'email non è partita. Le parti in rosso sono appunti dell'AI per voi: scrivi il dato che manca oppure cancellale.</p>
      <ul>{punti.map(p => <li key={p.da}><p><Segnata testo={frase(p)} /></p><button type="button" className="btn btn--piccolo" aria-label={`Vai a ${p.testo}`} onClick={() => { dialogo.current.close(); vaiA(p); }}>Vai al punto</button></li>)}</ul>
      <div className="zona__azioni"><button type="button" className="btn" onClick={() => dialogo.current.close()}>Chiudi</button>
        {comunque && <button type="button" className="btn btn--testo" onClick={() => { dialogo.current.close(); comunque(); }}>{`Copia in ${casella} così com'è`}</button>}</div>
    </dialog>);
}

// Outlook e la PEC non danno le loro firme a JazzGrant: si sceglie tra quella scritta qui e nessuna.
export function Firma({ url, indirizzo, bloccato, casella = 'Gmail' }) {
  const d = useDati(url + '/firma', [url]);
  const [scrivo, setScrivo] = useState(null); // il testo della firma mentre la si scrive
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const puo = usePuoScrivere();
  if (!puo) return null;
  const f = d.dati, scelta = scrivo != null ? 'mia' : f?.scelta, html = f?.firme.find(x => x.id === scelta)?.html;
  async function salva(dati) {
    setLavoro(true); setErrore('');
    try { await api(url + '/firma', { metodo: 'PUT', dati }); setScrivo(null); d.ricarica(); } catch (e) { setErrore(e.message); } finally { setLavoro(false); }
  }
  if (d.errore) return <p className="errore-campo" role="alert">{`Non riesco a leggere le firme da ${casella}:`} {d.errore.message || String(d.errore)}</p>;
  if (!f) return <p className="campo__aiuto">{`Leggo le firme da ${casella}…`}</p>;
  return (
    <div className="risposta__firma">
      <Campo etichetta="Firma" aiuto={`Si aggiunge in fondo. La scelta vale per tutte le risposte che partono da ${indirizzo}.`}>
        <select value={scelta} disabled={bloccato || lavoro} onChange={e => e.target.value === 'mia' ? setScrivo(f.testo) : salva({ scelta: e.target.value })}>
          {f.firme.map(x => <option key={x.id} value={x.id}>Firma Gmail di {x.indirizzo}</option>)}
          <option value="mia">Firma scritta in JazzGrant</option>
          <option value="nessuna">Nessuna firma</option>
        </select></Campo>
      {casella === 'Gmail' && !f.firme.some(x => x.id === 'gmail:' + indirizzo.toLowerCase()) && <p className="campo__aiuto">In Gmail {indirizzo} non ha una firma.</p>}
      {casella !== 'Gmail' && <p className="campo__aiuto">{`${casella} non dà le sue firme a JazzGrant: scrivi qui quella da usare.`}</p>}
      {html && <iframe title="Anteprima della firma" sandbox="" srcDoc={`<!doctype html><base target="_blank"><body style="margin:8px;font:14px Arial,sans-serif;background:#fff;color:#222">${html}`} />}
      {scelta === 'mia' && scrivo == null && <><div className="posta__originale">{f.testo}</div><button type="button" className="btn btn--piccolo" disabled={bloccato} onClick={() => setScrivo(f.testo)}>Modifica la firma</button></>}
      {scrivo != null && <>
        <Campo etichetta="Testo della firma"><textarea value={scrivo} maxLength={2000} onChange={e => setScrivo(e.target.value)} /></Campo>
        <div className="zona__azioni"><button type="button" className="btn" disabled={lavoro || !scrivo.trim()} aria-busy={lavoro} onClick={() => salva({ scelta: 'mia', testo: scrivo })}>Salva la firma</button>
          <button type="button" className="btn btn--testo" disabled={lavoro} onClick={() => setScrivo(null)}>Annulla</button></div></>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </div>);
}
