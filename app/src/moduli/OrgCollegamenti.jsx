// Cosa è collegato a questa organizzazione. Si collega e si cambia in Impostazioni, Collegamenti.
import { Link } from '../router.jsx';
import { useDati, Stati, Scrive } from '../ui.jsx';
import { NOMI, Marchio } from './Collegamenti.jsx';

export default function OrgCollegamenti({ org }) {
  const d = useDati(`/organizzazioni/${org.slug}/collegamenti`, [org.slug]);
  const canali = useDati(`/organizzazioni/${org.slug}/canali`, [org.slug]);
  const gestisci = <Scrive><Link className="btn" a="/impostazioni?sezione=collegamenti">Gestisci i collegamenti</Link></Scrive>;
  return (
    <div className="coll">
      <Stati stato={d} righe={4} vuoto={null}>
        {s => {
          const voci = [...s.collegamenti.map(c => ({ ...c, tipo: c.servizio, nome: c.email, ok: !c.errore })), ...(canali.dati || []).map(c => ({ ...c, id: 'c' + c.id, ok: c.pronto && !c.errore }))];
          return voci.length === 0 ? <div className="vuoto"><p>Nessun servizio collegato a {org.nome}.</p>{gestisci}</div> : <>
            <ul className="coll__elenco">{Object.keys(NOMI).filter(k => voci.some(v => v.tipo === k)).map(k => (
              <li key={k} className="coll__servizio"><Marchio servizio={k} /><div><h2>{NOMI[k]}</h2>
                {voci.filter(v => v.tipo === k).map(v => <p key={v.id} className="coll__riga"><span className="coll__email">{v.nome}</span><span className={'tag ' + (v.ok ? 'tag--fatto' : 'tag--errore')}>{v.ok ? 'Collegato' : 'Da controllare'}</span></p>)}
                {k === 'drive' && <p className="brain__nota">{s.fonti.length ? <>Cartelle lette: {s.fonti.map(f => f.nome).join(', ')}. </> : 'Nessuna cartella scelta. '}<Link a={`/organizzazioni/${org.slug}?vista=documenti`}>Scegli cosa leggere</Link></p>}
              </div></li>))}</ul>
            {gestisci}</>;
        }}
      </Stati>
    </div>);
}
