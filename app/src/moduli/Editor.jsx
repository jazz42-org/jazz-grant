// L'editor della risposta, con i comandi di Gmail. Usa quelli già nel browser (execCommand): niente librerie, e Annulla funziona da solo.
// Il testo tra parentesi quadre da completare si colora senza toccare il contenuto (CSS Custom Highlight).
import { useEffect, useRef, useState } from 'react';
import { pulisciHtml } from '../../../server/html-email.mjs';
import { usePuoScrivere } from '../ui.jsx';
import { DA_COMPLETARE } from './Risposta.jsx';

const Segno = ({ d }) => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
const CARATTERI = [['Sans serif', 'Arial, Helvetica, sans-serif'], ['Serif', 'times new roman, serif'], ['Larghezza fissa', 'monospace'], ['Largo', 'arial black, sans-serif'], ['Stretto', 'arial narrow, sans-serif'],
  ['Comic Sans MS', 'comic sans ms, sans-serif'], ['Garamond', 'garamond, serif'], ['Georgia', 'georgia, serif'], ['Tahoma', 'tahoma, sans-serif'], ['Trebuchet MS', 'trebuchet ms, sans-serif'], ['Verdana', 'verdana, sans-serif']];
const MISURE = [['Piccolo', 1], ['Normale', 2], ['Grande', 4], ['Enorme', 6]];
const COLORI = [['Nero', '#000000'], ['Grigio', '#666666'], ['Grigio chiaro', '#b7b7b7'], ['Bianco', '#ffffff'], ['Rosso', '#cc0000'], ['Arancione', '#e69138'], ['Giallo', '#ffd966'], ['Verde', '#38761d'], ['Verde chiaro', '#b6d7a8'],
  ['Azzurro', '#9fc5e8'], ['Blu', '#0b5394'], ['Blu scuro', '#13284a'], ['Viola', '#674ea7'], ['Rosa', '#ead1dc']];
const EMOJI = [...'😀😊😂😉😍🤔😅😢🙏👍👎👏🙌🤝💪👋✌️🎉🎊🎓📚📝📎📅📌📞📧✅❌⚠️❓❗⏰🚀⭐💡🌍❤️💙💚☀️☕🎵'.matchAll(/\p{Extended_Pictographic}\uFE0F?/gu)].map(m => m[0]);
const ALLINEA = [['justifyLeft', 'Allinea a sinistra', 'M4 6h16M4 10h10M4 14h16M4 18h10'], ['justifyCenter', 'Allinea al centro', 'M4 6h16M7 10h10M4 14h16M7 18h10'], ['justifyRight', 'Allinea a destra', 'M4 6h16M10 10h10M4 14h16M10 18h10']];
const ELENCHI = [['insertOrderedList', 'Elenco numerato', 'M10 6h10M10 12h10M10 18h10M4 4.5 5.5 4v5M4 14.5h2.5L4 18.5h2.5'], ['insertUnorderedList', 'Elenco puntato', 'M10 6h10M10 12h10M10 18h10M5 6h.01M5 12h.01M5 18h.01'],
  ['outdent', 'Riduci il rientro', 'M4 5h16M11 10h9M11 14h9M4 19h16M7 9.5 4.5 12 7 14.5'], ['indent', 'Aumenta il rientro', 'M4 5h16M11 10h9M11 14h9M4 19h16M4.5 9.5 7 12l-2.5 2.5']];
const STATI = ['bold', 'italic', 'underline', 'strikeThrough', 'insertOrderedList', 'insertUnorderedList', 'justifyCenter', 'justifyRight'];
const esc = s => s.replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]);
// I nodi di testo del foglio e, dato un numero di caratteri dall'inizio, il punto corrispondente.
function testi(el) {
  const nodi = [], giro = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let testo = '';
  while (giro.nextNode()) { nodi.push([testo.length, giro.currentNode]); testo += giro.currentNode.data; }
  return { testo, punto: (n, fine) => { const [da, nodo] = nodi.findLast(([da]) => fine ? da < n : da <= n); return [nodo, n - da]; } };
}
// Con elenchi e rientri Chrome riscrive la riga e riporta il cursore all'inizio: lo si rimette dopo gli stessi caratteri.
function esegui(c, v) {
  const s = getSelection(), el = document.activeElement; let n = 0;
  if (s.isCollapsed && s.anchorNode?.nodeType === 3 && s.anchorOffset && /List$|dent$|^formatBlock/.test(c)) { const r = document.createRange(); r.setStart(el, 0); r.setEnd(s.anchorNode, s.anchorOffset); n = r.toString().length; }
  document.execCommand('styleWithCSS', false, true); document.execCommand(c, false, v);
  if (n) s.collapse(...testi(el).punto(n, true));
}

// Le parti da completare come intervalli del testo: anche se in mezzo c'è del grassetto.
function intervalli(el) {
  const { testo, punto } = testi(el);
  return [...testo.matchAll(DA_COMPLETARE)].map(m => { const r = document.createRange(); r.setStart(...punto(m.index)); r.setEnd(...punto(m.index + m[0].length, true)); return r; });
}

// Le foto grandi si riducono: un'email con una foto da 8 MB non arriva.
async function immagine(file) {
  if (file.size < 300_000 && /^image\/(png|jpeg|gif|webp)$/.test(file.type)) return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(file); });
  const b = await createImageBitmap(file), k = Math.min(1, 1200 / Math.max(b.width, b.height)), c = document.createElement('canvas');
  c.width = Math.round(b.width * k); c.height = Math.round(b.height * k);
  const x = c.getContext('2d'); x.fillStyle = 'white'; x.fillRect(0, 0, c.width, c.height); x.drawImage(b, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.85);
}

// comandi.current.vaiA(n) porta alla parte numero n da completare. allega(file) riceve i file che non sono immagini.
export function Editor({ valore, cambia, lingua, comandi, allega, bloccato }) {
  const el = useRef(null), scegli = useRef(null), scegliFile = useRef(null), ultimo = useRef(null), dove = useRef(null), foto = useRef(null);
  const [stato, setStato] = useState({});
  const [pannello, setPannello] = useState(''); // colore | link | emoji | foto
  const [link, setLink] = useState({ testo: '', url: '', c: false });
  const [errore, setErrore] = useState('');
  const puo = usePuoScrivere();
  useEffect(() => { if (valore !== ultimo.current) { el.current.innerHTML = pulisciHtml(valore); ultimo.current = valore; } }, [valore]);
  useEffect(() => {
    if (!globalThis.Highlight || !CSS.highlights) return; // senza colore restano l'elenco sotto e l'avviso prima di inviare
    CSS.highlights.set('da-completare', new Highlight(...intervalli(el.current)));
    return () => { CSS.highlights.delete('da-completare'); };
  }, [valore]);
  useEffect(() => { // la selezione si ricorda: i menu e il pannello del link prendono il fuoco
    const segui = () => {
      const s = getSelection(); if (!s.rangeCount || !el.current?.contains(s.anchorNode)) return;
      dove.current = s.getRangeAt(0).cloneRange();
      setStato({ ...Object.fromEntries(STATI.map(c => [c, document.queryCommandState(c)])), link: Boolean(suLink()), cita: Boolean(su('blockquote')) });
    };
    document.addEventListener('selectionchange', segui);
    return () => document.removeEventListener('selectionchange', segui);
  }, []);
  const su = tag => { const n = dove.current?.startContainer, x = (n?.nodeType === 1 ? n : n?.parentElement)?.closest(tag); return x && el.current.contains(x) ? x : null; };
  const suLink = () => su('a');
  const nota = () => { ultimo.current = el.current.innerHTML; cambia(ultimo.current); };
  const seleziona = r => { const s = getSelection(); s.removeAllRanges(); s.addRange(r.cloneRange()); }; // una copia: l'originale si sposta quando il testo cambia
  const torna = () => { const fuori = document.activeElement !== el.current || pannello === 'link'; el.current.focus(); if (fuori && dove.current) seleziona(dove.current); };
  const fai = (c, v) => { torna(); esegui(c, v); nota(); };
  const inserisci = html => fai('insertHTML', html);
  comandi.current = { vaiA: n => { const r = intervalli(el.current)[n]; if (!r) return; el.current.focus(); seleziona(r); r.startContainer.parentElement.scrollIntoView({ block: 'center' }); } };

  function cita() {
    torna();
    if (su('blockquote')) esegui('outdent');
    else { esegui('formatBlock', 'blockquote'); dove.current = getSelection().getRangeAt(0).cloneRange(); const b = su('blockquote'); if (b) b.style.cssText = 'margin: 0 0 0 0.8ex; border-left: 1px solid #cccccc; padding-left: 1ex'; }
    nota();
  }
  function apriLink() {
    if (pannello === 'link') return setPannello('');
    const a = suLink(); if (a) { dove.current = document.createRange(); dove.current.selectNodeContents(a); }
    setLink({ testo: dove.current?.toString() || '', url: a?.getAttribute('href').replace(/^mailto:/, '') || '', c: Boolean(a) }); setPannello('link');
  }
  function mettiLink(e) {
    e.preventDefault(); e.stopPropagation();
    const u = link.url.trim(), url = /^(https?:\/\/|mailto:|tel:)/i.test(u) ? u : /^[^\s@/]+@[^\s@/]+$/.test(u) ? 'mailto:' + u : 'https://' + u, testo = link.testo.trim() || u;
    if (!u || /\s/.test(u)) return setErrore('Scrivi un indirizzo, per esempio www.esempio.it');
    setErrore(''); setPannello('');
    if (dove.current && testo === dove.current.toString().trim()) fai('createLink', url); else inserisci(`<a href="${esc(url)}">${esc(testo)}</a>`);
  }
  async function metti(lista) {
    const file = [...lista], altri = file.filter(f => !f.type.startsWith('image/')); setErrore('');
    for (const f of file.filter(f => f.type.startsWith('image/')))
      try { const src = await immagine(f); inserisci(`<img src="${src}" alt="${esc(f.name)}" width="400" style="max-width: 100%">`); } catch { setErrore(`${f.name} non si apre come immagine: mettila tra gli allegati`); }
    if (altri.length) allega(altri);
  }
  function incolla(e) {
    const d = e.clipboardData, html = d.getData('text/html');
    if (!html && d.files.length) { e.preventDefault(); return metti(d.files); }
    if (html) { e.preventDefault(); esegui('insertHTML', pulisciHtml(html)); nota(); }
  }
  function tasti(e) {
    if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
    const c = e.shiftKey ? { Digit7: 'insertOrderedList', Digit8: 'insertUnorderedList', Digit9: 'cita', KeyX: 'strikeThrough', KeyL: 'justifyLeft', KeyE: 'justifyCenter', KeyR: 'justifyRight' }[e.code]
      : { KeyK: 'link', BracketLeft: 'outdent', BracketRight: 'indent', Backslash: 'removeFormat' }[e.code];
    if (!c) return;
    e.preventDefault(); c === 'link' ? apriLink() : c === 'cita' ? cita() : fai(c);
  }
  // Il pulsante non prende il fuoco: la selezione resta dov'è.
  const tasto = (nome, premi, dentro, attivo) => <button key={nome} type="button" className="compositore__tasto" title={nome} aria-label={nome} aria-pressed={attivo} disabled={bloccato} onMouseDown={e => e.preventDefault()} onClick={premi}>{dentro}</button>;
  const comando = ([c, nome, d]) => tasto(nome, () => fai(c), <Segno d={d} />, STATI.includes(c) ? !!stato[c] : undefined);
  const mostra = (nome, p, d) => <button type="button" className="compositore__tasto" title={nome} aria-label={nome} aria-expanded={pannello === p} disabled={bloccato} onMouseDown={e => e.preventDefault()} onClick={() => setPannello(pannello === p ? '' : p)}><Segno d={d} /></button>;
  const menu = (nome, voci, c) => <select aria-label={nome} title={nome} value="" disabled={bloccato} onChange={e => fai(c, e.target.value)}><option value="" disabled>{nome}</option>{voci.map(([n, v]) => <option key={n} value={v}>{n}</option>)}</select>;
  const tinte = (nome, c) => <div className="compositore__tinte" role="group" aria-label={nome}><span>{nome}</span>{COLORI.map(([n, v]) => <button key={v} type="button" style={{ background: v }} title={n} aria-label={`${nome}: ${n}`} onMouseDown={e => e.preventDefault()} onClick={() => fai(c, v)} />)}</div>;
  const largo = n => { if (n) { foto.current.setAttribute('width', n); foto.current.removeAttribute('height'); } else foto.current.remove(); setPannello(''); nota(); };

  if (!puo) return null;
  return (
    <div className="compositore">
      <div ref={el} className="compositore__foglio" contentEditable={!bloccato} suppressContentEditableWarning role="textbox" aria-multiline="true" aria-label="Risposta" lang={lingua} onInput={nota} onPaste={incolla} onKeyDown={tasti}
        onClick={e => { if (e.target.tagName === 'IMG') { foto.current = e.target; setPannello('foto'); } else { if (e.target.closest('a')) e.preventDefault(); if (pannello === 'foto') setPannello(''); } }}
        onDrop={e => { if (e.dataTransfer.files.length) { e.preventDefault(); metti(e.dataTransfer.files); } }} />
      {pannello === 'link' && <form className="compositore__pannello" onSubmit={mettiLink} onKeyDown={e => { if (e.key === 'Escape') { setPannello(''); torna(); } }}>
        <label className="campo"><span className="campo__etichetta">Testo da mostrare</span><input value={link.testo} onChange={e => setLink({ ...link, testo: e.target.value })} /></label>
        <label className="campo"><span className="campo__etichetta">Indirizzo web o email</span><input autoFocus inputMode="url" value={link.url} onChange={e => setLink({ ...link, url: e.target.value })} /></label>
        <div className="zona__azioni"><button type="submit" className="btn btn--piccolo">Metti il link</button>{link.c && <button type="button" className="btn btn--testo btn--piccolo" onClick={() => { setPannello(''); fai('unlink'); }}>Rimuovi il link</button>}</div></form>}
      {pannello === 'colore' && <div className="compositore__pannello">{tinte('Colore del testo', 'foreColor')}{tinte('Colore di sfondo', 'hiliteColor')}</div>}
      {pannello === 'emoji' && <div className="compositore__pannello compositore__emoji" role="group" aria-label="Emoji">{EMOJI.map(x => <button key={x} type="button" onMouseDown={e => e.preventDefault()} onClick={() => fai('insertText', x)}>{x}</button>)}</div>}
      {pannello === 'foto' && <div className="compositore__pannello zona__azioni" role="group" aria-label="Immagine">{[['Piccola', 200], ['Media', 400], ['Grande', 600], ['Rimuovi', 0]].map(([n, v]) => <button key={n} type="button" className="btn btn--piccolo" onClick={() => largo(v)}>{n}</button>)}</div>}
      {errore && <p className="errore-campo compositore__pannello" role="alert">{errore}</p>}
      <div className="compositore__barra" role="toolbar" aria-label="Formattazione">
        <span>{tasto('Annulla', () => fai('undo'), <Segno d="M8 5 4 9l4 4M4 9h10a6 6 0 0 1 0 12h-3" />)}{tasto('Ripeti', () => fai('redo'), <Segno d="m16 5 4 4-4 4M20 9H10a6 6 0 0 0 0 12h3" />)}</span>
        <span>{menu('Carattere', CARATTERI, 'fontName')}{menu('Grandezza', MISURE, 'fontSize')}</span>
        <span>{tasto('Grassetto', () => fai('bold'), <b>B</b>, !!stato.bold)}{tasto('Corsivo', () => fai('italic'), <i>I</i>, !!stato.italic)}{tasto('Sottolineato', () => fai('underline'), <u>U</u>, !!stato.underline)}{tasto('Barrato', () => fai('strikeThrough'), <s>S</s>, !!stato.strikeThrough)}
          {mostra('Colori', 'colore', 'M6 16 11.2 4h1.6L18 16M8 12h8M4 20.5h16')}</span>
        <span>{ALLINEA.map(comando)}</span>
        <span>{ELENCHI.map(comando)}{tasto('Citazione', cita, <Segno d="M5 11h5v6H4v-5a5 5 0 0 1 4-5M15 11h5v6h-6v-5a5 5 0 0 1 4-5" />, !!stato.cita)}</span>
        <span>{tasto('Link', apriLink, <Segno d="M10 14a4 4 0 0 0 6 .4l3-3a4 4 0 0 0-5.7-5.7L12 7M14 10a4 4 0 0 0-6-.4l-3 3a4 4 0 0 0 5.7 5.7L12 17" />, !!stato.link)}
          {tasto('Allega un file dal computer', () => scegliFile.current.click(), <Segno d="m20 11-8.5 8.5a5 5 0 0 1-7-7L13 4a3.3 3.3 0 0 1 4.7 4.7L9.2 17.2a1.7 1.7 0 0 1-2.4-2.4L14 7.6" />)}
          {tasto('Immagine nel testo', () => scegli.current.click(), <Segno d="M4 5h16v14H4zM4 16l5-5 4 4 2.5-2.5L20 17M15.5 9h.01" />)}
          {mostra('Emoji', 'emoji', 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01')}
          {tasto('Rimuovi la formattazione', () => fai('removeFormat'), <Segno d="M7 5h12M12 5l-2.5 10M5 20h7M15 15l5 5M20 15l-5 5" />)}</span>
      </div>
      <input ref={scegli} type="file" accept="image/*" multiple hidden onChange={e => { metti([...e.target.files]); e.target.value = ''; }} />
      <input ref={scegliFile} type="file" multiple hidden onChange={e => { allega([...e.target.files]); e.target.value = ''; }} />
    </div>);
}
