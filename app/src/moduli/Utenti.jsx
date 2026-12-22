// Utenti e permessi (Impostazioni, solo admin): ruoli, organizzazioni visibili, inviti.
import { useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { useDati, Stati, Campo, Etichetta, dataBreve } from '../ui.jsx';
import '../styles/accesso.css';

export const RUOLI = [['admin', 'Amministratore'], ['membro', 'Membro'], ['lettore', 'Lettore']];
const nomeRuolo = r => Object.fromEntries(RUOLI)[r] || r;
const giorno = iso => (iso ? dataBreve(iso.slice(0, 10)) : tr('mai'));

// Le organizzazioni come caselle: l'admin le vede tutte, gli altri solo quelle spuntate.
function SceltaOrg({ org, scelte, cambia, legenda }) {
  if (!org.length) return <p className="conta">Nessuna organizzazione ancora: creala nella scheda Organizzazioni.</p>;
  return (
    <fieldset className="imp-org">
      <legend className="campo__etichetta">{legenda}</legend>
      {org.map(o => <label key={o.id}><input type="checkbox" checked={scelte.includes(o.id)}
        onChange={e => cambia(e.target.checked ? [...scelte, o.id] : scelte.filter(x => x !== o.id))} /> {o.nome}</label>)}
    </fieldset>);
}

function NuovoInvito({ fatto, email, org }) {
  const [v, setV] = useState({ email: '', ruolo: 'membro', org: [], manda_email: false });
  const [esito, setEsito] = useState(null);
  const [errore, setErrore] = useState('');
  const [attesa, setAttesa] = useState(false);
  const [copiato, setCopiato] = useState(false);
  const invia = async e => {
    e.preventDefault(); setErrore(''); setEsito(null); setAttesa(true); setCopiato(false);
    try { setEsito(await api('/inviti', { metodo: 'POST', dati: v })); setV({ ...v, email: '' }); fatto(); }
    catch (err) { setErrore(err.message); }
    setAttesa(false);
  };
  return (
    <section className="sezione">
      <h2>Invita una persona</h2>
      <form onSubmit={invia}>
        <div className="utenti-invito">
          <Campo etichetta="Email"><input type="email" required value={v.email} onChange={e => setV({ ...v, email: e.target.value })} /></Campo>
          <Campo etichetta="Ruolo">
            <select value={v.ruolo} onChange={e => setV({ ...v, ruolo: e.target.value })}>{RUOLI.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select>
          </Campo>
        </div>
        {v.ruolo !== 'admin' && <SceltaOrg org={org} scelte={v.org} cambia={x => setV({ ...v, org: x })} legenda="Organizzazioni che vedrà" />}
        {email && <label className="imp-spunta"><input type="checkbox" checked={v.manda_email} onChange={e => setV({ ...v, manda_email: e.target.checked })} /> Manda anche per email</label>}
        <button className="btn btn--primario imp-azione" disabled={attesa} aria-busy={attesa}>Crea l'invito</button>
      </form>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      {esito && <div role="status">
        <p className="conta">{esito.inviata ? 'Email partita. ' : ''}{esito.errore_email ? esito.errore_email + ' ' : ''}Il link vale 7 giorni, si usa una volta e si vede solo adesso: copialo.</p>
        <div className="utenti-link">
          <input readOnly value={esito.link} aria-label="Link dell'invito" onFocus={e => e.target.select()} />
          <button type="button" className="btn btn--piccolo" onClick={() => navigator.clipboard.writeText(esito.link).then(() => setCopiato(true))}>{copiato ? 'Copiato' : 'Copia il link'}</button>
        </div>
      </div>}
    </section>);
}

function Permessi({ u, org, salva }) {
  const [scelte, setScelte] = useState(u.org);
  if (u.ruolo === 'admin') return <span className="tabella__meta">Tutte</span>;
  return (
    <details className="imp-permessi">
      <summary>{u.org.length ? `${u.org.length} di ${org.length}` : 'Nessuna'}</summary>
      <SceltaOrg org={org} scelte={scelte} cambia={setScelte} legenda={`Organizzazioni che vede ${u.nome}`} />
      <button type="button" className="btn btn--piccolo" onClick={() => salva({ org: scelte })}>Salva</button>
    </details>);
}

export default function Utenti({ io }) {
  const utenti = useDati('/utenti');
  const inviti = useDati('/inviti');
  const stato = useDati('/stato');
  const org = useDati('/organizzazioni?archiviate=1');
  const lista = org.dati || [];
  const [errore, setErrore] = useState('');
  const cambia = async (u, dati, domanda) => {
    if (domanda && !confirm(domanda)) return utenti.ricarica();
    setErrore('');
    try {
      await api('/utenti/' + u.id, { metodo: 'PATCH', dati });
      if (u.id === io.utente.id && dati.ruolo) return location.reload(); // ti sei tolto l'admin: l'interfaccia cambia
    } catch (e) { setErrore(e.message); }
    utenti.ricarica();
  };
  const revoca = async i => {
    if (!confirm(`Revocare l'invito per ${i.email}? Il link smette di funzionare.`)) return;
    try { await api('/inviti/' + i.id, { metodo: 'DELETE' }); inviti.ricarica(); } catch (e) { setErrore(e.message); }
  };
  const nomi = ids => ids.map(id => lista.find(o => o.id === id)?.nome).filter(Boolean).join(', ') || tr('nessuna');
  return (
    <>
      <p className="conta">L'amministratore fa tutto. Il membro lavora sulle organizzazioni che gli assegni. Il lettore le vede e basta: non può cambiare nulla.</p>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <section className="sezione">
        <h2>Account</h2>
        <Stati stato={utenti} vuoto={<p>Nessun account. Il primo amministratore si crea al primo avvio.</p>}>
          {lu => <div className="imp-scorre"><table className="tabella">
            <thead><tr><th>Nome</th><th>Ruolo</th><th>Organizzazioni</th><th>Ultimo accesso</th><th><span className="visually-hidden">Azioni</span></th></tr></thead>
            <tbody>{lu.map(u => (
              <tr key={u.id} className={u.attivo ? undefined : 'utenti-spento'}>
                <td>{u.nome}<span className="tabella__meta">{u.email}{u.attivo ? '' : ', ' + tr('disattivato')}</span></td>
                <td><select aria-label={`Ruolo di ${u.nome}`} value={u.ruolo} onChange={e => cambia(u, { ruolo: e.target.value },
                  `${u.nome} diventa ${lingua === 'it' ? nomeRuolo(e.target.value).toLowerCase() : nomeRuolo(e.target.value)}.${e.target.value === 'admin' ? ' Potrà gestire utenti, organizzazioni e Google Drive.' : ''} Confermi?`)}>
                  {RUOLI.map(([k, n]) => <option key={k} value={k}>{n}</option>)}</select></td>
                <td><Permessi key={u.org.join()} u={u} org={lista} salva={d => cambia(u, d)} /></td>
                <td>{giorno(u.ultimo_accesso)}</td>
                <td>{u.id !== io.utente.id && (u.attivo
                  ? <button type="button" className="btn btn--piccolo" onClick={() => cambia(u, { attivo: false }, `Disattivare ${u.nome}? Esce subito da tutti i dispositivi e non può più accedere.`)}>Disattiva</button>
                  : <button type="button" className="btn btn--piccolo" onClick={() => cambia(u, { attivo: true })}>Riattiva</button>)}</td>
              </tr>))}</tbody>
          </table></div>}
        </Stati>
      </section>
      <NuovoInvito fatto={inviti.ricarica} email={stato.dati?.email} org={lista.filter(o => !o.archiviata)} />
      <section className="sezione">
        <h2>Inviti in sospeso</h2>
        <Stati stato={inviti} righe={2} vuoto={<p>Nessun invito in sospeso. Crea un invito qui sopra e manda il link alla persona.</p>}>
          {li => <div className="imp-scorre"><table className="tabella">
            <thead><tr><th>Email</th><th>Ruolo</th><th>Organizzazioni</th><th>Scade</th><th><span className="visually-hidden">Azioni</span></th></tr></thead>
            <tbody>{li.map(i => (
              <tr key={i.id}><td>{i.email}</td><td>{nomeRuolo(i.ruolo)}</td><td>{i.ruolo === 'admin' ? 'Tutte' : nomi(i.org)}</td><td><Etichetta data={i.scade} compatta /></td>
                <td><button type="button" className="btn btn--testo btn--piccolo" onClick={() => revoca(i)}>Revoca</button></td></tr>))}</tbody>
          </table></div>}
        </Stati>
      </section>
    </>);
}
