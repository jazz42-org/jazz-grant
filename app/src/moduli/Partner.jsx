import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, Stati, Testata, Campo, useOrg, dataBreve, usePuoScrivere, Scrive } from '../ui.jsx';
import '../styles/partner.css';

const STATI = [['da-contattare', 'Da contattare'], ['contattato', 'Contattato'], ['interessato', 'Interessato'], ['confermato', 'Confermato'], ['non-interessato', 'Non interessato']];
const TIPI_DATI = ['ONG', 'scuola', 'università', 'ente di formazione', 'ente pubblico', 'impresa', 'fondazione', 'centro di ricerca', 'sport', 'altro'];
const LINGUE = ['en', 'it', 'fr', 'de', 'es', 'pt', 'nl', 'pl', 'el', 'ro', 'hu', 'cs', 'sk', 'sl', 'hr', 'bg', 'lt', 'lv', 'et', 'fi', 'sv', 'da', 'mt', 'ga', 'tr'];
const nomeLingua = c => new Intl.DisplayNames([lingua], { type: 'language' }).of(c);
const nomePaese = c => { try { return new Intl.DisplayNames([lingua], { type: 'region' }).of(c); } catch { return c; } };
// lingua ufficiale del paese del partner, proposta nella bozza (se manca: inglese)
const LINGUA_PAESE = { IT: 'it', FR: 'fr', BE: 'fr', LU: 'fr', DE: 'de', AT: 'de', ES: 'es', PT: 'pt', NL: 'nl', PL: 'pl', GR: 'el', CY: 'el', RO: 'ro', HU: 'hu', CZ: 'cs', SK: 'sk', SI: 'sl', HR: 'hr', BG: 'bg', LT: 'lt', LV: 'lv', EE: 'et', FI: 'fi', SE: 'sv', DK: 'da', TR: 'tr' };

const nomeStato = v => STATI.find(x => x[0] === v)?.[1] || 'Nessuna relazione';
const FILTRI = [['paese', 'Paese', nomePaese], ['tipo', 'Tipo'], ['settore', 'Settore'], ['azione', 'Azione già fatta']];

function SceltaStato({ valore, onChange }) {
  return (
    <select className="pt-stato-scelta" data-stato={valore || 'nessuno'} value={valore || ''} onChange={e => onChange(e.target.value)} aria-label="Stato della relazione">
      <option value="">Nessuna relazione</option>
      {STATI.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
    </select>);
}

// Da dove sappiamo che un ente è un nostro partner: il progetto, il documento, l'email.
function Origini({ lista, org }) {
  const dove = { progetto: o => '/progetti/' + o.id, documento: o => `/organizzazioni/${org.slug}?vista=documenti&doc=${o.id}`, posta: o => '/posta?email=' + o.id };
  const nomi = { progetto: 'Progetto', documento: 'Documento', posta: 'Email', mano: 'Aggiunto a mano' };
  const ordine = ['progetto', 'documento', 'posta', 'mano'], voci = [...lista].sort((a, b) => ordine.indexOf(a.tipo) - ordine.indexOf(b.tipo));
  return <ul className="pt-origini">{voci.slice(0, 3).map(o => <li key={o.tipo + o.id}>{nomi[o.tipo]}{dove[o.tipo] && <> <Link a={dove[o.tipo](o)}>{o.nome || 'senza titolo'}</Link></>}</li>)}{voci.length > 3 && <li>e altri {voci.length - 3}</li>}</ul>;
}

function Miei({ org, schede }) {
  const { parametri } = usePercorso();
  const q = parametri.get('q') || '', stato = parametri.get('stato') || '';
  const lista = useDati(`/partner?miei=1&org=${org.id}&q=${encodeURIComponent(q)}&stato=${stato}`, [org.id, q, stato]);
  const puo = usePuoScrivere();
  const [testo, setTesto] = useState(q);
  const [nuovo, setNuovo] = useState(false);
  const [errore, setErrore] = useState('');
  useEffect(() => { const t = setTimeout(() => impostaParametro('q', testo.trim()), 300); return () => clearTimeout(t); }, [testo]);
  const fai = async fn => { setErrore(''); try { await fn(); lista.ricarica(); } catch (e) { setErrore(e.message); } };
  const cambia = (id, s) => puo && fai(() => api(`/partner/${id}/relazione`, { metodo: 'PUT', dati: { org: org.id, stato: s || 'nessuna' } }));
  const togli = x => puo && confirm(`Togliere ${x.nome} da "I miei partner"? Non tornerà da solo; lo puoi rimettere dalla sua scheda.`) && fai(() => api(`/partner/${x.id}/mio`, { metodo: 'PUT', dati: { org: org.id, mio: false } }));
  return (
    <>
      <Testata titolo="Partner" sotto={`Gli enti con cui ${org.nome} lavora o ha lavorato. Arrivano da soli dai progetti, dai documenti della memoria e dalle email.`}
        azioni={<Scrive><button type="button" className="btn btn--primario" aria-expanded={nuovo} onClick={() => setNuovo(!nuovo)}>Nuovo partner</button></Scrive>} />
      {schede}
      {nuovo && <NuovoPartner />}
      <form className="vassoio" role="search" onSubmit={e => e.preventDefault()}>
        <Campo etichetta="Cerca"><input type="search" value={testo} onChange={e => setTesto(e.target.value)} /></Campo>
        <Campo etichetta="Stato"><select value={stato} onChange={e => impostaParametro('stato', e.target.value)}><option value="">Tutti</option>{STATI.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
      </form>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <Stati stato={lista} vuoto={<p>{q || stato ? 'Nessun partner con questi filtri.' : `Nessun partner di ${org.nome}, per ora. Compaiono quando un progetto, un documento o un'email ne cita uno; puoi anche aggiungerli dal catalogo.`}</p>}>
        {righe => <>
          <p className="conta">{righe.length === 1 ? 'Un partner' : `${righe.length} partner`}</p>
          <table className="tabella pt-tabella">
            <thead><tr><th>Partner</th><th>Da dove</th><th>Stato</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
            <tbody>{righe.map(x => (
              <tr key={x.id}>
                <td><Link a={'/partner/' + x.id}>{x.nome}</Link><span className="tabella__meta">{[x.tipo, x.citta, x.paese && nomePaese(x.paese)].filter(Boolean).join(', ')}</span></td>
                <td><Origini lista={x.origini} org={org} /></td>
                <td>{puo ? <SceltaStato valore={x.stato} onChange={s => cambia(x.id, s)} /> : nomeStato(x.stato)}</td>
                {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli(x)}>Togli<span className="visually-hidden"> {x.nome}</span></button></td>}
              </tr>))}</tbody>
          </table></>}
      </Stati>
    </>);
}

function Elenco() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const catalogo = !org || parametri.get('vista') === 'catalogo';
  const schede = org && <div className="schede" role="tablist" aria-label="Partner">{[['', 'I miei partner'], ['catalogo', 'Catalogo Erasmus+']].map(([k, n]) =>
    <button key={k} type="button" role="tab" className="scheda" aria-selected={catalogo === (k === 'catalogo')} onClick={() => vai('/partner' + (k ? '?vista=' + k : ''))}>{n}</button>)}</div>;
  return catalogo ? <Catalogo schede={schede} /> : <Miei key={org.id} org={org} schede={schede} />;
}

function Catalogo({ schede }) {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const p = new URLSearchParams(parametri);
  p.delete('vista');
  if (org) p.set('org', org.id);
  const qs = p.toString();
  const lista = useDati('/partner?' + qs, [qs]);
  const facette = useDati('/partner/facette' + (org ? '?org=' + org.id : ''), [org?.id]);
  const puo = usePuoScrivere();
  const [testo, setTesto] = useState(parametri.get('q') || '');
  const [tema, setTema] = useState(parametri.get('tema') || '');
  const [pannello, setPannello] = useState('');
  useEffect(() => { const t = setTimeout(() => impostaParametro('q', testo.trim()), 300); return () => clearTimeout(t); }, [testo]);
  useEffect(() => { const t = setTimeout(() => impostaParametro('tema', tema.trim()), 300); return () => clearTimeout(t); }, [tema]);

  async function cambiaStato(id, stato) {
    await api(`/partner/${id}/relazione`, { metodo: 'PUT', dati: { org: org.id, stato: stato || 'nessuna' } });
    lista.ricarica();
  }
  async function aggiungiMio(id) {
    if (!puo) return;
    await api(`/partner/${id}/mio`, { metodo: 'PUT', dati: { org: org.id, mio: true } });
    lista.ricarica();
  }
  const azione = parametri.get('azione');

  return (
    <>
      <Testata titolo="Partner" sotto={`Il catalogo pubblico dei partner Erasmus+ e quelli aggiunti da ${org ? org.nome : "l'organizzazione attiva"}. Stato, note e persone di riferimento restano di ${org ? org.nome : "ogni organizzazione"}.`}
        azioni={<>
          <Scrive soloAdmin><button type="button" className="btn" aria-expanded={pannello === 'importa'} onClick={() => setPannello(pannello === 'importa' ? '' : 'importa')}>Importa dalla Project Results Platform</button></Scrive>
          <Scrive><button type="button" className="btn btn--primario" aria-expanded={pannello === 'nuovo'} onClick={() => setPannello(pannello === 'nuovo' ? '' : 'nuovo')}>Nuovo partner</button></Scrive>
        </>} />
      {schede}
      {pannello === 'importa' && <Importa fatto={() => { lista.ricarica(); facette.ricarica(); }} />}
      {pannello === 'nuovo' && <NuovoPartner />}
      <form className="vassoio" role="search" onSubmit={e => e.preventDefault()}>
        <Campo etichetta="Cerca"><input type="search" value={testo} onChange={e => setTesto(e.target.value)} /></Campo>
        {FILTRI.map(([k, nome, fmt]) => (
          <Campo key={k} etichetta={nome}>
            <select value={parametri.get(k) || ''} onChange={e => impostaParametro(k, e.target.value)}>
              <option value="">Tutti</option>
              {(facette.dati?.[k] || []).map(f => <option key={f.v} value={f.v}>{fmt ? fmt(f.v) : f.v} ({f.n})</option>)}
            </select>
          </Campo>))}
        <Campo etichetta="Tema"><input type="text" value={tema} onChange={e => setTema(e.target.value)} /></Campo>
        {org && <Campo etichetta="Stato">
          <select value={parametri.get('stato') || ''} onChange={e => impostaParametro('stato', e.target.value)}>
            <option value="">Tutti</option>
            {STATI.map(([v, n]) => <option key={v} value={v}>{n}</option>)}
          </select>
        </Campo>}
      </form>
      <Stati stato={lista} vuoto={facette.dati?.totale === 0 ? <>
        <p>Il database dei partner è vuoto. Importa le organizzazioni dai progetti Erasmus+ già finanziati (Project Results Platform) oppure aggiungi un partner che conosci.</p>
        <Scrive soloAdmin><button type="button" className="btn btn--primario" onClick={() => setPannello('importa')}>Importa dalla Project Results Platform</button></Scrive></>
        : <p>Nessun partner con questi filtri. Togli qualche filtro, oppure importa un altro anno o un'altra azione.</p>}>
        {righe => <>
          <p className="conta">{righe.length === 300 ? 'I primi 300 partner: restringi i filtri' : `${righe.length} partner`}, ordinati per {azione ? `progetti ${azione} già fatti` : 'progetti già fatti'}{org ? `; prima quelli già in relazione con ${org.nome}` : ''}</p>
          <table className="tabella pt-tabella">
            <thead><tr><th>Partner</th><th>Tipo</th><th className="num">Progetti</th><th>Temi</th>{org && <th>Stato con {org.nome}</th>}</tr></thead>
            <tbody>{righe.map(x => (
              <tr key={x.id}>
                <td><Link a={'/partner/' + x.id}>{x.nome}</Link>
                  <span className="tabella__meta">{[x.citta, x.paese && nomePaese(x.paese)].filter(Boolean).join(', ')}</span></td>
                <td>{x.tipo}</td>
                <td className="num">{azione ? `${x.pertinenti} di ${x.n_progetti}` : x.n_progetti}
                  {x.coordinati > 0 && <span className="tabella__meta">{x.coordinati === 1 ? '1 da coordinatore' : `${x.coordinati} da coordinatore`}</span>}</td>
                <td><span className="tags">{x.temi.slice(0, 2).map(t => <span key={t} className="tag">{t}</span>)}</span></td>
                {org && <td>{puo ? <SceltaStato valore={x.stato} onChange={s => cambiaStato(x.id, s)} /> : nomeStato(x.stato)}
                  {x.mio ? <span className="tabella__meta">Tra i miei partner</span> : puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => aggiungiMio(x.id)}>Aggiungi ai miei<span className="visually-hidden">: {x.nome}</span></button>}
                  {x.prossimo_passo && <span className="tabella__meta">{x.prossimo_passo}</span>}</td>}
              </tr>))}</tbody>
          </table></>}
      </Stati>
    </>);
}

const ELENCO_KA2 = 'ErasmusPlus_KA2_2021-2027_PartnershipsForCooperationAndExchangesOfPractices';
const nomeElenco = n => n.replace(/^ErasmusPlus_/, '').replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2');
const PAGINA_ELENCHI = 'https://erasmus-plus.ec.europa.eu/projects/projects-lists';

function Importa({ fatto }) {
  const elenchi = useDati('/partner/prp/elenchi');
  const [scelta, setScelta] = useState({ elenco: ELENCO_KA2, anno: String(new Date().getFullYear() - 2), azione: 'KA220-YOU' });
  const [stato, setStato] = useState(null);
  const [errore, setErrore] = useState('');
  const [file, setFile] = useState(null);
  const puoAdmin = usePuoScrivere({ soloAdmin: true }); // il catalogo pubblico lo aggiorna solo l'admin

  useEffect(() => { api('/partner/prp/stato').then(setStato, () => {}); }, []);
  useEffect(() => {
    if (!stato?.inCorso) return;
    const t = setTimeout(() => api('/partner/prp/stato').then(s => { setStato(s); if (!s.inCorso) fatto(); }), 2000);
    return () => clearTimeout(t);
  }, [stato]);

  async function avvia(e) {
    e.preventDefault(); setErrore('');
    try {
      setStato(file
        ? await api(`/partner/prp/carica?anno=${encodeURIComponent(scelta.anno)}&azione=${encodeURIComponent(scelta.azione)}`, { metodo: 'POST', file })
        : await api('/partner/prp/importa', { metodo: 'POST', dati: scelta }));
    } catch (err) { setErrore(err.message); }
  }
  const imposta = k => e => setScelta(s => ({ ...s, [k]: e.target.value }));
  if (!puoAdmin) return null;
  return (
    <form className="foglio pt-pannello" onSubmit={avvia}>
      <h2>Importa le organizzazioni dai progetti finanziati</h2>
      <p className="pt-pannello__nota">Dalla <a href={PAGINA_ELENCHI} target="_blank" rel="noreferrer">Erasmus+ Project Results Platform</a> si prendono solo le organizzazioni (nome, tipo, città, paese, sito) e i loro progetti, nessun nome di persona. Il file ufficiale pesa circa 100 MB: il primo download del giorno richiede qualche minuto.</p>
      <div className="griglia-campi">
        <Campo etichetta="Elenco" aiuto={elenchi.errore ? 'Pagina ufficiale non raggiungibile: carica il CSV a mano qui sotto.' : 'Per i partenariati: KA2 2021-2027'}>
          <select value={scelta.elenco} onChange={imposta('elenco')} disabled={Boolean(file)}>
            {(elenchi.dati || [{ nome: ELENCO_KA2 }]).map(x => <option key={x.nome} value={x.nome}>{nomeElenco(x.nome)}</option>)}
          </select>
        </Campo>
        <Campo etichetta="Anno del bando" aiuto="Vuoto: tutti gli anni">
          <input type="number" min="2014" max="2030" value={scelta.anno} onChange={imposta('anno')} />
        </Campo>
        <Campo etichetta="Azione" aiuto="Inizio del codice: KA220, KA210-YOU, KA220-ADU">
          <input type="text" value={scelta.azione} onChange={imposta('azione')} />
        </Campo>
      </div>
      <details className="pt-pannello__mano">
        <summary>Il download automatico non funziona? Carica il CSV a mano</summary>
        <ol>
          <li>Apri <a href={PAGINA_ELENCHI} target="_blank" rel="noreferrer">Projects lists for download</a>.</li>
          <li>Scarica il file <strong>CSV</strong> dell'elenco che ti serve (il formato Excel non è supportato).</li>
          <li>Sceglilo qui sotto e premi Importa: anno e azione restano validi come filtri.</li>
        </ol>
        <Campo etichetta="File CSV"><input type="file" accept=".csv,text/csv" onChange={e => setFile(e.target.files[0] || null)} /></Campo>
      </details>
      <div className="pt-azioni">
        <button type="submit" className="btn btn--primario" disabled={stato?.inCorso} aria-busy={stato?.inCorso}>{stato?.inCorso ? 'Import in corso…' : 'Importa'}</button>
        <span role="status" className="pt-azioni__stato">
          {stato?.inCorso && `In corso: ${stato.fase}`}
          {!stato?.inCorso && stato?.esito && `Ultimo import: ${stato.esito.progetti} progetti, ${stato.esito.organizzazioni} organizzazioni (${stato.esito.nuovi} nuove, ${stato.esito.aggiornati} aggiornate).`}
        </span>
      </div>
      {(errore || stato?.errore) && <p className="errore-campo" role="alert">{errore || `L'import si è fermato: ${stato.errore}`}</p>}
    </form>);
}

function NuovoPartner() {
  const { org } = useOrg();
  const puo = usePuoScrivere();
  const [d, setD] = useState({ nome: '', paese: '', citta: '', tipo: '', sito: '', email_generica: '' });
  const [errore, setErrore] = useState('');
  const imposta = k => e => setD(x => ({ ...x, [k]: k === 'paese' ? e.target.value.toUpperCase() : e.target.value }));
  async function salva(e) {
    e.preventDefault(); setErrore('');
    try { const p = await api('/partner', { metodo: 'POST', dati: { ...d, org: org?.id } }); vai('/partner/' + p.id); }
    catch (err) { setErrore(err.message); }
  }
  if (!puo) return null;
  return (
    <form className="foglio pt-pannello" onSubmit={salva}>
      <h2>Nuovo partner</h2>
      <p className="pt-pannello__nota">{org ? `Lo vedono solo le persone di ${org.nome}.` : 'Senza organizzazione attiva va nel catalogo pubblico.'}</p>
      <div className="griglia-campi">
        <Campo etichetta="Nome"><input required value={d.nome} onChange={imposta('nome')} /></Campo>
        <Campo etichetta="Paese" aiuto="Codice di due lettere: ES, DE, PL"><input maxLength={2} pattern="[A-Za-z]{2}" value={d.paese} onChange={imposta('paese')} /></Campo>
        <Campo etichetta="Città"><input value={d.citta} onChange={imposta('citta')} /></Campo>
        <Campo etichetta="Tipo"><select value={d.tipo} onChange={imposta('tipo')}><option value="">Scegli</option>{TIPI_DATI.map(t => <option key={t} value={t}>{tr(t)}</option>)}</select></Campo>
        <Campo etichetta="Sito"><input type="url" value={d.sito} onChange={imposta('sito')} /></Campo>
        <Campo etichetta="Email generica" aiuto="Quella dell'ente (info@), non di una persona"><input type="email" value={d.email_generica} onChange={imposta('email_generica')} /></Campo>
      </div>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button type="submit" className="btn btn--primario">Salva il partner</button>
    </form>);
}

// Ricerche fuori da JazzGrant: solo link, nessuna raccolta di dati personali.
const linkFuori = nome => [
  ['SALTO OTLAS', `https://www.salto-youth.net/tools/otlas-partner-finding/organisations/?b_name=${encodeURIComponent(nome)}&b_browse=Search+organisations`],
  ['EPALE', `https://www.google.com/search?q=${encodeURIComponent(`site:epale.ec.europa.eu "${nome}"`)}`],
  ['Project Results Platform', `https://www.google.com/search?q=${encodeURIComponent(`site:erasmus-plus.ec.europa.eu/projects "${nome}"`)}`],
];

function Scheda({ id }) {
  const { org } = useOrg();
  const percorso = `/partner/${id}${org ? '?org=' + org.id : ''}`;
  const stato = useDati(percorso, [percorso]);
  return (
    <Stati stato={stato} vuoto={<p>Partner non trovato.</p>}>
      {p => <>
        <p><Link a="/partner" className="btn btn--testo">Tutti i partner</Link></p>
        <Testata titolo={p.nome} sotto={[p.tipo, p.citta, p.paese && nomePaese(p.paese)].filter(Boolean).join(', ')}
          azioni={<>
            {linkFuori(p.nome).map(([n, u]) => <a key={n} className="btn btn--piccolo" href={u} target="_blank" rel="noreferrer">Cerca su {n}</a>)}
            {p.sito && <a className="btn btn--piccolo" href={/^https?:/.test(p.sito) ? p.sito : 'https://' + p.sito} target="_blank" rel="noreferrer">Sito</a>}
          </>} />
        <div className="due-colonne">
          <div className="pt-colonna">
            {org && <MioPartner p={p} org={org} ricarica={stato.ricarica} />}
            {org ? <Relazione key={`relazione-${org.id}-${p.relazione?.stato || ""}`} p={p} org={org} />
              : <div className="vuoto"><p>Scegli o crea un'organizzazione in alto per seguire lo stato del contatto con questo partner.</p></div>}
            <Comunicazioni key={`comunicazioni-${org?.id}-${p.relazione?.progetto || ""}`} p={p} org={org} />
            <section className="foglio">
              <h2>Progetti passati</h2>
              {p.progetti.length ? <table className="tabella">
                <thead><tr><th>Anno</th><th>Progetto</th><th>Azione</th><th>Ruolo</th></tr></thead>
                <tbody>{[...p.progetti].sort((a, b) => (b.anno || 0) - (a.anno || 0)).map(x => (
                  <tr key={x.codice}><td>{x.anno}</td>
                    <td>{x.url ? <a href={x.url} target="_blank" rel="noreferrer">{x.titolo}</a> : x.titolo}<span className="tabella__meta">{x.codice}</span></td>
                    <td>{x.azione}</td><td>{x.coordinatore ? 'Coordinatore' : 'Partner'}</td></tr>))}</tbody>
              </table> : <p className="conta">Nessun progetto noto. Si aggiungono importando dalla Project Results Platform.</p>}
            </section>
          </div>
          <aside className="pt-colonna">
            <Dati p={p} ricarica={stato.ricarica} />
            <Contatti key={`contatti-${org?.id}-${p.contatti.map(c => c.id).join(",")}`} p={p} org={org} />
          </aside>
        </div>
      </>}
    </Stati>);
}

function MioPartner({ p, org, ricarica }) {
  const puo = usePuoScrivere();
  const [errore, setErrore] = useState('');
  const metti = async mio => { if (!puo) return; setErrore(''); try { await api(`/partner/${p.id}/mio`, { metodo: 'PUT', dati: { org: org.id, mio } }); ricarica(); } catch (e) { setErrore(e.message); } };
  return (
    <section className="foglio">
      <h2>{p.mio ? `Partner di ${org.nome}` : `Non è tra i partner di ${org.nome}`}</h2>
      {p.mio?.length > 0 && <Origini lista={p.mio} org={org} />}
      {puo && <button type="button" className="btn btn--piccolo" onClick={() => metti(!p.mio)}>{p.mio ? 'Togli dai miei partner' : 'Aggiungi ai miei partner'}</button>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}

function Relazione({ p, org }) {
  const iniziale = p.relazione || {};
  const [rel, setRel] = useState(iniziale);
  const [d, setD] = useState({ stato: iniziale.stato || 'nessuna', progetto: iniziale.progetto || '', prossimo_passo: iniziale.prossimo_passo || '', nota: '' });
  const [msg, setMsg] = useState('');
  const puo = usePuoScrivere();
  async function salva(e) {
    e.preventDefault(); setMsg('');
    try { setRel(await api(`/partner/${p.id}/relazione`, { metodo: 'PUT', dati: { org: org.id, ...d } })); setD(x => ({ ...x, nota: '' })); setMsg('Salvato.'); }
    catch (err) { setMsg(err.message); }
  }
  const imposta = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  const storico = rel.storico?.length > 0 && <>
    <h3 className="pt-sotto">Storico</h3>
    <ol className="pt-storico">{rel.storico.map((s, i) => <li key={i}><span className="pt-storico__data">{s.data}</span>{s.nota}</li>)}</ol>
  </>;
  if (!puo) return ( // sola lettura
    <section className="foglio">
      <h2>Relazione con {org.nome}</h2>
      {rel.stato ? <dl className="dl">
        <dt>Stato</dt><dd>{nomeStato(rel.stato)}</dd>
        {rel.progetto && <><dt>Progetto</dt><dd>{rel.progetto}</dd></>}
        {rel.prossimo_passo && <><dt>Prossimo passo</dt><dd>{rel.prossimo_passo}</dd></>}
        {rel.ultimo_contatto && <><dt>Ultimo contatto</dt><dd>{dataBreve(rel.ultimo_contatto)}</dd></>}
      </dl> : <p className="pt-muto">{org.nome} non ha ancora una relazione con questo partner.</p>}
      {storico}
    </section>);
  return (
    <form className="foglio" onSubmit={salva}>
      <h2>Relazione con {org.nome}</h2>
      <fieldset className="pt-stati">
        <legend className="campo__etichetta">Stato</legend>
        {[['nessuna', 'Nessuna relazione'], ...STATI].map(([v, n]) => (
          <label key={v} className="pt-stato" data-stato={v}>
            <input type="radio" name="stato" value={v} checked={d.stato === v} onChange={imposta('stato')} />{n}
          </label>))}
      </fieldset>
      <div className="griglia-campi">
        <Campo etichetta="Progetto" aiuto="Per quale idea o candidatura"><input value={d.progetto} onChange={imposta('progetto')} /></Campo>
        <Campo etichetta="Prossimo passo"><input value={d.prossimo_passo} onChange={imposta('prossimo_passo')} /></Campo>
      </div>
      <Campo etichetta="Nota" aiuto="Va nello storico con la data di oggi"><textarea rows={3} value={d.nota} onChange={imposta('nota')} /></Campo>
      <div className="pt-azioni">
        <button type="submit" className="btn btn--primario">Salva la relazione</button>
        <span role="status" className="pt-azioni__stato">{msg}{rel.ultimo_contatto && ` Ultimo contatto: ${dataBreve(rel.ultimo_contatto)}.`}</span>
      </div>
      {storico}
    </form>);
}

// Modelli statici: funzionano senza AI. {partner} {org} {progetto} si sostituiscono.
const MODELLI = {
  en: {
    'primo-contatto': ['Erasmus+ cooperation: {org}', 'Dear {partner} team,\n\nI am writing on behalf of {org}. We found your organisation through the Erasmus+ Project Results Platform and your past projects caught our attention.\n\nWe are looking for partners for our next Erasmus+ projects and we think our work could fit well with yours. Would you be open to a short online call to get to know each other?\n\nKind regards,\n[name]\n{org}'],
    invito: ['Invitation to join our Erasmus+ project: {progetto}', 'Dear {partner} team,\n\nI am writing on behalf of {org}. We are preparing an Erasmus+ application: {progetto}.\n\nGiven your experience, we would be glad to have you as a partner. Your role could be [role]. The deadline is [date]: could we have a short call by [date]?\n\nKind regards,\n[name]\n{org}'],
    'follow-up': ['Follow-up: Erasmus+ cooperation with {org}', 'Dear {partner} team,\n\nI am following up on my previous email about a possible Erasmus+ cooperation ({progetto}). I know these are busy weeks: even a short yes or no would help us plan.\n\nKind regards,\n[name]\n{org}'],
  },
  it: {
    'primo-contatto': ['Collaborazione Erasmus+: {org}', 'Gentile team di {partner},\n\nvi scrivo per conto di {org}. Abbiamo trovato la vostra organizzazione sulla Erasmus+ Project Results Platform e i vostri progetti ci hanno colpito.\n\nCerchiamo partner per i prossimi progetti Erasmus+ e pensiamo che il nostro lavoro si sposi bene con il vostro. Siete disponibili per una breve call online per conoscerci?\n\nCordiali saluti,\n[nome]\n{org}'],
    invito: ['Invito al nostro progetto Erasmus+: {progetto}', 'Gentile team di {partner},\n\nvi scrivo per conto di {org}. Stiamo preparando una candidatura Erasmus+: {progetto}.\n\nVista la vostra esperienza, saremmo felici di avervi come partner. Il vostro ruolo potrebbe essere [ruolo]. La scadenza è il [data]: possiamo sentirci entro il [data]?\n\nCordiali saluti,\n[nome]\n{org}'],
    'follow-up': ['Sollecito: collaborazione Erasmus+ con {org}', 'Gentile team di {partner},\n\nriprendo la mia email precedente su una possibile collaborazione Erasmus+ ({progetto}). So che sono settimane piene: anche un sì o un no ci aiuta a organizzarci.\n\nCordiali saluti,\n[nome]\n{org}'],
  },
};
const TIPI_EMAIL = [['primo-contatto', 'Primo contatto'], ['invito', 'Invito a un progetto'], ['follow-up', 'Follow-up']];

function Comunicazioni({ p, org }) {
  const [scheda, setScheda] = useState('email');
  const puo = usePuoScrivere(); // bozze e traduzioni passano dall'AI con una POST: non per il lettore
  if (!puo) return null;
  return (
    <section className="foglio">
      <h2>Comunicazioni</h2>
      <div className="schede" role="tablist">
        <button type="button" role="tab" className="scheda" aria-selected={scheda === 'email'} onClick={() => setScheda('email')}>Bozza email</button>
        <button type="button" role="tab" className="scheda" aria-selected={scheda === 'traduci'} onClick={() => setScheda('traduci')}>Traduci</button>
      </div>
      {scheda === 'email' ? <BozzaEmail p={p} org={org} /> : <Traduci />}
    </section>);
}

function Copia({ testo }) {
  const [ok, setOk] = useState(false);
  return <button type="button" className="btn btn--piccolo" onClick={() => navigator.clipboard.writeText(testo).then(() => { setOk(true); setTimeout(() => setOk(false), 1500); })}>{ok ? 'Copiato' : 'Copia'}</button>;
}

function BozzaEmail({ p, org }) {
  const bandi = useDati('/bandi');
  const [d, setD] = useState({ tipo: 'primo-contatto', lingua: 'en', bando: '', progetto: p.relazione?.progetto || '', note: '' });
  const [email, setEmail] = useState(null);
  const [stato, setStato] = useState({ inCorso: false, errore: '' });
  const imposta = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  const linguaPartner = LINGUA_PAESE[p.paese];
  const destinatario = p.contatti.find(c => c.email)?.email || p.email_generica || '';
  const puo = usePuoScrivere();

  function modello(lingua) {
    const [ogg, testo] = MODELLI[lingua][d.tipo];
    const riempi = s => s.replaceAll('{partner}', p.nome).replaceAll('{org}', org?.nome || '[organizzazione]').replaceAll('{progetto}', d.progetto || '[progetto]');
    setEmail({ oggetto: riempi(ogg), testo: riempi(testo) });
  }
  async function genera() {
    if (!org) return setStato({ inCorso: false, errore: "Scegli prima, in alto, l'organizzazione che scrive." });
    setStato({ inCorso: true, errore: '' });
    try { setEmail(await api(`/partner/${p.id}/bozza`, { metodo: 'POST', dati: { ...d, org: org.id } })); setStato({ inCorso: false, errore: '' }); }
    catch (err) { setStato({ inCorso: false, errore: err.message }); }
  }
  if (!puo) return null;
  return (
    <div className="pt-comunicazione">
      <div className="griglia-campi">
        <Campo etichetta="Tipo"><select value={d.tipo} onChange={imposta('tipo')}>{TIPI_EMAIL.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></Campo>
        <Campo etichetta="Lingua"><select value={d.lingua} onChange={imposta('lingua')}>
          {LINGUE.map(c => <option key={c} value={c}>{nomeLingua(c)}{c === linguaPartner ? ' (lingua del partner)' : ''}</option>)}</select></Campo>
        <Campo etichetta="Bando" aiuto="Facoltativo"><select value={d.bando} onChange={imposta('bando')}>
          <option value="">Nessuno</option>{(bandi.dati || []).map(b => <option key={b.id} value={b.id}>{[b.azione, b.titolo].filter(Boolean).join(': ').slice(0, 90)}</option>)}</select></Campo>
        <Campo etichetta="Progetto" aiuto="L'idea in una riga"><input value={d.progetto} onChange={imposta('progetto')} /></Campo>
      </div>
      <Campo etichetta="Note per l'AI" aiuto="Cosa dire in più, il tono, un dettaglio da citare"><textarea rows={2} value={d.note} onChange={imposta('note')} /></Campo>
      <div className="pt-azioni">
        <button type="button" className="btn btn--primario" onClick={genera} disabled={stato.inCorso} aria-busy={stato.inCorso}>{stato.inCorso ? 'Scrivo…' : "Scrivi la bozza con l'AI"}</button>
        <button type="button" className="btn" onClick={() => modello(d.lingua === 'it' ? 'it' : 'en')}>Modello senza AI</button>
      </div>
      {stato.errore && <div className="avviso" role="alert">
        <p>{stato.errore}</p>
        <p>Parti da un modello già scritto e completalo a mano:</p>
        <div className="pt-azioni"><button type="button" className="btn btn--piccolo" onClick={() => modello('en')}>Modello in inglese</button>
          <button type="button" className="btn btn--piccolo" onClick={() => modello('it')}>Modello in italiano</button></div>
      </div>}
      {email && <div className="pt-email">
        <Campo etichetta="Oggetto"><input value={email.oggetto} onChange={e => setEmail(x => ({ ...x, oggetto: e.target.value }))} /></Campo>
        <Campo etichetta="Testo" aiuto="L'email non parte da sola: copiala o aprila nel tuo programma di posta."><textarea rows={12} value={email.testo} onChange={e => setEmail(x => ({ ...x, testo: e.target.value }))} /></Campo>
        <div className="pt-azioni">
          <Copia testo={`${email.oggetto}\n\n${email.testo}`} />
          <a className="btn btn--piccolo" href={`mailto:${destinatario}?subject=${encodeURIComponent(email.oggetto)}&body=${encodeURIComponent(email.testo)}`}>Apri nel programma di posta</a>
          {!destinatario && <span className="pt-azioni__stato">Nessuna email del partner: aggiungi una persona o l'email generica.</span>}
        </div>
      </div>}
    </div>);
}

function Traduci() {
  const [d, setD] = useState({ testo: '', da: 'it', a: 'en' });
  const [out, setOut] = useState('');
  const [stato, setStato] = useState({ inCorso: false, errore: '' });
  const puo = usePuoScrivere();
  const imposta = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  async function traduci(e) {
    e.preventDefault(); setStato({ inCorso: true, errore: '' });
    try { setOut((await api('/partner/traduci', { metodo: 'POST', dati: d })).testo); setStato({ inCorso: false, errore: '' }); }
    catch (err) { setStato({ inCorso: false, errore: err.message }); }
  }
  if (!puo) return null;
  return (
    <form className="pt-comunicazione" onSubmit={traduci}>
      <div className="griglia-campi">
        <Campo etichetta="Da"><select value={d.da} onChange={imposta('da')}><option value="">Rileva da solo</option>{LINGUE.map(c => <option key={c} value={c}>{nomeLingua(c)}</option>)}</select></Campo>
        <Campo etichetta="A"><select value={d.a} onChange={imposta('a')}>{LINGUE.map(c => <option key={c} value={c}>{nomeLingua(c)}</option>)}</select></Campo>
      </div>
      <Campo etichetta="Testo o documento da tradurre" aiuto="Incolla email, sezione di candidatura o documento. Massimo 30.000 caratteri."><textarea rows={8} required value={d.testo} onChange={imposta('testo')} /></Campo>
      <div className="pt-azioni">
        <button type="submit" className="btn btn--primario" disabled={stato.inCorso} aria-busy={stato.inCorso}>{stato.inCorso ? 'Traduco…' : 'Traduci'}</button>
        <button type="button" className="btn" onClick={() => setD(x => ({ ...x, da: x.a, a: x.da || 'it' }))}>Inverti le lingue</button>
      </div>
      {stato.errore && <p className="avviso" role="alert">{stato.errore}. Senza AI la traduzione non è disponibile: il resto della scheda funziona.</p>}
      {out && <><Campo etichetta="Traduzione"><textarea rows={8} value={out} onChange={e => setOut(e.target.value)} /></Campo><Copia testo={out} /></>}
    </form>);
}

function Dati({ p, ricarica }) {
  const [modifica, setModifica] = useState(false);
  const [d, setD] = useState({});
  const [errore, setErrore] = useState('');
  const apri = () => { setD({ oid: p.oid || '', pic: p.pic || '', sito: p.sito || '', email_generica: p.email_generica || '', lingue: p.lingue.join(', '), note: p.note || '' }); setModifica(true); };
  const imposta = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  async function salva(e) {
    e.preventDefault(); setErrore('');
    try { await api('/partner/' + p.id, { metodo: 'PATCH', dati: { ...d, lingue: d.lingue.split(',').map(s => s.trim()).filter(Boolean) } }); setModifica(false); ricarica(); }
    catch (err) { setErrore(err.message); }
  }
  async function elimina() {
    if (!confirm(`Eliminare ${p.nome}? Spariscono anche le persone di riferimento e le relazioni${catalogo ? ' di tutte le organizzazioni' : ''}.`)) return;
    await api('/partner/' + p.id, { metodo: 'DELETE' }); vai('/partner');
  }
  const catalogo = p.org_id == null;
  if (modifica) return (<Scrive soloAdmin={catalogo}>
    <form className="foglio" onSubmit={salva}>
      <h2>Dati</h2>
      <Campo etichetta="OID" aiuto="E10…, dalla piattaforma Erasmus+ e ESC"><input value={d.oid} onChange={imposta('oid')} /></Campo>
      <Campo etichetta="PIC"><input value={d.pic} onChange={imposta('pic')} /></Campo>
      <Campo etichetta="Sito"><input value={d.sito} onChange={imposta('sito')} /></Campo>
      <Campo etichetta="Email generica" aiuto="Quella dell'ente, non di una persona"><input type="email" value={d.email_generica} onChange={imposta('email_generica')} /></Campo>
      <Campo etichetta="Lingue" aiuto="Separate da virgola: en, fr"><input value={d.lingue} onChange={imposta('lingue')} /></Campo>
      <Campo etichetta="Note"><textarea rows={4} value={d.note} onChange={imposta('note')} /></Campo>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <div className="pt-azioni"><button type="submit" className="btn btn--primario">Salva</button><button type="button" className="btn" onClick={() => setModifica(false)}>Annulla</button></div>
    </form></Scrive>);
  return (
    <section className="foglio">
      <div className="pt-titolo"><h2>Dati</h2><Scrive soloAdmin={catalogo}><button type="button" className="btn btn--piccolo" onClick={apri}>Modifica</button></Scrive></div>
      <dl className="dl">
        <dt>OID</dt><dd>{p.oid || <span className="pt-muto">da trovare</span>}</dd>
        <dt>PIC</dt><dd>{p.pic || <span className="pt-muto">da trovare</span>}</dd>
        {p.sito && <><dt>Sito</dt><dd>{p.sito}</dd></>}
        {p.email_generica && <><dt>Email</dt><dd>{p.email_generica}</dd></>}
        {p.lingue.length > 0 && <><dt>Lingue</dt><dd>{p.lingue.join(', ')}</dd></>}
        {p.settori.length > 0 && <><dt>Settori</dt><dd>{p.settori.join(', ')}</dd></>}
        <dt>Fonte</dt><dd>{p.fonte === 'erasmus-prp' ? 'Project Results Platform' : 'inserito a mano'}{catalogo ? ', catalogo pubblico' : ", visibile solo alla sua organizzazione"}</dd>
      </dl>
      {p.temi.length > 0 && <><h3 className="pt-sotto">Temi</h3><div className="tags">{p.temi.map(t => <span key={t} className="tag">{t}</span>)}</div></>}
      {p.note && <><h3 className="pt-sotto">Note</h3><p className="prosa">{p.note}</p></>}
      <Scrive soloAdmin={catalogo}><button type="button" className="btn btn--testo pt-elimina" onClick={elimina}>Elimina il partner</button></Scrive>
    </section>);
}

// Le persone di riferimento sono dell'organizzazione attiva: le altre non le vedono.
function Contatti({ p, org }) {
  const [lista, setLista] = useState(p.contatti);
  const puo = usePuoScrivere();
  const [d, setD] = useState({ nome: '', ruolo: '', email: '' });
  const [errore, setErrore] = useState('');
  const imposta = k => e => setD(x => ({ ...x, [k]: e.target.value }));
  async function aggiungi(e) {
    e.preventDefault(); setErrore('');
    try { setLista(await api(`/partner/${p.id}/contatti`, { metodo: 'POST', dati: { ...d, org: org.id } })); setD({ nome: '', ruolo: '', email: '' }); }
    catch (err) { setErrore(err.message); }
  }
  async function togli(c) {
    if (!confirm(`Togliere ${c.nome} dalle persone di riferimento?`)) return;
    setLista(await api(`/partner/${p.id}/contatti/${c.id}?org=${org.id}`, { metodo: 'DELETE' }));
  }
  if (!org) return <section className="foglio"><h2>Persone di riferimento</h2><p className="pt-muto">Scegli un'organizzazione in alto: le persone di riferimento appartengono a ogni organizzazione.</p></section>;
  return (
    <section className="foglio">
      <h2>Persone di riferimento di {org.nome}</h2>
      {lista.length ? <ul className="pt-contatti">{lista.map(c => (
        <li key={c.id}><span><strong>{c.nome}</strong>{c.ruolo && `, ${c.ruolo}`}{c.email && <span className="tabella__meta">{c.email}</span>}</span>
          {puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli(c)} aria-label={`Togli ${c.nome}`}>Togli</button>}</li>))}</ul>
        : <p className="pt-muto">Nessuna persona{puo ? ". Aggiungi chi ti ha risposto o il referente che conosci: questi dati li inserisci solo tu e restano di " + org.nome : ''}.</p>}
      <Scrive><form onSubmit={aggiungi}>
        <Campo etichetta="Nome"><input required value={d.nome} onChange={imposta('nome')} /></Campo>
        <Campo etichetta="Ruolo"><input value={d.ruolo} onChange={imposta('ruolo')} /></Campo>
        <Campo etichetta="Email"><input type="email" value={d.email} onChange={imposta('email')} /></Campo>
        {errore && <p className="errore-campo" role="alert">{errore}</p>}
        <button type="submit" className="btn">Aggiungi la persona</button>
      </form></Scrive>
    </section>);
}

export default function Partner() {
  const { percorso } = usePercorso();
  const id = percorso.split('/')[2];
  return id ? <Scheda id={id} /> : <Elenco />;
}
