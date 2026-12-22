// Un file aperto dentro JazzGrant, senza scaricarlo: pagine come immagini, o il testo dei file Office.
import { useEffect, useRef } from 'react';
import { useDati, Stati, chiudiFuori } from '../ui.jsx';
import '../styles/collegamenti.css';

// Il testo di un file Office: paragrafi, titoli e tabelle. "**" e "<br>" arrivano dalla conversione.
const righeDi = t => t.split(/<br\s*\/?>/).map((x, i) => <span key={i}>{x.replaceAll('**', '').replace(/\\([|*_])/g, '$1')}</span>);
function TestoFile({ testo }) {
  const blocchi = [];
  for (const r of testo.split(/\r?\n/)) {
    if (!r.trim() || /^\|[\s|:-]+\|$/.test(r)) continue;
    if (!r.startsWith('|')) { blocchi.push(r); continue; }
    if (!Array.isArray(blocchi.at(-1))) blocchi.push([]);
    blocchi.at(-1).push(r.replace(/^\||\|\s*$/g, '').split(/(?<!\\)\|/).map(x => x.trim()));
  }
  return <div className="vista__testo">{blocchi.map((b, i) => Array.isArray(b) ? <table key={i}><tbody>{b.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k}>{righeDi(c)}</td>)}</tr>)}</tbody></table>
    : /^#+ /.test(b) ? <h3 key={i}>{righeDi(b.replace(/^#+ /, ''))}</h3> : <p key={i}>{righeDi(b)}</p>)}</div>;
}

export function Vista({ file, chiudi }) {
  const dialogo = useRef(null), d = useDati(file.url, [file.url]);
  useEffect(() => { dialogo.current?.showModal(); }, []);
  return (
    <dialog ref={dialogo} className="finestra vista" aria-labelledby="vista-nome" onClose={chiudi} {...chiudiFuori}>
      <div className="vista__testa"><h2 id="vista-nome">{file.nome}</h2>
        {file.scarica && <a className="btn btn--testo btn--piccolo" href={file.scarica}>Scarica</a>}
        <button type="button" className="btn btn--piccolo" onClick={() => dialogo.current.close()}>Chiudi</button></div>
      <div className="vista__corpo" tabIndex={0}>
        <Stati stato={d} righe={8} vuoto={<p>Il file è vuoto.</p>}>
          {x => x.pagine ? <>{x.pagine.map((p, i) => <img key={i} className={x.fogli ? 'vista__foglio' : undefined} src={p} alt={`${x.fogli ? 'Foglio' : 'Pagina'} ${i + 1} di ${x.totale}`} />)}
            {x.totale > x.pagine.length && <p className="campo__aiuto">Si vedono le prime {x.pagine.length} pagine su {x.totale}.</p>}</>
            : <><p className="campo__aiuto">Qui si vede il testo: immagini e impaginazione restano nel file.</p><TestoFile testo={x.testo} /></>}
        </Stati>
      </div>
    </dialog>);
}
export const Apribile = ({ file, vedi }) => <button type="button" className="btn btn--testo btn--piccolo vista__apri" aria-haspopup="dialog" onClick={() => vedi(file)}>{file.nome}</button>;
