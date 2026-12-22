import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../lingua.js';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, useOrg, Stati, Etichetta, Testata, Campo, euro, dataBreve, Scrive } from '../ui.jsx';
import '../styles/bandi.css';

// Filtri del modello BandoSubito (fase 10); le opzioni arrivano da /api/bandi/facette con le stesse chiavi.
// I primi tre sono sempre visibili, gli altri stanno in "Altri filtri".
const FILTRI = [['programma', 'Programma'], ['regione', 'Regione'], ['natura', 'Beneficiari'], ['livello', 'Livello'], ['ente_tipo', 'Ente'], ['forma_aiuto', 'Forma di aiuto'], ['settore', 'Settore'], ['azione', 'Azione']];
const PRINCIPALI = 3;
const maiuscola = s => s.charAt(0).toUpperCase() + s.slice(1);

// Testo libero nell'URL dopo una pausa di battitura.
function useTestoInUrl(chiave, parametri) {
  const [v, setV] = useState(parametri.get(chiave) || '');
  useEffect(() => { const t = setTimeout(() => impostaParametro(chiave, v.trim()), 300); return () => clearTimeout(t); }, [v]);
  return [v, setV];
}

function Elenco() {
  const { parametri } = usePercorso();
  const qs = parametri.toString();
  const bandi = useDati('/bandi' + (qs ? '?' + qs : ''), [qs]);
  const facette = useDati('/bandi/facette');
  const [testo, setTesto] = useTestoInUrl('q', parametri);
  const [ateco, setAteco] = useTestoInUrl('ateco', parametri);
  const [raccolgo, setRaccolgo] = useState(false);
  const altriAttivi = FILTRI.slice(PRINCIPALI).filter(([k]) => parametri.get(k)).length + (parametri.get('ateco') ? 1 : 0);
  const [altri, setAltri] = useState(altriAttivi > 0);
  const attivi = qs !== '';
  const azzera = () => { setTesto(''); setAteco(''); vai('/bandi', { sostituisci: true }); };
  const filtro = ([k, nome]) => (
    <Campo key={k} etichetta={nome}>
      <select name={k} value={parametri.get(k) || ''} onChange={e => impostaParametro(k, e.target.value)}>
        <option value="">Tutti</option>
        {(facette.dati?.[k] || []).map(f => <option key={f.v} value={f.v}>{maiuscola(f.v)} ({f.n})</option>)}
      </select>
    </Campo>);

  async function raccogliOra() {
    setRaccolgo(true);
    try { await api('/bandi/raccogli', { metodo: 'POST' }); bandi.ricarica(); facette.ricarica(); } finally { setRaccolgo(false); }
  }

  return (
    <>
      <Testata titolo="Bandi aperti" sotto="Raccolti ogni giorno dalle fonti ufficiali: Funding & Tenders, Guida Erasmus+, Incentivi Italia, portali delle regioni e delle fondazioni."
        azioni={<Scrive><button type="button" className="btn" onClick={raccogliOra} disabled={raccolgo} aria-busy={raccolgo}>{raccolgo ? 'Raccolgo…' : 'Raccogli adesso'}</button></Scrive>} />
      <form className="vassoio vassoio--bandi" role="search" onSubmit={e => e.preventDefault()}>
        <Campo etichetta="Cerca"><input type="search" name="q" value={testo} onChange={e => setTesto(e.target.value)} /></Campo>
        {FILTRI.slice(0, PRINCIPALI).map(filtro)}
        <div className="vassoio__comandi">
          <button type="button" className="btn" aria-expanded={altri} aria-controls="bandi-altri" onClick={() => setAltri(!altri)}>
            Altri filtri{altriAttivi > 0 && <span className="vassoio__n">{altriAttivi}</span>}</button>
          {attivi && <button type="button" className="btn btn--testo" onClick={azzera}>Azzera i filtri</button>}
        </div>
        <div className="vassoio__altri" id="bandi-altri" hidden={!altri}>
          {FILTRI.slice(PRINCIPALI).map(filtro)}
          <Campo etichetta="ATECO"><input type="search" name="ateco" value={ateco} onChange={e => setAteco(e.target.value)} inputMode="decimal" className="bandi-ateco" /></Campo>
        </div>
      </form>
      <Stati stato={bandi} vuoto={<>
        <p>Nessun bando con questi filtri. Se è la prima apertura, la raccolta parte da sola entro un minuto, oppure lanciala adesso.</p>
        <div className="testata__azioni">{attivi && <button type="button" className="btn" onClick={azzera}>Azzera i filtri</button>}
          <Scrive><button type="button" className="btn btn--primario" onClick={raccogliOra} disabled={raccolgo}>Raccogli i bandi</button></Scrive></div></>}>
        {lista => <>
          <p className="conta">{lista.length} bandi{lista.length === 500 ? ' (i primi 500: restringi i filtri)' : ''}</p>
          <table className="tabella">
            <thead><tr><th>Scadenza</th><th>Bando</th><th>Programma</th><th className="num">Importo</th></tr></thead>
            <tbody>{lista.map(b => (
              <tr key={b.id}>
                <td><Etichetta data={b.scadenza} ora={b.scadenza_ora} compatta /></td>
                <td><Link a={'/bandi/' + encodeURIComponent(b.id)}>{b.titolo}</Link>
                  <span className="tabella__meta">{[b.azione, b.ente].filter(Boolean).join(', ')}</span></td>
                <td><span className="tag">{b.programma}</span><span className="tabella__meta">{b.settore || b.regioni.join(', ')}</span></td>
                <td className="num">{b.importo_max ? euro(b.importo_max) : ''}</td>
              </tr>))}</tbody>
          </table></>}
      </Stati>
    </>);
}

// Fa per noi? Il punteggio a regole del bando per l'organizzazione attiva (lo stesso di Alert).
function Adatto({ id }) {
  const { org } = useOrg();
  const a = useDati(org && `/organizzazioni/${org.slug}/bandi-adatti?min=0`, [org?.slug]);
  if (!org) return null;
  if (a.errore) return <p className="bando-adatto conta">Punteggio per {org.nome} non disponibile: {a.errore}</p>;
  if (!a.dati) return <p className="bando-adatto conta" aria-busy="true">Calcolo il punteggio per {org.nome}…</p>;
  const b = a.dati.find(x => x.id === id);
  if (!b) return <p className="bando-adatto conta">{a.dati.length === 200
    ? `Per ${org.nome}: sotto ${a.dati.at(-1).punteggio} su 100, fuori dai 200 bandi più adatti.`
    : `Per ${org.nome}: nessun punteggio, il bando è chiuso o fuori dalla raccolta.`}</p>;
  return (
    <div className="bando-adatto">
      <span className="campo__etichetta">Per {org.nome}</span>
      <p className="bando-adatto__punti"><span className="bando-adatto__numero">{b.punteggio}</span> su 100</p>
      <ul>{b.motivi.map((m, i) => <li key={i}>{tr(m)}</li>)}</ul>
      <Link a="/alert">Tutti i bandi adatti a {org.nome}</Link>
    </div>);
}

function Scheda({ id }) {
  const b = useDati('/bandi/' + encodeURIComponent(id), [id]);
  return (
    <Stati stato={b} vuoto={<p>Bando non trovato.</p>}>
      {b => (
        <>
          <p><Link a="/bandi" className="btn btn--testo">Tutti i bandi</Link></p>
          <Testata titolo={b.titolo} sotto={[b.programma, b.azione, b.ente].filter(Boolean).join(', ')}
            azioni={<>
              <Scrive><Link a={`/progetti/nuovo?bando=${encodeURIComponent(b.id)}`} className="btn btn--primario">Prepara una candidatura</Link></Scrive>
              {b.url && <a className="btn" href={b.url} target="_blank" rel="noreferrer">Fonte ufficiale</a>}
            </>} />
          <div className="due-colonne">
            <div className="foglio prosa">
              {b.descrizione ? b.descrizione.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>) : <p>La fonte non dà una descrizione: apri la fonte ufficiale.</p>}
            </div>
            <aside className="foglio">
              <Adatto id={b.id} />
              <Etichetta data={b.scadenza} ora={b.scadenza_ora} chi={b.ente} />
              <dl className="dl" style={{ marginTop: 'var(--space-md)' }}>
                {b.apertura && <><dt>Apertura</dt><dd>{dataBreve(b.apertura)}</dd></>}
                {b.settore && <><dt>Settore</dt><dd>{b.settore}</dd></>}
                {b.livello && <><dt>Livello</dt><dd>{maiuscola(b.livello)}</dd></>}
                {b.ente_tipo && <><dt>Ente</dt><dd>{b.ente_tipo}</dd></>}
                <dt>Territorio</dt><dd>{b.regioni.length ? b.regioni.join(', ') : b.territorio === 'UE' ? 'Unione europea' : 'Tutta Italia'}{b.province.length > 0 && ` (${b.province.join(', ')})`}</dd>
                {b.natura.length > 0 && <><dt>Per</dt><dd>{b.natura.join(', ')}</dd></>}
                {b.forme.length > 0 && <><dt>Aiuto</dt><dd>{b.forme.join(', ')}</dd></>}
                {b.ateco && <><dt>ATECO</dt><dd>{b.ateco[0] === 'tutti' ? 'Tutti i settori' : b.ateco.join(', ')}</dd></>}
                {b.forma && <><dt>Forma</dt><dd>{b.forma}</dd></>}
                {(b.importo_min || b.importo_max) && <><dt>Importo</dt><dd>{[b.importo_min, b.importo_max].filter(Boolean).map(euro).join(' – ')}</dd></>}
                {b.dotazione && <><dt>Dotazione</dt><dd>{euro(b.dotazione)}</dd></>}
                {b.beneficiari?.length > 0 && <><dt>Chi può</dt><dd>{b.beneficiari.join(', ')}</dd></>}
                <dt>Fonte</dt><dd>{b.fonte}</dd>
                {b.altre_fonti.length > 0 && <><dt>Anche su</dt><dd>{b.altre_fonti.map(a => a.url
                  ? <a key={a.id} href={a.url} target="_blank" rel="noreferrer">{a.fonte}</a> : <span key={a.id}>{a.fonte}</span>)}</dd></>}
              </dl>
            </aside>
          </div>
        </>)}
    </Stati>);
}

export default function Bandi() {
  const { percorso } = usePercorso();
  const id = decodeURIComponent(percorso.split('/')[2] || '');
  return id ? <Scheda id={id} /> : <Elenco />;
}
