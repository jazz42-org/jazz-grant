// Primi passi: la strada di un'installazione nuova, un passo per riga. Ogni passo porta dove si fa e si spunta da solo quando è fatto.
import { api } from '../api.js';
import { Link } from '../router.jsx';
import { useDati, useOrg, Stati, Testata } from '../ui.jsx';

const PASSI = [
  ['ai', "Collega un'AI", 'Una chiave di Claude, OpenAI, Gemini o di un servizio compatibile. Senza AI bandi, partner e scadenze funzionano lo stesso.', '/impostazioni?sezione=integrazioni'],
  ['organizzazione', 'Crea la tua organizzazione', 'Bastano il nome e il sito. Se lavori per più associazioni, le aggiungi tutte e passi da una all\'altra in alto a sinistra.', '/organizzazioni/nuova'],
  ['anagrafica', "Completa l'anagrafica", 'Tipo, descrizione, settori, OID e PIC: servono a trovare i bandi adatti e a scrivere le candidature.', '/organizzazioni/{org}?vista=anagrafica'],
  ['documenti', 'Carica i documenti o collega Google Drive', 'Statuto, curriculum, progetti passati: diventano la memoria a cui risponde l\'assistente.', '/organizzazioni/{org}?vista=documenti'],
  ['smtp', 'Imposta le email in uscita', 'Servono per inviti, alert e riepiloghi: Brevo, Gmail o qualsiasi SMTP.', '/impostazioni?sezione=integrazioni'],
  ['persone', 'Invita chi lavora con te', 'Ognuno con il suo ruolo: amministratore, membro o sola lettura.', '/impostazioni?sezione=utenti'],
  ['posta', 'Collega la casella email', 'Le email arrivano nell\'Inbox con una bozza di risposta. Nulla parte senza il tuo clic.', '/impostazioni?sezione=collegamenti'],
  ['canali', 'Ricevi gli avvisi su Telegram, WhatsApp o Slack', 'Scadenze vicine e email nuove, dove le leggi già.', '/impostazioni?sezione=collegamenti'],
  ['alert', 'Scegli i bandi da seguire', 'Un alert per ogni tipo di bando che ti interessa: arriva nell\'Inbox e, se vuoi, per email.', '/alert?vista=ricerche'],
  ['scadenze', 'Segna le scadenze', 'Si aggiungono anche da sole da progetti e bandi. Il calendario si può aprire in Google Calendar o Outlook.', '/scadenze'],
  ['pif', 'Prepara il PIF', 'Il Partner Information Form da mandare ai partner, scritto dall\'AI dai tuoi documenti o caricato.', '/organizzazioni/{org}?vista=pif'],
];

export default function PrimiPassi({ io }) {
  const { org } = useOrg();
  const s = useDati('/primi-passi' + (org ? '?org=' + org.slug : ''), [org?.slug]);
  const nascondi = async () => { await api('/io/preferenze', { metodo: 'PUT', dati: { primi_passi: false } }); location.href = '/bandi'; };
  return (
    <>
      <Testata titolo="Primi passi" sotto={org ? `Per ${org.nome}. Ogni passo si spunta da solo quando è fatto.` : 'Ogni passo si spunta da solo quando è fatto.'}
        azioni={<button type="button" className="btn btn--testo" onClick={nascondi}>Nascondi i primi passi</button>} />
      <Stati stato={s} righe={6}>
        {d => {
          const passi = PASSI.filter(([k]) => k !== 'persone' || io.auth), fatti = passi.filter(([k]) => d[k]).length;
          return <>
            <p className="conta" role="status">{fatti === passi.length ? 'Tutto pronto. Puoi nascondere questa pagina: resta in Impostazioni, Tema e preferenze.' : `${fatti} di ${passi.length} fatti`}</p>
            <ol className="primi-passi">{passi.map(([k, titolo, testo, a], i) => {
              const serveOrg = a.includes('{org}') || ['posta', 'canali', 'alert', 'scadenze'].includes(k);
              return <li key={k} className={'primo-passo' + (d[k] ? ' primo-passo--fatto' : '')}>
                <span className="primo-passo__n" aria-hidden="true">{d[k] ? '✓' : i + 1}</span>
                <div><h2 className="primo-passo__titolo">{d[k] && <span className="visually-hidden">Fatto: </span>}{titolo}</h2><p>{testo}</p></div>
                {serveOrg && !org ? <span className="tabella__meta">Prima crea l'organizzazione</span>
                  : <Link className={'btn btn--piccolo' + (d[k] ? '' : ' btn--primario')} a={a.replace('{org}', org?.slug)}>{d[k] ? 'Rivedi' : 'Vai'}<span className="visually-hidden">: {titolo}</span></Link>}
              </li>;
            })}</ol>
          </>;
        }}
      </Stati>
    </>);
}
