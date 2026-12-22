// Inbox: una casella sola (Gmail, Outlook, Telegram, WhatsApp) per tutti gli enti, divisa per cartella e per indirizzo. Le risposte partono solo con "Approva e invia".
import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api.js';
import { tr, lingua, locale } from '../lingua.js';
import { Link, usePercorso, vai } from '../router.jsx';
import { useDati, useOrg, Stati, Testata, Campo, Disco, usePuoScrivere, useIo } from '../ui.jsx';
import { Vista, Apribile } from './Vista.jsx';
import { TestoRisposta, Segnata, Avviso, Firma, puntiAperti } from './Risposta.jsx';
import { Editor } from './Editor.jsx';
import { testoDi, daTesto } from '../../../server/html-email.mjs';
import { MessaggiJazz, Note } from './Note.jsx';
import '../styles/collegamenti.css';

const STATI = { attesa: 'In attesa della bozza', bozza: 'Bozza pronta', nessuna: 'Nessuna risposta', 'in-gmail': 'Tra le bozze della casella', risposta: 'Risposto', scartata: 'Scartata', archiviata: 'Archiviata' };
const CARTELLE = [
  ['', 'Da rispondere', ['attesa', 'bozza', 'in-gmail'], 'Niente da rispondere. La posta si controlla ogni 5 minuti.'],
  ['altra', 'Altra corrispondenza', ['nessuna'], 'Qui vanno newsletter, notifiche e ringraziamenti: le email che non chiedono una risposta.'],
  ['risposte', 'Risposte', ['risposta'], 'Qui restano le email a cui avete risposto, da JazzGrant, da Gmail o da Outlook.'],
  ['scartate', 'Scartate', ['scartata'], 'Niente da controllare. Qui arrivano spam, pubblicità, mittenti esclusi e ciò che non riguarda le organizzazioni. Dopo 7 giorni si eliminano da sole.', e => !e.controllata],
  ['controllate', 'Scarto confermato', ['scartata'], 'Qui restano le email che avete confermato di scartare.', e => e.controllata],
  ['archiviate', 'Archiviate', ['archiviata'], 'Nessuna email archiviata.'],
];
const MOTIVI = { spam: 'Spam', pubblicita: 'Pubblicità o notifica', estranea: 'Non riguarda le organizzazioni', mittente: 'Mittente escluso', parola: 'Parola esclusa', dubbio: 'Non si capisce a chi è rivolta', mano: 'Scartata da voi' };
const VISTE = ['jazz', 'tipo', 'lingue', 'auto', 'filtri'];
const LINGUE = new Intl.DisplayNames([lingua], { type: 'language' });
const quando = d => new Date(d).toLocaleString(locale, { timeZone: 'Europe/Rome', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nome = da => da.replace(/\s*<[^>]*>\s*$/, '').replace(/^"|"$/g, '') || da;
const tag = s => 'tag' + (s === 'bozza' ? ' tag--attivo' : s === 'in-gmail' || s === 'risposta' ? ' tag--fatto' : '');
// Più filtri insieme, con una voce di cronologia: "indietro" torna all'elenco.
const apri = nuovi => { const p = new URLSearchParams(location.search); for (const [k, v] of Object.entries(nuovi)) v ? p.set(k, v) : p.delete(k); vai('/posta' + (p.toString() ? '?' + p : '')); };

// Il servizio da cui arriva una casella, dalla forma del suo nome.
const servizioDi = i => i.startsWith('@') ? 'telegram' : i.startsWith('+') ? 'whatsapp' : 'posta';
const FONTI = { gmail: ['posta', 'Gmail'], telegram: ['telegram', 'Telegram'], whatsapp: ['whatsapp', 'WhatsApp'] };
// fonte gmail vuol dire email: la casella dice se è arrivata da Outlook o dalla PEC.
const fonteDi = e => e.fonte === 'gmail' && ({ outlook: ['outlook', 'Outlook'], pec: ['pec', 'PEC'] })[e.casella] || FONTI[e.fonte];
const SICURO = n => `Eliminare ${n === 1 ? 'questa email' : `queste ${n} email`} da JazzGrant? Non si può annullare. ${n === 1 ? 'Nella casella di posta resta.' : 'Nella casella di posta restano.'}`;

// Gli allegati della risposta: quelli messi dall'AI e quelli cercati a mano tra i documenti dell'ente.
function Allegati({ slug, file, bloccato, salva, vedi }) {
  const [q, setQ] = useState('');
  const trovati = useDati(q.trim().length > 1 ? `/organizzazioni/${slug}/allegabili?q=${encodeURIComponent(q.trim())}` : null, [q]);
  const puo = usePuoScrivere();
  if (!puo) return null;
  const ids = file.map(f => f.id), url = id => `/organizzazioni/${slug}/allegabili/${id}`;
  const apribile = (id, nome) => <Apribile vedi={vedi} file={{ nome, url: url(id) + '/anteprima', scarica: '/api' + url(id) }} />;
  return (
    <div className="posta__allegati">
      <h3>Allegati</h3>
      {file.length ? <ul className="coll__elenco">{file.map(f => <li key={f.id}><div className="coll__riga">{apribile(f.id, f.nome)}<button type="button" className="btn btn--testo btn--piccolo" disabled={bloccato} aria-label={`Togli ${f.nome}`} onClick={() => salva(ids.filter(i => i !== f.id))}>Togli</button></div></li>)}</ul>
        : <p className="campo__aiuto">Nessun allegato.</p>}
      <details><summary>Allega un documento</summary><div className="posta__modulo">
        <Campo etichetta="Cerca per nome tra i documenti dell'organizzazione"><input value={q} onChange={e => setQ(e.target.value)} /></Campo>
        {q.trim().length > 1 && trovati.dati && (trovati.dati.length ? <ul className="coll__elenco">{trovati.dati.map(x => <li key={x.id}><div className="coll__riga">{x.disponibile ? apribile(x.id, x.titolo || x.nome) : <span className="coll__email">{x.titolo || x.nome}</span>}{x.attuale && <span className="tag tag--attivo">PIF attuale</span>}{ids.includes(x.id) ? <span className="tag">Allegato</span> : x.disponibile ? <button type="button" className="btn btn--piccolo" disabled={bloccato} aria-label={`Allega ${x.titolo || x.nome}`} onClick={() => { setQ(''); salva([...ids, x.id]); }}>Allega</button> : <span className="tag">C'è solo il testo</span>}</div></li>)}</ul>
          : <p className="campo__aiuto">Nessun documento con questo nome.</p>)}</div></details>
    </div>);
}

function Aperta({ slug, id, ai, onCambio }) {
  const casa = useIo()?.lingua_casa || 'it'; // le email in questa lingua non si traducono
  const url = `/organizzazioni/${slug}/posta/${id}`;
  const d = useDati(url, [id]);
  // Le risposte via Gmail hanno la formattazione (html); Telegram e WhatsApp solo testo.
  const ricca = d.dati?.fonte === 'gmail', iniziale = d.dati ? ricca ? d.dati.bozza_html || (d.dati.bozza ? daTesto(d.dati.bozza) : '') : d.dati.bozza || '' : '';
  const [scritta, setBozza] = useState('');
  const bozza = useMemo(() => ricca ? testoDi(scritta) : scritta, [scritta, ricca]), contenuto = ricca ? { html: scritta } : { bozza: scritta };
  const editor = useRef(null);
  const [istruzioni, setIstruzioni] = useState('');
  const [prima, setPrima] = useState(''); // la bozza com'era prima di farla riscrivere
  const [situazione, setSituazione] = useState('');
  const [tipoSalvata, setTipoSalvata] = useState(false);
  const [lavoro, setLavoro] = useState('');
  const [errore, setErrore] = useState('');
  const [vista, setVista] = useState(null);
  const [avviso, setAvviso] = useState(''); // invia | gmail: cosa si voleva fare con parti ancora da completare
  const campo = useRef(null);
  useEffect(() => { setBozza(iniziale); }, [d.dati]);
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function fai(chi, indirizzo, metodo, dati, dopo = d.ricarica) {
    setLavoro(chi); setErrore('');
    try { await api(indirizzo, { metodo, dati }); dopo(); onCambio(); } catch (e) { setErrore(e.message); } finally { setLavoro(''); }
  }
  const manda = (chi, sicuro) => !sicuro && puntiAperti(bozza).length ? setAvviso(chi) : fai(chi, `${url}/${chi}`, 'POST', contenuto);
  const vaiA = p => ricca ? requestAnimationFrame(() => editor.current.vaiA(puntiAperti(bozza).findIndex(x => x.da === p.da))) : requestAnimationFrame(() => { campo.current.focus(); campo.current.setSelectionRange(p.da, p.a); campo.current.scrollIntoView({ block: 'center' }); });
  // Prima si salva il testo: dopo il caricamento l'email si rilegge.
  async function allega(lista) {
    setLavoro('allegati'); setErrore('');
    try {
      await api(url, { metodo: 'PATCH', dati: contenuto });
      for (const f of lista) await api(`${url}/file?nome=${encodeURIComponent(f.name)}`, { metodo: 'POST', file: new Blob([f]) });
    } catch (e) { setErrore(e.message); } finally { setLavoro(''); d.ricarica(); }
  }
  const blocco = azione => fai(azione, '/posta/blocco', 'POST', { azione, ids: [Number(id)] }, () => apri({ email: '' }));
  return (
    <section className="posta__aperta" aria-label="Email aperta">
      <div><button type="button" className="btn btn--testo btn--piccolo" onClick={() => apri({ email: '' })}>Torna all'elenco</button></div>
      <Stati stato={d} righe={5} vuoto={<p>Email non trovata.</p>}>
        {p => <>
          <h2>{p.oggetto}</h2>
          <dl className="dl"><dt>Da</dt><dd>{p.da}</dd><dt>Arrivata con</dt><dd>{fonteDi(p)[1]}</dd><dt>Arrivata a</dt><dd>{p.indirizzo}, {quando(p.ricevuta)}</dd>
            {p.lingua && <><dt>Lingua</dt><dd>{LINGUE.of(p.lingua)}</dd></>}{p.allegati.length > 0 && <><dt>Allegati</dt><dd>{p.allegati.map((n, i) => <Apribile key={i} vedi={setVista} file={{ nome: n, url: `${url}/allegati/${i}/anteprima` }} />)}</dd></>}{p.stato === 'risposta' && p.file.length > 0 && <><dt>Allegati inviati</dt><dd>{p.file.map(f => <Apribile key={f.id} vedi={setVista} file={{ nome: f.nome, url: `/organizzazioni/${slug}/allegabili/${f.id}/anteprima`, scarica: `/api/organizzazioni/${slug}/allegabili/${f.id}` }} />)}</dd></>}
            {p.auto_il && <><dt>Risposta automatica</dt><dd>inviata {quando(p.auto_il)}</dd></>}{p.stato === 'scartata' && p.motivo && <><dt>Scartata perché</dt><dd>{MOTIVI[p.motivo]}</dd></>}
            {p.risposta_il && <><dt>Risposto</dt><dd>{quando(p.risposta_il)}, {p.risposta_da}</dd></>}</dl>
          {p.sintesi && <p className="posta__riassunto">{p.sintesi}</p>}
          {p.lingua === casa || !p.testo ? <details open={!p.bozza}><summary>Email ricevuta</summary><div className="posta__originale" tabIndex={0}>{p.testo || (p.stato === 'scartata' ? 'Di ciò che si scarta si tengono solo mittente e oggetto. Se scegli "Non andava scartata", il testo si riprende da Gmail.' : 'Email senza testo.')}</div></details>
            : <div className={p.tradotta ? 'posta__affianco' : undefined}>
              <section aria-labelledby="orig"><h3 id="orig">Originale{p.lingua ? `, ${LINGUE.of(p.lingua)}` : ''}</h3><div className="posta__originale" tabIndex={0} lang={p.lingua || undefined}>{p.testo}</div></section>
              {p.tradotta ? <section aria-labelledby="trad"><h3 id="trad">In italiano</h3><div className="posta__originale" tabIndex={0} lang="it">{p.tradotta}</div></section>
                : ai && <button type="button" className="btn btn--piccolo posta__traduci" disabled={!!lavoro} aria-busy={lavoro === 'traduci'} onClick={() => fai('traduci', url + '/traduci', 'POST')}>{lavoro === 'traduci' ? 'Traduco…' : 'Traduci in italiano'}</button>}</div>}
          {p.errore && <p className="errore-campo">Bozza non riuscita: {p.errore}</p>}
          {p.stato === 'scartata' ? null : p.stato === 'risposta'
            ? p.bozza && <details open><summary>{['Gmail', 'Outlook'].includes(p.risposta_da) || p.risposta_da?.endsWith('a mano') ? 'Bozza preparata, non inviata da qui' : 'Risposta inviata'}</summary>{p.bozza_html ? <div className="posta__originale compositore__foglio" tabIndex={0} dangerouslySetInnerHTML={{ __html: p.bozza_html }} /> : <div className="posta__originale" tabIndex={0}>{p.bozza}</div>}</details>
            : <>
              {ricca ? <div className="campo"><span className="campo__etichetta">Risposta</span><Editor comandi={editor} valore={scritta} cambia={setBozza} lingua={p.lingua || undefined} allega={allega} bloccato={!!lavoro} /><span className="campo__aiuto">Parte da {p.indirizzo}, nella stessa conversazione.</span></div>
                : <Campo etichetta="Risposta" aiuto={`Parte da ${p.indirizzo}, nella stessa conversazione.`}><TestoRisposta campo={campo} valore={scritta} cambia={setBozza} lingua={p.lingua || undefined} /></Campo>}
              {puntiAperti(bozza).length > 0 && <div className="risposta__manca" role="status"><p>In rosso ciò che manca: scrivi il dato o cancella la parte, poi invia.</p>{puntiAperti(bozza).map(x => <button key={x.da} type="button" className="btn btn--piccolo" onClick={() => vaiA(x)}>{x.testo}</button>)}</div>}
              {p.fonte === 'gmail' && <Firma url={url} indirizzo={p.indirizzo} bloccato={!!lavoro} casella={fonteDi(p)[1]} />}
              {p.fonte === 'gmail' && <Allegati slug={slug} vedi={setVista} file={p.file} bloccato={!!lavoro} salva={file => fai('allegati', url, 'PATCH', { file, ...contenuto })} />}
              {ai && <div className="posta__riscrivi">
                <Campo etichetta={p.bozza ? 'Non ti convince? Cosa cambiare' : "Cosa deve dire la risposta scritta dall'AI"} aiuto={p.bozza ? 'Facoltativo: per esempio, più breve, o chiedi di spostare a marzo.' : 'Facoltativo: per esempio, accetta ma chiedi di spostare a marzo.'}><input value={istruzioni} maxLength={1000} onChange={e => setIstruzioni(e.target.value)} /></Campo>
                <div className="zona__azioni"><button type="button" className="btn" disabled={!!lavoro} aria-busy={lavoro === 'ai'} onClick={() => { setPrima(scritta); fai('ai', url + '/bozza', 'POST', { istruzioni, attuale: bozza }, () => { setIstruzioni(''); d.ricarica(); }); }}>{lavoro === 'ai' ? 'Scrivo…' : p.bozza ? 'Riscrivi la bozza' : 'Prepara la bozza'}</button>
                  {prima.trim() && prima !== scritta && !lavoro && <button type="button" className="btn btn--testo" onClick={() => setBozza(prima)}>Torna alla bozza di prima</button>}</div></div>}
              {p.traduzione && <details><summary>La bozza in italiano</summary><div className="posta__originale" tabIndex={0}><Segnata testo={p.traduzione} /></div></details>}
              <div className="zona__azioni">
                <button type="button" className="btn btn--primario" disabled={!!lavoro || !bozza.trim()} aria-busy={lavoro === 'invia'} onClick={() => manda('invia')}>{lavoro === 'invia' ? 'Invio…' : 'Approva e invia'}</button>
                <button type="button" className="btn" disabled={!!lavoro || scritta === iniziale} onClick={() => fai('salva', url, 'PATCH', contenuto)}>Salva la bozza</button>
                {p.fonte === 'gmail' && <button type="button" className="btn" disabled={!!lavoro || !bozza.trim()} onClick={() => manda('gmail')}>{lavoro === 'gmail' ? 'Copio…' : `Copia tra le bozze di ${fonteDi(p)[1]}`}</button>}
                <button type="button" className="btn btn--testo" disabled={!!lavoro} onClick={() => blocco('risposto')}>Ho già risposto io</button>
              </div></>}
          {errore && <p className="errore-campo" role="alert">{errore}</p>}
          <Note url={url + '/note'} onCambio={onCambio} />
          {p.stato === 'in-gmail' && <p className="coll__fatto" role="status">{`La bozza è in ${fonteDi(p)[1]}, nella stessa conversazione. Quando la invii da lì, qui risulta risposta.`}</p>}
          {bozza.trim() && p.stato !== 'scartata' && <details><summary>Usa come risposta tipo</summary><div className="posta__modulo">
            {tipoSalvata ? <p className="coll__fatto" role="status">Salvata: le prossime bozze in questa situazione la seguiranno.</p> : <>
              <Campo etichetta="Quando vale" aiuto="Per esempio: un ente ci chiede il PIF. La risposta qui sopra diventa il modello: togli prima i nomi e le date che cambiano."><input value={situazione} maxLength={500} onChange={e => setSituazione(e.target.value)} /></Campo>
              <button type="button" className="btn" disabled={!!lavoro || !situazione.trim()} onClick={() => fai('tipo', `/organizzazioni/${slug}/risposte-tipo`, 'POST', { situazione, risposta: bozza }, () => setTipoSalvata(true))}>Salva come risposta tipo</button></>}</div></details>}
          {p.enti.length > 1 && <Campo etichetta="Organizzazione" aiuto="La casella è condivisa: se l'email riguarda un altro ente, spostala. La bozza si riscrive a suo nome."><select value={slug} disabled={!!lavoro} onChange={e => fai('sposta', '/posta/blocco', 'POST', { azione: 'sposta', ids: [Number(id)], ente: e.target.value }, () => apri({ email: '' }))}>{p.enti.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}</select></Campo>}
          {p.stato === 'scartata' ? <>
            <div className="zona__azioni"><button type="button" className="btn btn--primario" disabled={!!lavoro} onClick={() => blocco('entra')}>Non andava scartata</button>
              {!p.controllata && <button type="button" className="btn" disabled={!!lavoro} onClick={() => blocco('conferma')}>Va bene scartarla</button>}
              <button type="button" className="btn" disabled={!!lavoro} onClick={() => confirm(SICURO(1)) && blocco('elimina')}>Elimina</button></div>
            <p className="campo__aiuto">Se non andava scartata, torna tra le email e quelle di questo mittente da ora entrano sempre.</p></>
            : <div className="zona__azioni">{p.stato === 'archiviata' ? <button type="button" className="btn btn--piccolo" disabled={!!lavoro} onClick={() => blocco('ripristina')}>Riporta in elenco</button>
              : <button type="button" className="btn btn--piccolo" disabled={!!lavoro} onClick={() => blocco('archivia')}>Archivia</button>}
              <button type="button" className="btn btn--piccolo" disabled={!!lavoro} onClick={() => blocco('scarta')}>Scarta</button>
              {p.fonte === 'gmail' && <button type="button" className="btn btn--piccolo" disabled={!!lavoro} onClick={() => confirm(`Le email di ${nome(p.da)} non entreranno più in Inbox. Continuare?`) && blocco('blocca')}>Escludi il mittente</button>}</div>}
        </>}
      </Stati>
      {avviso && <Avviso testo={bozza} vaiA={vaiA} chiudi={() => setAvviso('')} comunque={avviso === 'gmail' ? () => manda('gmail', true) : null} casella={fonteDi(p)[1]} />}
      {vista && <Vista file={vista} chiudi={() => setVista(null)} />}
    </section>);
}

// Le situazioni che si ripetono e come risponde ogni ente: l'AI le segue quando prepara le bozze.
function RisposteTipo({ s, onCambio }) {
  const { org } = useOrg();
  const [v, setV] = useState({ ente: org.slug, situazione: '', risposta: '' });
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function salva(e) {
    e.preventDefault(); setErrore('');
    try { for (const slug of v.ente ? [v.ente] : s.enti.map(o => o.slug)) await api(`/organizzazioni/${slug}/risposte-tipo`, { metodo: 'POST', dati: { situazione: v.situazione, risposta: v.risposta } }); setV({ ...v, situazione: '', risposta: '' }); }
    catch (err) { setErrore(err.message); }
    onCambio();
  }
  async function elimina(t) {
    if (!confirm(`Eliminare la risposta tipo "${t.situazione}" di ${t.org}?`)) return;
    try { await api(`/organizzazioni/${t.slug}/risposte-tipo/${t.id}`, { metodo: 'DELETE' }); } catch (err) { setErrore(err.message); }
    onCambio();
  }
  return (
    <section className="posta__aperta" aria-labelledby="tipo-titolo">
      <h2 id="tipo-titolo">Risposte tipo</h2>
      <p className="coll__testo">Situazioni che si ripetono e come rispondete di solito. Quando arriva un'email così, la bozza segue la vostra risposta, nella lingua giusta. Parte solo dopo "Approva e invia".</p>
      {s.tipo.length > 0 && <ul className="coll__elenco">{s.tipo.map(t => (
        <li key={t.id}><div className="coll__riga"><strong>{t.situazione}</strong><span className="tag">{t.org}</span><button type="button" className="btn btn--testo btn--piccolo" onClick={() => elimina(t)}>Elimina</button></div>
          <p className="posta__modello">{t.risposta}</p></li>))}</ul>}
      <form className="posta__modulo" onSubmit={salva}>
        {s.enti.length > 1 && <Campo etichetta="Vale per"><select value={v.ente} onChange={e => setV({ ...v, ente: e.target.value })}>{s.enti.map(o => <option key={o.slug} value={o.slug}>{o.nome}</option>)}<option value="">Tutte le organizzazioni</option></select></Campo>}
        <Campo etichetta="Quando" aiuto="Per esempio: un ente ci chiede di entrare come partner in un KA220."><input required maxLength={500} value={v.situazione} onChange={e => setV({ ...v, situazione: e.target.value })} /></Campo>
        <Campo etichetta="Come rispondiamo" aiuto="I passaggi, o un testo intero da usare come modello."><textarea required maxLength={5000} value={v.risposta} onChange={e => setV({ ...v, risposta: e.target.value })} /></Campo>
        <button type="submit" className="btn btn--primario">Salva la risposta tipo</button>
      </form>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
    </section>);
}

// In che lingua rispondono le bozze: quella di chi scrive se è tra quelle scelte, altrimenti la predefinita.
function Lingue({ s, onCambio }) {
  const puo = usePuoScrivere();
  const [errore, setErrore] = useState('');
  if (!puo) return null;
  const nomi = s.lingue.map(l => [l, LINGUE.of(l)]).sort((a, b) => a[1].localeCompare(b[1], lingua));
  async function salva(slug, lingue) { setErrore(''); try { await api(`/organizzazioni/${slug}/lingue-posta`, { metodo: 'PUT', dati: { lingue } }); } catch (e) { setErrore(e.message); } onCambio(); }
  return (
    <section className="posta__aperta" aria-labelledby="lingue-titolo">
      <h2 id="lingue-titolo">Lingue di risposta</h2>
      <p className="coll__testo">La bozza è nella lingua dell'email, se è tra quelle qui sotto. A chi scrive in un'altra lingua si risponde nella predefinita. Le email non in italiano hanno sempre la traduzione accanto.</p>
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      {s.enti.map(o => {
        const [prima, ...altre] = o.lingue;
        return (
          <fieldset key={o.slug} className="posta__lingue"><legend>{o.nome}</legend>
            <Campo etichetta="Lingua predefinita"><select value={prima} onChange={e => salva(o.slug, [e.target.value, ...o.lingue.filter(l => l !== e.target.value)])}>{nomi.map(([l, n]) => <option key={l} value={l}>{n}</option>)}</select></Campo>
            <Campo etichetta="Aggiungi una lingua"><select value="" onChange={e => salva(o.slug, [...o.lingue, e.target.value])}><option value="">Scegli</option>{nomi.filter(([l]) => !o.lingue.includes(l)).map(([l, n]) => <option key={l} value={l}>{n}</option>)}</select></Campo>
            <div className="tags"><span className="tag tag--attivo">{LINGUE.of(prima)}, predefinita</span>{altre.map(l => <button key={l} type="button" className="btn btn--piccolo" aria-label={`Togli ${LINGUE.of(l)} da ${o.nome}`} onClick={() => salva(o.slug, o.lingue.filter(x => x !== l))}>{LINGUE.of(l)}, togli</button>)}</div>
          </fieldset>);
      })}
    </section>);
}

// Chi non entra in Inbox: l'elenco già pronto, che si può spegnere voce per voce, e ciò che si aggiunge.
function Filtri({ onCambio }) {
  const d = useDati('/posta/filtri');
  const [valore, setValore] = useState('');
  const [esito, setEsito] = useState({});
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function manda(dati) {
    setEsito({});
    try { const x = await api('/posta/filtri', { metodo: 'POST', dati }); setEsito({ ok: x.scartate ? `Fatto. Email spostate tra le Scartate: ${x.scartate}.` : 'Fatto. Vale dalle prossime email.' }); setValore(''); } catch (e) { setEsito({ errore: e.message }); }
    d.ricarica(); onCambio();
  }
  const elenco = (voci, tipo) => <ul className="coll__elenco">{voci.map(v => <li key={v}><div className="coll__riga"><strong>{v}</strong><button type="button" className="btn btn--testo btn--piccolo" aria-label={`Togli ${v}`} onClick={() => manda({ tipo, valore: v, togli: true })}>Togli</button></div></li>)}</ul>;
  return (
    <section className="posta__aperta" aria-labelledby="filtri-titolo">
      <h2 id="filtri-titolo">Mittenti esclusi</h2>
      <p className="coll__testo">Le loro email non entrano in Inbox: finiscono tra le Scartate e non vengono mai cancellate dalla casella di posta.</p>
      <form className="posta__modulo" onSubmit={e => { e.preventDefault(); manda({ tipo: 'blocca', valore }); }}>
        <Campo etichetta="Escludi un indirizzo, un dominio o una parola" aiuto="Un indirizzo esclude quel mittente, un dominio come esempio.it tutti i suoi. Una parola esclude le email che l'hanno nell'oggetto."><input required minLength={2} maxLength={200} value={valore} onChange={e => setValore(e.target.value)} /></Campo>
        <button type="submit" className="btn btn--primario">Escludi</button>
      </form>
      {esito.errore && <p className="errore-campo" role="alert">{esito.errore}</p>}{esito.ok && <p className="coll__fatto" role="status">{esito.ok}</p>}
      <Stati stato={d} vuoto={null}>{f => <>
        {f.bloccati.length > 0 && <div><h3>Esclusi da voi</h3>{elenco(f.bloccati, 'blocca')}</div>}
        {f.ammessi.length > 0 && <div><h3>Entrano sempre</h3><p className="coll__testo">Mittenti che avete recuperato dalle Scartate.</p>{elenco(f.ammessi, 'ammetti')}</div>}
        <div><h3>Elenco già pronto</h3><p className="coll__testo">Togli la spunta a chi vuoi ricevere.</p>
          <ul className="posta__filtri">{f.gruppi.map(g => <li key={g.nome}><label><input type="checkbox" checked={g.attivo} onChange={e => manda({ gruppo: g.nome, attivo: e.target.checked })} /> <span><strong>{g.nome}</strong><span className="campo__aiuto">{g.domini.join(', ')}</span></span></label></li>)}</ul></div>
      </>}</Stati>
    </section>);
}

// Un testo fisso che parte da solo: una per organizzazione, spenta finché non si accende.
function Automatica({ o, onCambio }) {
  const [v, setV] = useState(o.auto);
  const [esito, setEsito] = useState({});
  const puo = usePuoScrivere();
  if (!puo) return null;
  async function salva(e) {
    e.preventDefault(); setEsito({});
    if (v.attiva && !o.auto.attiva && !confirm(`Da ora questo testo parte da solo, senza approvazione, a chi scrive a ${o.nome}. Accendere?`)) return;
    try { const x = await api(`/organizzazioni/${o.slug}/risposta-auto`, { metodo: 'PUT', dati: v }); setEsito({ ok: x.attiva ? 'Salvata e accesa.' : 'Salvata, spenta.' }); } catch (err) { setEsito({ errore: err.message }); }
    onCambio();
  }
  return (
    <form className="posta__modulo posta__auto" onSubmit={salva}>
      <div className="coll__riga"><h3>{o.nome}</h3><span className={'tag' + (o.auto.attiva ? ' tag--attivo' : '')}>{o.auto.attiva ? 'Accesa' : 'Spenta'}</span></div>
      <Campo etichetta="Testo in italiano"><textarea maxLength={3000} required={v.attiva} value={v.it} onChange={e => setV({ ...v, it: e.target.value })} /></Campo>
      <Campo etichetta="Testo per chi scrive in un'altra lingua" aiuto="Di solito in inglese. Se manca, parte quello in italiano."><textarea maxLength={3000} value={v.altre} onChange={e => setV({ ...v, altre: e.target.value })} /></Campo>
      <label className="posta__tutte"><input type="checkbox" checked={v.attiva} onChange={e => setV({ ...v, attiva: e.target.checked })} /> Inviala da sola</label>
      <div className="zona__azioni"><button type="submit" className="btn btn--primario">Salva</button></div>
      {esito.errore && <p className="errore-campo" role="alert">{esito.errore}</p>}{esito.ok && <p className="coll__fatto" role="status">{esito.ok}</p>}
    </form>);
}
const Automatiche = ({ s, onCambio }) => (
  <section className="posta__aperta" aria-labelledby="auto-titolo">
    <h2 id="auto-titolo">Risposta automatica</h2>
    <p className="coll__testo">Per esempio, per dire che l'email è arrivata e che risponderete presto. Parte solo per le email nuove che chiedono una risposta, al massimo una volta a settimana alla stessa persona. Mai a notifiche, newsletter ed email scartate. La bozza vera resta da approvare. In fondo si aggiunge la firma scelta per l'indirizzo che risponde: non ripeterla nel testo.</p>
    {s.enti.map(o => <Automatica key={o.slug} o={o} onCambio={onCambio} />)}
  </section>);

function Elenco({ lista, cartella, piuEnti, onCambio }) {
  const [scelte, setScelte] = useState([]);
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  const [chiave, , , vuota] = cartella, ids = lista.map(e => e.id), valide = scelte.filter(id => ids.includes(id)), ferma = !valide.length;
  if (!puo) return null;
  async function blocco(azione) {
    setErrore('');
    try { await api('/posta/blocco', { metodo: 'POST', dati: { azione, ids: valide } }); setScelte([]); } catch (e) { setErrore(e.message); }
    onCambio();
  }
  if (!lista.length) return <div className="vuoto"><p>{vuota}</p></div>;
  return (
    <>
      <div className="posta__blocco">
        <label className="posta__tutte"><input type="checkbox" checked={valide.length === ids.length} onChange={e => setScelte(e.target.checked ? ids : [])} /> {ferma ? 'Seleziona tutte' : valide.length === 1 ? 'Una selezionata' : `${valide.length} selezionate`}</label>
        {['scartate', 'controllate'].includes(chiave) ? <>{chiave === 'scartate' && <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('conferma')}>Va bene scartarle</button>}
            <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('entra')}>Non andavano scartate</button>
            <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => confirm(SICURO(valide.length)) && blocco('elimina')}>Elimina</button></>
          : chiave === 'archiviate' ? <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('ripristina')}>Riporta in elenco</button>
          : <>{chiave === '' && <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('risposto')}>Segna come già risposte</button>}
            <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('archivia')}>Archivia</button>
            <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => blocco('scarta')}>Scarta</button>
            <button type="button" className="btn btn--piccolo" disabled={ferma} onClick={() => confirm('Le email di questi mittenti non entreranno più in Inbox. Continuare?') && blocco('blocca')}>Escludi i mittenti</button></>}
      </div>
      {['scartate', 'controllate'].includes(chiave) && <p className="campo__aiuto">Dopo 7 giorni tra le scartate si eliminano da sole. Nella casella di posta restano.</p>}
      {errore && <p className="errore-campo" role="alert">{errore}</p>}
      <ul className="posta__elenco">{lista.map(e => (
        <li key={e.id}><input type="checkbox" aria-label={`Seleziona l'email di ${nome(e.da)}: ${e.oggetto}`} checked={valide.includes(e.id)} onChange={x => setScelte(x.target.checked ? [...valide, e.id] : valide.filter(i => i !== e.id))} />
          <button type="button" className="posta__voce" onClick={() => apri({ email: String(e.id) })}>
            <span className="posta__testa"><span className="posta__da"><img className="posta__fonte" src={`/servizi/${fonteDi(e)[0]}.svg`} alt={fonteDi(e)[1]} width="16" height="16" />{nome(e.da)}</span><span className="tabella__meta">{quando(e.ricevuta)}</span></span>
            <span className="posta__oggetto">{e.oggetto}</span>
            {e.sintesi && <span className="posta__sintesi">{e.sintesi}</span>}
            <span className="tags"><span className={e.errore ? 'tag tag--errore' : tag(e.stato)}>{e.errore ? 'Bozza non riuscita' : e.stato === 'scartata' && MOTIVI[e.motivo] || STATI[e.stato]}</span>{e.auto_il && <span className="tag">Risposta automatica inviata</span>}{Boolean(e.con_file) && <span className="tag">Con allegato</span>}{e.note > 0 && <span className="tag">{e.note === 1 ? 'Una nota' : `${e.note} note`}</span>}{piuEnti && <span className="tag">{e.org}</span>}{e.lingua && e.lingua !== 'it' && <span className="tag">{LINGUE.of(e.lingua)}</span>}</span>
          </button></li>))}</ul>
    </>);
}

const Voce = ({ attiva, n, dentro, filtri, children }) => (
  <button type="button" className={'posta__cartella' + (dentro ? ' posta__cartella--dentro' : '')} aria-current={attiva ? 'true' : undefined} onClick={() => apri({ email: '', ...(VISTE.includes(new URLSearchParams(location.search).get('cartella')) && { cartella: '' }), ...filtri })}>
    <span>{children}</span>{n > 0 && <span className="posta__n">{n}</span>}</button>);

export default function Posta() {
  const { org } = useOrg();
  const { parametri } = usePercorso();
  const puo = usePuoScrivere();
  const d = useDati(org && puo ? '/posta' : null, [puo]), avvisi = useDati(org && puo ? '/io/avvisi' : null, [puo]);
  useEffect(() => { const t = setInterval(() => { d.ricarica(); avvisi.ricarica(); }, 60_000); return () => clearInterval(t); }, [d.ricarica, avvisi.ricarica]);
  useEffect(() => { addEventListener('jazz-avvisi', avvisi.ricarica); return () => removeEventListener('jazz-avvisi', avvisi.ricarica); }, [avvisi.ricarica]);
  const daLeggere = (avvisi.dati || []).filter(a => !a.letto).length;
  if (!org || !puo) return <><Testata titolo="Inbox" /><div className="vuoto"><p>La Inbox è per organizzazione, e la vede chi può lavorarci.</p></div></>;
  const ente = parametri.get('ente') || '', indirizzo = parametri.get('indirizzo') || '', vista = parametri.get('cartella') || '';
  const collegamenti = '/impostazioni?sezione=collegamenti';
  return (
    <>
      <Testata titolo="Inbox" sotto="Email e messaggi di tutte le tue organizzazioni, con una risposta già pronta da approvare, e i messaggi di Jazz."
        azioni={<Link a={collegamenti} className="btn">Caselle collegate</Link>} />
      <Stati stato={d} vuoto={null}>
        {s => {
          const collegata = s.enti.some(o => o.indirizzi.length);
          if (!collegata && !s.email.length && !VISTE.includes(vista)) return <div className="vuoto"><p>Nessuna casella da leggere. Collega un account Gmail o Outlook e scegli cosa leggere: ciò che riguarda le organizzazioni, o solo certi indirizzi.</p>
            <div className="zona__azioni"><Link a={collegamenti} className="btn btn--primario">Vai ai collegamenti</Link><button type="button" className="btn" onClick={() => apri({ cartella: 'jazz' })}>Messaggi di Jazz{daLeggere > 0 && ` (${daLeggere})`}</button><button type="button" className="btn" onClick={() => apri({ cartella: 'tipo' })}>Risposte tipo</button><button type="button" className="btn" onClick={() => apri({ cartella: 'lingue' })}>Lingue di risposta</button></div></div>;
          const casella = s.email.filter(e => (!ente || e.slug === ente) && (!indirizzo || e.indirizzo === indirizzo));
          const inCartella = c => casella.filter(e => c[2].includes(e.stato) && (!c[4] || c[4](e)));
          const cartella = CARTELLE.find(c => c[0] === vista) || CARTELLE[0];
          const aperta = s.email.find(e => String(e.id) === parametri.get('email'));
          const daFare = f => s.email.filter(e => CARTELLE[0][2].includes(e.stato) && f(e)).length;
          return <>
            {!s.ai && collegata && <p className="brain__nota">Le email si raccolgono. Le bozze partono quando sul server c'è una chiave AI per la posta.</p>}
            <div className="posta">
              <nav className="posta__nav" aria-label="Cartelle e caselle">
                <div>{CARTELLE.map(c => <Voce key={c[0]} dentro={c[0] === 'controllate'} attiva={cartella === c && !VISTE.includes(vista)} n={inCartella(c).length} filtri={{ cartella: c[0] }}>{c[1]}</Voce>)}
                  <Voce attiva={vista === 'jazz'} n={daLeggere} filtri={{ cartella: 'jazz' }}><Disco className="jazz__disco" />Messaggi di Jazz</Voce></div>
                <div><p className="posta__gruppo">Caselle</p>
                  <Voce attiva={!ente && !VISTE.includes(vista)} n={daFare(() => true)} filtri={{ ente: '', indirizzo: '' }}>Tutte insieme</Voce>
                  {s.enti.map(o => <div key={o.slug}>
                    <Voce attiva={ente === o.slug && !indirizzo && !VISTE.includes(vista)} n={daFare(e => e.slug === o.slug)} filtri={{ ente: o.slug, indirizzo: '' }}>{o.nome}</Voce>
                    {o.indirizzi.map(i => <Voce key={i} dentro attiva={ente === o.slug && indirizzo === i && !VISTE.includes(vista)} n={daFare(e => e.slug === o.slug && e.indirizzo === i)} filtri={{ ente: o.slug, indirizzo: i }}><img className="posta__fonte" src={`/servizi/${servizioDi(i)}.svg`} alt="" width="14" height="14" />{i}</Voce>)}</div>)}</div>
                <div><Voce attiva={vista === 'tipo'} filtri={{ cartella: 'tipo' }}>Risposte tipo</Voce><Voce attiva={vista === 'lingue'} filtri={{ cartella: 'lingue' }}>Lingue di risposta</Voce><Voce attiva={vista === 'auto'} filtri={{ cartella: 'auto' }}>Risposta automatica</Voce><Voce attiva={vista === 'filtri'} filtri={{ cartella: 'filtri' }}>Mittenti esclusi</Voce></div>
              </nav>
              <div className="posta__corpo">
                {aperta ? <Aperta key={aperta.id} slug={aperta.slug} id={String(aperta.id)} ai={s.ai} onCambio={d.ricarica} />
                  : vista === 'jazz' ? <MessaggiJazz avvisi={avvisi} />
                  : vista === 'tipo' ? <RisposteTipo s={s} onCambio={d.ricarica} />
                  : vista === 'lingue' ? <Lingue s={s} onCambio={d.ricarica} />
                  : vista === 'auto' ? <Automatiche s={s} onCambio={d.ricarica} />
                  : vista === 'filtri' ? <Filtri onCambio={d.ricarica} />
                    : <Elenco key={[vista, ente, indirizzo].join()} lista={inCartella(cartella)} cartella={cartella} piuEnti={s.enti.length > 1 && !ente} onCambio={d.ricarica} />}
              </div>
            </div>
          </>;
        }}
      </Stati>
    </>);
}
