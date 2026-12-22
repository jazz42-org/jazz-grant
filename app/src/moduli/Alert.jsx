import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr } from '../lingua.js';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, useOrg, Stati, Etichetta, Testata, Campo, dataBreve, usePuoScrivere, useIo, Scrive } from '../ui.jsx';
import '../styles/alert.css';

const FREQUENZE = [['immediata', 'Appena esce un bando'], ['giornaliera', 'Ogni giorno alle 8'], ['settimanale', 'Ogni lunedì alle 8']];
const nomeFreq = f => (FREQUENZE.find(x => x[0] === f) || FREQUENZE[1])[1];
const SOGLIE = ['0', '40', '50', '60', '80'];
const FILTRI = [['programma', 'Tipo di bando'], ['azione', 'Azione'], ['settore', 'Settore'], ['natura', 'Beneficiari'], ['forma_aiuto', 'Forma di aiuto'], ['livello', 'Livello'], ['regione', 'Regione'], ['territorio', 'Territorio']];

// --- Bandi adatti all'organizzazione attiva ---
function Spiegazione({ slug, bando }) {
  const [s, setS] = useState({ caricamento: true });
  useEffect(() => {
    api(`/organizzazioni/${slug}/bandi-adatti/${encodeURIComponent(bando)}/spiega`, { metodo: 'POST' })
      .then(dati => setS({ dati }), e => setS({ errore: e.message }));
  }, [slug, bando]);
  if (s.caricamento) return <p className="alert-spiega" aria-busy="true">L'AI legge il bando e il profilo dell'organizzazione…</p>;
  if (s.errore) return <p className="alert-spiega errore-campo" role="alert">{s.errore}</p>;
  const d = s.dati;
  return (
    <div className="alert-spiega prosa">
      <p>{d.sintesi}</p>
      {d.punti_forza.length > 0 && <><h4>A favore</h4><ul>{d.punti_forza.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {d.rischi.length > 0 && <><h4>Da verificare</h4><ul>{d.rischi.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
      {d.prossimo_passo && <p><strong>Prossimo passo:</strong> {d.prossimo_passo}</p>}
    </div>);
}

function Adatti({ org }) {
  const { parametri } = usePercorso();
  const min = SOGLIE.includes(parametri.get('min')) ? parametri.get('min') : '50';
  const bandi = useDati(`/organizzazioni/${org.slug}/bandi-adatti?min=${min}`, [org.slug, min]);
  const stato = useDati('/stato');
  const [aperti, setAperti] = useState({});
  const puo = usePuoScrivere(); // la spiegazione AI è una POST: il lettore non la chiede
  const ai = stato.dati?.ai && puo;
  return (
    <>
      <form className="vassoio" onSubmit={e => e.preventDefault()}>
        <Campo etichetta="Punteggio minimo">
          <select value={min} onChange={e => impostaParametro('min', e.target.value === '50' ? '' : e.target.value)}>
            {SOGLIE.map(s => <option key={s} value={s}>{s === '0' ? 'Tutti' : `${s} su 100`}</option>)}
          </select>
        </Campo>
        <p className="alert-regole">Il punteggio somma regole visibili: settore 30, temi e target nel testo 30, territorio 20, beneficiari 10, tempo per prepararsi 10. Sotto i 10 giorni dalla scadenza toglie 20.</p>
      </form>
      <Stati stato={bandi} vuoto={<>
        <p>Nessun bando aperto sopra {min} su 100 per {org.nome}. Abbassa la soglia, completa settori, temi e target dell'organizzazione, oppure raccogli i bandi.</p>
        <div className="tags"><Link a={`/organizzazioni/${org.slug}`} className="btn btn--primario">Completa l'organizzazione</Link><Link a="/bandi" className="btn">Vai ai bandi</Link></div></>}>
        {lista => { // i consigli a +0 uguali per tutti i bandi si dicono una volta, sopra la tabella
          const comuni = lista[0].motivi.filter(m => /[+-]0$/.test(m) && lista.every(b => b.motivi.includes(m)));
          return <>
          {comuni.length > 0 && <p className="alert-consiglio">{comuni.map(m => m.replace(/:\s*[+-]0$/, '')).join('. ')}. <Link a={`/organizzazioni/${org.slug}`}>Completa l'organizzazione</Link></p>}
          <p className="conta">{lista.length} bandi aperti{lista.length === 200 ? ' (i primi 200)' : ''}, dal più adatto</p>
          <table className="tabella alert-adatti">
            <thead><tr><th className="num">Punteggio</th><th>Bando</th><th>Perché</th><th>Scadenza</th></tr></thead>
            <tbody>{lista.map(b => (
              <tr key={b.id}>
                <td className="num"><span className="alert-punti">{b.punteggio}</span></td>
                <td><Link a={'/bandi/' + encodeURIComponent(b.id)}>{b.titolo}</Link>
                  <span className="tabella__meta">{[b.programma, b.azione, b.settore].filter(Boolean).join(', ')}</span>
                  {ai
                    ? <button type="button" className="btn btn--testo btn--piccolo" aria-expanded={!!aperti[b.id]} onClick={() => setAperti({ ...aperti, [b.id]: !aperti[b.id] })}>{aperti[b.id] ? 'Chiudi la spiegazione' : "Spiega con l'AI"}</button>
                    : null}
                  {aperti[b.id] && <Spiegazione slug={org.slug} bando={b.id} />}
                </td>
                <td><ul className="alert-motivi">{b.motivi.filter(m => !comuni.includes(m)).map((m, i) => <li key={i} className={/[+-]0$/.test(m) ? 'alert-motivo--zero' : ''}>{tr(m)}</li>)}</ul></td>
                <td><Etichetta data={b.scadenza} ora={b.scadenza_ora} compatta /></td>
              </tr>))}</tbody>
          </table></>; }}
      </Stati>
    </>);
}

// --- Alert: quali bandi, a chi, quando ---
const elenco = v => (Array.isArray(v) ? v : v ? [v] : []);
const EMAIL = /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/;
const parole = s => s.split(',').map(x => x.trim()).filter(Boolean);
const riassunto = f => [...FILTRI.flatMap(([k]) => elenco(f[k])), ...elenco(f.q)].join(', ') || 'Tutti i bandi';

// Più voci insieme; nessuna scelta vuol dire tutte.
function Scelte({ nome, voci, scelte, cambia, aperto }) {
  const tutte = [...scelte.filter(x => !voci.some(f => f.v === x)).map(v => ({ v })), ...voci];
  if (!tutte.length) return null;
  const caselle = <div className="alert-scelte">{tutte.map(f => (
    <label key={f.v}><input type="checkbox" checked={scelte.includes(f.v)} onChange={e => cambia(e.target.checked ? [...scelte, f.v] : scelte.filter(x => x !== f.v))} /> <span>{f.v}{f.n ? <span className="tabella__meta"> {f.n}</span> : null}</span></label>))}</div>;
  if (aperto) return <fieldset className="alert-gruppo"><legend className="campo__etichetta">{nome}</legend><p className="campo__aiuto">Scegline quanti vuoi. Senza scelte arrivano tutti. Accanto, quanti bandi sono aperti adesso.</p>{caselle}</fieldset>;
  return <details className="alert-gruppo"><summary>{nome}: {scelte.length ? scelte.join(', ') : 'nessuna preferenza'}</summary>{caselle}</details>;
}

function Destinatari({ org, scelti, cambia, altro, setAltro, errore, aggiungi }) {
  const persone = useDati(`/organizzazioni/${org.slug}/persone`, [org.slug]).dati || [];
  const puo = usePuoScrivere();
  if (!puo) return null;
  const altri = scelti.filter(e => !persone.some(p => p.email === e));
  return (
    <fieldset className="alert-gruppo"><legend className="campo__etichetta">A chi arrivano</legend>
      {persone.length > 0 && <div className="alert-scelte alert-scelte--persone">{persone.map(p => (
        <label key={p.id}><input type="checkbox" checked={scelti.includes(p.email)} onChange={e => cambia(e.target.checked ? [...scelti, p.email] : scelti.filter(x => x !== p.email))} /> <span>{p.nome}<span className="tabella__meta">{p.email}</span></span></label>))}</div>}
      {altri.length > 0 && <ul className="alert-altri">{altri.map(e => <li key={e}><span>{e}</span><button type="button" className="btn btn--testo btn--piccolo" aria-label={`Togli ${e}`} onClick={() => cambia(scelti.filter(x => x !== e))}>Togli</button></li>)}</ul>}
      <div className="alert-aggiungi"><Campo etichetta="Un altro indirizzo email"><input type="email" value={altro} onChange={e => setAltro(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); aggiungi(); } }} aria-invalid={!!errore} autoComplete="off" /></Campo>
        <button type="button" className="btn" disabled={!altro.trim()} onClick={aggiungi}>Aggiungi</button></div>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </fieldset>);
}

function ModuloRicerca({ org, ricerca, onSalvata }) {
  const facette = useDati('/bandi/facette'), io = useIo();
  const [v, setV] = useState(() => ({
    nome: ricerca?.nome || '', q: elenco(ricerca?.filtri.q).join(', '), senza: elenco(ricerca?.filtri.senza).join(', '), ...Object.fromEntries(FILTRI.map(([k]) => [k, elenco(ricerca?.filtri[k])])),
    punteggio_min: ricerca?.punteggio_min ?? 50, destinatari: ricerca?.destinatari || null,
    frequenza: ricerca?.frequenza || 'giornaliera', attiva: ricerca ? ricerca.attiva : true, in_inbox: ricerca ? ricerca.in_inbox : true,
  }));
  const [altro, setAltro] = useState('');
  const [errore, setErrore] = useState('');
  const [erroreEmail, setErroreEmail] = useState('');
  const [invio, setInvio] = useState(false);
  const puo = usePuoScrivere();
  const destinatari = v.destinatari || (io?.utente ? [io.utente.email] : []); // un alert nuovo parte da chi lo crea
  const c = k => ({ name: k, value: v[k], onChange: e => setV({ ...v, [k]: e.target.value }) });
  // Comprende l'indirizzo scritto e non ancora aggiunto: null se non va bene.
  function conAltro() {
    const e = altro.trim().toLowerCase();
    if (!e) return destinatari;
    if (!EMAIL.test(e)) { setErroreEmail('Questo indirizzo non è valido'); return null; }
    setErroreEmail(''); setAltro('');
    const nuovi = [...new Set([...destinatari, e])]; setV(x => ({ ...x, destinatari: nuovi }));
    return nuovi;
  }
  async function salva(e) {
    e.preventDefault();
    if (!v.nome.trim()) { setErrore("Dai un nome all'alert."); return; }
    const a = conAltro(); if (!a) return;
    setInvio(true); setErrore('');
    const dati = { nome: v.nome, filtri: { ...ricerca?.filtri, q: parole(v.q), senza: parole(v.senza), ...Object.fromEntries(FILTRI.map(([k]) => [k, v[k]])) }, punteggio_min: Number(v.punteggio_min), destinatari: a, frequenza: v.frequenza, attiva: v.attiva, in_inbox: v.in_inbox };
    try {
      const r = ricerca ? await api(`/ricerche/${ricerca.id}`, { metodo: 'PATCH', dati }) : await api(`/organizzazioni/${org.slug}/ricerche`, { metodo: 'POST', dati });
      onSalvata(r);
    } catch (err) { setErrore(err.message); } finally { setInvio(false); }
  }
  if (!puo) return ricerca ? ( // sola lettura: i filtri come dati
    <section className="foglio"><h2>{ricerca.nome}</h2>
      <dl className="dl">
        {FILTRI.filter(([k]) => v[k].length).map(([k, nome]) => <Fragment key={k}><dt>{nome}</dt><dd>{v[k].join(', ')}</dd></Fragment>)}
        <dt>Parole</dt><dd>{v.q || 'Nessuna'}</dd>{v.senza && <><dt>Parole da escludere</dt><dd>{v.senza}</dd></>}
        <dt>Punteggio minimo</dt><dd>{v.punteggio_min}</dd><dt>Frequenza</dt><dd>{nomeFreq(v.frequenza)}</dd>
        <dt>Destinatari</dt><dd>{destinatari.join(', ') || 'Nessuno'}</dd><dt>Stato</dt><dd>{v.attiva ? 'Attivo' : 'In pausa'}</dd>
      </dl>
    </section>) : null;
  const voci = k => {
    const l = facette.dati?.[k] || [];
    if (k !== 'azione') return l;
    return l.filter(f => !v.programma.length || v.programma.includes(f.programma)).sort((x, y) => /^KA/.test(y.v) - /^KA/.test(x.v) || x.v.localeCompare(y.v));
  };
  return (
    <form className="foglio alert-modulo" onSubmit={salva} noValidate>
      <h2>{ricerca ? "Modifica l'alert" : 'Nuovo alert'}</h2>
      <Campo etichetta="Nome" aiuto="Per esempio: Erasmus+ per adulti"><input {...c('nome')} aria-invalid={!!errore && !v.nome.trim()} /></Campo>
      {FILTRI.map(([k, nome], i) => <Scelte key={k} nome={nome} aperto={i === 0} voci={voci(k)} scelte={v[k]} cambia={l => setV({ ...v, [k]: l })} />)}
      <div className="griglia-campi">
        <Campo etichetta="Parole da cercare" aiuto="Nel titolo o nella descrizione, separate da virgola: ne basta una"><input {...c('q')} /></Campo>
        <Campo etichetta="Parole da escludere" aiuto="I bandi che ne contengono una non arrivano"><input {...c('senza')} /></Campo>
        <Campo etichetta="Punteggio minimo" aiuto={`Da 0 a 100, quanto il bando è adatto a ${org.nome}. Con 0 arrivano tutti.`}><input {...c('punteggio_min')} type="number" min="0" max="100" step="5" /></Campo>
        <Campo etichetta="Frequenza"><select {...c('frequenza')}>{FREQUENZE.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
      </div>
      <Destinatari org={org} scelti={destinatari} cambia={l => setV({ ...v, destinatari: l })} altro={altro} setAltro={x => { setAltro(x); setErroreEmail(''); }} errore={erroreEmail} aggiungi={conAltro} />
      <label className="alert-spunta"><input type="checkbox" checked={v.in_inbox} onChange={e => setV({ ...v, in_inbox: e.target.checked })} /> Anche tra i messaggi di Jazz, nell'Inbox di chi lavora a {org.nome}</label>
      <label className="alert-spunta"><input type="checkbox" checked={v.attiva} onChange={e => setV({ ...v, attiva: e.target.checked })} /> Attivo</label>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button type="submit" className="btn btn--primario" disabled={invio} aria-busy={invio}>{invio ? 'Salvo…' : ricerca ? 'Salva le modifiche' : "Crea l'alert"}</button>
    </form>);
}

function Prova({ id, email }) {
  const [a, setA] = useState('');
  const [esito, setEsito] = useState(null);
  const [invio, setInvio] = useState(false);
  const puo = usePuoScrivere();
  async function manda(e) {
    e.preventDefault();
    setInvio(true); setEsito(null);
    try { const r = await api(`/ricerche/${id}/prova`, { metodo: 'POST', dati: { email: a } }); setEsito({ ok: `Prova mandata a ${a} con ${r.bandi} bandi.` }); }
    catch (err) { setEsito({ errore: err.message }); } finally { setInvio(false); }
  }
  if (!puo) return null;
  return (
    <form className="alert-prova" onSubmit={manda}>
      <Campo etichetta="Manda una prova a" aiuto={email ? 'Arrivano i bandi migliori di questo alert, anche quelli già mandati.' : 'Serve l\'SMTP nel file .env.'}>
        <input type="email" value={a} onChange={e => setA(e.target.value)} autoComplete="email" disabled={!email} />
      </Campo>
      <button type="submit" className="btn" disabled={!email || invio || !a} aria-busy={invio}>{invio ? 'Mando…' : 'Manda una prova'}</button>
      {esito?.ok && <p role="status">{esito.ok}</p>}
      {esito?.errore && <p className="errore-campo" role="alert">{esito.errore}</p>}
    </form>);
}

function Dettaglio({ org, id, ricaricaElenco }) {
  const ricerca = useDati(`/ricerche/${id}`, [id]);
  const anteprima = useDati(`/ricerche/${id}/anteprima`, [id]);
  const invii = useDati(`/ricerche/${id}/invii`, [id]);
  const [giro, setGiro] = useState(null);
  async function elimina(r) {
    if (!confirm(`Eliminare l'alert "${r.nome}" e il suo storico degli invii?`)) return;
    await api(`/ricerche/${r.id}`, { metodo: 'DELETE' });
    ricaricaElenco(); impostaParametro('ricerca', '');
  }
  async function controlla() {
    setGiro('…');
    try { setGiro((await api(`/ricerche/${id}/giro`, { metodo: 'POST' })).esito); } catch (e) { setGiro(e.message); }
    ricerca.ricarica(); invii.ricarica(); anteprima.ricarica(); ricaricaElenco();
  }
  return (
    <Stati stato={ricerca} vuoto={<p>Alert non trovato.</p>}>
      {r => <div className="alert-dettaglio">
        <ModuloRicerca key={r.id + r.nome + r.frequenza} org={org} ricerca={r} onSalvata={() => { ricerca.ricarica(); anteprima.ricarica(); ricaricaElenco(); }} />

        <section className="foglio" aria-labelledby="titolo-anteprima">
          <div className="alert-riga">
            <h2 id="titolo-anteprima">Prossimo digest</h2>
            <Scrive><div className="tags">
              <button type="button" className="btn btn--piccolo" onClick={controlla} disabled={giro === '…'} aria-busy={giro === '…'}>Controlla adesso</button>
              <button type="button" className="btn btn--testo btn--piccolo" onClick={() => elimina(r)}>Elimina l'alert</button>
            </div></Scrive>
          </div>
          {(giro || r.esito) && <p className="conta" role="status">{giro && giro !== '…' ? giro : `Ultimo controllo ${dataBreve(r.ultimo_giro)}: ${tr(r.esito)}`}</p>}
          <Stati stato={anteprima} righe={3} vuoto={<p>Anteprima non disponibile.</p>}>
            {a => <>
              {!a.email && <div className="avviso" role="status"><p><strong>Email non configurata.</strong> Il digest non parte finché non aggiungi <code>SMTP_HOST</code>, <code>SMTP_USER</code>, <code>SMTP_PASS</code> e <code>SMTP_FROM</code> nel file <code>.env</code>. Qui sotto vedi cosa arriverebbe.</p></div>}
              <p className="conta">{a.bandi ? `${a.bandi} bandi non ancora mandati superano la soglia` : 'Nessun bando nuovo da mandare: arriverà con la prossima raccolta.'}</p>
              {a.bandi > 0 && <iframe className="alert-anteprima" title="Anteprima dell'email" srcDoc={a.html} sandbox="" />}
              <Prova id={r.id} email={a.email} />
            </>}
          </Stati>
        </section>

        <section className="foglio" aria-labelledby="titolo-invii">
          <h2 id="titolo-invii">Storico degli invii</h2>
          <Stati stato={invii} righe={3} vuoto={<p>Nessun bando mandato finora. Ogni bando parte una volta sola per alert.</p>}>
            {l => <table className="tabella">
              <thead><tr><th>Mandato il</th><th>Bando</th><th>Scadenza</th></tr></thead>
              <tbody>{l.map(i => <tr key={i.bando_id}><td>{dataBreve(i.data)}</td><td><Link a={'/bandi/' + encodeURIComponent(i.bando_id)}>{i.titolo || i.bando_id}</Link></td><td><Etichetta data={i.scadenza} compatta /></td></tr>)}</tbody>
            </table>}
          </Stati>
        </section>
      </div>}
    </Stati>);
}

function Ricerche({ org }) {
  const { parametri } = usePercorso();
  const scelta = parametri.get('ricerca');
  const elenco = useDati(`/organizzazioni/${org.slug}/ricerche`, [org.slug]);
  const nuova = () => impostaParametro('ricerca', 'nuova');
  return (
    <div className="alert-ricerche">
      <div>
        <div className="alert-riga"><h2>Alert di {org.nome}</h2><Scrive><button type="button" className="btn btn--primario btn--piccolo" onClick={nuova}>Nuovo alert</button></Scrive></div>
        <Stati stato={elenco} righe={3} vuoto={<>
          <p>Nessun alert. Scegli i tipi di bando, gli indirizzi a cui mandarli e quando: subito, ogni giorno o ogni settimana.</p>
          <Scrive><button type="button" className="btn btn--primario" onClick={nuova}>Crea il primo alert</button></Scrive></>}>
          {l => <ul className="alert-elenco">{l.map(x => (
            <li key={x.id}>
              <Link a={`/alert?vista=ricerche&ricerca=${x.id}`} aria-current={String(x.id) === scelta ? 'true' : undefined} className="alert-voce">
                <span className="alert-voce__nome">{x.nome}{!x.attiva && <span className="tag">In pausa</span>}</span>
                <span className="tabella__meta">{riassunto(x.filtri)}</span>
                <span className="tabella__meta">{nomeFreq(x.frequenza)}, a {x.destinatari.join(', ') || 'nessun indirizzo'}</span>
                <span className="tabella__meta">{x.inviati ? `${x.inviati} bandi mandati` : 'Ancora nessun invio'}{x.ultimo_invio ? `, l'ultimo il ${dataBreve(x.ultimo_invio.slice(0, 10))}` : ''}</span>
              </Link>
            </li>))}</ul>}
        </Stati>
      </div>
      <div>
        {scelta === 'nuova'
          ? <ModuloRicerca org={org} onSalvata={r => { elenco.ricarica(); vai(`/alert?vista=ricerche&ricerca=${r.id}`, { sostituisci: true }); }} />
          : scelta ? <Dettaglio key={scelta} org={org} id={scelta} ricaricaElenco={elenco.ricarica} />
          : elenco.dati?.length ? <div className="vuoto"><p>Scegli un alert a sinistra per cambiarlo, vedere cosa arriverà e mandare una prova.</p></div> : null}
      </div>
    </div>);
}

export default function Alert() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const vista = parametri.get('vista') === 'ricerche' || parametri.get('ricerca') ? 'ricerche' : 'adatti';
  if (!org) return (<>
    <Testata titolo="Alert" />
    <div className="vuoto"><p>Gli alert lavorano per un'organizzazione: aggiungine una per vedere i bandi adatti e ricevere quelli nuovi.</p>
      <Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></div>
  </>);
  return (
    <>
      <Testata titolo="Alert" sotto="I bandi adatti all'organizzazione, e i tuoi alert: quali bandi, a quali indirizzi, quando."
        azioni={vista === 'adatti' && <Scrive><Link a="/alert?vista=ricerche&ricerca=nuova" className="btn btn--primario">Nuovo alert</Link></Scrive>} />
      <div className="schede" role="tablist" aria-label="Vista">
        <button type="button" role="tab" className="scheda" aria-selected={vista === 'adatti'} onClick={() => vai('/alert', { sostituisci: true })}>Bandi adatti a {org.nome}</button>
        <button type="button" role="tab" className="scheda" aria-selected={vista === 'ricerche'} onClick={() => impostaParametro('vista', 'ricerche')}>I tuoi alert</button>
      </div>
      {vista === 'ricerche' ? <Ricerche org={org} /> : <Adatti org={org} />}
    </>);
}
