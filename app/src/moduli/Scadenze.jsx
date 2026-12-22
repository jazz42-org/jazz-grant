import { useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro } from '../router.jsx';
import { useDati, useOrg, Stati, Etichetta, Testata, Campo, oggiISO, giorniA, dataBreve, usePuoScrivere, Scrive } from '../ui.jsx';
import '../styles/scadenze.css';

const TIPI = [['candidatura', 'Candidatura'], ['esito', 'Esito'], ['avvio', 'Avvio'], ['report-intermedio', 'Report intermedio'], ['report-finale', 'Report finale'], ['pagamento', 'Pagamento'], ['altro', 'Altro']];
const nomeTipo = t => (TIPI.find(x => x[0] === t) || TIPI[6])[1];
const MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
const GIORNI = ['Lun', 'Mar', 'Mer', 'Gio', 'Ven', 'Sab', 'Dom'];
const iso = (a, m, g) => `${a}-${String(m).padStart(2, '0')}-${String(g).padStart(2, '0')}`;
const spostaMese = (mese, n) => { const [a, m] = mese.split('-').map(Number); return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7); };

function Nuova({ slug, onFatto }) {
  const [v, setV] = useState({ titolo: '', data: '', ora: '', tipo: 'candidatura', note: '' });
  const [errore, setErrore] = useState('');
  const [invio, setInvio] = useState(false);
  const puo = usePuoScrivere();
  const c = k => ({ name: k, value: v[k], onChange: e => setV({ ...v, [k]: e.target.value }) });
  async function salva(e) {
    e.preventDefault();
    if (!v.titolo.trim() || !v.data) { setErrore('Servono almeno il titolo e la data.'); return; }
    setInvio(true); setErrore('');
    try { await api(`/organizzazioni/${slug}/scadenze`, { metodo: 'POST', dati: v }); onFatto(); }
    catch (err) { setErrore(err.message); } finally { setInvio(false); }
  }
  if (!puo) return null;
  return (
    <form className="foglio scad-nuova" onSubmit={salva} noValidate>
      <h2>Nuova scadenza</h2>
      <div className="griglia-campi">
        <Campo etichetta="Titolo"><input {...c('titolo')} aria-invalid={!!errore && !v.titolo.trim()} /></Campo>
        <Campo etichetta="Data"><input {...c('data')} type="date" aria-invalid={!!errore && !v.data} /></Campo>
        <Campo etichetta="Ora" aiuto="Facoltativa, ora di Bruxelles"><input {...c('ora')} type="time" /></Campo>
        <Campo etichetta="Tipo"><select {...c('tipo')}>{TIPI.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></Campo>
      </div>
      <Campo etichetta="Note"><textarea {...c('note')} rows={2} /></Campo>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <button type="submit" className="btn btn--primario" disabled={invio} aria-busy={invio}>{invio ? 'Salvo…' : 'Aggiungi la scadenza'}</button>
    </form>);
}

function Calendario({ lista, mese, eventi }) {
  const [a, m] = mese.split('-').map(Number);
  const primo = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7;   // lunedì = 0
  const giorni = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const celle = [...Array(primo).fill(null), ...Array.from({ length: giorni }, (_, i) => i + 1)];
  while (celle.length % 7) celle.push(null);
  const oggi = oggiISO();
  // Mese vuoto: si dice dov'è la prossima, invece di sfogliare alla cieca
  const prossima = !lista.some(s => s.data?.startsWith(mese)) && lista.filter(s => !s.fatta && s.data >= oggi).sort((x, y) => x.data.localeCompare(y.data))[0];
  return (
    <>
      <div className="cal__nav">
        <button type="button" className="btn btn--piccolo" onClick={() => impostaParametro('mese', spostaMese(mese, -1))}>Mese prima</button>
        <h2 className="cal__mese" aria-live="polite">{MESI[m - 1]} {a}</h2>
        <button type="button" className="btn btn--piccolo" onClick={() => impostaParametro('mese', spostaMese(mese, 1))}>Mese dopo</button>
        <button type="button" className="btn btn--testo btn--piccolo" onClick={() => impostaParametro('mese', '')}>Oggi</button>
      </div>
      {prossima && <p className="cal__prossima">Nessuna scadenza a {lingua === 'it' ? MESI[m - 1].toLowerCase() : MESI[m - 1]}. La prossima: {dataBreve(prossima.data)}, {prossima.titolo}.
        <button type="button" className="btn btn--testo btn--piccolo" onClick={() => impostaParametro('mese', prossima.data.slice(0, 7))}>Vai a {lingua === 'it' ? MESI[+prossima.data.slice(5, 7) - 1].toLowerCase() : MESI[+prossima.data.slice(5, 7) - 1]}</button></p>}
      <div className="cal" role="grid" aria-label={`Scadenze di ${MESI[m - 1]} ${a}`}>
        {GIORNI.map(g => <div key={g} className="cal__intestazione" role="columnheader">{g}</div>)}
        {celle.map((g, i) => {
          if (!g) return <div key={i} className="cal__giorno cal__giorno--fuori" role="gridcell" />;
          const d = iso(a, m, g), qui = lista.filter(s => s.data === d);
          return (
            <div key={i} role="gridcell" className={'cal__giorno' + (d === oggi ? ' cal__giorno--oggi' : '')}>
              <span className="cal__numero">{g}</span>
              {qui.map(s => (
                <div key={s.id} className={`cal__voce cal__voce--${s.tipo || 'altro'}${s.fatta ? ' cal__voce--fatta' : ''}`}>
                  <Etichetta data={s.data} ora={s.ora} compatta />
                  <span className="cal__titolo">{s.fatta ? 'Fatta: ' : ''}{s.titolo}</span>
                </div>))}
              {eventi.filter(e => e.data === d).map(e => (
                <a key={e.id} className="cal__voce cal__voce--google" href={e.link} target="_blank" rel="noreferrer" title={`Google Calendar di ${e.account}`}>
                  <span className="cal__titolo">{e.ora ? e.ora + ' ' : ''}{e.titolo}</span></a>))}
            </div>);
        })}
      </div>
    </>);
}

function Elenco({ lista, slug, ricarica }) {
  const puo = usePuoScrivere();
  const prossime = lista.filter(s => { const g = giorniA(s.data); return g <= 90 && (g >= 0 || !s.fatta); });
  async function cambia(s, dati) { await api(`/organizzazioni/${slug}/scadenze/${s.id}`, { metodo: 'PATCH', dati }); ricarica(); }
  async function elimina(s) {
    if (!confirm(`Eliminare la scadenza "${s.titolo}" del ${dataBreve(s.data)}?`)) return;
    await api(`/organizzazioni/${slug}/scadenze/${s.id}`, { metodo: 'DELETE' }); ricarica();
  }
  if (!prossime.length) return <div className="vuoto"><p>Nessuna scadenza nei prossimi 90 giorni. Le altre sono nel calendario.</p></div>;
  return (
    <>
      <p className="conta">{prossime.length} scadenze nei prossimi 90 giorni, più quelle passate non ancora fatte</p>
      <table className="tabella">
        <thead><tr><th>Scadenza</th><th>Cosa</th><th>Tipo</th><th>Fatta</th>{puo && <th><span className="visually-hidden">Azioni</span></th>}</tr></thead>
        <tbody>{prossime.map(s => (
          <tr key={s.id} className={s.fatta ? 'scad--fatta' : ''}>
            <td><Etichetta data={s.data} ora={s.ora} compatta /></td>
            <td>{s.titolo}{s.note && <span className="tabella__meta">{s.note}</span>}</td>
            <td><span className="tag">{nomeTipo(s.tipo)}</span></td>
            <td>{puo ? <input type="checkbox" className="scad__spunta" checked={!!s.fatta} onChange={e => cambia(s, { fatta: e.target.checked })} aria-label={`Segna fatta: ${s.titolo}`} /> : s.fatta ? 'Sì' : 'No'}</td>
            {puo && <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => elimina(s)}>Elimina</button></td>}
          </tr>))}</tbody>
      </table>
    </>);
}

function Feed({ slug }) {
  const f = useDati(`/organizzazioni/${slug}/ics`, [slug]);
  const [copiato, setCopiato] = useState(false);
  async function rigenera() {
    if (!confirm('Il link attuale smetterà di funzionare e chi si è abbonato dovrà aggiungere quello nuovo. Rigenerare?')) return;
    await api(`/organizzazioni/${slug}/ics/rigenera`, { metodo: 'POST' }); f.ricarica();
  }
  async function copia(url) { await navigator.clipboard.writeText(url); setCopiato(true); setTimeout(() => setCopiato(false), 2000); }
  return (
    <details className="foglio scad-feed">
      <summary>Le scadenze in un altro calendario</summary>
      <p className="scad-feed__nota">Serve a chi usa Outlook, iPhone o un Google Calendar non collegato. Gli account collegati ricevono già le scadenze da soli.</p>
      <Stati stato={f} righe={2} vuoto={<p>Link del calendario non disponibile.</p>}>
        {d => <>
          <Campo etichetta="Link del calendario (ICS)" aiuto="È segreto: chi lo ha vede le scadenze. Se finisce in mani sbagliate, rigeneralo.">
            <input readOnly value={d.url} onFocus={e => e.target.select()} />
          </Campo>
          <div className="scad-feed__azioni">
            <button type="button" className="btn btn--piccolo" onClick={() => copia(d.url)}>{copiato ? 'Copiato' : 'Copia il link'}</button>
            <a className="btn btn--piccolo" href={d.percorso + '?scarica=1'} download>Scarica il file .ics</a>
            <Scrive><button type="button" className="btn btn--testo btn--piccolo" onClick={rigenera}>Rigenera il link</button></Scrive>
          </div>
          <div className="scad-feed__modi">
            <div>
              <h3>Abbonati: si aggiorna da solo</h3>
              <ol>
                <li>Apri Google Calendar sul computer.</li>
                <li>A sinistra, accanto ad "Altri calendari", premi + e scegli "Da URL".</li>
                <li>Incolla il link e premi "Aggiungi calendario". Google lo rilegge ogni qualche ora.</li>
              </ol>
              <p className="scad-feed__nota">Funziona solo se JazzGrant è raggiungibile da internet. Se gira solo sul tuo computer Google non lo vede: usa l'importazione.</p>
            </div>
            <div>
              <h3>Importa: la fotografia di oggi</h3>
              <ol>
                <li>Scarica il file .ics.</li>
                <li>In Google Calendar apri Impostazioni, poi "Importa ed esporta".</li>
                <li>Scegli il file e il calendario, poi "Importa". Le scadenze aggiunte dopo vanno reimportate.</li>
              </ol>
            </div>
          </div>
        </>}
      </Stati>
    </details>);
}

export default function Scadenze() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const [nuova, setNuova] = useState(false);
  const puo = usePuoScrivere();
  const slug = org?.slug;
  const dati = useDati(slug && `/organizzazioni/${slug}/scadenze`, [slug]);
  const mese = /^\d{4}-\d{2}$/.test(parametri.get('mese') || '') ? parametri.get('mese') : oggiISO().slice(0, 7);
  const google = useDati(slug && `/organizzazioni/${slug}/eventi?mese=${mese}`, [slug, mese]);
  const vista = parametri.get('vista') === 'elenco' ? 'elenco' : 'calendario';
  const eventi = google.dati?.eventi || [], errori = google.dati?.errori || (google.errore ? [google.errore] : []);

  if (!org) return (<>
    <Testata titolo="Scadenze" />
    <div className="vuoto"><p>Le scadenze sono per organizzazione: aggiungine una per iniziare.</p>
      <Scrive soloAdmin><Link a="/organizzazioni/nuova" className="btn btn--primario">Aggiungi un'organizzazione</Link></Scrive></div>
  </>);

  return (
    <>
      <Testata titolo="Scadenze" sotto={`Candidature, esiti, report e pagamenti di ${org.nome}, anche nel tuo Google Calendar.`}
        azioni={<Scrive><Link a="/impostazioni?sezione=collegamenti" className="btn">Collega Google Calendar</Link><button type="button" className="btn btn--primario" onClick={() => setNuova(!nuova)} aria-expanded={nuova}>{nuova ? 'Chiudi' : 'Aggiungi scadenza'}</button></Scrive>} />
      {nuova && puo && <Nuova slug={slug} onFatto={() => { setNuova(false); dati.ricarica(); }} />}
      <div className="schede" role="tablist" aria-label="Vista">
        <button type="button" role="tab" className="scheda" aria-selected={vista === 'calendario'} onClick={() => impostaParametro('vista', '')}>Calendario</button>
        <button type="button" role="tab" className="scheda" aria-selected={vista === 'elenco'} onClick={() => impostaParametro('vista', 'elenco')}>Prossimi 90 giorni</button>
      </div>
      {errori.map(e => <p key={e} className="errore-campo" role="alert">{e}</p>)}
      <Stati stato={eventi.length && dati.dati && !dati.dati.length && vista === 'calendario' ? { ...dati, dati: { vuota: true } } : dati} vuoto={<>
        <p>Nessuna scadenza per {org.nome}. Aggiungi a mano la prima, per esempio la data di una candidatura; quelle dei progetti arrivano da sole.</p>
        <Scrive><button type="button" className="btn btn--primario" onClick={() => setNuova(true)}>Aggiungi una scadenza</button></Scrive></>}>
        {l => { const lista = l.vuota ? [] : l; return vista === 'elenco' ? <Elenco lista={lista} slug={slug} ricarica={dati.ricarica} /> : <Calendario lista={lista} mese={mese} eventi={eventi} />; }}
      </Stati>
      <Feed slug={slug} />
    </>);
}
