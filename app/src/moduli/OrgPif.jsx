// PIF dell'organizzazione: sezioni da rivedere come nella scrittura dei progetti, bozza AI dalla memoria, PIF già pronto da caricare.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro } from '../router.jsx';
import PifCaricati from './PifCaricati.jsx';
import { useDati, Stati, usePuoScrivere, Scrive } from '../ui.jsx';
import '../styles/progetti.css';
import '../styles/pif.css';

const citate = t => [...new Set([...t.matchAll(/\[\[([^\]\n]+)\]\]/g)].map(m => m[1]))];
const mancano = t => (t.match(/\[TO COMPLETE/g) || []).length;
const statoDi = s => (!s.testo.trim() ? 'vuota' : s.stato === 'rivista' ? 'rivista' : mancano(s.testo) ? 'da completare' : 'bozza');

function Sezione({ base, lingua, s, fonti, onSalvata, segnala }) {
  const [testo, setTesto] = useState(s.testo);
  const [lavoro, setLavoro] = useState(false);
  const [msg, setMsg] = useState(null);
  const puo = usePuoScrivere();
  const modificata = testo !== s.testo;
  // arriva un testo nuovo dal server (bozza AI, salvataggio): sostituisce il riquadro solo se nessuno ci ha scritto nel frattempo
  const ricevuto = useRef(s.testo);
  useEffect(() => { const prima = ricevuto.current; ricevuto.current = s.testo; setTesto(t => (t === prima ? s.testo : t)); }, [s.testo]);
  useEffect(() => { segnala(modificata); return () => segnala(false); }, [modificata]);
  async function salva(stato) {
    setLavoro(true); setMsg(null);
    try { onSalvata(await api(`${base}/pif/${s.chiave}?lingua=${lingua}`, { metodo: 'PUT', dati: { testo, stato } })); setMsg({ ok: stato === 'rivista' ? 'Salvata e segnata come rivista: la prossima bozza AI non la tocca.' : 'Salvata.' }); }
    catch (e) { setMsg({ errore: e.message }); } finally { setLavoro(false); }
  }
  const n = mancano(testo), nomi = citate(testo);
  return (
    <section className="foglio editor__foglio" aria-labelledby="pif-sezione">
      <h2 id="pif-sezione">{s.it}</h2>
      <p className="tabella__meta">{s.en}. {s.guida}</p>
      {puo ? <label className="campo">
        <span className="campo__etichetta">Testo ({lingua === 'it' ? tr('italiano') : tr('inglese')})</span>
        <textarea className="editor__testo pif__testo" value={testo} onChange={e => setTesto(e.target.value)} lang={lingua} />
      </label> : <div className="prosa pif__lettura" lang={lingua}>{testo.trim() || 'Sezione non ancora scritta.'}</div>}
      <p className="conta">{testo.length} caratteri{n > 0 && `, ${n} ${n === 1 ? tr('dato') : tr('dati')} ${tr('da completare')}`}{modificata && ', ' + tr('non salvato')}</p>
      <Scrive>
        <div className="testata__azioni">
          <button type="button" className="btn btn--primario" onClick={() => salva('bozza')} disabled={lavoro} aria-busy={lavoro}>Salva</button>
          <button type="button" className="btn" onClick={() => salva('rivista')} disabled={lavoro || !testo.trim()}>Salva come rivista</button>
        </div>
      </Scrive>
      {msg?.errore && <p className="errore-campo" role="alert">{msg.errore}</p>}
      {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
      {nomi.length > 0 && <div className="pif__fonti">
        <h3>Da dove vengono i dati</h3>
        <ul>{nomi.map(f => <li key={f}>{fonti[f] ? <Link a={`?vista=documenti&doc=${fonti[f].id}`}>{fonti[f].titolo}</Link> : f === 'anagrafica' ? 'Anagrafica' : f} <code>{f}</code></li>)}</ul>
        <p className="campo__aiuto">Le fonti tra doppie quadre si vedono solo qui: la pagina da stampare le toglie.</p>
      </div>}
      {s.versioni.length > 0 && <details className="editor__versioni">
        <summary>Versioni precedenti ({s.versioni.length})</summary>
        <ol>{s.versioni.map((v, i) => (
          <li key={i}><span className="tabella__meta">{v.data}, {v.testo.length} caratteri</span>
            <p>{v.testo.slice(0, 220)}{v.testo.length > 220 ? '…' : ''}</p>
            {puo && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => setTesto(v.testo)}>Rimetti nel riquadro</button>}</li>))}</ol>
      </details>}
    </section>);
}

export default function OrgPif({ org, onCambio }) {
  const { parametri } = usePercorso();
  const lingua = parametri.get('lingua') === 'it' ? 'it' : 'en';
  const base = '/organizzazioni/' + org.slug;
  const dati = useDati(`${base}/pif?lingua=${lingua}`, [org.slug, lingua]);
  const [lavoro, setLavoro] = useState('');
  const [msg, setMsg] = useState(null);
  const sporca = useRef(false);
  // finché un PIF caricato è in lettura, il suo stato si aggiorna da solo
  const inLettura = dati.dati?.caricati.some(d => d.stato === 'in-coda');
  useEffect(() => { if (!inLettura) return; const t = setTimeout(dati.ricarica, 4000); return () => clearTimeout(t); }, [dati.dati]);
  const cambia = (k, v) => { if (sporca.current && !confirm('Hai modifiche non salvate in questa sezione. Le lasci?')) return; impostaParametro(k, v); };

  async function genera() {
    const scritte = dati.dati.sezioni.some(s => s.testo.trim());
    if (scritte && !confirm('Riscrivere le sezioni non ancora segnate come riviste? I testi di adesso restano nelle versioni precedenti.')) return;
    setLavoro('genera'); setMsg(null);
    try {
      const d = await api(base + '/pif/genera', { metodo: 'POST', dati: { lingua } });
      dati.ricarica();
      setMsg({ ok: (d.ai ? 'Bozza pronta: controlla ogni sezione e completa i punti segnati [TO COMPLETE].' : 'AI non attiva: ho compilato solo i dati dell\'anagrafica.') + (d.tenute.length ? ` Sezioni riviste non toccate: ${d.tenute.length}.` : '') });
    } catch (e) { setMsg({ errore: e.message }); } finally { setLavoro(''); }
  }

  return (
    <Stati stato={dati} vuoto={null}>
      {d => {
        const s = d.sezioni.find(x => x.chiave === parametri.get('sezione')) || d.sezioni[0];
        const vuoto = !d.sezioni.some(x => x.testo.trim());
        return <div className="pif">
          <PifCaricati org={org} caricati={d.caricati} annoCorrente={d.annoCorrente} onCambio={() => { dati.ricarica(); onCambio(); }} />
          <details className="pif__scrivi" open={!d.caricati.length || ['sezione', 'lingua'].some(k => parametri.has(k))}>
          <summary>Scrivi un PIF con JazzGrant</summary>
          <p className="testata__sotto">Il PIF (Partner Information Form) è la presentazione dell'ente da mandare ai possibili partner. Qui se ne prepara uno nuovo, sezione per sezione. Quando è pronto aprilo da stampare, salvalo in PDF e caricalo qui sopra.</p>
          <div className="pif__barra">
            <div className="testata__azioni" role="group" aria-label="Lingua del PIF">
              {[['en', 'Inglese'], ['it', 'Italiano']].map(([k, nome]) => <button key={k} type="button" className={"btn btn--piccolo" + (lingua === k ? " btn--primario" : "")} aria-pressed={lingua === k} onClick={() => k !== lingua && cambia('lingua', k)}>{nome}</button>)}
            </div>
            <div className="testata__azioni">
              {!vuoto && <a className="btn" href={`/api${base}/pif/esporta?lingua=${lingua}`} target="_blank" rel="noreferrer">Apri da stampare</a>}
              <Scrive><button type="button" className={'btn' + (vuoto ? ' btn--primario' : '')} onClick={genera} disabled={!!lavoro} aria-busy={lavoro === 'genera'}>{lavoro === 'genera' ? 'Scrivo, può volerci un minuto…' : d.ai ? 'Scrivi la bozza dalla memoria' : 'Compila dall\'anagrafica'}</button></Scrive>
            </div>
          </div>
          {msg?.errore && <div className="avviso" role="alert"><p>{msg.errore}</p></div>}
          {msg?.ok && <p className="conta" role="status">{msg.ok}</p>}
          <div className="editor">
            <nav aria-label="Sezioni del PIF"><ol className="editor__sezioni">{d.sezioni.map(x => {
              const st = statoDi(x);
              return <li key={x.chiave}><button type="button" className="editor__voce" aria-current={x.chiave === s.chiave ? 'true' : undefined} onClick={() => x.chiave !== s.chiave && cambia('sezione', x.chiave)}>
                <span>{x.it}</span><span className={'tag' + (st === 'rivista' ? ' tag--attivo' : '') + (st === 'vuota' ? ' tag--muto' : '')}>{st}</span></button></li>;
            })}</ol></nav>
            <Sezione key={lingua + s.chiave} base={base} lingua={lingua} s={s} fonti={d.fonti} onSalvata={dati.ricarica} segnala={v => { sporca.current = v; }} />
          </div>
          </details>
        </div>;
      }}
    </Stati>);
}
