// La Memoria di tutti gli enti che puoi vedere: ricerca e documenti da aggiungere. Le domande si fanno all'assistente.
import { useEffect, useState } from 'react';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, useOrg, Stati, Testata, Campo, usePuoScrivere } from '../ui.jsx';
import { Caricamento } from './OrgBrain.jsx';
import '../styles/brain.css';
import '../styles/collegamenti.css';

function Ente({ o }) {
  const rie = useDati(`/organizzazioni/${o.slug}/documenti/riepilogo`, [o.slug]);
  const pr = useDati(`/progetti?org=${o.slug}`, [o.slug]);
  const { scegli } = useOrg();
  const aperti = (pr.dati || []).filter(p => !['respinto', 'chiuso'].includes(p.stato));
  const p = rie.dati?.perStato || {};
  return (
    <section className="brain-ente">
      <h2>{o.nome}</h2>
      <p className="brain__nota">{rie.dati ? `${p.letto === 1 ? 'Un documento letto' : (p.letto || 0) + ' documenti letti'}${p['in-coda'] ? `, ${p['in-coda']} in lettura` : ''}` : rie.errore || 'Carico…'}</p>
      {aperti.length ? <ul>{aperti.map(x => <li key={x.id}><Link a={'/progetti/' + x.id} onClickCapture={() => scegli(o.slug)}>{x.acronimo || x.titolo}</Link> <span className="tabella__meta">{x.azione}, {x.stato === 'approvato' ? 'in corso' : x.stato}</span></li>)}</ul>
        : pr.dati && <p className="brain__nota">Nessun progetto aperto registrato.</p>}
      <Link a={`/organizzazioni/${o.slug}?vista=documenti`} onClickCapture={() => scegli(o.slug)}>Tutti i documenti</Link>
    </section>);
}

// I file caricati entrano nella Memoria dell'ente scelto, non di tutti.
function Aggiungi() {
  const { elenco, org } = useOrg();
  const [slug, setSlug] = useState('');
  const [inviati, setInviati] = useState(false);
  const enti = elenco.dati || [], ente = enti.find(o => o.slug === (slug || org?.slug));
  if (!ente) return <div className="vuoto"><p>Serve prima un'organizzazione.</p></div>;
  const documenti = `/organizzazioni/${ente.slug}?vista=documenti`;
  return (
    <div className="memoria-aggiungi">
      {enti.length > 1 && <Campo etichetta="Di quale organizzazione sono"><select value={ente.slug} onChange={e => { setSlug(e.target.value); setInviati(false); }}>{enti.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}</select></Campo>}
      <Caricamento key={ente.slug} org={ente} onFatto={() => setInviati(true)} />
      {inviati && <p className="coll__fatto" role="status">JazzGrant legge i file uno alla volta e li mette in ordine. Appena letti, si trovano nella ricerca e nelle chat.</p>}
      <p className="brain__nota">Per una cartella di Google Drive, o per togliere un documento: <Link a={documenti}>documenti di {ente.nome}</Link>.</p>
    </div>);
}

export default function Memoria() {
  const { elenco, org } = useOrg();
  const puo = usePuoScrivere();
  const { parametri } = usePercorso();
  const q = parametri.get('q') || '', solo = parametri.get('ente') || '';
  const vista = !q && parametri.get('vista') === 'aggiungi' ? 'aggiungi' : '';
  const [testo, setTesto] = useState(q);
  useEffect(() => setTesto(q), [q]);
  const trovati = useDati(q ? `/brain/cerca?q=${encodeURIComponent(q)}${solo ? '&org=' + encodeURIComponent(solo) : ''}` : null, [q, solo]);
  const enti = elenco.dati || [];
  return (
    <>
      <Testata titolo="Memoria" sotto={enti.length > 1 ? `La conoscenza di ${enti.map(o => o.nome).join(', ')} in un posto solo.` : `La conoscenza di ${org?.nome || 'ogni organizzazione'}.`}
        azioni={<Link a="/assistente" className="btn">Chiedi all'assistente</Link>} />
      <div className="schede" role="tablist" aria-label="Memoria">
        {[['', 'Cerca'], puo && ['aggiungi', 'Aggiungi documenti']].filter(Boolean).map(([k, n]) =>
          <button key={k} type="button" role="tab" className="scheda" aria-selected={vista === k} onClick={() => vai('/memoria' + (k ? '?vista=' + k : ''))}>{n}</button>)}
      </div>
      {vista === 'aggiungi' && puo ? <Aggiungi /> : <>
      <form className="brain-cerca" role="search" onSubmit={e => { e.preventDefault(); impostaParametro('q', testo.trim()); }}>
        <Campo etichetta="Cerca nei documenti" aiuto="Parole di almeno 4 lettere"><input type="search" value={testo} onChange={e => setTesto(e.target.value)} /></Campo>
        {enti.length > 1 && <Campo etichetta="Dove"><select value={solo} onChange={e => impostaParametro('ente', e.target.value)}><option value="">Tutte le organizzazioni</option>{enti.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}</select></Campo>}
        <div className="campo"><button type="submit" className="btn btn--primario">Cerca</button><span className="campo__aiuto" /></div>
      </form>
      {q ? <Stati stato={trovati} vuoto={<p>Nessun documento con «{q}».</p>}>
        {l => <>
          <p className="conta">{l.length === 60 ? 'I primi 60 documenti' : l.length === 1 ? 'Un documento' : `${l.length} documenti`}</p>
          <ul className="documenti">{l.map(d => (
            <li key={d.id} className="documento">
              <div className="documento__riga"><Link a={`/organizzazioni/${d.slug}?vista=documenti&doc=${d.id}`} className="documento__titolo">{d.titolo}</Link><span className="tag">{d.org}</span></div>
              {d.sintesi && <p className="documento__sintesi">{d.sintesi}</p>}
              <span className="tabella__meta">{d.percorso}</span>
            </li>))}</ul>
        </>}
      </Stati> : <div className="brain-enti">{enti.map(o => <Ente key={o.slug} o={o} />)}</div>}
      </>}
    </>);
}
