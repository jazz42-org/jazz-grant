import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, vai, impostaParametro } from '../router.jsx';
import { useDati, useOrg, Stati, Testata, Campo, Logo, usePuoScrivere, Scrive } from '../ui.jsx';
import OrgBrain, { Proposta } from './OrgBrain.jsx';
import OrgPif from './OrgPif.jsx';
import OrgCollegamenti from './OrgCollegamenti.jsx';

const TIPI_DATI = ['Associazione', 'APS', 'ODV', 'Impresa sociale', 'Cooperativa sociale', 'Fondazione', 'Ente pubblico', 'Comune', 'Scuola', 'Università', 'Ente di formazione', 'Impresa', 'Gruppo informale di giovani'];
const VOCI = [['nome', 'Nome'], ['tipo', 'Tipo'], ['sito', 'Sito'], ['citta', 'Città'], ['regione', 'Regione'], ['paese', 'Paese'], ['oid', 'OID'], ['pic', 'PIC'], ['settori', 'Settori'], ['temi', 'Temi'], ['target', 'Target'], ['descrizione', 'Descrizione']];
const lista = s => s.split(',').map(x => x.trim()).filter(Boolean);

// Il server salva solo indirizzi http(s).
const Sito = ({ url }) => (/^https?:\/\//.test(url || '') ? <a href={url} target="_blank" rel="noreferrer">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a> : 'Sito non disponibile');

// I campi vuoti che i documenti sanno già riempire: si propongono, decide una persona.
function Completa({ o, onCambio }) {
  const [proposta, setProposta] = useState(null);
  const [lavoro, setLavoro] = useState(false);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere(), mancano = VOCI.filter(([k]) => k !== 'sito' && !(Array.isArray(o[k]) ? o[k].length : o[k])).map(([, n]) => n);
  if (!puo || (!mancano.length && !proposta)) return null;
  async function leggi() {
    setLavoro(true); setErrore('');
    try { setProposta(await api(`/organizzazioni/${o.slug}/profilo-dai-documenti`, { metodo: 'POST' })); } catch (e) { setErrore(e.message); }
    setLavoro(false);
  }
  return (
    <section className="completa">
      {proposta ? <Proposta org={o} risposta={proposta} onChiudi={() => setProposta(null)} onApplicata={() => { setProposta(null); onCambio(); }} />
        : <><p className="campo__aiuto">Mancano: {mancano.join(', ')}.</p>
          <Scrive><button type="button" className="btn" disabled={lavoro} aria-busy={lavoro} onClick={leggi}>{lavoro ? 'Leggo i documenti…' : 'Completa dai documenti'}</button></Scrive></>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}

function Modulo({ iniziale = {}, onSalva, testoBottone }) {
  const [v, setV] = useState({ paese: 'IT', ...iniziale, settori: (iniziale.settori || []).join(', '), temi: (iniziale.temi || []).join(', '), target: (iniziale.target || []).join(', ') });
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const puo = usePuoScrivere();
  const c = k => ({ name: k, value: v[k] || '', onChange: e => setV({ ...v, [k]: e.target.value }) });
  async function salva(e) {
    e.preventDefault();
    if (!v.nome?.trim()) { setErrore('Scrivi il nome dell\'organizzazione.'); e.target.nome.focus(); return; }
    setInvio(true); setErrore('');
    try { await onSalva({ ...v, settori: lista(v.settori), temi: lista(v.temi), target: lista(v.target) }); }
    catch (err) { setErrore(err.message); } finally { setInvio(false); }
  }
  if (!puo) return ( // sola lettura: l'anagrafica come dati
    <section className="foglio"><dl className="dl">{VOCI.filter(([k]) => v[k]).map(([k, n]) => <Fragment key={k}><dt>{n}</dt><dd>{k === 'sito' ? <Sito url={v.sito} /> : v[k]}</dd></Fragment>)}</dl></section>);
  return (
    <form className="foglio" onSubmit={salva} noValidate>
      <div className="griglia-campi">
        <Campo etichetta="Nome"><input {...c('nome')} autoComplete="organization" aria-invalid={!!errore && !v.nome} /></Campo>
        <Campo etichetta="Tipo"><select {...c('tipo')}><option value="">Scegli</option>{TIPI_DATI.map(t => <option key={t} value={t}>{tr(t)}</option>)}</select></Campo>
        <Campo etichetta="Sito" aiuto="Incolla l'indirizzo, per esempio www.associazione.it"><input {...c('sito')} inputMode="url" autoComplete="url" /></Campo>
        <Campo etichetta="Città"><input {...c('citta')} autoComplete="address-level2" /></Campo>
        <Campo etichetta="Regione"><input {...c('regione')} autoComplete="address-level1" /></Campo>
        <Campo etichetta="Paese" aiuto="Codice a due lettere"><input {...c('paese')} maxLength={2} /></Campo>
        <Campo etichetta="OID" aiuto="Organisation ID Erasmus+, es. E10012345"><input {...c('oid')} /></Campo>
        <Campo etichetta="PIC" aiuto="Per le azioni EACEA"><input {...c('pic')} inputMode="numeric" /></Campo>
        <Campo etichetta="Settori" aiuto="Separati da virgola: gioventù, adulti, scuola, VET, sport"><input {...c('settori')} /></Campo>
        <Campo etichetta="Temi" aiuto="Inclusione, ambiente, digitale, patrimonio culturale…"><input {...c('temi')} /></Campo>
        <Campo etichetta="Target" aiuto="Chi raggiungete: giovani NEET, migranti, over 55…"><input {...c('target')} /></Campo>
      </div>
      <Campo etichetta="Descrizione" aiuto="Missione e attività in poche righe"><textarea {...c('descrizione')} /></Campo>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button type="submit" className="btn btn--primario" disabled={invio} aria-busy={invio}>{invio ? 'Salvo…' : testoBottone}</button>
    </form>);
}

// Un'immagine più grande di 1024 px si rimpicciolisce nel browser; gli SVG passano come sono.
// Un logo quasi tutto bianco su trasparente vuole un fondo scuro, altrimenti non si vede.
const LATO = 1024;
async function preparaLogo(f) {
  const img = await createImageBitmap(f).catch(() => null);
  if (!img) return { file: f, fondo: 'chiaro' }; // se non si apre, decide il server
  const k = Math.min(1, LATO / Math.max(img.width, img.height)), c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
  const x = c.getContext('2d'); x.drawImage(img, 0, 0, c.width, c.height);
  const px = x.getImageData(0, 0, c.width, c.height).data;
  let pieni = 0, chiari = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i + 3] > 128) { pieni++; if (Math.min(px[i], px[i + 1], px[i + 2]) > 225) chiari++; }
  const fondo = pieni < (px.length / 4) * 0.98 && chiari > pieni * 0.9 ? 'scuro' : 'chiaro';
  return { fondo, file: k === 1 || f.type === 'image/svg+xml' ? f : await new Promise(ok => c.toBlob(b => ok(b || f), 'image/png')) };
}

// I loghi dell'ente: se ne caricano quanti servono (bianco, nero, a colori) e si sceglie quello in uso.
function Loghi({ o, onCambio }) {
  const file = useRef(null);
  const [lavoro, setLavoro] = useState(false);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  const base = '/organizzazioni/' + o.slug + '/loghi';
  const loghi = useDati(base, [o.slug]);
  async function fai(chiamata) {
    setLavoro(true); setErrore('');
    try { await chiamata(); } catch (e) { setErrore(e.message); }
    setLavoro(false); loghi.ricarica(); onCambio();
  }
  function carica(e) {
    const scelti = [...e.target.files]; e.target.value = '';
    if (!scelti.length) return;
    fai(async () => { for (const f of scelti) { const l = await preparaLogo(f); await api(`${base}?nome=${encodeURIComponent(f.name)}&fondo=${l.fondo}`, { metodo: 'POST', file: l.file }); } });
  }
  const cambia = (l, dati) => fai(() => api(base + '/' + l.id, { metodo: 'PATCH', dati }));
  const elimina = l => confirm(`Eliminare il logo "${l.nome}"?`) && fai(() => api(base + '/' + l.id, { metodo: 'DELETE' }));
  if (!puo && !loghi.dati?.length) return null;
  return (
    <section className="loghi" aria-labelledby="loghi-titolo">
      <h2 id="loghi-titolo">Loghi</h2>
      {puo && <p className="campo__aiuto">Carica tutte le versioni che hai, in PNG, JPG, SVG o WebP. Quello in uso compare in JazzGrant e nei documenti esportati.</p>}
      {loghi.dati?.length > 0 && <ul className="loghi__elenco">{loghi.dati.map(l => (
        <li key={l.id} data-scelto={l.scelto}>
          <img className={'logo' + (l.fondo === 'scuro' ? ' logo--scuro' : '')} src={`/api${base}/${l.id}`} alt={`${l.nome}, logo di ${o.nome}`} />
          <p className="loghi__nome">{l.nome}</p>
          {puo ? <label className="imp-modello"><input type="radio" name="logo" checked={l.scelto} disabled={lavoro} onChange={() => cambia(l, { scelto: true })} /> {l.scelto ? 'In uso' : 'Usa questo'}</label> : l.scelto && <span>In uso</span>}
          <div className="testata__azioni">
            {puo && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={() => cambia(l, { fondo: l.fondo === 'scuro' ? 'chiaro' : 'scuro' })}>Fondo {l.fondo === 'scuro' ? 'chiaro' : 'scuro'}</button>}
            {puo && <button type="button" className="btn btn--testo btn--piccolo" disabled={lavoro} onClick={() => elimina(l)}>Elimina</button>}
          </div>
        </li>))}</ul>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      {puo && <button type="button" className="btn btn--piccolo" onClick={() => file.current.click()} disabled={lavoro} aria-busy={lavoro}>{lavoro ? 'Salvo…' : 'Aggiungi loghi'}</button>}
      {puo && <input ref={file} type="file" multiple hidden accept=".png,.jpg,.jpeg,.svg,.webp" onChange={carica} />}
    </section>);
}

function Nuova() {
  const { elenco, scegli } = useOrg();
  const puo = usePuoScrivere({ soloAdmin: true });
  if (!puo) return (<>
    <Testata titolo="Organizzazioni" />
    <div className="vuoto"><p>Nessuna organizzazione da mostrare. Le crea l'amministratore, che può anche assegnartene una.</p></div>
  </>);
  return (<>
    <Testata titolo="Nuova organizzazione" sotto="Bastano il nome e il sito: il resto si completa caricando i documenti." />
    <Modulo testoBottone="Crea l'organizzazione" onSalva={async v => {
      const o = await api('/organizzazioni', { metodo: 'POST', dati: v });
      elenco.ricarica(); scegli(o.slug); vai('/organizzazioni/' + o.slug + '?vista=documenti');
    }} />
  </>);
}

function Dettaglio({ slug }) {
  const { parametri } = usePercorso();
  const vista = parametri.get('vista') || 'anagrafica';
  const o = useDati('/organizzazioni/' + slug, [slug]);
  const { elenco, scegli } = useOrg();
  useEffect(() => { if (o.dati?.slug === slug) scegli(slug); }, [o.dati]); // l'organizzazione aperta diventa quella su cui si lavora
  const puo = usePuoScrivere(); // il Modulo stesso mostra solo i dati a chi non scrive
  const tutte = elenco.dati || [];
  return (<>
    {tutte.length > 1 && <nav className="cambia-ente" aria-label="Cambia organizzazione">{tutte.map(x =>
      <Link key={x.id} a={`/organizzazioni/${x.slug}?vista=${vista}`} aria-current={x.slug === slug ? 'page' : undefined}><Logo org={x} />{x.nome}{vista === 'pif' && (x.pif_anno ? ` (${x.pif_anno})` : ' (nessun PIF)')}</Link>)}</nav>}
    <Stati stato={o} vuoto={<p>Organizzazione non trovata.</p>}>
      {o2 => <Fragment key={o2.id}>
        <Testata titolo={<><Logo org={o2} className="logo--titolo" />{o2.nome}</>} sotto={<>{[o2.tipo, o2.citta, o2.oid && 'OID ' + o2.oid].filter(Boolean).map(x => x + ', ')}<Sito url={o2.sito} /></>}
          azioni={<Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn">Aggiungi un'altra</Link></Scrive>} />
        <div className="schede" role="tablist" aria-label="Viste dell'organizzazione">
          {[['anagrafica', 'Anagrafica'], ['documenti', 'Documenti e memoria'], ['collegamenti', 'Collegamenti'], ['pif', 'PIF']].map(([k, n]) =>
            <button key={k} type="button" role="tab" aria-selected={vista === k} className="scheda" onClick={() => impostaParametro('vista', k)}>{n}</button>)}
        </div>
        {vista === 'anagrafica'
          ? <><Loghi o={o2} onCambio={() => { o.ricarica(); elenco.ricarica(); }} />
            <Completa key={o2.slug} o={o2} onCambio={() => { o.ricarica(); elenco.ricarica(); }} />
            <Modulo key={JSON.stringify(VOCI.map(([k]) => o2[k]))} iniziale={o2} testoBottone="Salva" onSalva={puo ? async v => { await api('/organizzazioni/' + o2.slug, { metodo: 'PATCH', dati: v }); o.ricarica(); elenco.ricarica(); } : null} /></>
          : vista === 'pif' ? <OrgPif key={o2.slug} org={o2} onCambio={elenco.ricarica} /> : vista === 'collegamenti' ? <OrgCollegamenti org={o2} /> : <OrgBrain org={o2} onCambio={o.ricarica} />}
      </Fragment>}
    </Stati></>);
}

export default function Organizzazioni() {
  const { percorso } = usePercorso();
  const { org, elenco } = useOrg();
  const s = percorso.split('/')[2];
  if (s === 'nuova') return <Nuova />;
  if (s) return <Dettaglio slug={s} />;
  if (elenco.caricamento) return null;
  if (!org) return <Nuova />;
  vai('/organizzazioni/' + org.slug, { sostituisci: true });
  return null;
}
