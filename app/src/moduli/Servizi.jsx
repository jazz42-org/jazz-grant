// Impostazioni, solo per chi amministra: le chiavi dei servizi (in Integrazioni) e la sezione Ottimizzazione.
import { useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link } from '../router.jsx';
import { useDati, Stati, Campo } from '../ui.jsx';
import { Marchio } from './Collegamenti.jsx';

// Un servizio: se è collegato, la sua chiave (mai leggibile), e cosa farci.
export function Servizio({ s, onCambio }) {
  const [aperto, setAperto] = useState(false);
  const [v, setV] = useState({});
  const [lavoro, setLavoro] = useState(false);
  const [esito, setEsito] = useState(null);
  const url = '/integrazioni/servizi/' + s.id, segreto = s.campi.find(c => c.segreto);
  async function fai(chiamata, ok) {
    setLavoro(true); setEsito(null);
    try { await chiamata(); setEsito({ ok }); return true; } catch (e) { setEsito({ errore: e.message }); return false; } finally { setLavoro(false); }
  }
  const apri = () => { setV(Object.fromEntries(s.campi.map(c => [c.k, c.segreto ? '' : c.valore]))); setEsito(null); setAperto(true); };
  const salva = async e => { e.preventDefault(); if (await fai(() => api(url, { metodo: 'PUT', dati: v }), 'Salvato.')) { setAperto(false); setV({}); onCambio(); } };
  const togli = async () => { if (confirm(`Togliere le chiavi di ${s.nome}? Se sul server ce n'è una, torna quella; altrimenti il servizio si spegne.`) && await fai(() => api(url, { metodo: 'DELETE' }), 'Tolto.')) onCambio(); };
  return (
    <li className="servizio">
      <div className="servizio__riga">
        <Marchio servizio={s.id} />
        <div className="servizio__testo"><strong>{tr(s.nome)}</strong> {s.attivo && <span className="tag imp-si">Collegato</span>}
          <span className="tabella__meta">{[s.attivo && segreto.valore && `Chiave ${segreto.valore}`, s.attivo && !s.qui && 'Impostata sul server', tr(s.nota)].filter(Boolean).join('. ')}</span></div>
        {!aperto && <div className="testata__azioni">
          {s.attivo && s.ai && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={() => fai(() => api(url + '/prova', { metodo: 'POST' }), 'La chiave funziona.')}>Controlla</button>}
          {s.qui && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={togli}>Togli</button>}
          <button type="button" className="btn btn--piccolo" onClick={apri}>{s.attivo ? 'Cambia' : 'Collega'}<span className="visually-hidden"> {tr(s.nome)}</span></button>
        </div>}
      </div>
      {aperto && <form className="imp-modulo" onSubmit={salva} autoComplete="off">
        {s.campi.map(c => <Campo key={c.k} etichetta={tr(c.nome)} aiuto={c.segreto && c.presente ? "C'è già: lascia vuoto per tenere quella di adesso." : undefined}>
          <input type={c.segreto ? 'password' : 'text'} autoComplete={c.segreto ? 'new-password' : 'off'} spellCheck={false} required={c.obbligatorio && !(c.segreto && c.presente)} value={v[c.k] ?? ''} onChange={e => setV({ ...v, [c.k]: e.target.value })} /></Campo>)}
        <div className="testata__azioni"><button className="btn btn--primario" disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Salvo…' : 'Salva'}</button>
          <button type="button" className="btn btn--testo" onClick={() => { setAperto(false); setEsito(null); }}>Annulla</button></div>
      </form>}
      {esito && (esito.errore ? <p className="errore-campo" role="alert">{esito.errore}</p> : <p className="conta" role="status">{esito.ok}</p>)}
    </li>);
}

const euro = n => n.toLocaleString(locale, { maximumFractionDigits: 3 });
const numero = t => (t.trim() === '' ? null : Number(t.replace(',', '.')));
const VUOTO = { fornitore: '', nome: '', entrata: '', uscita: '' };

export function Ottimizzazione() {
  const o = useDati('/integrazioni/ottimizzazione');
  const s = useDati('/integrazioni/servizi');
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const [nuovo, setNuovo] = useState(VUOTO);
  const file = useRef(null);
  async function fai(url, opz) {
    setLavoro(true); setErrore('');
    try { await api('/integrazioni/' + url, opz); o.ricarica(); return true; } catch (e) { setErrore(e.message); return false; } finally { setLavoro(false); }
  }
  const salvaModelli = modelli => fai('ottimizzazione', { metodo: 'PUT', dati: { modelli } });
  const fornitori = (s.dati || []).filter(x => x.ai && x.attivo).map(x => [x.id === 'gemini-gratis' ? 'gemini' : x.id, x.nome]).filter(([id], i, l) => l.findIndex(y => y[0] === id) === i);
  async function caricaCompetenze(e) {
    const scelti = [...e.target.files]; e.target.value = '';
    for (const f of scelti) if (!await fai('competenze?nome=' + encodeURIComponent(f.name), { metodo: 'POST', file: new Blob([f], { type: 'text/markdown' }) })) break;
  }
  return (
    <>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <Stati stato={o} righe={5}>
        {d => {
          const attivi = d.modelli.filter(m => m.attivo);
          const cambia = m => salvaModelli((m.attivo ? attivi.filter(x => x.id !== m.id) : [...attivi, m]).map(({ id, prezzo }) => ({ id, prezzo })));
          const aggiungi = async e => {
            e.preventDefault();
            const p = [numero(nuovo.entrata), numero(nuovo.uscita)];
            const id = `${nuovo.fornitore || fornitori[0][0]}/${nuovo.nome.trim()}`;
            if (await salvaModelli([...attivi.filter(m => m.id !== id).map(({ id, prezzo }) => ({ id, prezzo })), { id, prezzo: p.every(n => n === null) ? null : p }])) setNuovo(VUOTO);
          };
          return <>
            <section className="sezione">
              <h2>Consumo dell'assistente</h2>
              <p className="conta">Meno testo letto e scritto, meno spesa. Le chat lunghe si riassumono da sole in ogni caso.</p>
              <div className="livelli" role="radiogroup" aria-label="Consumo dell'assistente">
                {d.livelli.map(l => <label key={l.id} className="livello"><input type="radio" name="efficienza" checked={d.efficienza === l.id} disabled={lavoro} onChange={() => fai('ottimizzazione', { metodo: 'PUT', dati: { efficienza: l.id } })} />
                  <span><strong>{tr(l.nome)}</strong><span className="tabella__meta">{tr(l.aiuto)}</span></span></label>)}
              </div>
            </section>
            <section className="sezione">
              <h2>Modelli che rispondono</h2>
              {!d.modelli.length && !fornitori.length ? <p>Prima collega un fornitore AI in <Link a="/impostazioni?sezione=integrazioni">Integrazioni</Link>.</p> : <>
                <p className="conta">Con più modelli accesi ogni richiesta va a quello che costa meno, e nell'assistente si può scegliere.</p>
                {d.modelli.length > 0 && <div className="imp-scorre"><table className="tabella">
                  <thead><tr><th>Modello</th><th>Fornitore</th><th>Prezzo per milione di token</th></tr></thead>
                  <tbody>{d.modelli.map(m => <tr key={m.id}>
                    <td><label className="imp-modello"><input type="checkbox" checked={m.attivo} disabled={lavoro || (m.attivo && attivi.length === 1)} onChange={() => cambia(m)} /> {m.nome}</label></td>
                    <td>{m.fornitore}</td><td>{m.prezzo ? `${euro(m.prezzo[0])} $ letti, ${euro(m.prezzo[1])} $ scritti` : 'Non noto'}</td></tr>)}</tbody>
                </table></div>}
                {d.scelti && <button type="button" className="btn btn--testo btn--piccolo imp-azione" disabled={lavoro} onClick={() => salvaModelli(null)}>Torna ai modelli predefiniti</button>}
                {fornitori.length > 0 && <details className="imp-permessi imp-azione"><summary>Aggiungi un altro modello</summary>
                  <form className="imp-modulo imp-modulo--modello" onSubmit={aggiungi}>
                    <Campo etichetta="Fornitore"><select value={nuovo.fornitore || fornitori[0][0]} onChange={e => setNuovo({ ...nuovo, fornitore: e.target.value })}>{fornitori.map(([id, nome]) => <option key={id} value={id}>{nome}</option>)}</select></Campo>
                    <Campo etichetta="Nome del modello" aiuto="Come lo scrive il fornitore nella sua documentazione."><input required spellCheck={false} autoComplete="off" value={nuovo.nome} onChange={e => setNuovo({ ...nuovo, nome: e.target.value })} /></Campo>
                    <Campo etichetta="Prezzo lettura, $" aiuto="Per milione di token. Senza prezzi il modello si usa solo se lo scegli tu."><input inputMode="decimal" value={nuovo.entrata} onChange={e => setNuovo({ ...nuovo, entrata: e.target.value })} /></Campo>
                    <Campo etichetta="Prezzo scrittura, $"><input inputMode="decimal" value={nuovo.uscita} onChange={e => setNuovo({ ...nuovo, uscita: e.target.value })} /></Campo>
                    <button className="btn" disabled={lavoro}>Aggiungi il modello</button>
                  </form></details>}
              </>}
            </section>
            <section className="sezione">
              <h2>Competenze dell'assistente</h2>
              <p className="conta">File .md con istruzioni tue: il tono da usare, come lavora il tuo ente, regole di un programma. Quelle accese viaggiano a ogni domanda, quindi più sono corte meno consumi.</p>
              {d.competenze.length > 0 && <ul className="servizi">{d.competenze.map(c => <li key={c.id} className="servizio"><div className="servizio__riga">
                <label className="imp-modello"><input type="checkbox" checked={c.attiva} disabled={lavoro} onChange={() => fai('competenze/' + c.id, { metodo: 'PATCH', dati: { attiva: !c.attiva } })} /> <span>{c.nome}<span className="tabella__meta">circa {Math.ceil(c.caratteri / 3.5).toLocaleString('it-IT')} token a domanda</span></span></label>
                <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={() => confirm(`Eliminare la competenza ${c.nome}?`) && fai('competenze/' + c.id, { metodo: 'DELETE' })}>Elimina<span className="visually-hidden"> {c.nome}</span></button></div></li>)}</ul>}
              <input ref={file} type="file" multiple hidden accept=".md,.markdown" onChange={caricaCompetenze} />
              <button type="button" className="btn imp-azione" disabled={lavoro} onClick={() => file.current.click()}>Aggiungi un file .md</button>
            </section>
          </>;
        }}
      </Stati>
    </>);
}
