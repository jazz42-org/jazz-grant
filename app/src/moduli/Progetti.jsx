import { Fragment, useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, Stati, Etichetta, Testata, Campo, Logo, useOrg, euro, usePuoScrivere, Scrive, dataBreve, oggiISO } from '../ui.jsx';
import { ComeFunziona } from './Rendiconto.jsx';
import '../styles/progetti.css';

const STATI = { idea: 'Idea', scrittura: 'In scrittura', inviato: 'Inviato', approvato: 'Approvato', respinto: 'Respinto', chiuso: 'Chiuso' };
const LINGUE = { en: 'Inglese', it: 'Italiano' };

// Righe modificabili (work package, partner, flussi): una tabella di campi con aggiungi e togli.
function Righe({ righe, campi, onChange, aggiungi = 'Aggiungi una riga', nome }) {
  const cambia = (i, k, v) => onChange(righe.map((r, j) => (j === i ? { ...r, [k]: v } : r)));
  const puo = usePuoScrivere();
  if (!puo) return righe.length ? ( // sola lettura: i valori, niente pulsanti
    <table className="tabella righe__tabella">
      <thead><tr>{campi.map(c => <th key={c.k}>{c.nome}</th>)}</tr></thead>
      <tbody>{righe.map((r, i) => <tr key={i}>{campi.map(c => <td key={c.k}>{c.tipo === 'si' ? (r[c.k] ? 'Sì' : 'No') : String(r[c.k] ?? '')}</td>)}</tr>)}</tbody>
    </table>) : <p className="conta">Nessuna riga.</p>;
  return (
    <div className="righe">
      {righe.length > 0 && (
        <table className="tabella righe__tabella">
          <thead><tr>{campi.map(c => <th key={c.k}>{c.nome}</th>)}<th><span className="visually-hidden">Azioni</span></th></tr></thead>
          <tbody>{righe.map((r, i) => (
            <tr key={i}>
              {campi.map(c => (
                <td key={c.k}>
                  {c.tipo === 'si' ? <input type="checkbox" aria-label={c.nome} checked={Boolean(r[c.k])} onChange={e => cambia(i, c.k, e.target.checked)} />
                    : c.opzioni ? <select aria-label={c.nome} value={r[c.k] || ''} onChange={e => cambia(i, c.k, e.target.value)}><option value="">Scegli</option>{c.opzioni.map(o => <option key={o} value={o}>{tr(o)}</option>)}</select>
                    : <input aria-label={c.nome} type={c.tipo || 'text'} min={c.tipo === 'number' ? 0 : undefined} value={r[c.k] ?? ''}
                      onChange={e => cambia(i, c.k, c.tipo === 'number' ? (e.target.value === '' ? '' : +e.target.value) : e.target.value)} />}
                </td>))}
              <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => onChange(righe.filter((_, j) => j !== i))}>Togli<span className="visually-hidden"> la riga {i + 1} di {nome}</span></button></td>
            </tr>))}</tbody>
        </table>)}
      <button type="button" className="btn btn--piccolo" onClick={() => onChange([...righe, {}])}>{aggiungi}</button>
    </div>);
}

// A che punto è un progetto, in parole. Si legge dallo stato e dalle date.
function fase(p) {
  const { inizio, fine } = p.dati, oggi = oggiISO();
  if (p.stato === 'inviato') return 'Inviato, in attesa dell\'esito';
  if (p.stato === 'chiuso') return fine ? `Finito il ${dataBreve(fine)}` : 'Finito';
  if (p.stato !== 'approvato') return STATI[p.stato] || p.stato;
  if (inizio > oggi) return `Approvato, parte il ${dataBreve(inizio)}`;
  if (fine && fine < oggi) return `Finito il ${dataBreve(fine)}, da rendicontare`;
  return fine ? `In corso fino al ${dataBreve(fine)}` : 'Approvato, data di fine da scrivere';
}
const passato = p => ['chiuso', 'respinto'].includes(p.stato);

function Tabella({ lista, slug }) {
  const { scegli } = useOrg();
  return (
    <table className="tabella">
      <thead><tr><th>Progetto</th><th>A che punto è</th><th>Prossima scadenza</th><th>Rendiconto</th></tr></thead>
      <tbody>{lista.map(p => (
        <tr key={p.id}>
          <td><Link a={'/progetti/' + p.id} onClickCapture={() => scegli(slug)}>{p.acronimo || p.titolo}</Link><span className="tabella__meta">{[p.azione, p.acronimo && p.titolo, p.dati.ruolo].filter(Boolean).join(', ')}</span></td>
          <td>{fase(p)}</td>
          <td>{p.prossima ? <><Etichetta data={p.prossima.data} ora={p.prossima.ora} compatta /><span className="tabella__meta">{p.prossima.titolo}</span></> : <span className="etichetta etichetta--muta">Nessuna</span>}</td>
          <td>{p.rendiconto ? <Link a={'/rendiconto/' + p.rendiconto.id} onClickCapture={() => scegli(slug)}>{p.rendiconto.stato === 'chiuso' ? 'Chiuso' : 'In corso'}</Link> : p.stato === 'approvato' ? 'Da avviare' : ''}</td>
        </tr>))}</tbody>
    </table>);
}

// Progetti citati nei documenti con il codice ufficiale ma non registrati: un clic li compila dai documenti.
function Trovati({ lista, ricarica }) {
  const [lavoro, setLavoro] = useState('');
  const [msg, setMsg] = useState(null);
  const puo = usePuoScrivere();
  if (!puo) return null;
  if (!lista.length && !msg) return null;
  async function fai(x, ignora, forza) {
    if (ignora && !confirm(`Il progetto ${x.codice} non è di ${x.org}? Verrà eliminato da questo elenco e non tornerà. I documenti restano nella Memoria. Confermi?`)) return;
    setLavoro(x.codice + x.slug); setMsg(null);
    try {
      const r = await api('/progetti/trovati', { metodo: 'POST', dati: { org: x.slug, codice: x.codice, ignora, forza } });
      setMsg(r.partecipa === false ? { testo: `Dai documenti ${x.org} non risulta tra i partner di ${x.codice}: sembra solo citato.`, dubbio: x } : r.id ? { testo: 'Fatto: il progetto è nell\'elenco, tra i passati se è già finito. Controlla date e partner.', id: r.id } : null);
      ricarica();
    } catch (e) { setMsg({ errore: e.message }); }
    setLavoro('');
  }
  return (
    <section className="sezione">
      <h2>Trovati nella memoria</h2>
      <p className="conta">I documenti citano questi progetti con il loro codice ufficiale, ma qui non sono registrati. "Registra" legge i documenti, compila la scheda e mette il progetto nell'elenco qui sopra; se è già finito, tra i progetti passati.</p>
      {msg && <p className={msg.errore ? 'errore-campo' : 'conta'} role={msg.errore ? 'alert' : 'status'}>{msg.errore || msg.testo}{msg.id && <> <Link a={'/progetti/' + msg.id}>Apri la scheda</Link></>}{msg.dubbio && <> <button type="button" className="btn btn--piccolo" disabled={!!lavoro} onClick={() => fai(msg.dubbio, false, true)}>È nostro, registralo</button></>}</p>}
      <ul className="trovati">{lista.map(x => (
        <li key={x.codice + x.slug}><div><span className="trovati__codice">{x.codice}</span> <span className="tag">{x.org}</span><span className="tabella__meta">{x.documenti} documenti: {x.titoli.join('; ')}</span></div>
          <span className="trovati__azioni"><button type="button" className="btn btn--piccolo" disabled={!!lavoro} aria-busy={lavoro === x.codice + x.slug} onClick={() => fai(x)}>{lavoro === x.codice + x.slug ? 'Leggo i documenti…' : 'Registra'}</button>
            <button type="button" className="btn btn--pericolo btn--piccolo" disabled={!!lavoro} onClick={() => fai(x, true)}>Non è nostro</button></span></li>))}</ul>
    </section>);
}

function Elenco() {
  const { org, elenco } = useOrg();
  const { parametri } = usePercorso();
  const stato = parametri.get('stato') || '';
  const lista = useDati(org ? '/progetti' + (stato ? '?stato=' + stato : '') : null, [org?.id, stato]);
  const trovati = useDati(org ? '/progetti/trovati' : null);
  const enti = elenco.dati || [];
  return (
    <>
      <Testata titolo="Progetti" sotto={enti.length > 1 ? 'I progetti di tutte le organizzazioni: a che punto sono e cosa scade.' : org && `I progetti di ${org.nome}: a che punto sono e cosa scade.`}
        azioni={org && <Scrive><Link a="/progetti/nuovo" className="btn btn--primario">Nuovo progetto</Link></Scrive>} />
      {org && (
        <form className="vassoio" onSubmit={e => e.preventDefault()}>
          <Campo etichetta="Stato">
            <select value={stato} onChange={e => impostaParametro('stato', e.target.value)}>
              <option value="">Tutti</option>
              {Object.entries(STATI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </Campo>
        </form>)}
      <Stati stato={lista} vuoto={!org ? <>
        <p>I progetti appartengono a un'organizzazione: aggiungine una per cominciare.</p>
        <Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></> : <>
        <p>{stato ? 'Nessun progetto in questo stato.' : 'Qui compaiono i progetti. Si parte da un bando: apri la sua scheda e scegli "Prepara una candidatura", oppure crea un progetto a mano.'}</p>
        <div className="testata__azioni"><Link a="/bandi" className="btn btn--primario">Scegli un bando</Link><Scrive><Link a="/progetti/nuovo" className="btn">Progetto senza bando</Link></Scrive></div></>}>
        {tutti => enti.map(o => {
          const suoi = tutti.filter(p => p.org_slug === o.slug), vivi = suoi.filter(p => stato || !passato(p)), vecchi = suoi.filter(p => !vivi.includes(p));
          if (!suoi.length && stato) return null;
          return (
            <section key={o.slug} className="sezione progetti-ente">
              <h2><Logo org={o} className="logo--titolo" />{o.nome}</h2>
              {vivi.length ? <Tabella lista={vivi} slug={o.slug} /> : <p className="conta">Nessun progetto aperto.</p>}
              {vecchi.length > 0 && <details className="progetti-passati"><summary>{vecchi.length === 1 ? 'Un progetto passato' : `${vecchi.length} progetti passati`}</summary><Tabella lista={vecchi} slug={o.slug} /></details>}
            </section>);
        })}
      </Stati>
      {trovati.dati && !stato && <Trovati lista={trovati.dati} ricarica={() => { trovati.ricarica(); lista.ricarica(); }} />}
    </>);
}

// Cosa fare adesso, una cosa sola: dipende dallo stato del progetto.
function ProssimoPasso({ p }) {
  const puo = usePuoScrivere();
  const manca = [!p.dati.inizio && tr('inizio'), !p.dati.fine && tr('fine')].filter(Boolean).join(' ' + tr('e') + ' ');
  const [testo, a, nome] = ['idea', 'scrittura'].includes(p.stato) ? ['Scrivi le sezioni della candidatura. Quando sono pronte, "Valutazione e problemi" dice cosa manca.', '?scheda=scrittura', 'Vai alla scrittura']
    : p.stato === 'inviato' ? ['La candidatura è partita. Quando arriva l\'esito, cambia lo stato qui in alto.']
      : p.rendiconto ? ['Il rendiconto è avviato: aggiungi attività e prove man mano che si fanno.', '/rendiconto/' + p.rendiconto.id, 'Apri il rendiconto']
        : p.stato === 'approvato' ? manca ? [`Scrivi la data di ${manca} del progetto: sta nella convenzione.`, '?scheda=dati', 'Completa i dati'] : ['Avvia il rendiconto: così le scadenze dei report entrano nel calendario.', '/rendiconto/nuovo?progetto=' + p.id, 'Avvia il rendiconto']
          : ['Niente da fare: il progetto è finito.'];
  return <div className="passo"><p><strong>Prossimo passo.</strong> {testo}</p>{puo && a && <Link a={a[0] === '?' ? `/progetti/${p.id}${a}` : a} className="btn btn--primario">{nome}</Link>}</div>;
}

function Panoramica({ p }) {
  const d = p.dati, aperte = p.scadenze.filter(s => !s.fatta);
  const righe = [['Organizzazione', p.org], ['Azione', [p.azione, p.modulo?.nome].filter(Boolean).join(' ')], ['Codice', d.codice], ['Ruolo', d.ruolo && d.ruolo[0].toUpperCase() + d.ruolo.slice(1)], ['Inizio', dataBreve(d.inizio)], ['Fine', dataBreve(d.fine)]];
  return (
    <div className="panoramica">
      <ProssimoPasso p={p} />
      <section className="sezione"><h2>Di cosa parla</h2>
        {d.sintesi ? <p className="panoramica__sintesi">{d.sintesi}</p> : <p className="conta">Nessuna sintesi. Si scrive in "Dati e partner".</p>}</section>
      <section className="sezione"><h2>In breve</h2>
        <dl className="dl">{righe.map(([k, v]) => <Fragment key={k}><dt>{k}</dt><dd>{v || <span className="conta">Da scrivere</span>}</dd></Fragment>)}</dl></section>
      <section className="sezione"><h2>Partner</h2>
        {d.partner?.length ? <ul className="panoramica__lista">{d.partner.map((x, i) => <li key={i}>{x.nome}<span className="tabella__meta">{[x.paese, x.ruolo].filter(Boolean).join(', ')}</span></li>)}</ul> : <p className="conta">Nessun partner. Si aggiungono in "Dati e partner", e da lì entrano anche in "I miei partner".</p>}</section>
      <section className="sezione"><h2>Scadenze</h2>
        {aperte.length ? <ul className="panoramica__lista">{aperte.map(s => <li key={s.id}><Etichetta data={s.data} ora={s.ora} compatta /> {s.titolo}</li>)}</ul> : <p className="conta">Nessuna scadenza aperta per questo progetto.</p>}</section>
      {p.documenti.length > 0 && <section className="sezione"><h2>Documenti nella memoria</h2>
        <ul className="panoramica__lista">{p.documenti.slice(0, 12).map(x => <li key={x.id}><Link a={`/organizzazioni/${p.org_slug}?vista=documenti&doc=${x.id}`}>{x.titolo}</Link></li>)}</ul>
        {p.documenti.length > 12 && <p className="conta">E altri {p.documenti.length - 12}: cerca {p.acronimo || 'il titolo'} nella Memoria.</p>}</section>}
      {['approvato', 'chiuso'].includes(p.stato) && <div className="sezione"><ComeFunziona /></div>}
    </div>);
}

function Nuovo() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const bandoId = parametri.get('bando') || '';
  const proposta = useDati('/progetti/proposta' + (bandoId ? '?bando=' + encodeURIComponent(bandoId) : ''), [bandoId]);
  const moduli = useDati('/progetti/moduli');
  const [f, setF] = useState({ titolo: '', acronimo: '', azione: '', lingua: 'en', scadenza: '' });
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const puo = usePuoScrivere();
  useEffect(() => { if (proposta.dati?.azione) setF(x => ({ ...x, azione: x.azione || proposta.dati.azione })); }, [proposta.dati]);
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) });

  async function crea(e) {
    e.preventDefault();
    if (!f.titolo.trim()) return setErrore('Dai un titolo al progetto.');
    if (!f.azione) return setErrore('Scegli l\'azione Erasmus+.');
    setInvio(true); setErrore('');
    try {
      const { id } = await api('/progetti', { metodo: 'POST', dati: { ...f, org: org.slug, bando_id: bandoId || null } });
      vai(`/progetti/${id}?scheda=scrittura`);
    } catch (err) { setErrore(err.message); setInvio(false); }
  }

  if (!puo) return <><Testata titolo="Progetti" /><div className="vuoto"><p>Hai accesso in sola lettura: i progetti li crea chi lavora sull'organizzazione.</p><Link a="/progetti" className="btn">Torna ai progetti</Link></div></>;
  if (!org) return <><Testata titolo="Nuovo progetto" /><div className="vuoto"><p>Serve prima un'organizzazione.</p><Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></div></>;
  return (
    <>
      <p><Link a="/progetti" className="btn btn--testo">Tutti i progetti</Link></p>
      <Testata titolo="Nuovo progetto" sotto={`Per ${org.nome}. Le sezioni del modulo e i criteri arrivano dall'azione scelta.`} />
      <Stati stato={proposta} vuoto={<p>Bando non trovato.</p>} righe={3}>
        {({ bando, azione }) => (
          <form className="foglio progetti-nuovo" onSubmit={crea} noValidate>
            {bando && (
              <div className="progetti-nuovo__bando">
                <p className="campo__etichetta">Bando</p>
                <p><Link a={'/bandi/' + encodeURIComponent(bando.id)}>{bando.titolo}</Link></p>
                <Etichetta data={bando.scadenza} ora={bando.scadenza_ora} chi={bando.ente} />
                {!azione && <p className="campo__aiuto">Non riconosco l'azione da questo bando: sceglila a mano.</p>}
              </div>)}
            <div className="griglia-campi">
              <Campo etichetta="Titolo del progetto"><input required aria-invalid={errore && !f.titolo.trim() ? 'true' : undefined} {...campo('titolo')} /></Campo>
              <Campo etichetta="Acronimo" aiuto="Facoltativo"><input {...campo('acronimo')} /></Campo>
              <Campo etichetta="Azione" aiuto={azione ? 'Dedotta dal bando' : undefined}>
                <select {...campo('azione')}>
                  <option value="">Scegli</option>
                  {(moduli.dati?.azioni || []).map(a => <option key={a.azione} value={a.azione}>{a.azione} {a.nome}</option>)}
                </select>
              </Campo>
              <Campo etichetta="Lingua della candidatura" aiuto="Di solito inglese">
                <select {...campo('lingua')}>{Object.entries(LINGUE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </Campo>
              {!bando && <Campo etichetta="Scadenza di candidatura" aiuto="Va nel calendario dell'organizzazione"><input type="date" {...campo('scadenza')} /></Campo>}
            </div>
            {errore && <p className="errore-campo" role="alert">{errore}</p>}
            <button type="submit" className="btn btn--primario" disabled={invio} aria-busy={invio}>{invio ? 'Creo…' : 'Crea il progetto'}</button>
          </form>)}
      </Stati>
    </>);
}

const statoSezione = s => (!s?.testo?.trim() ? 'vuota' : s.stato === 'rivista' ? 'rivista' : 'bozza');

function Scrittura({ p, ricarica, chiave }) {
  const sez = p.modulo.sezioni.find(s => s.chiave === chiave) || p.modulo.sezioni[0];
  const salvata = p.sezioni[sez.chiave];
  const [testo, setTesto] = useState(salvata?.testo || '');
  const [prima, setPrima] = useState(null);      // il testo prima di una proposta AI, per annullarla
  const [traduzione, setTraduzione] = useState('');
  const [msg, setMsg] = useState(null);
  const [lavoro, setLavoro] = useState('');
  useEffect(() => { setTesto(p.sezioni[sez.chiave]?.testo || ''); setPrima(null); setTraduzione(''); setMsg(null); }, [sez.chiave]);
  const limite = p.dati.limiti?.[sez.chiave] ?? sez.limite ?? null;
  const modificata = testo !== (salvata?.testo || '');
  const puo = usePuoScrivere();

  function scegli(k) {
    if (k === sez.chiave) return;
    if (modificata && !confirm('Hai modifiche non salvate in questa sezione. Le lasci?')) return;
    impostaParametro('sezione', k);
  }
  async function salva(stato) {
    setLavoro('salva'); setMsg(null);
    try { await api(`/progetti/${p.id}/sezioni/${sez.chiave}`, { metodo: 'PUT', dati: { testo, stato } }); setPrima(null); ricarica(); setMsg({ ok: stato === 'rivista' ? 'Salvata e segnata come rivista.' : 'Salvata.' }); }
    catch (e) { setMsg({ errore: e.message }); } finally { setLavoro(''); }
  }
  async function ai(azione) {
    setLavoro(azione); setMsg(null);
    try {
      const r = await api(`/progetti/${p.id}/sezioni/${sez.chiave}/ai`, { metodo: 'POST', dati: { azione, testo } });
      if (azione === 'traduci') setTraduzione(r.testo);
      else { setPrima(testo); setTesto(r.testo); setMsg({ ok: 'Proposta dell\'AI nel riquadro: rileggila e salva, oppure annulla.' + (r.avviso ? ' ' + r.avviso : '') }); }
    } catch (e) { setMsg({ errore: e.message }); } finally { setLavoro(''); }
  }
  async function impostaLimite(v) {
    try { await api('/progetti/' + p.id, { metodo: 'PATCH', dati: { dati: { limiti: { ...p.dati.limiti, [sez.chiave]: v ? +v : null } } } }); ricarica(); }
    catch (e) { setMsg({ errore: e.message }); }
  }

  return (
    <div className="editor">
      <nav aria-label="Sezioni del modulo">
        <ol className="editor__sezioni">
          {p.modulo.sezioni.map(s => {
            const st = statoSezione(p.sezioni[s.chiave]);
            return (
              <li key={s.chiave}>
                <button type="button" className="editor__voce" aria-current={s.chiave === sez.chiave ? 'true' : undefined} onClick={() => scegli(s.chiave)}>
                  <span>{s.titolo}</span>
                  <span className={'tag' + (st === 'rivista' ? ' tag--attivo' : '') + (st === 'vuota' ? ' tag--muto' : '')}>{st}</span>
                </button>
              </li>);
          })}
        </ol>
      </nav>
      <section className="foglio editor__foglio" aria-labelledby="sezione-titolo">
        <h2 id="sezione-titolo">{sez.titolo}</h2>
        <p className="tabella__meta">{sez.titolo_en}{sez.criterio ? `, criterio: ${p.modulo.criteri.find(c => c.chiave === sez.criterio)?.titolo}` : ''}</p>
        {sez.domande.length > 0 && (
          <details className="editor__domande" open={!testo.trim()}>
            <summary>Domande guida ({sez.domande.length})</summary>
            <ul>{sez.domande.map((q, i) => <li key={i}>{q}</li>)}</ul>
          </details>)}
        {!puo ? <div className="prosa" lang={p.lingua}>{testo.trim() ? testo.split(/\n{2,}/).map((x, i) => <p key={i}>{x}</p>) : <p className="conta">Sezione non ancora scritta.</p>}</div> : <label className="campo">
          <span className="campo__etichetta">Testo ({LINGUE[p.lingua]})</span>
          <textarea className="editor__testo" value={testo} onChange={e => setTesto(e.target.value)} lang={p.lingua}
            aria-invalid={limite && testo.length > limite ? 'true' : undefined} aria-describedby="conta-car" />
        </label>}
        {(puo || testo.trim()) && <div className="editor__riga">
          <p id="conta-car" className={'conta-car' + (limite && testo.length > limite ? ' conta-car--oltre' : '')}>
            {testo.length} caratteri{limite ? ` su ${limite}` : ', nessun limite impostato'}{modificata ? ', non salvato' : ''}
          </p>
          <Scrive><label className="editor__limite">
            <span>Limite</span>
            <input type="number" min="0" step="100" defaultValue={limite ?? ''} key={sez.chiave + limite} onBlur={e => e.target.value != (limite ?? '') && impostaLimite(e.target.value)} aria-describedby="aiuto-limite" />
          </label></Scrive>
        </div>}
        <Scrive><p id="aiuto-limite" className="campo__aiuto">Il limite di caratteri del modulo ufficiale non è nel riferimento: copialo dal modulo web.</p>
        <div className="testata__azioni">
          <button type="button" className="btn btn--primario" onClick={() => salva('bozza')} disabled={!!lavoro} aria-busy={lavoro === 'salva'}>Salva</button>
          <button type="button" className="btn" onClick={() => salva('rivista')} disabled={!!lavoro || !testo.trim()}>Salva come rivista</button>
          {prima != null && <button type="button" className="btn btn--testo" onClick={() => { setTesto(prima); setPrima(null); setMsg(null); }}>Annulla la proposta</button>}
        </div>
        <div className="editor__ai" role="group" aria-label="Scrittura con l'AI">
          {[['bozza', 'Scrivi bozza'], ['migliora', 'Migliora'], ['accorcia', 'Accorcia al limite'], ['traduci', 'Traduci in italiano per rileggere']].map(([k, nome]) => (
            <button key={k} type="button" className="btn btn--piccolo" onClick={() => ai(k)} disabled={!!lavoro} aria-busy={lavoro === k}>{lavoro === k ? 'Scrivo…' : nome}</button>))}
        </div></Scrive>
        {msg?.errore && <div className="avviso" role="alert"><p>{msg.errore}</p></div>}
        {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
        {traduzione && (
          <div className="editor__traduzione">
            <h3>Traduzione per rileggere</h3>
            <div className="prosa">{traduzione.split(/\n{2,}/).map((x, i) => <p key={i}>{x}</p>)}</div>
            <button type="button" className="btn btn--testo btn--piccolo" onClick={() => setTraduzione('')}>Chiudi la traduzione</button>
          </div>)}
        {salvata?.versioni?.length > 0 && (
          <details className="editor__versioni">
            <summary>Versioni precedenti ({salvata.versioni.length})</summary>
            <ol>{salvata.versioni.map((v, i) => (
              <li key={i}>
                <span className="tabella__meta">{v.data}, {v.testo.length} caratteri</span>
                <p>{v.testo.slice(0, 220)}{v.testo.length > 220 ? '…' : ''}</p>
                {puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => { setPrima(testo); setTesto(v.testo); }}>Rimetti nel riquadro</button>}
              </li>))}</ol>
          </details>)}
      </section>
    </div>);
}

function Valutazione({ p, ricarica }) {
  const [lavoro, setLavoro] = useState(false);
  const [errore, setErrore] = useState('');
  const v = p.valutazione;
  const puo = usePuoScrivere();
  async function valuta() {
    setLavoro(true); setErrore('');
    try { await api(`/progetti/${p.id}/valuta`, { metodo: 'POST' }); ricarica(); } catch (e) { setErrore(e.message); } finally { setLavoro(false); }
  }
  const apriSezione = k => { impostaParametro('scheda', 'scrittura'); impostaParametro('sezione', k); };
  const titoloSez = k => p.modulo.sezioni.find(s => s.chiave === k)?.titolo;
  const pulsante = puo && <button type="button" className="btn btn--primario" onClick={valuta} disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Valuto…' : v ? 'Valuta di nuovo' : 'Valuta adesso'}</button>;
  if (!v) return <div className="vuoto"><p>Il valutatore controlla sezioni vuote, limiti, durata, partner e budget e, con l'AI attiva, dà un punteggio simulato per criterio con le soglie della Guida 2027.</p>{pulsante}{errore && <p className="errore-campo" role="alert">{errore}</p>}</div>;
  const ai = v.ai;
  return (
    <div className="valutazione">
      <div className="testata__azioni">{pulsante}<span className="conta">Ultima valutazione: {v.data}</span></div>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      {v.ai_errore && <p className="avviso" role="status">{v.ai_errore}</p>}
      <section className="sezione">
        <h2>Punteggio per criterio</h2>
        <p className="conta">Soglia totale {p.modulo.soglia_totale} su 100{ai?.totale != null ? `: punteggio simulato ${ai.totale}, ${ai.sopra_soglia ? 'sopra tutte le soglie' : 'sotto almeno una soglia'}` : ''}.</p>
        <table className="tabella">
          <thead><tr><th>Criterio</th><th className="num">Simulato</th><th className="num">Minimo</th><th className="num">Massimo</th><th>Sezioni scritte</th></tr></thead>
          <tbody>{v.criteri.map(c => {
            const a = ai?.criteri.find(x => x.chiave === c.chiave);
            return (
              <tr key={c.chiave}>
                <td>{c.titolo}
                  {a?.punteggio != null && <span className="barra-punti" aria-hidden="true"><span style={{ inlineSize: `${a.punteggio / c.max * 100}%` }} className={a.sopra_soglia ? '' : 'sotto'} /><i style={{ insetInlineStart: `${c.minimo / c.max * 100}%` }} /></span>}
                </td>
                <td className="num">{a?.punteggio ?? 'senza AI'}</td>
                <td className="num">{c.minimo}</td>
                <td className="num">{c.max}</td>
                <td>{c.scritte} su {c.sezioni}</td>
              </tr>);
          })}</tbody>
        </table>
      </section>
      {ai && (
        <div className="due-colonne sezione">
          <section>
            <h2>Cosa segnalerebbe un valutatore</h2>
            {ai.criteri.filter(c => c.segnalazioni.length || c.forza).map(c => (
              <div key={c.chiave} className="valutazione__criterio">
                <h3>{p.modulo.criteri.find(x => x.chiave === c.chiave)?.titolo}</h3>
                {c.forza && <p><strong>Punto di forza:</strong> {c.forza}</p>}
                <ul>{c.segnalazioni.map((s, i) => <li key={i}>{s}</li>)}</ul>
              </div>))}
          </section>
          <section>
            <h2>Cosa alzerebbe il punteggio</h2>
            {ai.miglioramenti.length ? <ol className="valutazione__mosse">{ai.miglioramenti.map((m, i) => (
              <li key={i}><span className="tag tag--attivo">+{m.guadagno}</span> {m.azione}
                {m.sezione && <> <button type="button" className="btn btn--testo btn--piccolo" onClick={() => apriSezione(m.sezione)}>Apri {titoloSez(m.sezione)}</button></>}</li>))}</ol>
              : <p className="conta">Nessun suggerimento.</p>}
          </section>
        </div>)}
      <section className="sezione">
        <h2>Problemi ({v.problemi.length})</h2>
        {v.problemi.length === 0 ? <p className="conta">Nessun problema trovato dai controlli.</p> : (
          <ul className="problemi">{v.problemi.map((x, i) => (
            <li key={i} className={'problemi__voce problemi__voce--' + x.gravita}>
              <span className="tag">{x.gravita === 'blocca' ? 'da risolvere' : 'da controllare'}</span>
              <span>{x.testo}</span>
              {x.sezione && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => apriSezione(x.sezione)}>Vai alla sezione</button>}
            </li>))}</ul>)}
      </section>
    </div>);
}

const Problemi = ({ lista }) => lista?.length > 0 && <ul className="problemi">{lista.map((t, i) => <li key={i} className="problemi__voce problemi__voce--blocca"><span className="tag">da risolvere</span><span>{t}</span></li>)}</ul>;
const percento = q => (q != null ? q.toLocaleString(locale) + '%' : '');

function Budget({ p, ricarica, paesi, calcolatore }) {
  const [b, setB] = useState(() => p.dati.budget || {});
  const [msg, setMsg] = useState(null);
  const regole = p.modulo.budget;
  const calc = p.budget;
  const puo = usePuoScrivere();
  async function salva(e) {
    e.preventDefault(); setMsg(null);
    try { await api('/progetti/' + p.id, { metodo: 'PATCH', dati: { dati: { budget: b } } }); ricarica(); setMsg({ ok: 'Budget salvato e ricalcolato.' }); }
    catch (err) { setMsg({ errore: err.message }); }
  }
  const num = k => ({ type: 'number', min: 0, value: b[k] ?? '', onChange: e => setB({ ...b, [k]: e.target.value === '' ? '' : +e.target.value }) });
  const esito = <>
    <Scrive><button type="submit" className="btn btn--primario">Salva e ricalcola</button></Scrive>
    {msg?.errore && <p className="errore-campo" role="alert">{msg.errore}</p>}
    {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
  </>;

  if (regole.tipo === 'lump-sum') {
    const partnerNomi = [p.org_nome, ...(p.dati.partner || []).map(x => x.nome)].filter(Boolean);
    const calcolo = calc && (
          <section className="sezione">
            <h2>Calcolo salvato</h2>
            <table className="tabella">
              <thead><tr><th>Voce</th><th className="num">Importo</th><th className="num">Quota</th></tr></thead>
              <tbody>
                {calc.wp.map((w, i) => <tr key={'w' + i}><td>{w.nome || 'Senza nome'}{w.gestione && <span className="tabella__meta">gestione del progetto</span>}</td><td className="num">{euro(w.importo)}</td><td className="num">{percento(w.quota)}</td></tr>)}
                <tr><td><strong>Totale work package</strong></td><td className="num">{euro(calc.somma_wp)}</td><td className="num">su {euro(calc.importo)}</td></tr>
                {calc.partner.map((w, i) => <tr key={'p' + i}><td>{w.nome || 'Senza nome'}</td><td className="num">{euro(w.importo)}</td><td className="num">{percento(w.quota)}</td></tr>)}
                <tr><td><strong>Totale partner</strong></td><td className="num">{euro(calc.somma_partner)}</td><td className="num">su {euro(calc.importo)}</td></tr>
              </tbody>
            </table>
            <Problemi lista={calc.problemi} />
          </section>);
    if (!puo) return <div className="budget"><p className="testata__sotto">{regole.regole}</p>{calcolo || <p className="conta">Budget non ancora compilato.</p>}</div>;
    return (
      <form className="budget" onSubmit={salva}>
        <p className="testata__sotto">{regole.regole}</p>
        <fieldset className="budget__importi">
          <legend className="campo__etichetta">Lump sum</legend>
          {regole.importi.map(i => (
            <label key={i} className="budget__scelta"><input type="radio" name="importo" checked={b.importo === i} onChange={() => setB({ ...b, importo: i })} /> {euro(i)}</label>))}
        </fieldset>
        <h2>Ripartizione per work package</h2>
        <Righe nome="work package" righe={b.wp || []} onChange={wp => setB({ ...b, wp })} aggiungi="Aggiungi un work package"
          campi={[{ k: 'nome', nome: 'Work package' }, { k: 'importo', nome: 'Importo (€)', tipo: 'number' }, { k: 'gestione', nome: 'Gestione del progetto', tipo: 'si' }]} />
        <h2>Ripartizione per partner</h2>
        <Righe nome="partner" righe={b.partner || []} onChange={partner => setB({ ...b, partner })} aggiungi="Aggiungi un partner"
          campi={[{ k: 'nome', nome: 'Partner', opzioni: partnerNomi }, { k: 'importo', nome: 'Importo (€)', tipo: 'number' }]} />
        {esito}
        {calcolo}
      </form>);
  }

  if (!['KA152', 'KA154'].includes(p.azione)) return <div className="vuoto"><p>{regole.nota}</p></div>;
  const ka154 = p.azione === 'KA154';
  const VOCI = { viaggio: 'Viaggio', individuale: `Supporto individuale (${euro(calc?.tariffa_giorno)} al giorno)`, organizzativo: 'Supporto organizzativo', inclusione: 'Inclusione (organizzazioni)', gestione: 'Gestione del progetto', coaching: 'Coaching', eventi: 'Eventi' };
  const calcolo = calc && (
        <section className="sezione">
          <h2>Calcolo salvato</h2>
          <table className="tabella">
            <thead><tr><th>Voce</th><th className="num">Importo</th></tr></thead>
            <tbody>
              {Object.entries(VOCI).filter(([k]) => calc.voci[k] || ['viaggio', 'individuale'].includes(k)).map(([k, nome]) => <tr key={k}><td>{nome}</td><td className="num">{euro(calc.voci[k])}</td></tr>)}
              <tr><td><strong>Totale</strong></td><td className="num"><strong>{euro(calc.totale)}</strong></td></tr>
            </tbody>
          </table>
          <Problemi lista={calc.problemi} />
        </section>);
  if (!puo) return <div className="budget"><p className="testata__sotto">{regole.nota}</p>{calcolo || <p className="conta">Budget non ancora compilato.</p>}</div>;
  return (
    <form className="budget" onSubmit={salva}>
      <p className="testata__sotto">{regole.nota} Le distanze si prendono dal <a href={calcolatore} target="_blank" rel="noreferrer">distance calculator ufficiale</a>.</p>
      <div className="griglia-campi">
        <Campo etichetta="Paese dell'attività"><select value={b.paese || ''} onChange={e => setB({ ...b, paese: e.target.value })}><option value="">Scegli</option>{paesi.map(x => <option key={x} value={x}>{tr(x)}</option>)}</select></Campo>
        <Campo etichetta="Giorni di attività" aiuto="Senza i giorni di viaggio"><input {...num('giorni')} /></Campo>
        {ka154 && <>
          <Campo etichetta="Durata in mesi"><input {...num('mesi')} /></Campo>
          <Campo etichetta="Giorni di coaching" aiuto={`Al massimo ${regole.coaching_giorni_max}`}><input {...num('coaching_giorni')} /></Campo>
          <Campo etichetta="Persone agli eventi"><input {...num('eventi_persone')} /></Campo>
        </>}
      </div>
      <h2>Flussi di partecipanti</h2>
      <Righe nome="flussi" righe={b.flussi || []} onChange={flussi => setB({ ...b, flussi })} aggiungi="Aggiungi un flusso"
        campi={[{ k: 'da', nome: 'Da' }, { k: 'km', nome: 'Km', tipo: 'number' }, { k: 'verde', nome: 'Viaggio verde', tipo: 'si' },
          { k: 'partecipanti', nome: 'Partecipanti', tipo: 'number' }, { k: 'accompagnatori', nome: 'Leader e accompagnatori', tipo: 'number' },
          { k: 'meno_opportunita', nome: 'Con minori opportunità', tipo: 'number' }, { k: 'giorni_extra_verde', nome: 'Giorni extra verdi', tipo: 'number' }]} />
      {esito}
      {calcolo}
    </form>);
}

function Dati({ p, ricarica }) {
  const [f, setF] = useState({ titolo: p.titolo, acronimo: p.acronimo || '', lingua: p.lingua, durata: p.dati.durata ?? '', partner: p.dati.partner || [],
    codice: p.dati.codice || '', ruolo: p.dati.ruolo || '', inizio: p.dati.inizio || '', fine: p.dati.fine || '', sintesi: p.dati.sintesi || '' });
  const [msg, setMsg] = useState(null);
  const d = p.modulo?.durata_mesi, pm = p.modulo?.partner_minimi;
  const puo = usePuoScrivere();
  async function salva(e) {
    e.preventDefault(); setMsg(null);
    try {
      await api('/progetti/' + p.id, { metodo: 'PATCH', dati: { titolo: f.titolo, acronimo: f.acronimo, lingua: f.lingua, dati: { durata: f.durata === '' ? null : +f.durata, partner: f.partner, codice: f.codice.trim() || null, ruolo: f.ruolo || null, inizio: f.inizio || null, fine: f.fine || null, sintesi: f.sintesi } } });
      ricarica(); setMsg({ ok: 'Dati salvati.' });
    } catch (err) { setMsg({ errore: err.message }); }
  }
  if (!puo) return (
    <section className="foglio">
      <dl className="dl"><dt>Titolo</dt><dd>{f.titolo}</dd>{f.acronimo && <><dt>Acronimo</dt><dd>{f.acronimo}</dd></>}
        <dt>Lingua</dt><dd>{LINGUE[f.lingua] || f.lingua}</dd><dt>Durata</dt><dd>{f.durata === '' ? 'Da decidere' : `${f.durata} mesi`}</dd></dl>
      <h2>Partner</h2>
      <Righe nome="partner" righe={f.partner} campi={[{ k: 'nome', nome: 'Organizzazione' }, { k: 'paese', nome: 'Paese' }, { k: 'ruolo', nome: 'Ruolo nel progetto' }]} />
    </section>);
  return (
    <form className="foglio" onSubmit={salva}>
      <div className="griglia-campi">
        <Campo etichetta="Titolo"><input value={f.titolo} onChange={e => setF({ ...f, titolo: e.target.value })} /></Campo>
        <Campo etichetta="Acronimo"><input value={f.acronimo} onChange={e => setF({ ...f, acronimo: e.target.value })} /></Campo>
        <Campo etichetta="Lingua"><select value={f.lingua} onChange={e => setF({ ...f, lingua: e.target.value })}>{Object.entries(LINGUE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
        <Campo etichetta="Durata in mesi" aiuto={d ? `Per ${p.azione}: da ${d.min} a ${d.max} mesi` : undefined}><input type="number" min="1" value={f.durata} onChange={e => setF({ ...f, durata: e.target.value })} /></Campo>
        <Campo etichetta="Inizio"><input type="date" value={f.inizio} onChange={e => setF({ ...f, inizio: e.target.value })} /></Campo>
        <Campo etichetta="Fine"><input type="date" value={f.fine} onChange={e => setF({ ...f, fine: e.target.value })} /></Campo>
        <Campo etichetta="Il vostro ruolo"><select value={f.ruolo} onChange={e => setF({ ...f, ruolo: e.target.value })}><option value="">Da scrivere</option><option value="coordinatore">Coordinatore</option><option value="partner">Partner</option></select></Campo>
        <Campo etichetta="Codice del progetto" aiuto="Dopo l'approvazione, dalla convenzione"><input value={f.codice} onChange={e => setF({ ...f, codice: e.target.value })} /></Campo>
      </div>
      <Campo etichetta="Sintesi" aiuto="Di cosa parla il progetto, in poche frasi"><textarea rows={5} value={f.sintesi} onChange={e => setF({ ...f, sintesi: e.target.value })} /></Campo>
      <h2>Partner</h2>
      <p className="campo__aiuto">{pm ? `Servono almeno ${pm.organizzazioni} organizzazioni di ${pm.paesi} paesi, la vostra compresa. ` : ''}Il paese come sigla (ES, DE), come nella scheda dell'organizzazione.</p>
      <Righe nome="partner" righe={f.partner} onChange={partner => setF({ ...f, partner })} aggiungi="Aggiungi un partner"
        campi={[{ k: 'nome', nome: 'Organizzazione' }, { k: 'paese', nome: 'Paese' }, { k: 'ruolo', nome: 'Ruolo nel progetto' }]} />
      <button type="submit" className="btn btn--primario">Salva</button>
      {msg?.errore && <p className="errore-campo" role="alert">{msg.errore}</p>}
      {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
    </form>);
}

const SCHEDE = [['', 'Panoramica'], ['scrittura', 'Scrittura'], ['valutazione', 'Valutazione e problemi'], ['budget', 'Budget'], ['dati', 'Dati e partner']];

function Editor({ id }) {
  const p = useDati('/progetti/' + id, [id]);
  const moduli = useDati('/progetti/moduli');
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const scelta = parametri.get('scheda') || '';
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  async function cambiaStato(stato) {
    try { await api('/progetti/' + id, { metodo: 'PATCH', dati: { stato } }); p.ricarica(); } catch (e) { setErrore(e.message); }
  }
  async function elimina(titolo) {
    if (!confirm(`Elimini il progetto "${titolo}" con tutte le sezioni e la sua scadenza? Non si torna indietro.`)) return;
    try { await api('/progetti/' + id, { metodo: 'DELETE' }); vai('/progetti'); } catch (e) { setErrore(e.message); }
  }
  return (
    <Stati stato={p} vuoto={<p>Progetto non trovato.</p>}>
      {dati => {
        const pr = { ...dati, org_nome: org?.id === dati.org_id ? org.nome : '' };
        const schede = SCHEDE.filter(([k]) => dati.modulo || ['', 'dati'].includes(k)), scheda = schede.some(([k]) => k === scelta) ? scelta : ''; // un'azione senza modulo non ha candidatura da scrivere
        const nProblemi = dati.valutazione?.problemi?.length;
        return (
          <>
            <p><Link a="/progetti" className="btn btn--testo">Tutti i progetti</Link></p>
            <Testata titolo={dati.titolo} sotto={[dati.acronimo, `${dati.azione} ${dati.modulo?.nome || ''}`.trim(), dati.bando?.titolo].filter(Boolean).join(', ')}
              azioni={<>
                {dati.scadenza && <Etichetta data={dati.scadenza.data} ora={dati.scadenza.ora} chi="candidatura" />}
                <Scrive altrimenti={<span className="tag">{STATI[dati.stato]}</span>}><label className="progetti-stato"><span className="visually-hidden">Stato del progetto</span>
                  <select value={dati.stato} onChange={e => cambiaStato(e.target.value)}>{Object.entries(STATI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label></Scrive>
                {dati.modulo && <><a className="btn" href={`/api/progetti/${id}/esporta`} target="_blank" rel="noreferrer">Esporta da stampare</a>
                <a className="btn" href={`/api/progetti/${id}/esporta?formato=md`}>Markdown</a></>}
                <Scrive><button type="button" className="btn btn--testo" onClick={() => elimina(dati.titolo)}>Elimina</button></Scrive>
              </>} />
            {errore && <p className="errore-campo" role="alert">{errore}</p>}
            <div className="schede" role="tablist" aria-label="Parti del progetto">
              {schede.map(([k, nome]) => (
                <button key={k} type="button" role="tab" className="scheda" aria-selected={scheda === k} onClick={() => impostaParametro('scheda', k)}>
                  {nome}{k === 'valutazione' && nProblemi ? ` (${nProblemi})` : ''}</button>))}
            </div>
            <div role="tabpanel">
              {scheda === '' && <Panoramica p={pr} />}
              {scheda === 'scrittura' && <Scrittura p={pr} ricarica={p.ricarica} chiave={parametri.get('sezione')} />}
              {scheda === 'valutazione' && <Valutazione p={pr} ricarica={p.ricarica} />}
              {scheda === 'budget' && <Budget key={dati.id} p={pr} ricarica={p.ricarica} paesi={moduli.dati?.paesi || []} calcolatore={moduli.dati?.distance_calculator} />}
              {scheda === 'dati' && <Dati key={dati.id} p={pr} ricarica={p.ricarica} />}
            </div>
          </>);
      }}
    </Stati>);
}

export default function Progetti() {
  const { percorso } = usePercorso();
  const id = decodeURIComponent(percorso.split('/')[2] || '');
  if (id === 'nuovo') return <Nuovo />;
  return id ? <Editor id={id} /> : <Elenco />;
}
