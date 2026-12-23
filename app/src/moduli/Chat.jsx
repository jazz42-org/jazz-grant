// La chat dell'assistente: si chiede in parole proprie, scritte o dettate. La risposta cita i documenti e porta alle pagine. Ognuno vede solo le sue chat.
import { useEffect, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, impostaParametro } from '../router.jsx';
import { useDati, useOrg, Stati } from '../ui.jsx';

const NOMI = { assistente: 'Assistente', bandi: 'Bandi', progetti: 'Progetti', scadenze: 'Scadenze', posta: 'Inbox', memoria: 'Memoria', partner: 'Partner', rendiconto: 'Rendiconto', alert: 'Alert', organizzazioni: 'Organizzazione', impostazioni: 'Impostazioni' };

const Segno = ({ d }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;

// Dettatura del browser. In Chrome la voce passa dai server di Google: chi detta lo deve sapere.
const Riconoscimento = window.SpeechRecognition || window.webkitSpeechRecognition;
function Detta({ onTesto, onErrore, spento }) {
  const [ascolta, setAscolta] = useState(false);
  const r = useRef(null);
  useEffect(() => () => r.current?.abort(), []);
  if (!Riconoscimento) return null;
  function avvia() {
    if (ascolta) return r.current.stop();
    const x = r.current = new Riconoscimento();
    x.lang = locale; x.continuous = true;
    x.onresult = e => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) onTesto(e.results[i][0].transcript.trim()); };
    x.onerror = e => e.error !== 'aborted' && onErrore(e.error === 'not-allowed' ? 'Il browser non ha il permesso di usare il microfono.' : e.error === 'no-speech' ? 'Non ho sentito niente: riprova.' : 'La dettatura si è fermata: riprova.');
    x.onend = () => setAscolta(false);
    onErrore(''); setAscolta(true); x.start();
  }
  return <>{ascolta && <span className="chat__ascolto" role="status">Ti ascolto</span>}
    <button type="button" className="chat__icona" aria-label="Detta" title={ascolta ? 'Ferma la dettatura' : 'Detta. La voce passa dal servizio del tuo browser'} aria-pressed={ascolta} disabled={spento && !ascolta} onClick={avvia}><Segno d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" /></button></>;
}

// I numeri [2] diventano link al documento, {/posta} un link alla pagina (il server lascia solo pagine di JazzGrant). Il testo resta testo: nessun HTML dall'AI.
function Risposta({ m, modifica, occupato }) {
  const link = f => `/organizzazioni/${f.slug}?vista=documenti&doc=${f.id}`;
  const fonti = <ul className="chat__fonti" aria-label="Documenti usati">{m.fonti.map(f => <li key={f.n}><span className="catalogo">{f.n}</span> <Link a={link(f)}>{f.titolo}</Link> <span className="tabella__meta">{f.org}</span></li>)}</ul>;
  return (
    <div className="chat__risposta">
      <p className="chat__testo">{m.risposta.split(/(\[\d+\]|\{\/(?!\/)[^{}\n]+\})/).map((t, i) => {
        if (/^\{\/(?!\/)/.test(t)) { const a = t.slice(1, -1); return <Link key={i} a={a} className="chat__pagina">{NOMI[a.split(/[/?]/)[1]] || 'Apri'}</Link>; }
        const f = /^\[\d+\]$/.test(t) && m.fonti.find(x => x.n === Number(t.slice(1, -1)));
        return f ? <Link key={i} a={link(f)} aria-label={`Fonte ${f.n}: ${f.titolo}`}>{t}</Link> : t;
      })}</p>
      {m.modifiche?.length > 0 && <ul className="chat__modifiche" aria-label={m.modifiche.some(x => x.da_confermare) ? 'Modifiche da confermare' : 'Modifiche fatte'}>{m.modifiche.map((x, n) => <li key={n}><span>{x.testo}</span>
        <span className="chat__modifiche-azioni"><Link a={x.a}>Apri</Link>{x.annullata ? <span className="tag">Annullata</span>
          : x.da_confermare ? <button type="button" className="btn btn--piccolo" disabled={occupato} aria-label={`Conferma: ${x.testo}`} onClick={() => modifica('conferma', m.id, n)}>Conferma</button>
          : <button type="button" className="btn btn--piccolo" disabled={occupato} aria-label={`Annulla: ${x.testo}`} onClick={() => modifica('annulla', m.id, n)}>Annulla</button>}</span></li>)}</ul>}
      {m.fonti.length > 8 ? <details><summary>{m.fonti.length} documenti usati</summary>{fonti}</details> : m.fonti.length > 0 && fonti}
    </div>);
}

// La domanda, con i nomi dei file allegati.
const Domanda = ({ testo, file = [] }) => <div className="chat__domanda">{file.length > 0 && <ul className="chat__file" aria-label="File allegati">{file.map(a => <li key={a.id}><span>{a.nome}</span></li>)}</ul>}<p>{testo}</p></div>;

const FILE = '.pdf,.doc,.docx,.odt,.ods,.odp,.xls,.xlsx,.ppt,.pptx,.txt,.md,.csv', MAX_FILE = 5;
const CESTINO = 'M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v5M14 11v5', CHIUDI = 'M6 6l12 12M18 6L6 18';

export default function Chat() {
  const { elenco } = useOrg();
  const { parametri } = usePercorso();
  const id = parametri.get('chat') || '';
  const lista = useDati('/io/chat');
  const modelli = useDati('/io/modelli');
  const [modello, setModello] = useState(() => localStorage.getItem('jg-modello') || '');
  const chat = useDati(id ? '/io/chat/' + id : null, [id]);
  const [domanda, setDomanda] = useState('');
  const [ente, setEnte] = useState('');
  const [inAttesa, setInAttesa] = useState(null); // la domanda partita, con i suoi file
  const [allegati, setAllegati] = useState([]);
  const [annullo, setAnnullo] = useState(false);
  const [sopra, setSopra] = useState(false);
  const [aperto, setAperto] = useState(false); // l'elenco delle chat, sul telefono
  const [errore, setErrore] = useState('');
  const fondo = useRef(null), campo = useRef(null), scegliFile = useRef(null), chiaveFile = useRef(0);
  useEffect(() => { setAperto(false); if (matchMedia('(hover: hover)').matches) campo.current?.focus({ preventScroll: true }); }, [id]); // pronti a scrivere; sul telefono no, aprirebbe la tastiera
  const disponibili = modelli.dati || [], scelto = disponibili.some(m => m.id === modello) ? modello : disponibili[0]?.id;
  const enti = elenco.dati || [], messaggi = id && String(chat.dati?.id) === id ? chat.dati.messaggi : [];
  const vuota = !id && !inAttesa, carica = allegati.some(a => !a.id), pronta = domanda.trim() && !inAttesa && !carica;
  useEffect(() => { if (messaggi.length || inAttesa) fondo.current?.scrollIntoView({ block: 'nearest' }); }, [messaggi.length, inAttesa]);

  async function allega(file) {
    file = [...file]; if (!file.length) return;
    setErrore('');
    if (allegati.length + file.length > MAX_FILE) return setErrore(`Al massimo ${MAX_FILE} file per domanda.`);
    await Promise.all(file.map(async f => {
      const k = ++chiaveFile.current;
      setAllegati(l => [...l, { k, nome: f.name }]);
      try {
        if (f.size > 20 * 1024 * 1024) throw new Error('il file supera i 20 MB');
        const a = await api('/io/allegati?nome=' + encodeURIComponent(f.name), { metodo: 'POST', file: f });
        setAllegati(l => l.map(x => (x.k === k ? { ...x, id: a.id } : x)));
      } catch (e) { setAllegati(l => l.filter(x => x.k !== k)); setErrore(`${f.name}: ${e.message}`); }
    }));
  }
  async function chiedi() {
    if (!pronta) return;
    const testo = domanda.trim(), file = allegati;
    setInAttesa({ testo, file }); setDomanda(''); setAllegati([]); setErrore('');
    try {
      const c = await api('/io/chat' + (id ? '/' + id : ''), { metodo: 'POST', dati: { domanda: testo, modello: scelto, allegati: file.map(a => a.id), org: id ? undefined : ente || undefined } });
      id ? chat.ricarica() : impostaParametro('chat', String(c.id));
      lista.ricarica(); if (c.messaggi?.at(-1)?.modifiche?.length) elenco.ricarica();
    } catch (e) { setErrore(e.message); setDomanda(testo); setAllegati(file); } // domanda e file tornano nel campo: niente da rifare
    setInAttesa(null);
  }
  async function modifica(azione, messaggio, n) { // azione: annulla o conferma
    setAnnullo(true); setErrore('');
    try { await api(`/io/chat/${id}/${azione}`, { metodo: 'POST', dati: { messaggio, n } }); chat.ricarica(); elenco.ricarica(); } catch (e) { setErrore(e.message); }
    setAnnullo(false);
  }
  async function elimina(c) {
    if (!confirm(`Eliminare la chat "${c.titolo}"? Non si torna indietro. I documenti nella Memoria restano.`)) return;
    try { await api('/io/chat/' + c.id, { metodo: 'DELETE' }); if (String(c.id) === id) impostaParametro('chat', ''); lista.ricarica(); } catch (e) { setErrore(e.message); }
  }
  const trascina = {
    onDragOver: e => { if ([...e.dataTransfer.types].includes('Files')) { e.preventDefault(); setSopra(true); } },
    onDragLeave: e => { if (!e.currentTarget.contains(e.relatedTarget)) setSopra(false); },
    onDrop: e => { e.preventDefault(); setSopra(false); allega(e.dataTransfer.files); },
  };
  return (
    <div className="chat">
      <nav className="chat__elenco" aria-label="Le tue chat">
        <div className="chat__testa">
          <button type="button" className="btn" disabled={!id || !!inAttesa} onClick={() => impostaParametro('chat', '')}>Nuova chat</button>
          <button type="button" className="btn btn--testo chat__apri" aria-expanded={aperto} aria-controls="chat-lista" onClick={() => setAperto(!aperto)}>Le tue chat</button>
        </div>
        <div id="chat-lista" className="chat__lista" data-aperta={aperto}>
          <Stati stato={lista} righe={2} vuoto={<p>Le tue chat restano qui. Le vedi solo tu.</p>}>
            {l => <ul>{l.map(c => (
              <li key={c.id} aria-current={String(c.id) === id ? 'true' : undefined}>
                <button type="button" className="chat__voce" disabled={!!inAttesa} title={`${c.titolo} (${c.org || 'tutte le organizzazioni'})`} onClick={() => impostaParametro('chat', String(c.id))}>{c.titolo}</button>
                <button type="button" className="chat__icona chat__elimina" disabled={!!inAttesa} aria-label={`Elimina la chat ${c.titolo}`} title="Elimina" onClick={() => elimina(c)}><Segno d={CESTINO} /></button>
              </li>))}</ul>}
          </Stati>
        </div>
      </nav>
      <section className="chat__corpo" data-vuota={vuota} aria-label="Conversazione" {...trascina}>
        <h1 className={vuota ? 'chat__titolo' : 'visually-hidden'}>{vuota ? 'Cosa vuoi sapere?' : 'Assistente'}</h1>
        {id && chat.errore && <div className="avviso" role="alert"><p>{chat.errore}</p></div>}
        {!vuota && <div className="chat__messaggi" aria-live="polite">
          {messaggi.map(m => <article key={m.id}><Domanda testo={m.domanda} file={m.allegati} /><Risposta m={m} modifica={modifica} occupato={!!inAttesa || annullo} /></article>)}
          {inAttesa && <article><Domanda testo={inAttesa.testo} file={inAttesa.file} /><p className="brain__nota" role="status">Cerco la risposta…</p></article>}
          <span ref={fondo} className="chat__fondo" />
        </div>}
        <form className="chat__modulo" onSubmit={e => { e.preventDefault(); chiedi(); }}>
          {errore && <p className="errore-campo" role="alert">{errore}</p>}
          <div className={'chat__riquadro' + (sopra ? ' chat__riquadro--sopra' : '')}>
            {allegati.length > 0 && <ul className="chat__file" aria-label="File allegati">{allegati.map(a => <li key={a.k}><span>{a.nome}</span>{!a.id && <span className="tabella__meta" role="status">Leggo…</span>}
              <button type="button" aria-label={`Togli ${a.nome}`} title="Togli" onClick={() => setAllegati(l => l.filter(x => x.k !== a.k))}><Segno d={CHIUDI} /></button></li>)}</ul>}
            <textarea ref={campo} rows={1} maxLength={2000} aria-label="Scrivi all'assistente" aria-describedby="chat-nota" value={domanda} onChange={e => setDomanda(e.target.value)}
              onPaste={e => { if (e.clipboardData.files.length) { e.preventDefault(); allega(e.clipboardData.files); } }}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); chiedi(); } }} />
            <div className="chat__barra">
              <input ref={scegliFile} type="file" multiple hidden accept={FILE} onChange={e => { allega(e.target.files); e.target.value = ''; }} />
              <button type="button" className="chat__icona" aria-label="Allega file" title="Allega file: si leggono solo in questa chat" disabled={!!inAttesa || allegati.length >= MAX_FILE} onClick={() => scegliFile.current.click()}><Segno d="M12 5v14M5 12h14" /></button>
              {!id && enti.length > 1 && <label className="chat__cerca">Cerca in <select value={ente} onChange={e => setEnte(e.target.value)}><option value="">tutte le organizzazioni</option>{enti.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}</select></label>}
              {id && chat.dati && <span className="chat__modello">Cerca in {chat.dati.org || 'tutte le organizzazioni'}</span>}
              <span className="chat__azioni">
                {disponibili.length > 1 ? <select aria-label="Modello" value={scelto} onChange={e => { setModello(e.target.value); localStorage.setItem('jg-modello', e.target.value); }}>{disponibili.map(m => <option key={m.id} value={m.id}>{m.nome}</option>)}</select>
                  : disponibili.length === 1 && <span className="chat__modello">{disponibili[0].nome}</span>}
                <Detta spento={!!inAttesa} onErrore={setErrore} onTesto={t => setDomanda(d => (d ? d.trimEnd() + ' ' : '') + t)} />
                <button type="submit" className="chat__icona chat__icona--invia" aria-label="Invia" title="Invia" disabled={!pronta} aria-busy={!!inAttesa}><Segno d="M12 19V5M5 12l7-7 7 7" /></button>
              </span>
            </div>
          </div>
          <p className="chat__nota" id="chat-nota">L'AI può sbagliare: controlla i documenti citati.</p>
        </form>
      </section>
    </div>);
}
