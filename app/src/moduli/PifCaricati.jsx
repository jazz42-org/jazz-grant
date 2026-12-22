// I PIF pronti dell'ente: in alto quello attuale, sotto gli altri. Si caricano, si aprono, si rinominano e si eliminano da qui.
import { useRef, useState } from 'react';
import { api } from '../api.js';
import { Link } from '../router.jsx';
import { Campo, usePuoScrivere, Scrive } from '../ui.jsx';
import { Vista } from './Vista.jsx';

const MAX = 50 * 1024 * 1024;
const STATO_DOC = { 'in-coda': 'in lettura', scansione: 'scansione, testo non letto', errore: 'errore di lettura' };
const DOVE = { caricato: 'la copia caricata e la sua scheda', drive: 'la scheda da JazzGrant: il file su Google Drive resta', locale: 'la scheda da JazzGrant: il file sul computer resta' };

function NomeAnno({ iniziale, annoCorrente, bottone, lavoro, onSalva, onAnnulla }) {
  const [nome, setNome] = useState(iniziale.nome), [anno, setAnno] = useState(iniziale.anno);
  return (
    <form className="pif__modulo" onSubmit={e => { e.preventDefault(); onSalva({ nome, anno }); }}>
      <Campo etichetta="Nome"><input value={nome} onChange={e => setNome(e.target.value)} required maxLength={120} autoFocus /></Campo>
      <Campo etichetta="Anno"><input type="number" value={anno} onChange={e => setAnno(e.target.value)} required min={2000} max={annoCorrente + 1} /></Campo>
      <div className="testata__azioni">
        <button type="submit" className="btn btn--primario" disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Salvo…' : bottone}</button>
        <button type="button" className="btn" onClick={onAnnulla} disabled={lavoro}>Annulla</button>
      </div>
    </form>);
}

export default function PifCaricati({ org, caricati, annoCorrente, onCambio }) {
  const [nuovo, setNuovo] = useState(null);       // il file scelto, prima di caricarlo
  const [modifico, setModifico] = useState(null); // id del PIF a cui si cambia nome e anno
  const [vista, setVista] = useState(null);
  const [lavoro, setLavoro] = useState(false);
  const [msg, setMsg] = useState(null);
  const file = useRef(null), puo = usePuoScrivere();
  const base = `/organizzazioni/${org.slug}/documenti`;
  const [attuale, ...altri] = caricati;

  async function fai(chiamata, ok) {
    setLavoro(true); setMsg(null);
    try { await chiamata(); setNuovo(null); setModifico(null); setMsg({ ok }); onCambio(); }
    catch (e) { setMsg({ errore: e.message }); } finally { setLavoro(false); }
  }
  function scegli(e) {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    if (!/\.(pdf|docx?)$/i.test(f.name)) return setMsg({ errore: 'Il PIF deve essere un file PDF o Word.' });
    if (f.size > MAX) return setMsg({ errore: 'File oltre i 50 MB.' });
    const anni = (f.name.match(/(?<!\d)20\d\d(?!\d)/g) || []).map(Number).filter(a => a <= annoCorrente + 1);
    setMsg(null); setModifico(null); setNuovo({ file: f, nome: f.name.replace(/\.[a-z]+$/i, ''), anno: anni.length ? Math.max(...anni) : annoCorrente });
  }
  function elimina(d) {
    const dopo = d.attuale ? (altri[0] ? ` Diventa attuale il PIF ${altri[0].anno}.` : ' Resterà senza un PIF da mandare.') : '';
    if (confirm(`Eliminare "${d.titolo}"? Si toglie ${DOVE[d.fonte] || DOVE.caricato}.${dopo}`)) fai(() => api(`${base}/${d.id}`, { metodo: 'DELETE' }), 'PIF eliminato.');
  }
  const corpo = d => modifico === d.id
    ? puo && <NomeAnno iniziale={{ nome: d.titolo, anno: d.anno }} annoCorrente={annoCorrente} bottone="Salva" lavoro={lavoro} onAnnulla={() => setModifico(null)} onSalva={v => fai(() => api(`${base}/${d.id}`, { metodo: 'PATCH', dati: v }), 'Nome e anno salvati.')} />
    : <>
      <p className="pif__nome">{d.titolo}</p>
      <p className="tabella__meta">{d.file}{d.stimato && ', anno preso dalla data del file'}{STATO_DOC[d.stato] && `, ${STATO_DOC[d.stato]}`}{!d.apribile && ', in JazzGrant c\'è solo il testo'}</p>
      <div className="testata__azioni">
        {d.apribile ? <button type="button" className="btn btn--piccolo" aria-haspopup="dialog" aria-label={`Apri ${d.titolo}`} onClick={() => setVista({ nome: d.file, url: `/organizzazioni/${org.slug}/pif/file/${d.id}/anteprima`, scarica: `/api/organizzazioni/${org.slug}/pif/file/${d.id}` })}>Apri</button>
          : <Link className="btn btn--piccolo" a={`?vista=documenti&doc=${d.id}`}>Leggi la scheda</Link>}
        {d.apribile && <a className="btn btn--testo btn--piccolo" href={`/api/organizzazioni/${org.slug}/pif/file/${d.id}`} aria-label={`Scarica ${d.titolo}`}>Scarica</a>}
        {puo && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} aria-label={`Rinomina ${d.titolo}`} onClick={() => { setNuovo(null); setMsg(null); setModifico(d.id); }}>Rinomina</button>}
        {puo && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} aria-label={`Elimina ${d.titolo}`} onClick={() => elimina(d)}>Elimina</button>}
      </div>
    </>;

  return (
    <section className="pif__pronti" aria-labelledby="pif-pronti">
      <div className="pif__barra">
        <h2 id="pif-pronti">PIF di {org.nome}</h2>
        <Scrive><button type="button" className={'btn' + (attuale?.anno >= annoCorrente ? '' : ' btn--primario')} disabled={lavoro} onClick={() => file.current.click()}>Carica un PIF</button></Scrive>
        {puo && <input ref={file} type="file" hidden accept=".pdf,.docx,.doc" onChange={scegli} />}
      </div>
      {nuovo && <div className="foglio"><p className="tabella__meta">{nuovo.file.name}</p>
        {puo && <NomeAnno key={nuovo.file.name} iniziale={nuovo} annoCorrente={annoCorrente} bottone="Carica" lavoro={lavoro} onAnnulla={() => setNuovo(null)} onSalva={v => fai(() => api(`${base}?categoria=pif&anno=${encodeURIComponent(v.anno)}&nome=${encodeURIComponent(v.nome)}&percorso=${encodeURIComponent(nuovo.file.name)}`, { metodo: 'POST', file: nuovo.file }), `PIF ${v.anno} caricato.`)} />}</div>}
      {msg?.errore && <p className="errore-campo" role="alert">{msg.errore}</p>}
      {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
      {attuale ? <article className="foglio pif__attuale">
        <h3>PIF {attuale.anno} <span className="tag tag--attivo">Attuale</span></h3>
        {corpo(attuale)}
        <p className="campo__aiuto">{attuale.apribile ? 'È quello che si allega quando un\'email chiede il PIF.' : 'Manca il file, quindi non si può allegare alle email: caricalo.'}{attuale.anno < annoCorrente && ` Il PIF ${annoCorrente} non c'è ancora.`}</p>
      </article> : <div className="vuoto"><p>Nessun PIF caricato per {org.nome}.</p></div>}
      {altri.length > 0 && <>
        <h3>Altri PIF ({altri.length})</h3>
        <ul className="pif__altri">{altri.map(d => <li key={d.id}><strong>{d.anno}</strong><div>{corpo(d)}</div></li>)}</ul>
      </>}
      {vista && <Vista file={vista} chiudi={() => setVista(null)} />}
    </section>);
}
