// Cosa sa l'assistente oltre ai documenti: come funziona JazzGrant, a che punto sono le cose, e dove portare chi chiede.
import { tutti } from './db.mjs';
import { trovati } from './progetti/memoria.mjs';
// Le tabelle che si leggono qui sotto nascono in questi moduli
import './rotte/15-collegamenti.mjs';
import './rotte/48-posta.mjs';
import './rotte/70-rendiconto.mjs';

// Un collegamento interno si scrive {/pagina}. Passano solo le pagine di JazzGrant: il resto si toglie.
const PAGINE = /^\/(assistente|bandi|progetti|scadenze|posta|memoria|partner|rendiconto|alert|organizzazioni|impostazioni)(\/[\w-]+)*(\?[\w=&-]*)?$/;
export const pulisciCollegamenti = t => t.replace(/ ?\{([^{}\n]{1,200})\}/g, (m, p) => (PAGINE.test(p.trim()) ? m.replace(p, p.trim()) : ''));

const GUIDA = `Bandi {/bandi}: bandi europei e italiani aperti, con filtri; dalla scheda di un bando "Prepara una candidatura" crea il progetto.
Progetti {/progetti}: tutti i progetti divisi per organizzazione, con fase e prossima scadenza. Aprendone uno: Panoramica (sintesi, date, partner, documenti, prossimo passo), Scrittura (le sezioni del modulo, a mano o con l'AI), Valutazione e problemi (punteggio simulato), Budget, Dati e partner. In fondo all'elenco ci sono i progetti trovati nella memoria e non ancora registrati. Nuovo progetto: {/progetti/nuovo}.
Scadenze {/scadenze}: calendario; elenco {/scadenze?vista=elenco}. Le scadenze di candidature e rendiconti ci arrivano da sole.
Inbox {/posta}: le email, e i messaggi di Telegram e WhatsApp se collegati, di tutte le organizzazioni, con sintesi, bozza di risposta e documenti già allegati se li chiedono (per esempio il PIF). Niente parte senza "Approva e invia". Le parti in rosso tra parentesi quadre sono da completare o cancellare: finché ci sono l'email non parte. Sotto la risposta si sceglie la firma: quella che l'indirizzo ha in Gmail, una scritta in JazzGrant, o nessuna. Risposte tipo {/posta?cartella=tipo}, lingue di risposta {/posta?cartella=lingue}, risposta automatica {/posta?cartella=auto}. Messaggi di Jazz {/posta?cartella=jazz}: quelli che scrive JazzGrant (bandi trovati dagli alert, scadenze vicine, menzioni, account da ricollegare). Su ogni email si possono scrivere note interne: con @ si menziona un collega, che riceve un messaggio di Jazz; le note non partono con la risposta. Scartate {/posta?cartella=scartate}: spam, pubblicità ed email che non riguardano le organizzazioni; da lì si fanno entrare si conferma lo scarto o si eliminano; dopo 7 giorni si eliminano da sole. Mittenti esclusi {/posta?cartella=filtri}: chi non entra mai, con un elenco già pronto modificabile.
Memoria {/memoria}: i documenti letti. Cerca lì; per caricarne altri {/memoria?vista=aggiungi}. Le cartelle di Google Drive scelte si rileggono ogni 6 ore.
Partner {/partner}: "I miei partner" sono gli enti con cui si lavora, presi da progetti, documenti e posta; il catalogo {/partner?vista=catalogo} contiene gli enti dei progetti Erasmus+ finanziati. Per ognuno si tengono stato della relazione, note e persone.
Rendiconto {/rendiconto}: si avvia da un progetto approvato con le date e l'importo della convenzione. Poi: work package e attività o mobilità; una prova (documento, foto, link) per ogni attività; la checklist per l'audit; il report finale generato da ciò che è stato raccolto. Con il lump sum si dimostrano attività e risultati, non le singole spese; con i costi unitari si dimostrano partecipanti, giorni e distanze.
Alert {/alert}: i bandi adatti all'organizzazione. I propri alert {/alert?vista=ricerche}: per ognuno si scelgono i tipi di bando (anche più d'uno: Erasmus+, CERV...), le azioni, i settori, le parole da cercare o da escludere, gli indirizzi email a cui arriva, la frequenza, e se deve comparire anche nell'Inbox.
Organizzazione {/organizzazioni}: anagrafica ("Completa dai documenti" propone i campi che mancano), sito, loghi (se ne caricano più d'uno e si sceglie quello in uso), PIF (l'attuale è quello dell'anno più recente: si allega alle email; lì se ne caricano, si rinominano e si eliminano), documenti, e quali account sono collegati. In alto si passa da un'organizzazione all'altra.
Assistente {/assistente}: a una domanda si possono allegare file. Si leggono solo in quella chat e non entrano nella Memoria. L'assistente cerca, apre e completa le schede: anagrafica, scadenze, progetti, PIF, bozze; ogni modifica si può annullare dalla chat.
Collegamenti {/impostazioni?sezione=collegamenti}: Google Drive, Calendar e Gmail, oppure Outlook (anche più account), Telegram, WhatsApp e Slack. Per ogni account si scelgono le organizzazioni; di una casella Gmail o Outlook si legge solo ciò che riguarda le organizzazioni, oppure solo la posta mandata a certi indirizzi.
Impostazioni {/impostazioni}: password, tema chiaro o scuro e preferenze {/impostazioni?sezione=preferenze}, fonti e licenze; per chi amministra anche accessi, organizzazioni, chiavi dei servizi {/impostazioni?sezione=integrazioni}, registro e ottimizzazione {/impostazioni?sezione=ottimizzazione}: modelli AI, consumo, competenze dell'assistente in file .md.`;

// Lo stato di adesso. posta: solo per chi la può vedere.
export function situazione(ids, { posta }) {
  const q = ids.map(Number).join(',') || 'NULL', righe = [];
  if (posta) for (const x of tutti(`SELECT o.nome, count(*) AS n FROM posta p JOIN organizzazioni o ON o.id = p.org_id WHERE p.org_id IN (${q}) AND p.stato IN ('attesa', 'bozza', 'in-gmail') GROUP BY o.id`))
    righe.push(`${x.nome}: ${x.n} email a cui rispondere {/posta}`);
  for (const x of tutti(`SELECT o.nome, p.id, coalesce(p.acronimo, p.titolo) AS p FROM progetti p JOIN organizzazioni o ON o.id = p.org_id WHERE p.org_id IN (${q}) AND p.stato = 'approvato' AND p.id NOT IN (SELECT progetto_id FROM rnd_rendiconti WHERE progetto_id IS NOT NULL)`))
    righe.push(`${x.nome}: il progetto approvato ${x.p} non ha ancora un rendiconto; si avvia da {/rendiconto/nuovo?progetto=${x.id}}`);
  for (const x of tutti(`SELECT o.nome, r.id, coalesce(r.acronimo, r.titolo) AS p, r.fine FROM rnd_rendiconti r JOIN organizzazioni o ON o.id = r.org_id WHERE r.org_id IN (${q}) AND r.stato = 'in-corso'`))
    righe.push(`${x.nome}: rendiconto in corso di ${x.p}, fine progetto ${x.fine} {/rendiconto/${x.id}}`);
  for (const x of tutti(`SELECT o.nome, count(*) AS n FROM documenti d JOIN organizzazioni o ON o.id = d.org_id WHERE d.org_id IN (${q}) AND d.stato IN ('scansione', 'errore') GROUP BY o.id`))
    righe.push(`${x.nome}: ${x.n} documenti non letti, scansioni o file con errori`);
  const t = trovati(ids).length;
  if (t) righe.push(`${t} progetti trovati nei documenti e non ancora registrati {/progetti}`);
  const collegati = tutti(`SELECT o.nome, c.servizio FROM collegamenti c JOIN organizzazioni o ON o.id = c.org_id WHERE c.org_id IN (${q})`);
  for (const o of tutti(`SELECT id, slug, nome FROM organizzazioni WHERE id IN (${q})`)) {
    const manca = [['drive', 'Google Drive'], ['calendario', 'Google Calendar'], ['posta', 'Gmail o Outlook']].filter(([k]) => !collegati.some(c => c.nome === o.nome && (c.servizio === k || (k === 'posta' && c.servizio === 'outlook')))).map(x => x[1]);
    if (manca.length) righe.push(`${o.nome}: non ancora collegati ${manca.join(', ')} {/impostazioni?sezione=collegamenti}`);
  }
  return `<guida_jazzgrant>\n${GUIDA}\n</guida_jazzgrant>\n\n<situazione>\n${righe.join('\n') || 'Niente in sospeso.'}\n</situazione>`;
}
