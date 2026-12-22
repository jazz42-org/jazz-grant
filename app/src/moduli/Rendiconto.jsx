import { useEffect, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro, vai } from '../router.jsx';
import { useDati, Stati, Etichetta, Testata, Campo, useOrg, euro, usePuoScrivere, Scrive } from '../ui.jsx';
import '../styles/rendiconto.css';

const PERIODI = { '2021-2027-an': 'Erasmus+ 2021-2027, Agenzia nazionale', '2021-2027-eacea': 'Erasmus+ 2021-2027, EACEA', '2014-2020': 'Erasmus+ 2014-2020 (Mobility Tool+)' };
const FINANZ = { 'lump-sum': 'Lump sum', 'unit-cost': 'Unit cost' };
const STATI_ATT = { pianificata: 'Pianificata', fatta: 'Fatta', documentata: 'Documentata' };
const STATI_CHECK = { 'da-fare': 'Da fare', fatto: 'Fatto', 'non-applicabile': 'Non si applica' };
const TIPO_SCAD = { 'report-intermedio': 'report intermedio', 'report-finale': 'report finale', pagamento: 'saldo' };
const pc = v => (v == null ? 'nessun elemento' : v + '%');

// Un'azione che scrive: conferma se distruttiva, errore visibile, poi ricarica.
function useAzione(ricarica) {
  const [errore, setErrore] = useState('');
  const [lavoro, setLavoro] = useState(false);
  const esegui = async (fn, conferma) => {
    if (conferma && !confirm(conferma)) return false;
    setErrore(''); setLavoro(true);
    try { await fn(); ricarica?.(); return true; } catch (e) { setErrore(e.message); return false; } finally { setLavoro(false); }
  };
  return { errore, lavoro, esegui };
}
const Errore = ({ t }) => (t ? <p className="errore-campo" role="alert">{t}</p> : null);
const Avvisi = ({ lista }) => lista?.length > 0 && <ul className="problemi">{lista.map((a, i) => <li key={i} className="problemi__voce problemi__voce--blocca"><span className="tag">da controllare</span><span>{a}</span></li>)}</ul>;

// Il rendiconto in quattro passi, per chi non l'ha mai fatto.
export function ComeFunziona({ aperto = false }) {
  return (
    <details className="rnd-guida" open={aperto}>
      <summary>Come funziona il rendiconto</summary>
      <p>È la prova, per l'Agenzia nazionale, che il progetto approvato è stato fatto. Si prepara durante il progetto, non alla fine. Se siete partner lo consegna il coordinatore: a voi chiede le vostre prove.</p>
      <ol>
        <li><strong>Avvia.</strong> Prendi la convenzione di sovvenzione e copia date, importo e prefinanziamento. JazzGrant calcola le scadenze dei report e le mette in calendario.</li>
        <li><strong>Raccogli.</strong> Scrivi le attività o le mobilità man mano che si fanno, e collega a ognuna una prova: fogli firma, foto, programmi, attestati, link.</li>
        <li><strong>Controlla.</strong> La checklist dice cosa chiederebbe un controllo e cosa manca ancora.</li>
        <li><strong>Scrivi il report.</strong> La bozza del report finale parte da ciò che hai raccolto. La rileggi e la copi nella piattaforma ufficiale.</li>
      </ol>
      <p><strong>Lump sum</strong> (KA210, KA220): si dimostrano attività e risultati, non le singole spese. <strong>Costi unitari</strong> (KA122, KA152): si dimostrano partecipanti, giorni e distanze. Fa fede la vostra convenzione.</p>
    </details>);
}

function Elenco() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const stato = parametri.get('stato') || '';
  const lista = useDati(org ? `/rendiconti?org=${encodeURIComponent(org.slug)}` : null, [org?.slug]);
  return (
    <>
      <Testata titolo="Rendiconto" sotto={org ? `I progetti approvati e passati di ${org.nome}: work package, mobilità, prove, checklist audit e report finale.` : undefined}
        azioni={org && <Scrive><Link a="/rendiconto/nuovo" className="btn">Ricostruisci un progetto passato</Link></Scrive>} />
      {org && (
        <form className="vassoio" onSubmit={e => e.preventDefault()}>
          <Campo etichetta="Stato">
            <select value={stato} onChange={e => impostaParametro('stato', e.target.value)}>
              <option value="">Tutti</option><option value="in-corso">In corso</option><option value="chiuso">Chiusi</option>
            </select>
          </Campo>
        </form>)}
      <Stati stato={lista} vuoto={<><p>Il rendiconto appartiene a un'organizzazione: aggiungine una per cominciare.</p><Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></>}>
        {({ rendiconti, da_avviare }) => {
          const righe = rendiconti.filter(x => !stato || x.stato === stato);
          return <>
            <ComeFunziona aperto={!rendiconti.length} />
            {da_avviare.length > 0 && (
              <section className="sezione rnd-avviare">
                <h2>Progetti approvati da rendicontare</h2>
                <ul className="rnd-lista">{da_avviare.map(p => (
                  <li key={p.id}><span><strong>{p.titolo}</strong>{p.acronimo && ` (${p.acronimo})`} <span className="tag">{p.azione}</span></span>
                    <Scrive><Link a={`/rendiconto/nuovo?progetto=${p.id}`} className="btn btn--primario btn--piccolo">Avvia il rendiconto</Link></Scrive></li>))}</ul>
              </section>)}
            {righe.length === 0 ? (
              <div className="vuoto">
                <p>{stato ? 'Nessun rendiconto in questo stato.' : 'Qui compaiono i progetti da rendicontare. Si parte da un progetto approvato (in Progetti, stato "Approvato") oppure si ricostruisce un progetto già finito, anche del 2014-2020, dai documenti della memoria.'}</p>
                <div className="testata__azioni"><Scrive><Link a="/rendiconto/nuovo" className="btn btn--primario">Ricostruisci un progetto passato</Link></Scrive><Link a="/progetti?stato=approvato" className="btn">Progetti approvati</Link></div>
              </div>) : <>
              <p className="conta">{righe.length} {righe.length === 1 ? 'rendiconto' : 'rendiconti'}</p>
              <table className="tabella">
                <thead><tr><th>Prossima scadenza</th><th>Progetto</th><th>Azione</th><th className="num">Prove</th><th className="num">Checklist</th><th>Stato</th></tr></thead>
                <tbody>{righe.map(x => (
                  <tr key={x.id}>
                    <td>{x.prossima ? <Etichetta data={x.prossima.data} compatta /> : <span className="etichetta etichetta--muta">Nessuna aperta</span>}</td>
                    <td><Link a={'/rendiconto/' + x.id}>{x.titolo}</Link><span className="tabella__meta">{[x.acronimo, `${x.inizio} → ${x.fine}`, x.ruolo === 'partner' ? 'partner' : 'coordinatore'].filter(Boolean).join(', ')}</span></td>
                    <td><span className="tags"><span className="tag">{x.azione || '?'}</span><span className="tag">{FINANZ[x.finanziamento]}</span></span></td>
                    <td className="num">{pc(x.percento_prove)}</td>
                    <td className="num">{x.checklist}%</td>
                    <td><span className={'tag' + (x.stato === 'in-corso' ? ' tag--attivo' : '')}>{x.stato === 'in-corso' ? 'In corso' : 'Chiuso'}</span></td>
                  </tr>))}</tbody>
              </table></>}
          </>;
        }}
      </Stati>
    </>);
}

function Nuovo() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const progId = parametri.get('progetto') || '';
  const prog = useDati(progId ? '/progetti/' + progId : null, [progId]);
  const [f, setF] = useState({ titolo: '', acronimo: '', azione: '', periodo: '2021-2027-an', finanziamento: '', ruolo: 'coordinatore', inizio: '', fine: '', convenzione: '', importo: '', importo_totale: '', prefinanziamento: '' });
  const { errore, lavoro, esegui } = useAzione();
  const puo = usePuoScrivere();
  useEffect(() => {
    const p = prog.dati;
    if (p) setF(x => ({ ...x, titolo: p.titolo, acronimo: p.acronimo || '', azione: p.azione, finanziamento: p.budget?.tipo || '', importo: p.dati.budget?.importo ?? '',
      inizio: p.dati.inizio || '', fine: p.dati.fine || '', ruolo: p.dati.ruolo === 'partner' ? 'partner' : 'coordinatore', convenzione: p.dati.codice || '' }));
  }, [prog.dati]);
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) });
  const crea = e => {
    e.preventDefault();
    esegui(async () => {
      if (!f.titolo.trim()) throw new Error('Dai un titolo al progetto.');
      if (!f.inizio || !f.fine) throw new Error('Servono le date di inizio e fine dalla convenzione.');
      const { id } = await api('/rendiconti', { metodo: 'POST', dati: { ...f, org: prog.dati?.org_slug || org.slug, progetto_id: progId || null } });
      vai('/rendiconto/' + id);
    });
  };
  if (!puo) return <><Testata titolo="Rendiconto" /><div className="vuoto"><p>Hai accesso in sola lettura: i rendiconti li avvia chi lavora sull'organizzazione.</p><Link a="/rendiconto" className="btn">Torna ai rendiconti</Link></div></>;
  if (!org) return <><Testata titolo="Nuovo rendiconto" /><div className="vuoto"><p>Serve prima un'organizzazione.</p><Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></div></>;
  return (
    <>
      <p><Link a="/rendiconto" className="btn btn--testo">Tutti i rendiconti</Link></p>
      <Testata titolo={progId ? 'Avvia il rendiconto' : 'Ricostruisci un progetto passato'}
        sotto={progId ? 'Work package e flussi arrivano dal budget della candidatura; le scadenze di report e saldo vanno nel calendario.' : `Per ${org.nome}: i dati della convenzione, poi work package, attività e prove collegate ai documenti della memoria.`} />
      <Errore t={prog.errore} />
      <form className="foglio rnd-nuovo" onSubmit={crea} noValidate>
        <div className="griglia-campi">
          <Campo etichetta="Titolo del progetto"><input {...campo('titolo')} disabled={Boolean(progId)} /></Campo>
          <Campo etichetta="Acronimo" aiuto="Facoltativo"><input {...campo('acronimo')} /></Campo>
          <Campo etichetta="Azione" aiuto="Per esempio KA210, KA220, KA152, KA202"><input {...campo('azione')} disabled={Boolean(progId)} /></Campo>
          <Campo etichetta="Programma e periodo"><select {...campo('periodo')}>{Object.entries(PERIODI).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
          <Campo etichetta="Tipo di finanziamento" aiuto="Lump sum per i partenariati, unit cost per le mobilità">
            <select {...campo('finanziamento')}><option value="">Dall'azione</option>{Object.entries(FINANZ).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
          <Campo etichetta="Ruolo dell'organizzazione"><select {...campo('ruolo')}><option value="coordinatore">Coordinatore</option><option value="partner">Partner</option></select></Campo>
          <Campo etichetta="Inizio del progetto"><input type="date" {...campo('inizio')} /></Campo>
          <Campo etichetta="Fine del progetto"><input type="date" {...campo('fine')} /></Campo>
          <Campo etichetta="Numero della convenzione" aiuto="Resta nel database locale"><input {...campo('convenzione')} /></Campo>
          <Campo etichetta="Importo concesso (€)" aiuto={f.ruolo === 'partner' ? 'La quota della vostra organizzazione' : 'Dalla convenzione'}><input type="number" min="0" {...campo('importo')} /></Campo>
          {f.ruolo === 'partner' && <Campo etichetta="Importo totale del progetto (€)" aiuto="Facoltativo"><input type="number" min="0" {...campo('importo_totale')} /></Campo>}
          <Campo etichetta="Prefinanziamento ricevuto (€)" aiuto="Facoltativo"><input type="number" min="0" {...campo('prefinanziamento')} /></Campo>
        </div>
        <Errore t={errore} />
        <button type="submit" className="btn btn--primario" disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Creo…' : 'Crea il rendiconto'}</button>
      </form>
    </>);
}

function Panoramica({ r, ricarica }) {
  const { errore, lavoro, esegui } = useAzione(ricarica);
  const [f, setF] = useState({ inizio: r.inizio, fine: r.fine, convenzione: r.convenzione || '', importo: r.importo ?? '', prefinanziamento: r.prefinanziamento ?? '', saldo: r.saldo ?? '', data_intermedio: r.dati.data_intermedio || '' });
  const c = r.calc;
  const campo = k => ({ value: f[k], onChange: e => setF({ ...f, [k]: e.target.value }) });
  return (
    <div className="rnd-panoramica">
      <div className="due-colonne">
        <section>
          <h2>Importi e completezza</h2>
          <dl className="dl">
            <dt>Importo concesso</dt><dd>{euro(r.importo) || 'da inserire'}{r.dati.importo_totale ? `, su ${euro(r.dati.importo_totale)} del progetto` : ''}</dd>
            <dt>Prefinanziamento ricevuto</dt><dd>{euro(r.prefinanziamento) || 'da inserire'}</dd>
            <dt>Saldo ricevuto</dt><dd>{euro(r.saldo) || 'non ancora inserito'}</dd>
            {c.tipo === 'lump-sum' ? <><dt>Work package completi con prove</dt><dd>{euro(c.completo)} su {euro(c.somma_wp)}</dd></>
              : <><dt>Totale ammissibile dalle mobilità</dt><dd>{euro(c.totale)} per {c.persone} persone{c.eccezionali ? `, di cui ${euro(c.eccezionali)} costi eccezionali` : ''}</dd></>}
            <dt>Elementi con almeno una prova</dt><dd>{pc(r.percento_prove)}</dd>
            <dt>Checklist audit</dt><dd>{r.checklist.percento}%</dd>
            <dt>Conservazione dei documenti</dt><dd>{r.conservazione_anni} anni dal saldo</dd>
            <dt>Strumento</dt><dd>{r.regole_periodo?.strumento}</dd>
          </dl>
          {c.tipo === 'lump-sum' && c.wp.length > 0 && (
            <div className="rnd-barre">
              <h3>Attività fatte per work package</h3>
              {c.wp.map(w => (
                <div key={w.id} className="rnd-barre__riga">
                  <span>{w.nome}</span>
                  <span className="rnd-barra" aria-hidden="true"><span style={{ inlineSize: `${w.attivita ? (w.fatte + w.documentate) / w.attivita * 100 : 0}%` }} className={w.completo ? 'pieno' : ''} /></span>
                  <span className="conta">{w.fatte + w.documentate} su {w.attivita}</span>
                </div>))}
            </div>)}
        </section>
        <section>
          <h2>Scadenze</h2>
          {r.scadenze.length === 0 ? <p className="conta">Nessuna scadenza: servono le date del progetto.</p> : (
            <ul className="rnd-scadenze">{r.scadenze.map(s => (
              <li key={s.id}><span className="rnd-scadenze__riga"><Etichetta data={s.data} chi={TIPO_SCAD[s.tipo]} />{s.fatta ? <span className="tag tag--fatto">fatta</span> : null}</span>{s.note && <span className="campo__aiuto">{s.note}</span>}</li>))}</ul>)}
          <p className="campo__aiuto">Sono anche nel calendario dell'organizzazione: lì si segnano come fatte.</p>
        </section>
      </div>
      {c.avvisi.length > 0 && (
        <section className="sezione">
          <h2>Da sistemare ({c.avvisi.length})</h2>
          <Avvisi lista={c.avvisi} />
        </section>)}
      <Scrive><details className="sezione rnd-dettagli">
        <summary>Modifica i dati della convenzione</summary>
        <form className="griglia-campi" onSubmit={e => { e.preventDefault(); esegui(() => api('/rendiconti/' + r.id, { metodo: 'PATCH', dati: f })); }}>
          <Campo etichetta="Inizio"><input type="date" {...campo('inizio')} /></Campo>
          <Campo etichetta="Fine"><input type="date" {...campo('fine')} /></Campo>
          <Campo etichetta="Report intermedio" aiuto="Se la convenzione o il coordinatore danno una data"><input type="date" {...campo('data_intermedio')} /></Campo>
          <Campo etichetta="Numero della convenzione"><input {...campo('convenzione')} /></Campo>
          <Campo etichetta="Importo concesso (€)"><input type="number" min="0" {...campo('importo')} /></Campo>
          <Campo etichetta="Prefinanziamento ricevuto (€)"><input type="number" min="0" {...campo('prefinanziamento')} /></Campo>
          <Campo etichetta="Saldo ricevuto (€)"><input type="number" min="0" {...campo('saldo')} /></Campo>
          <div className="rnd-azioni"><button type="submit" className="btn btn--primario" disabled={lavoro}>Salva e ricalcola le scadenze</button><Errore t={errore} /></div>
        </form>
      </details></Scrive>
    </div>);
}

function WorkPackage({ r, ricarica }) {
  const { errore, esegui } = useAzione(ricarica);
  const [nuovoWp, setNuovoWp] = useState({ nome: '', importo: '', gestione: false });
  const [nuovaAtt, setNuovaAtt] = useState({});
  const puo = usePuoScrivere();
  const calc = Object.fromEntries((r.calc.wp || []).map(w => [w.id, w]));
  const parte = (tipo, id, dati) => esegui(() => api(`/rendiconti/${r.id}/${tipo}/${id}`, { metodo: 'PATCH', dati }));
  const togli = (tipo, id, cosa) => esegui(() => api(`/rendiconti/${r.id}/${tipo}/${id}`, { metodo: 'DELETE' }), `Togli ${cosa}? Le prove collegate restano ma perdono il collegamento.`);
  return (
    <div className="rnd-wp">
      <Errore t={errore} />
      {r.wp.length === 0 && <div className="vuoto"><p>Nessun work package. {r.finanziamento === 'lump-sum' ? 'Nei lump sum si paga per work package completati: inseriscili qui sotto con l\'importo della convenzione o dell\'accordo di partenariato.' : 'Nei progetti a unit cost i work package servono solo a raggruppare le attività.'}</p></div>}
      {r.wp.map(w => {
        const c = calc[w.id];
        const att = nuovaAtt[w.id] || { titolo: '', data: '', stato: 'pianificata' };
        const imposta = v => setNuovaAtt({ ...nuovaAtt, [w.id]: { ...att, ...v } });
        return (
          <section key={w.id} className="rnd-wp__blocco">
            <div className="editor__riga">
              <h2>{w.nome}</h2>
              <span className="tags">
                {w.importo != null && <span className="tag">{euro(w.importo)}{c?.quota != null ? `, ${c.quota.toLocaleString(locale)}%` : ''}</span>}
                {w.gestione ? <span className="tag">gestione</span> : null}
                {c && <span className={'tag' + (c.completo ? ' tag--fatto' : '')}>{c.completo ? 'completo con prove' : `${c.prove} ${c.prove === 1 ? tr('prova') : tr('prove')}`}</span>}
                {puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli('wp', w.id, `il work package "${w.nome}" e le sue attività`)}>Togli<span className="visually-hidden"> {w.nome}</span></button>}
              </span>
            </div>
            {w.attivita.length > 0 && (
              <table className="tabella rnd-tabella">
                <thead><tr><th>Attività</th><th>Data</th><th>Stato</th><th>Risultati</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
                <tbody>{w.attivita.map(a => (
                  <tr key={a.id}>
                    <td>{a.titolo}</td>
                    <td className="num">{a.data || ''}</td>
                    <td>{puo ? <select aria-label={`Stato di ${a.titolo}`} value={a.stato} onChange={e => parte('attivita', a.id, { stato: e.target.value })}>{Object.entries(STATI_ATT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select> : STATI_ATT[a.stato] || a.stato}</td>
                    <td>{puo ? <input aria-label={`Risultati di ${a.titolo}`} defaultValue={a.risultati || ''} onBlur={e => e.target.value !== (a.risultati || '') && parte('attivita', a.id, { risultati: e.target.value })} /> : a.risultati}</td>
                    {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli('attivita', a.id, `l'attività "${a.titolo}"`)}>Togli<span className="visually-hidden"> {a.titolo}</span></button></td>}
                  </tr>))}</tbody>
              </table>)}
            <Scrive><form className="rnd-riga-form" onSubmit={async e => { e.preventDefault(); if (await esegui(() => api(`/rendiconti/${r.id}/attivita`, { metodo: 'POST', dati: { ...att, wp_id: w.id } }))) setNuovaAtt({ ...nuovaAtt, [w.id]: null }); }}>
              <Campo etichetta="Nuova attività"><input value={att.titolo} onChange={e => imposta({ titolo: e.target.value })} /></Campo>
              <Campo etichetta="Data"><input type="date" value={att.data} onChange={e => imposta({ data: e.target.value })} /></Campo>
              <Campo etichetta="Stato"><select value={att.stato} onChange={e => imposta({ stato: e.target.value })}>{Object.entries(STATI_ATT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
              <button type="submit" className="btn btn--piccolo" disabled={!att.titolo.trim()}>Aggiungi l'attività</button>
            </form></Scrive>
          </section>);
      })}
      <Scrive><form className="rnd-riga-form sezione" onSubmit={async e => { e.preventDefault(); if (await esegui(() => api(`/rendiconti/${r.id}/wp`, { metodo: 'POST', dati: { ...nuovoWp, ordine: r.wp.length } }))) setNuovoWp({ nome: '', importo: '', gestione: false }); }}>
        <Campo etichetta="Nuovo work package"><input value={nuovoWp.nome} onChange={e => setNuovoWp({ ...nuovoWp, nome: e.target.value })} /></Campo>
        <Campo etichetta="Importo (€)"><input type="number" min="0" value={nuovoWp.importo} onChange={e => setNuovoWp({ ...nuovoWp, importo: e.target.value })} /></Campo>
        <label className="rnd-si"><input type="checkbox" checked={nuovoWp.gestione} onChange={e => setNuovoWp({ ...nuovoWp, gestione: e.target.checked })} /> Gestione del progetto</label>
        <button type="submit" className="btn btn--piccolo" disabled={!nuovoWp.nome.trim()}>Aggiungi il work package</button>
      </form></Scrive>
    </div>);
}

const VOCI = { viaggio: 'Viaggio', individuale: 'Supporto individuale', organizzativo: 'Supporto organizzativo', inclusione: 'Inclusione (organizzazioni)', gestione: 'Gestione del progetto', coaching: 'Coaching', eventi: 'Eventi' };
const VUOTA_MOB = { da: '', a: '', km: '', verde: false, giorni: '', partecipanti: '', accompagnatori: '', meno_opportunita: '', giorni_extra_verde: '', attivita_id: '', nominativi: '' };

function Mobilita({ r, ricarica }) {
  const { errore, esegui } = useAzione(ricarica);
  const moduli = useDati('/progetti/moduli');
  const [m, setM] = useState(VUOTA_MOB);
  const [s, setS] = useState({ voce: '', importo: '', data: '' });
  const puo = usePuoScrivere();
  const c = r.calc;
  const num = k => ({ type: 'number', min: 0, value: m[k], onChange: e => setM({ ...m, [k]: e.target.value }) });
  const togli = (tipo, id, cosa) => esegui(() => api(`/rendiconti/${r.id}/${tipo}/${id}`, { metodo: 'DELETE' }), `Togli ${cosa}?`);
  return (
    <div className="rnd-mobilita">
      <p className="testata__sotto">Conteggi e flussi, senza nomi. La distanza è di sola andata, dal <a href={moduli.dati?.distance_calculator} target="_blank" rel="noreferrer">distance calculator ufficiale</a>.</p>
      <Errore t={errore} />
      {r.mobilita.length === 0 ? <div className="vuoto"><p>Nessuna mobilità registrata. Aggiungi un flusso per paese di partenza e di destinazione: {r.finanziamento === 'unit-cost' ? 'il totale ammissibile si ricalcola da qui.' : 'nei lump sum sono la prova quantitativa nel report.'}</p></div> : (
        <table className="tabella">
          <thead><tr><th>Da</th><th>A</th><th className="num">Km</th><th className="num">Giorni</th><th className="num">Partecipanti</th><th className="num">Accompagnatori</th><th className="num">Minori opportunità</th><th>Note</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
          <tbody>{r.mobilita.map(x => (
            <tr key={x.id}>
              <td>{x.da}</td><td>{x.a}</td><td className="num">{x.km ?? tr('manca')}{x.verde ? ', ' + tr('verde') : ''}</td><td className="num">{x.giorni}</td>
              <td className="num">{x.partecipanti}</td><td className="num">{x.accompagnatori}</td><td className="num">{x.meno_opportunita}</td>
              <td>{x.note}{x.nominativi && <span className="tabella__meta">con nominativi, solo in locale</span>}</td>
              {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli('mobilita', x.id, 'questa mobilità')}>Togli</button></td>}
            </tr>))}</tbody>
        </table>)}
      {c.tipo === 'unit-cost' && (
        <section className="sezione">
          <h2>Totale ammissibile ricalcolato</h2>
          <table className="tabella">
            <thead><tr><th>Voce</th><th className="num">Importo</th></tr></thead>
            <tbody>
              {Object.entries(VOCI).filter(([k]) => c.voci[k]).map(([k, n]) => <tr key={k}><td>{n}</td><td className="num">{euro(c.voci[k])}</td></tr>)}
              <tr><td>Costi eccezionali, a costi reali</td><td className="num">{euro(c.eccezionali)}</td></tr>
              <tr><td><strong>Totale</strong></td><td className="num"><strong>{euro(c.totale)}</strong></td></tr>
            </tbody>
          </table>
          <Avvisi lista={c.avvisi} />
        </section>)}
      <Scrive><form className="foglio rnd-form sezione" onSubmit={async e => { e.preventDefault(); if (await esegui(() => api(`/rendiconti/${r.id}/mobilita`, { metodo: 'POST', dati: m }))) setM(VUOTA_MOB); }}>
        <h2>Aggiungi un flusso</h2>
        <div className="griglia-campi">
          <Campo etichetta="Paese di partenza"><input value={m.da} onChange={e => setM({ ...m, da: e.target.value })} /></Campo>
          <Campo etichetta="Paese dell'attività"><select value={m.a} onChange={e => setM({ ...m, a: e.target.value })}><option value="">Scegli</option>{(moduli.dati?.paesi || []).map(p => <option key={p} value={p}>{tr(p)}</option>)}</select></Campo>
          <Campo etichetta="Distanza in km" aiuto="Sola andata"><input {...num('km')} /></Campo>
          <Campo etichetta="Giorni di attività" aiuto="Senza i giorni di viaggio"><input {...num('giorni')} /></Campo>
          <Campo etichetta="Partecipanti"><input {...num('partecipanti')} /></Campo>
          <Campo etichetta="Leader e accompagnatori"><input {...num('accompagnatori')} /></Campo>
          <Campo etichetta="Con minori opportunità"><input {...num('meno_opportunita')} /></Campo>
          <Campo etichetta="Giorni extra per viaggio verde"><input {...num('giorni_extra_verde')} /></Campo>
          <Campo etichetta="Attività"><select value={m.attivita_id} onChange={e => setM({ ...m, attivita_id: e.target.value })}><option value="">Nessuna</option>{r.attivita.map(a => <option key={a.id} value={a.id}>{a.titolo}</option>)}</select></Campo>
        </div>
        <label className="rnd-si"><input type="checkbox" checked={m.verde} onChange={e => setM({ ...m, verde: e.target.checked })} /> Viaggio verde</label>
        <Campo etichetta="Nominativi" aiuto="Facoltativi: restano solo nel database di questo computer, non vanno all'AI né nelle esportazioni"><textarea rows="2" value={m.nominativi} onChange={e => setM({ ...m, nominativi: e.target.value })} /></Campo>
        <button type="submit" className="btn btn--primario">Aggiungi la mobilità</button>
      </form></Scrive>
      <section className="sezione">
        <h2>Costi eccezionali, a costi reali</h2>
        <p className="campo__aiuto">Visti, viaggi costosi, inclusione dei partecipanti: servono fatture e quietanze, da collegare nelle prove.</p>
        {r.spese.length > 0 && (
          <table className="tabella">
            <thead><tr><th>Voce</th><th>Data</th><th className="num">Importo</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
            <tbody>{r.spese.map(x => <tr key={x.id}><td>{x.voce}</td><td>{x.data}</td><td className="num">{euro(x.importo)}</td>
              {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli('spese', x.id, `la spesa "${x.voce}"`)}>Togli</button></td>}</tr>)}</tbody>
          </table>)}
        <Scrive><form className="rnd-riga-form" onSubmit={async e => { e.preventDefault(); if (await esegui(() => api(`/rendiconti/${r.id}/spese`, { metodo: 'POST', dati: s }))) setS({ voce: '', importo: '', data: '' }); }}>
          <Campo etichetta="Voce di spesa"><input value={s.voce} onChange={e => setS({ ...s, voce: e.target.value })} /></Campo>
          <Campo etichetta="Data"><input type="date" value={s.data} onChange={e => setS({ ...s, data: e.target.value })} /></Campo>
          <Campo etichetta="Importo (€)"><input type="number" min="0" step="0.01" value={s.importo} onChange={e => setS({ ...s, importo: e.target.value })} /></Campo>
          <button type="submit" className="btn btn--piccolo" disabled={!s.voce.trim()}>Aggiungi la spesa</button>
        </form></Scrive>
      </section>
    </div>);
}

function Prove({ r, ricarica }) {
  const { errore, esegui } = useAzione(ricarica);
  const regole = useDati('/rendiconti/regole');
  const { parametri } = usePercorso();
  const filtroWp = parametri.get('wp') || '';
  const [f, setF] = useState({ tipo: 'deliverable', collega: '', documento_id: '', url: '', descrizione: '' });
  const [cerca, setCerca] = useState('');
  const puo = usePuoScrivere();
  const q = cerca.trim();
  const trovati = useDati(q.length > 1 ? `/rendiconti/${r.id}/documenti?q=${encodeURIComponent(q)}` : null, [q]);
  const tipi = Object.fromEntries((regole.dati?.tipi_prova || []).map(t => [t.chiave, t.nome]));
  const nomeAtt = Object.fromEntries(r.attivita.map(a => [a.id, a.titolo]));
  const nomeWp = Object.fromEntries(r.wp.map(w => [w.id, w.nome]));
  const wpDi = p => p.wp_id || r.attivita.find(a => a.id === p.attivita_id)?.wp_id;
  const lista = r.prove.filter(p => !filtroWp || String(wpDi(p)) === filtroWp);
  async function aggiungi(e) {
    e.preventDefault();
    const [tipoC, idC] = f.collega.split(':');
    const att = tipoC === 'a' ? r.attivita.find(a => a.id === +idC) : null;
    const dati = { tipo: f.tipo, documento_id: f.documento_id || null, url: f.url, descrizione: f.descrizione,
      wp_id: tipoC === 'w' ? +idC : att?.wp_id || null, attivita_id: att?.id || null, mobilita_id: tipoC === 'm' ? +idC : null };
    if (await esegui(() => api(`/rendiconti/${r.id}/prove`, { metodo: 'POST', dati }))) { setF({ ...f, documento_id: '', url: '', descrizione: '' }); setCerca(''); }
  }
  return (
    <div className="rnd-prove">
      <form className="vassoio" onSubmit={e => e.preventDefault()}>
        <Campo etichetta="Work package"><select value={filtroWp} onChange={e => impostaParametro('wp', e.target.value)}><option value="">Tutti</option>{r.wp.map(w => <option key={w.id} value={w.id}>{w.nome}</option>)}</select></Campo>
      </form>
      <Errore t={errore} />
      {lista.length === 0 ? <div className="vuoto"><p>{filtroWp ? 'Nessuna prova per questo work package: collegane una qui sotto.' : 'Nessuna prova collegata. Le prove sono la base del pagamento: verbali, fogli firme, deliverable, foto, attestati. Collega un documento della memoria o un link qui sotto.'}</p></div> : <>
        <p className="conta">{lista.length} {lista.length === 1 ? tr('prova') : tr('prove')}</p>
        <table className="tabella">
          <thead><tr><th>Tipo</th><th>Prova</th><th>Collegata a</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
          <tbody>{lista.map(p => (
            <tr key={p.id}>
              <td><span className="tag">{tipi[p.tipo] || p.tipo}</span></td>
              <td>{p.descrizione || p.doc_titolo || p.url}
                {p.documento_id ? (p.doc_titolo ? <Link className="tabella__meta" a={`/organizzazioni/${r.org_slug}?vista=documenti&doc=${p.documento_id}`}>Nel brain: {p.doc_titolo}</Link> : <span className="tabella__meta">Documento non più nella memoria</span>)
                  : <span className="tabella__meta">{/^https?:/.test(p.url || '') ? <a href={p.url} target="_blank" rel="noreferrer">{p.url}</a> : p.url}</span>}</td>
              <td>{[nomeWp[wpDi(p)], nomeAtt[p.attivita_id], p.mobilita_id && 'mobilità'].filter(Boolean).join(', ') || 'tutto il progetto'}</td>
              {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => esegui(() => api(`/rendiconti/${r.id}/prove/${p.id}`, { metodo: 'DELETE' }), 'Togli questa prova dal rendiconto? Il documento resta nella memoria.')}>Togli</button></td>}
            </tr>))}</tbody>
        </table></>}
      <Scrive><form className="foglio rnd-form sezione" onSubmit={aggiungi}>
        <h2>Collega una prova</h2>
        <div className="griglia-campi">
          <Campo etichetta="Tipo di prova"><select value={f.tipo} onChange={e => setF({ ...f, tipo: e.target.value })}>{Object.entries(tipi).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Campo>
          <Campo etichetta="Collegata a">
            <select value={f.collega} onChange={e => setF({ ...f, collega: e.target.value })}>
              <option value="">Tutto il progetto</option>
              {r.wp.map(w => <optgroup key={w.id} label={w.nome}><option value={'w:' + w.id}>{w.nome}, in generale</option>{w.attivita.map(a => <option key={a.id} value={'a:' + a.id}>{a.titolo}</option>)}</optgroup>)}
              {r.mobilita.length > 0 && <optgroup label="Mobilità">{r.mobilita.map(m => <option key={m.id} value={'m:' + m.id}>{m.da} → {m.a}, {m.partecipanti} partecipanti</option>)}</optgroup>}
            </select></Campo>
          <Campo etichetta="Cerca nella memoria" aiuto="Parole del nome del file o della cartella"><input type="search" value={cerca} onChange={e => setCerca(e.target.value)} /></Campo>
          <Campo etichetta="Oppure percorso o link"><input value={f.url} onChange={e => setF({ ...f, url: e.target.value })} /></Campo>
        </div>
        {q.length > 1 && (
          <Stati stato={trovati} righe={2} vuoto={<p>Nessun documento con queste parole.</p>}>
            {docs => (
              <fieldset className="rnd-docs"><legend className="campo__etichetta">Documenti trovati ({docs.length})</legend>
                {docs.map(d => (
                  <label key={d.id} className="rnd-si"><input type="radio" name="doc" checked={String(f.documento_id) === String(d.id)} onChange={() => setF({ ...f, documento_id: d.id, descrizione: f.descrizione || d.titolo || '' })} />
                    <span>{d.titolo || d.percorso.split('/').pop()}<span className="tabella__meta">{d.percorso}</span></span></label>))}
              </fieldset>)}
          </Stati>)}
        <Campo etichetta="Descrizione" aiuto="Cosa dimostra: per esempio, foglio firme del kick-off"><input value={f.descrizione} onChange={e => setF({ ...f, descrizione: e.target.value })} /></Campo>
        <button type="submit" className="btn btn--primario" disabled={!f.documento_id && !f.url.trim()}>Collega la prova</button>
      </form></Scrive>
    </div>);
}

function Checklist({ r, ricarica }) {
  const { errore, esegui } = useAzione(ricarica);
  const regole = useDati('/rendiconti/regole');
  const cons = regole.dati?.conservazione;
  const puo = usePuoScrivere();
  return (
    <div className="rnd-checklist">
      <div className="editor__riga">
        <p className="conta">Completezza {r.checklist.percento}%, le voci che non si applicano non contano.</p>
        <span className="rnd-barra rnd-barra--larga" aria-hidden="true"><span style={{ inlineSize: r.checklist.percento + '%' }} className={r.checklist.percento === 100 ? 'pieno' : ''} /></span>
      </div>
      <Errore t={errore} />
      <ul className="rnd-voci">{r.checklist.voci.map(v => (
        <li key={v.chiave}>
          <span>{v.testo}<span className="tabella__meta">{v.prove ? `${v.prove} ${v.prove === 1 ? 'prova pertinente collegata' : 'prove pertinenti collegate'}` : 'nessuna prova pertinente collegata'}</span></span>
          {puo ? <select aria-label={`Stato: ${v.testo}`} value={v.stato} onChange={e => esegui(() => api('/rendiconti/' + r.id, { metodo: 'PATCH', dati: { checklist: { [v.chiave]: e.target.value } } }))}>
            {Object.entries(STATI_CHECK).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select> : <span className="tag">{STATI_CHECK[v.stato] || v.stato}</span>}
        </li>))}</ul>
      <p className="campo__aiuto">Conservazione: {r.conservazione_anni} anni dal pagamento del saldo{cons ? ` (${cons.anni_sotto_soglia} anni fino a ${euro(cons.soglia_euro)}, altrimenti ${cons.anni}, dalla Guida del programma)` : ''}. Elenco di prassi, non ufficiale: fa fede la convenzione.</p>
    </div>);
}

function Report({ r, ricarica }) {
  const salvato = r.dati.report || {};
  const [testo, setTesto] = useState(salvato.testo || '');
  const [msg, setMsg] = useState('');
  const { errore, lavoro, esegui } = useAzione(ricarica);
  useEffect(() => setTesto(salvato.testo || ''), [salvato.testo]);
  const ai = azione => { setMsg(''); return esegui(async () => { await api(`/rendiconti/${r.id}/report`, { metodo: 'POST', dati: { azione } }); setMsg(azione === 'bozza' ? 'Bozza generata e salvata.' : 'Traduzione pronta qui sotto.'); }); };
  const puo = usePuoScrivere();
  const daCompletare = (testo.match(/\[TO COMPLETE/g) || []).length;
  return (
    <div className="rnd-report">
      <p className="testata__sotto">Bozza del report finale in inglese con le sezioni tipiche del Beneficiary Module, scritta dai dati di questo rendiconto e dalla memoria dell'organizzazione. Dove mancano dati compare [TO COMPLETE].</p>
      <div className="editor__ai">
        <Scrive><button type="button" className="btn btn--primario" onClick={() => ai('bozza')} disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Lavoro…' : testo ? 'Rigenera la bozza con l\'AI' : 'Genera la bozza con l\'AI'}</button>
        <button type="button" className="btn" onClick={() => ai('traduci')} disabled={lavoro || !testo.trim()}>Traduci in italiano</button>
        <button type="button" className="btn" onClick={() => esegui(async () => { await api(`/rendiconti/${r.id}/report`, { metodo: 'PUT', dati: { testo } }); setMsg('Report salvato.'); })} disabled={lavoro || testo === (salvato.testo || '')}>Salva</button></Scrive>
        <a className="btn" href={`/api/rendiconti/${r.id}/esporta`} target="_blank" rel="noreferrer">Esporta da stampare</a>
      </div>
      <Errore t={errore} />
      {msg && <p className="conta" role="status">{msg}</p>}
      {!testo && <div className="vuoto"><p>Il report non c'è ancora. Prima conviene segnare attività fatte, risultati e prove: l'AI usa solo quello che trova qui e nella memoria. Senza AI si scrive a mano nel campo qui sotto.</p></div>}
      <Campo etichetta="Report finale" aiuto={`${testo.length} caratteri${daCompletare ? `, ${daCompletare} punti da completare` : ''}${salvato.data ? `, salvato il ${salvato.data}` : ''}`}>
        {puo ? <textarea className="editor__testo" value={testo} onChange={e => setTesto(e.target.value)} /> : <div className="prosa">{testo.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>}
      </Campo>
      {salvato.traduzione && (
        <section className="editor__traduzione">
          <h2>Traduzione in italiano, per rileggere</h2>
          <div className="prosa">{salvato.traduzione.split(/\n{2,}/).map((p, i) => <p key={i}>{p}</p>)}</div>
        </section>)}
    </div>);
}

const SCHEDE = [['', 'Panoramica'], ['wp', 'Work package'], ['mobilita', 'Mobilità'], ['prove', 'Prove'], ['checklist', 'Checklist audit'], ['report', 'Report']];

function Dettaglio({ id }) {
  const d = useDati('/rendiconti/' + id, [id]);
  const { parametri } = usePercorso();
  const scheda = parametri.get('scheda') || '';
  const { errore, esegui } = useAzione(d.ricarica);
  return (
    <Stati stato={d} vuoto={<p>Rendiconto non trovato.</p>}>
      {r => (
        <>
          <p><Link a="/rendiconto" className="btn btn--testo">Tutti i rendiconti</Link></p>
          <Testata titolo={r.titolo} sotto={[r.acronimo, r.azione, FINANZ[r.finanziamento], PERIODI[r.periodo], r.ruolo === 'partner' ? 'come partner' : 'come coordinatore', `${r.inizio} → ${r.fine}`].filter(Boolean).join(', ')}
            azioni={<>
              <Scrive altrimenti={<span className="tag">{r.stato === 'chiuso' ? 'Chiuso' : 'In corso'}</span>}><label className="progetti-stato"><span className="visually-hidden">Stato del rendiconto</span>
                <select value={r.stato} onChange={e => esegui(() => api('/rendiconti/' + id, { metodo: 'PATCH', dati: { stato: e.target.value } }))}><option value="in-corso">In corso</option><option value="chiuso">Chiuso</option></select></label></Scrive>
              <a className="btn" href={`/api/rendiconti/${id}/esporta`} target="_blank" rel="noreferrer">Esporta da stampare</a>
              <Scrive><button type="button" className="btn btn--testo" onClick={() => esegui(async () => { await api('/rendiconti/' + id, { metodo: 'DELETE' }); vai('/rendiconto'); },
                `Elimini il rendiconto "${r.titolo}" con work package, mobilità, prove collegate e le sue scadenze? I documenti della memoria restano. Non si torna indietro.`)}>Elimina</button></Scrive>
            </>} />
          <Errore t={errore} />
          <div className="schede" role="tablist" aria-label="Parti del rendiconto">
            {SCHEDE.map(([k, nome]) => (
              <button key={k} type="button" role="tab" className="scheda" aria-selected={scheda === k} onClick={() => impostaParametro('scheda', k)}>
                {nome}{k === 'prove' ? ` (${r.prove.length})` : k === 'checklist' ? ` ${r.checklist.percento}%` : ''}</button>))}
          </div>
          <div role="tabpanel">
            {scheda === '' && <Panoramica key={r.id + r.inizio + r.fine} r={r} ricarica={d.ricarica} />}
            {scheda === 'wp' && <WorkPackage r={r} ricarica={d.ricarica} />}
            {scheda === 'mobilita' && <Mobilita r={r} ricarica={d.ricarica} />}
            {scheda === 'prove' && <Prove r={r} ricarica={d.ricarica} />}
            {scheda === 'checklist' && <Checklist r={r} ricarica={d.ricarica} />}
            {scheda === 'report' && <Report r={r} ricarica={d.ricarica} />}
          </div>
        </>)}
    </Stati>);
}

export default function Rendiconto() {
  const { percorso } = usePercorso();
  const id = decodeURIComponent(percorso.split('/')[2] || '');
  if (id === 'nuovo') return <Nuovo />;
  return id ? <Dettaglio id={id} /> : <Elenco />;
}
