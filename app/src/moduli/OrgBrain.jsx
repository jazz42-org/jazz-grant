// Documenti e memoria dell'organizzazione: caricamento di file e cartelle, coda, schede per categoria, profilo rapido.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro } from '../router.jsx';
import { useDati, Stati, Campo, dataBreve, usePuoScrivere, Scrive } from '../ui.jsx';
import '../styles/brain.css';

const CATEGORIE = [['profilo', 'Profilo'], ['pif', 'PIF'], ['esperienza', 'Esperienza'], ['persone', 'Persone'], ['partner', 'Partner'], ['amministrazione', 'Amministrazione'], ['altro', 'Altro']];
const ACCETTATI = ['pdf', 'doc', 'docx', 'odt', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'md', 'csv', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'tif', 'tiff', 'bmp', 'heic'];
const MAX = 50 * 1024 * 1024;
const STATI = { 'in-coda': 'In lettura', letto: 'Letto', scansione: 'Scansione, testo non letto', errore: 'Errore', doppione: 'Doppione', saltato: 'Registrato, non letto', sparito: 'Sparito' };
const FONTI = { caricato: 'Caricato in JazzGrant', locale: 'Cartella del computer', drive: 'Google Drive' };
const ext = n => (n.match(/\.([a-z0-9]+)$/i)?.[1] || '').toLowerCase();

// Trascinamento: le cartelle si percorrono con l'API delle voci del file system.
async function fileDaVoce(voce, base = '') {
  if (voce.isFile) return [await new Promise((ok, ko) => voce.file(f => ok({ file: f, percorso: base + f.name }), ko))];
  const lettore = voce.createReader(), tutte = [];
  for (let blocco; (blocco = await new Promise((ok, ko) => lettore.readEntries(ok, ko))).length;) tutte.push(...blocco);
  return (await Promise.all(tutte.map(v => fileDaVoce(v, base + voce.name + '/')))).flat();
}

export function Caricamento({ org, onFatto }) {
  const [coda, setCoda] = useState([]);
  const [sopra, setSopra] = useState(false);
  const file = useRef(), cartella = useRef();
  const puo = usePuoScrivere();

  async function carica(voci) {
    const righe = voci.map(({ file: f, percorso }) => {
      const motivo = f.name.startsWith('~$') ? 'file temporaneo di Office' : !ACCETTATI.includes(ext(f.name)) ? `tipo .${ext(f.name) || '?'} non accettato` : f.size > MAX ? 'oltre i 50 MB' : '';
      return { f, percorso, stato: motivo ? 'saltato' : 'in attesa', msg: motivo };
    });
    setCoda(righe.map(({ f, ...r }) => r));
    for (let i = 0; i < righe.length; i++) {
      if (righe[i].stato === 'saltato') continue;
      const aggiorna = (stato, msg = '') => setCoda(c => c.map((r, j) => (j === i ? { ...r, stato, msg } : r)));
      aggiorna('invio');
      try { await api(`/organizzazioni/${org.slug}/documenti?percorso=${encodeURIComponent(righe[i].percorso)}`, { metodo: 'POST', file: righe[i].f }); aggiorna('inviato'); }
      catch (e) { aggiorna('errore', e.message); }
      onFatto();
    }
  }
  const daInput = e => { carica([...e.target.files].map(f => ({ file: f, percorso: f.webkitRelativePath || f.name }))); e.target.value = ''; };
  async function daTrascinamento(e) {
    e.preventDefault(); setSopra(false);
    const voci = [...e.dataTransfer.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
    carica(voci.length ? (await Promise.all(voci.map(v => fileDaVoce(v)))).flat() : [...e.dataTransfer.files].map(f => ({ file: f, percorso: f.name })));
  }
  const inviati = coda.filter(r => r.stato === 'inviato').length;
  if (!puo) return null;

  return (
    <section className="sezione" aria-labelledby="carica-titolo">
      <div className={'zona' + (sopra ? ' zona--sopra' : '')} onDragOver={e => { e.preventDefault(); setSopra(true); }} onDragLeave={() => setSopra(false)} onDrop={daTrascinamento}>
        <h2 id="carica-titolo">Carica documenti</h2>
        <p>Trascina qui file o cartelle intere, oppure scegli dal computer. PDF, Word, Excel, PowerPoint, OpenDocument, testo e immagini, fino a 50 MB per file. I file restano in JazzGrant.</p>
        <div className="zona__azioni">
          <button type="button" className="btn btn--primario" onClick={() => file.current.click()}>Scegli file</button>
          <button type="button" className="btn" onClick={() => cartella.current.click()}>Scegli una cartella</button>
        </div>
        <input ref={file} type="file" multiple hidden onChange={daInput} accept={ACCETTATI.map(e => '.' + e).join(',')} />
        <input ref={cartella} type="file" hidden webkitdirectory="" directory="" onChange={daInput} />
      </div>
      {coda.length > 0 && (
        <details className="invii" open={inviati < coda.length}>
          <summary>{inviati} di {coda.length} file inviati</summary>
          <ul>{coda.map((r, i) => (
            <li key={i}><span className="invii__nome">{r.percorso}</span>
              <span className={'tag' + (r.stato === 'errore' ? ' tag--errore' : '')}>{r.stato}{r.msg ? `: ${r.msg}` : ''}</span></li>))}</ul>
        </details>)}
    </section>);
}

// Markdown della scheda mostrato come testo leggibile: titoli, elenchi, paragrafi. Il frontmatter si salta.
function TestoScheda({ md }) {
  const righe = md.replace(/^---[\s\S]*?---\s*/, '').split(/\r?\n/);
  const out = [];
  let elenco = [];
  const chiudi = () => { if (elenco.length) out.push(<ul key={'u' + out.length}>{elenco}</ul>); elenco = []; };
  righe.forEach((r, i) => {
    if (r.startsWith('- ')) return elenco.push(<li key={i}>{r.slice(2)}</li>);
    chiudi();
    if (/^#{2,6} /.test(r)) out.push(<h3 key={i}>{r.replace(/^#+ /, '')}</h3>);
    else if (r.trim() && !r.startsWith('# ') && !r.startsWith('Originale:')) out.push(<p key={i}>{r}</p>);
  });
  chiudi();
  return <div className="prosa scheda-md">{out}</div>;
}

function Scheda({ org, id, onElimina }) {
  const d = useDati(`/organizzazioni/${org.slug}/documenti/${id}`, [id]);
  const [elimino, setElimino] = useState(false);
  const [errore, setErrore] = useState('');
  async function elimina(doc) {
    const cosa = doc.fonte === 'caricato' ? 'Si cancellano la copia caricata e la sua scheda.' : 'Si cancella la scheda; il file originale resta dov\'è.';
    if (!confirm(`Eliminare "${doc.titolo}" dalla memoria? ${cosa}`)) return;
    setElimino(true); setErrore('');
    try { await api(`/organizzazioni/${org.slug}/documenti/${doc.id}`, { metodo: 'DELETE' }); onElimina(); }
    catch (e) { setErrore(e.message); setElimino(false); }
  }
  return (
    <aside className="foglio scheda-aperta" aria-label="Scheda del documento">
      <Stati stato={d} righe={4} vuoto={<p>Documento non trovato.</p>}>
        {doc => <>
          <div className="scheda-aperta__testa">
            <h2>{doc.titolo}</h2>
            <button type="button" className="btn btn--piccolo btn--testo" onClick={() => impostaParametro('doc', '')}>Chiudi</button>
          </div>
          <dl className="dl">
            <dt>Categoria</dt><dd>{doc.categoria}</dd>
            <dt>Stato</dt><dd>{STATI[doc.stato] || doc.stato}</dd>
            <dt>Fonte</dt><dd>{FONTI[doc.fonte] || doc.fonte}</dd>
            <dt>Originale</dt><dd>{doc.fonte === 'locale' ? doc.rif : doc.percorso}</dd>
            <dt>Aggiunto</dt><dd>{dataBreve(doc.creato)}</dd>
            {doc.stato === 'letto' && <><dt>Scheda</dt><dd>{doc.ai ? 'scritta dall\'AI' : 'a regole' + (doc.rivedere ? ', in attesa dell\'AI' : '')}</dd></>}
          </dl>
          <div className="zona__azioni">
            {doc.apribile && <Scrive><button type="button" className="btn btn--piccolo" onClick={() => api(`/organizzazioni/${org.slug}/documenti/${doc.id}/apri`, { metodo: 'POST' }).catch(e => setErrore(e.message))}>Mostra nella cartella</button></Scrive>}
            {doc.link && <a className="btn btn--piccolo" href={doc.link} target="_blank" rel="noreferrer">Apri su Google Drive</a>}
            {doc.doppione_di && <button type="button" className="btn btn--piccolo" onClick={() => impostaParametro('doc', String(doc.doppione_di))}>Apri il documento uguale</button>}
          </div>
          {doc.md ? <TestoScheda md={doc.md} /> : <p className="scheda-aperta__nota">{doc.errore || doc.sintesi || 'La scheda sarà pronta appena il documento è letto.'}</p>}
          {errore && <p className="errore-campo" role="alert">{errore}</p>}
          <Scrive><button type="button" className="btn btn--piccolo" onClick={() => elimina(doc)} disabled={elimino} aria-busy={elimino}>{elimino ? 'Elimino…' : 'Togli dalla memoria'}</button></Scrive>
        </>}
      </Stati>
    </aside>);
}

const CAMPI_PROPOSTA = [['descrizione', 'Descrizione'], ['tipo', 'Tipo'], ['citta', 'Città'], ['regione', 'Regione'], ['paese', 'Paese'], ['sito', 'Sito'], ['oid', 'OID'], ['pic', 'PIC'], ['settori', 'Settori'], ['temi', 'Temi'], ['target', 'Target']];
const scritto = v => (Array.isArray(v) ? v.join(', ') : v || '');

// Ciò che manca è già scelto; ciò che c'è si cambia solo se lo si sceglie.
export function Proposta({ org, risposta, onChiudi, onApplicata }) {
  const p = risposta.proposta;
  const presenti = CAMPI_PROPOSTA.filter(([k]) => scritto(p[k]) && scritto(p[k]) !== scritto(org[k]));
  const [scelti, setScelti] = useState(() => Object.fromEntries(presenti.map(([k]) => [k, !scritto(org[k])])));
  const [invio, setInvio] = useState(false);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  async function applica() {
    setInvio(true); setErrore('');
    try {
      await api('/organizzazioni/' + org.slug, { metodo: 'PATCH', dati: Object.fromEntries(presenti.filter(([k]) => scelti[k]).map(([k]) => [k, p[k]])) });
      onApplicata();
    } catch (e) { setErrore(e.message); setInvio(false); }
  }
  if (!puo) return null;
  return (
    <section className="foglio proposta" aria-labelledby="proposta-titolo">
      <h2 id="proposta-titolo">Proposta per l'anagrafica</h2>
      <p className="proposta__nota">{risposta.ai ? 'Scritta dall\'AI' : 'AI non configurata: c\'è solo la descrizione che il sito dà di sé'}{risposta.pagine.length ? `, dalle pagine ${risposta.pagine.join(', ')}` : ', dalle schede della memoria'}. Scegli cosa tenere: nulla cambia finché non applichi.</p>
      {presenti.length === 0 ? <p>Niente da aggiungere: nei documenti non c'è altro.</p> : (
        <fieldset className="proposta__campi">
          <legend className="campo__etichetta">Campi da applicare</legend>
          {presenti.map(([k, nome]) => (
            <label key={k} className="proposta__campo">
              <input type="checkbox" checked={!!scelti[k]} onChange={e => setScelti({ ...scelti, [k]: e.target.checked })} />
              <span><strong>{nome}</strong> {scritto(p[k])}{scritto(org[k]) && <span className="tabella__meta">Adesso: {scritto(org[k])}</span>}</span>
            </label>))}
        </fieldset>)}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <div className="zona__azioni">
        <button type="button" className="btn btn--primario" onClick={applica} disabled={invio || !presenti.some(([k]) => scelti[k])} aria-busy={invio}>{invio ? 'Applico…' : 'Applica i campi scelti'}</button>
        <button type="button" className="btn" onClick={onChiudi}>Scarta</button>
      </div>
    </section>);
}

// Numeri della memoria: stati, file solo registrati per tipo, schede AI o a regole, revisione con AI.
function Riepilogo({ org, rie, onCambio }) {
  const [invio, setInvio] = useState(false);
  const [msg, setMsg] = useState('');
  async function rivedi() {
    setInvio(true); setMsg('');
    try { const r = await api(`/organizzazioni/${org.slug}/documenti/rivedi-ai`, { metodo: 'POST' }); setMsg(`${r.segnati} schede in coda per l'AI, una alla volta.`); onCambio(); }
    catch (e) { setMsg(e.message); } finally { setInvio(false); }
  }
  const p = rie.perStato, sc = rie.schede;
  const voci = [['letto', 'letto', 'letti'], ['in-coda', 'in coda', 'in coda'], ['scansione', 'scansione non letta', 'scansioni non lette'], ['doppione', 'doppione', 'doppioni'], ['errore', 'errore', 'errori'], ['sparito', 'sparito', 'spariti']].map(([k, a, b]) => [k, tr(a), tr(b)]).filter(([k]) => p[k]);
  const saltati = Object.entries(rie.saltati).sort((a, b) => b[1] - a[1]);
  if (!voci.length && !saltati.length) return null;
  return (
    <section className="sezione riepilogo" aria-labelledby="riepilogo-titolo">
      <h2 id="riepilogo-titolo">Stato della memoria</h2>
      <p className="riepilogo__numeri" aria-live="polite">{voci.map(([k, uno, tanti]) => `${p[k]} ${p[k] === 1 ? uno : tanti}`).join(', ')}.
        {sc.ai + sc.regole > 0 && ` Schede: ${sc.ai} scritte dall'AI, ${sc.regole} a regole${sc.rivedere ? ` (${sc.rivedere} in attesa dell'AI)` : ''}.`}</p>
      {saltati.length > 0 && <p className="brain__nota">Registrati senza leggerli: {saltati.map(([t, n]) => `${n} ${t}`).join(', ')}.</p>}
      {rie.ai.pausaFino && <p className="brain__nota">Gemini è al limite del piano gratuito o non risponde: fino alle {new Date(rie.ai.pausaFino).toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit' })} le schede si fanno a regole e poi si rivedono con l'AI.</p>}
      {rie.ai.attiva && sc.regole > sc.rivedere && (
        <Scrive><button type="button" className="btn btn--piccolo" onClick={rivedi} disabled={invio} aria-busy={invio}>Rivedi con AI le schede a regole ({sc.regole - sc.rivedere})</button></Scrive>)}
      {msg && <p className="brain__nota" role="status">{msg}</p>}
    </section>);
}

// Cartelle del computer collegate: si leggono dove stanno, niente copie.
function Cartelle({ org, rie, onCambio }) {
  const [percorso, setPercorso] = useState('');
  const [invio, setInvio] = useState('');
  const [esito, setEsito] = useState(null);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  async function fai(chi, url, dati) {
    setInvio(chi); setErrore(''); setEsito(null);
    try { const r = await api(url, { metodo: 'POST', dati }); setEsito(Array.isArray(r) ? r : [r]); setPercorso(''); onCambio(); }
    catch (e) { setErrore(e.message); } finally { setInvio(''); }
  }
  if (!puo) return null;
  if (!rie.locale) return null;
  return (
    <section className="sezione" aria-labelledby="cartelle-titolo">
      <h2 id="cartelle-titolo">Cartelle del computer</h2>
      <p className="brain__nota">Per archivi grandi: JazzGrant legge i file dove stanno, senza copiarli. Rifare la scansione aggiunge solo i file nuovi o modificati.</p>
      <form className="cartella-form" onSubmit={e => { e.preventDefault(); if (percorso.trim()) fai('collega', `/organizzazioni/${org.slug}/cartelle`, { percorso }); }}>
        <Campo etichetta="Percorso della cartella"><input value={percorso} onChange={e => setPercorso(e.target.value)} spellCheck={false} /></Campo>
        <button type="submit" className="btn btn--primario" disabled={!!invio || !percorso.trim()} aria-busy={invio === 'collega'}>{invio === 'collega' ? 'Scansiono…' : 'Collega la cartella'}</button>
      </form>
      {rie.cartelle.length > 0 && (
        <ul className="cartelle">{rie.cartelle.map(c => (
          <li key={c.percorso}><span className="invii__nome">{c.percorso}</span>
            <span className="tabella__meta">{c.esito.file ?? 0} file, ultima scansione {c.ultima?.slice(0, 16).replace('T', ' ')}</span></li>))}</ul>)}
      {rie.cartelle.length > 0 && <button type="button" className="btn btn--piccolo" onClick={() => fai('riscansiona', `/organizzazioni/${org.slug}/cartelle/riscansiona`)} disabled={!!invio} aria-busy={invio === 'riscansiona'}>{invio === 'riscansiona' ? 'Scansiono…' : 'Rifai la scansione'}</button>}
      {esito && <p className="brain__nota" role="status">{esito.map(r => r.errore ? r.errore : `${r.file} file: ${r.nuovi} nuovi, ${r.modificati} modificati, ${r.invariati} invariati, ${r.spariti} spariti`).join(' ')}</p>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}

// Google Drive: cosa leggere dai Drive collegati. Gli account si collegano nella scheda Collegamenti.
function Drive({ org, onCambio }) {
  const st = useDati(`/organizzazioni/${org.slug}/collegamenti`, [org.slug]);
  const av = useDati(`/organizzazioni/${org.slug}/drive/avanzamento`, [org.slug]);
  const [link, setLink] = useState('');
  const [email, setEmail] = useState('');
  const [errore, setErrore] = useState('');
  const inCorso = av.dati?.fase === 'elenco';
  useEffect(() => { if (!inCorso) return; const t = setTimeout(() => { av.ricarica(); st.ricarica(); onCambio(); }, 2500); return () => clearTimeout(t); }, [av.dati]);
  const puo = usePuoScrivere();
  async function importa(tipo, dati) {
    setErrore('');
    try { await api(`/organizzazioni/${org.slug}/drive/${tipo}`, { metodo: 'POST', dati }); av.ricarica(); setLink(''); }
    catch (e) { setErrore(e.message); }
  }
  const tutto = c => confirm(`Leggere tutto il Drive di ${c.email}? Entrano nella memoria di ${org.nome} tutti i documenti, anche quelli personali.`) && importa('cartella', { tutto: true, collegamento: c.id });
  async function togli(f) {
    if (!confirm(`Smettere di rileggere "${f.nome}"? I documenti già letti restano nella memoria.`)) return;
    try { await api(`/organizzazioni/${org.slug}/drive/fonti/${f.id}`, { metodo: 'DELETE' }); st.ricarica(); } catch (e) { setErrore(e.message); }
  }
  const a = av.dati;
  if (!puo) return null;
  return (
    <section className="sezione" aria-labelledby="drive-titolo">
      <h2 id="drive-titolo">Google Drive</h2>
      <Stati stato={st} righe={2} vuoto={null}>
        {s => {
          const drive = s.collegamenti.filter(c => c.servizio === 'drive');
          if (!drive.length) return (
            <div className="vuoto"><p>Nessun Drive collegato. Collegane uno, o più di uno: JazzGrant chiede solo la lettura e non salva copie dei file.</p>
              <Link className="btn btn--primario" a="/impostazioni?sezione=collegamenti">Vai ai collegamenti</Link></div>);
          return <>
            <p className="brain__nota">Collegati: {drive.map(c => c.email + (c.errore ? ' (da ricollegare)' : '')).join(', ')}. <Link a="/impostazioni?sezione=collegamenti">Gestisci</Link></p>
            <div className="griglia-campi">
              <form className="cartella-form" onSubmit={e => { e.preventDefault(); importa('cartella', { link }); }}>
                <Campo etichetta="Link di una cartella" aiuto="Con le sottocartelle. Poi si rilegge da sola ogni 6 ore"><input value={link} onChange={e => setLink(e.target.value)} inputMode="url" /></Campo>
                <button type="submit" className="btn" disabled={inCorso || !link.trim()}>Leggi la cartella</button>
              </form>
              <form className="cartella-form" onSubmit={e => { e.preventDefault(); importa('condivisi', { email }); }}>
                <Campo etichetta="Tutto ciò che mi ha condiviso" aiuto="Email del proprietario dei file. Solo questa volta"><input type="email" value={email} onChange={e => setEmail(e.target.value)} autoComplete="off" /></Campo>
                <button type="submit" className="btn" disabled={inCorso || !email.trim()}>Leggi i condivisi</button>
              </form>
            </div>
            <div className="zona__azioni">{drive.filter(c => !s.fonti.some(f => f.collegamento_id === c.id && f.rif === 'root')).map(c =>
              <button key={c.id} type="button" className="btn btn--piccolo" disabled={inCorso} onClick={() => tutto(c)}>Leggi tutto il Drive di {c.email}</button>)}</div>
            {s.fonti.length > 0 && <ul className="cartelle">{s.fonti.map(f => (
              <li key={f.id}><span className="invii__nome">{f.nome}</span><span className="tabella__meta">{f.email}, {f.ultima ? `${f.esito.file} file, letta il ${new Date(f.ultima).toLocaleString('it-IT', { dateStyle: 'short', timeStyle: 'short' })}` : 'prima lettura in corso'}</span>
                <span><button type="button" className="btn btn--testo btn--piccolo" onClick={() => togli(f)}>Togli</button></span></li>))}</ul>}
          </>;
        }}
      </Stati>
      {a?.fase && <p className="brain__nota" aria-live="polite">
        {a.fase === 'elenco' ? `Elenco i file (${a.descrizione}): ${a.trovati} trovati in ${a.cartelle} cartelle…`
          : a.fase === 'fatto' ? `Lettura ${a.descrizione}: ${a.trovati} file, ${a.nuovi} nuovi, ${a.modificati} modificati, ${a.invariati} già presenti. Le schede si scrivono una alla volta.`
          : `Lettura non riuscita: ${a.errore}`}</p>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}

export default function OrgBrain({ org, onCambio }) {
  const { parametri } = usePercorso();
  const categoria = parametri.get('categoria') || '';
  const aperto = parametri.get('doc');
  const statoF = parametri.get('stato') || '';
  const docs = useDati(`/organizzazioni/${org.slug}/documenti`, [org.slug]);
  const rie = useDati(`/organizzazioni/${org.slug}/documenti/riepilogo`, [org.slug]);
  const [proposta, setProposta] = useState(null);
  const [chiedo, setChiedo] = useState('');
  const [erroreProposta, setErroreProposta] = useState('');
  const puo = usePuoScrivere();

  // Finché c'è qualcosa in lettura, l'elenco si aggiorna da solo.
  // Finché la coda lavora, il riepilogo si aggiorna ogni 3 s e l'elenco ogni 15 s.
  const inCoda = rie.dati?.perStato['in-coda'] || 0;
  const lavora = inCoda > 0 || (rie.dati?.schede.rivedere > 0 && !rie.dati?.ai.pausaFino);
  useEffect(() => { if (!lavora) return; const t = setTimeout(rie.ricarica, 3000); return () => clearTimeout(t); }, [rie.dati]);
  useEffect(() => { if (!lavora) return; const t = setTimeout(docs.ricarica, 15000); return () => clearTimeout(t); }, [docs.dati, lavora]);
  const aggiorna = () => { docs.ricarica(); rie.ricarica(); };

  async function proponi(da) {
    setChiedo(da); setErroreProposta(''); setProposta(null);
    try { setProposta(await api(`/organizzazioni/${org.slug}/profilo-${da}`, { metodo: 'POST' })); }
    catch (e) { setErroreProposta(e.message); } finally { setChiedo(''); }
  }

  // I doppioni non sono schede: si vedono solo scegliendoli dallo stato.
  const schede = docs.dati?.filter(d => d.stato !== 'doppione');
  const conta = Object.fromEntries(CATEGORIE.map(([k]) => [k, schede?.filter(d => d.categoria === k).length || 0]));
  return (
    <div className="brain">
      <Scrive><div className="brain__profilo">
        <button type="button" className="btn" onClick={() => proponi('dal-sito')} disabled={!org.sito || !!chiedo} aria-busy={chiedo === 'dal-sito'}>
          {chiedo === 'dal-sito' ? 'Leggo il sito…' : 'Profilo dal sito'}</button>
        <button type="button" className="btn" onClick={() => proponi('dai-documenti')} disabled={!docs.dati?.some(d => d.stato === 'letto') || !!chiedo} aria-busy={chiedo === 'dai-documenti'}>
          {chiedo === 'dai-documenti' ? 'Leggo le schede…' : 'Profilo dai documenti'}</button>
        {!org.sito && <span className="brain__nota">Per il profilo dal sito serve il sito nell'anagrafica.</span>}
      </div></Scrive>
      {erroreProposta && <div className="avviso" role="alert"><p>{erroreProposta}</p></div>}
      {puo && proposta && <Proposta org={org} risposta={proposta} onChiudi={() => setProposta(null)} onApplicata={() => { setProposta(null); onCambio(); }} />}

      {rie.dati && <Riepilogo org={org} rie={rie.dati} onCambio={aggiorna} />}
      <Scrive>
        <Caricamento org={org} onFatto={aggiorna} />
        {rie.dati && <Cartelle org={org} rie={rie.dati} onCambio={aggiorna} />}
        <Drive org={org} onCambio={aggiorna} />
      </Scrive>

      <section className="sezione" aria-labelledby="schede-titolo">
        <h2 id="schede-titolo">Schede della memoria</h2>
        <div className="schede" role="tablist" aria-label="Categorie">
          {[['', 'Tutte'], ...CATEGORIE].map(([k, n]) => (
            <button key={k} type="button" role="tab" aria-selected={categoria === k} className="scheda" onClick={() => impostaParametro('categoria', k)}>
              {n}{docs.dati ? ` (${k ? conta[k] : schede.length})` : ''}</button>))}
        </div>
        <div className="vassoio brain__filtri">
          <Campo etichetta="Stato">
            <select value={statoF} onChange={e => impostaParametro('stato', e.target.value)}>
              <option value="">Tutti</option>
              {['letto', 'in-coda', 'scansione', 'doppione', 'errore'].map(k => <option key={k} value={k}>{STATI[k]}</option>)}
            </select>
          </Campo>
        </div>
        <Stati stato={docs} vuoto={<p>Nessun documento ancora. Carica qui sopra statuto, presentazioni, progetti passati e PIF dei partner: JazzGrant li legge e scrive una scheda per ciascuno, ordinata per categoria.</p>}>
          {lista => {
            const visibili = lista.filter(d => (!categoria || d.categoria === categoria) && (statoF ? d.stato === statoF : d.stato !== 'doppione'));
            return (
              <div className={aperto ? 'due-colonne' : ''}>
                <div>
                  {inCoda > 0 && <p className="conta">{inCoda} documenti in lettura, uno alla volta.</p>}
                  {visibili.length === 0 && <div className="vuoto"><p>Nessun documento in questa categoria.</p></div>}
                  {CATEGORIE.filter(([k]) => visibili.some(d => d.categoria === k)).map(([k, nome]) => (
                    <div key={k} className="categoria">
                      <h3>{nome}</h3>
                      <ul className="documenti">{visibili.filter(d => d.categoria === k).map(d => (
                        <li key={d.id} className={'documento' + (String(d.id) === aperto ? ' documento--aperto' : '')}>
                          <div className="documento__riga">
                            <button type="button" className="documento__titolo" onClick={() => impostaParametro('doc', String(d.id))}>{d.titolo}</button>
                            <span className={'tag' + (d.stato === 'errore' ? ' tag--errore' : d.stato === 'letto' ? '' : ' tag--attivo')}>{STATI[d.stato] || d.stato}</span>
                          </div>
                          {d.sintesi && <p className="documento__sintesi">{d.sintesi.length > 220 ? d.sintesi.slice(0, 219) + '…' : d.sintesi}</p>}
                          {d.errore && <p className="errore-campo">{d.errore}</p>}
                          <span className="tabella__meta">{d.percorso}</span>
                        </li>))}</ul>
                    </div>))}
                </div>
                {aperto && <Scheda org={org} id={aperto} onElimina={puo ? () => { impostaParametro('doc', ''); aggiorna(); } : null} />}
              </div>);
          }}
        </Stati>
      </section>
    </div>);
}
