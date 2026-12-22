// Dove si fa ogni cosa in JazzGrant, con le parole che una persona userebbe: serve a Cerca.
// [nome, indirizzo, altre parole, chi la vede: 'admin' | 'scrive' | niente = tutti]. {org} è l'organizzazione attiva.
const I = '/impostazioni?sezione=', P = '/posta?cartella=', O = '/organizzazioni/{org}?vista=';
export const LUOGHI = [
  ['Account e password', I + 'account', 'cambia password nome profilo accesso login sessioni attive esci utente', 'account'],
  ['Tema e preferenze', I + 'preferenze', 'aspetto chiaro scuro notte giorno colori organizzazione predefinita apertura email riepilogo'],
  ['Accessi e permessi', I + 'utenti', 'utenti invita invitare invito persone collaboratori ruoli amministratore membro lettore account', 'account admin'],
  ['Tutte le organizzazioni', I + 'organizzazioni', 'nuova organizzazione aggiungi ente associazione archivia elimina', 'account admin'],
  ['Collegamenti', I + 'collegamenti', 'gmail google drive calendar calendario telegram whatsapp slack collega casella account avvisi notifiche canali bot email di altri lavori', 'scrive'],
  ['Integrazioni', I + 'integrazioni', 'chiave api key modelli ai intelligenza artificiale claude openai chatgpt gemini openrouter google smtp email server', 'admin'],
  ['Ottimizzazione', I + 'ottimizzazione', 'costi consumo spesa prezzo token modelli fornitore competenze assistente ai', 'admin'],
  ['Registro attività', I + 'registro', 'log cronologia storico chi ha fatto cosa accessi', 'account admin'],
  ['Fonti e licenze', I + 'fonti', 'da dove vengono i bandi licenza codice open source caratteri'],
  ['Risposte tipo', P + 'tipo', 'inbox modelli risposta predefinita email posta', 'scrive'],
  ['Lingue di risposta', P + 'lingue', 'inbox lingua inglese italiano traduzione bozze email posta', 'scrive'],
  ['Risposta automatica', P + 'auto', 'inbox fuori ufficio assenza email posta', 'scrive'],
  ['Mittenti esclusi', P + 'filtri', 'inbox filtri blocca bloccati escludi spam newsletter indirizzi email posta', 'scrive'],
  ['Scartate', P + 'scartate', 'inbox cestino spam eliminate pubblicità newsletter email posta', 'scrive'],
  ['Risposte inviate', P + 'risposte', 'inbox mandate spedite email posta', 'scrive'],
  ['Email archiviate', P + 'archiviate', 'inbox archivio posta', 'scrive'],
  ['In scadenza', '/scadenze?vista=elenco', 'scadenze prossime urgenti elenco'],
  ['Link del calendario (ICS)', '/scadenze', 'scadenze outlook iphone apple google calendar abbonati esporta'],
  ['Aggiungi documenti', '/memoria?vista=aggiungi', 'memoria carica file upload', 'scrive'],
  ['Dati dell\'organizzazione', O + 'anagrafica', 'anagrafica logo oid pic indirizzo sito settori temi descrizione ente', 'org'],
  ['Documenti dell\'organizzazione', O + 'documenti', 'memoria file cartelle drive', 'org'],
  ['PIF', O + 'pif', 'partner information form identification scheda ente modulo', 'org'],
  ['Catalogo partner Erasmus+', '/partner?vista=catalogo', 'trova partner cerca enti europa'],
  ['Bandi adatti', '/alert', 'alert punteggio consigliati'],
  ['Messaggi di Jazz', P + 'jazz', 'inbox avvisi notifiche interni menzioni note', 'scrive'],
  ['I tuoi alert', '/alert?vista=ricerche', 'ricerche salvate destinatari criteri tipo erasmus digest avvisi email preferiti notifiche bandi'],
];
export const PAROLE_VISTE = { '/posta': 'posta email mail messaggi gmail whatsapp telegram', '/assistente': 'chat ai domande chiedi', '/bandi': 'finanziamenti contributi', '/progetti': 'candidatura scrittura budget valutazione',
  '/scadenze': 'calendario date eventi', '/memoria': 'documenti file archivio', '/partner': 'contatti enti consorzio', '/rendiconto': 'rendicontazione spese mobilità work package audit report', '/alert': 'avvisi notifiche bandi', '/organizzazioni': 'ente associazione anagrafica', '/impostazioni': 'settings configurazione opzioni' };

export function vedeLuogo(chi, { utente, auth, org }) {
  const admin = utente?.ruolo === 'admin';
  return (chi || '').split(' ').every(c => !c || (c === 'account' ? !!utente : c === 'admin' ? admin || !auth : c === 'org' ? !!org : utente?.ruolo !== 'lettore'));
}
const semplice = s => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Ogni parola cercata deve essere l'inizio di una parola del nome o dei sinonimi; l'ultima vocale non conta.
export function combacia(q, testo) {
  const p = semplice(testo).split(/[^a-z0-9+]+/), w = semplice(q).split(/[^a-z0-9+]+/).filter(Boolean);
  return w.length > 0 && w.every(x => p.some(y => y.startsWith(x.length > 4 ? x.replace(/h?[aeiou]$/, '') : x)));
}
