// Punteggio bando-organizzazione, 0-100, con regole trasparenti: ogni punto ha un motivo in italiano.
// Pesi: settore 30, temi e target 30, territorio 20, beneficiari 10, scadenza 10.

const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
// Radice della parola: toglie la desinenza così "inclusione" trova anche "inclusion".
const radice = p => (p.length > 6 ? p.slice(0, -2) : p);

// shortcut: dizionario minimo IT→EN perché le schede UE sono in inglese; allargarlo quando i temi delle org crescono.
const TRADUZIONI = {
  ambiente: ['environment', 'climate', 'green', 'sustainab', 'biodiversit'],
  sostenibilita: ['sustainab', 'green'], clima: ['climate'],
  inclusione: ['inclusion', 'inclusive'], gioventu: ['youth', 'young'], giovani: ['youth', 'young people'],
  cultura: ['cultur'], arte: ['artist', 'arts'], patrimonio: ['heritage'], musica: ['music'],
  scuola: ['school'], formazione: ['training', 'education', 'skills'], istruzione: ['education'],
  digitale: ['digital'], sport: ['sport'], salute: ['health'], lavoro: ['employment', 'job'],
  disabilita: ['disabilit'], migranti: ['migrant', 'refugee'], rifugiati: ['refugee'],
  parita: ['gender', 'equality'], donne: ['women', 'gender'], democrazia: ['democra'],
  partecipazione: ['participation'], volontariato: ['volunteer', 'solidarity'], anziani: ['older people', 'elderly'],
};

const varianti = termine => {
  const t = norm(termine);
  return [radice(t), ...(TRADUZIONI[t] || [])];
};
const contiene = (testo, termine) => varianti(termine).some(v => new RegExp('\\b' + v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(testo));

// Compatibilità del tipo di beneficiario, parola per parola: "associazione" trova "Cooperative/Associazioni Non Profit".
const stessoTipo = (beneficiario, tipo) => {
  const t = norm(tipo).slice(0, 7);
  return t.length >= 4 && norm(beneficiario).split(/[^a-z]+/).some(w => w.length >= 4 && (w.startsWith(t) || t.startsWith(w.slice(0, 7))));
};

const giorniTra = (da, a) => Math.round((new Date(a) - new Date(da)) / 864e5);

export function punteggio(bando, org, oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' })) {
  const motivi = [];
  let p = 0;

  // Esclusioni: un bando chiuso o di un'altra regione non è adatto, punto.
  if (bando.scadenza && bando.scadenza < oggi) return { punteggio: 0, motivi: ['Scaduto il ' + bando.scadenza] };
  if (bando.stato === 'chiuso') return { punteggio: 0, motivi: ['Chiuso o non più pubblicato dalla fonte'] };
  const terr = norm(bando.territorio);
  const regioneOrg = norm(org.regione), paeseOrg = norm(org.paese || 'IT');
  if (terr && terr !== 'ue' && terr !== paeseOrg && terr !== regioneOrg)
    return { punteggio: 0, motivi: [`Riservato al territorio ${bando.territorio}`] };
  // bandi di più regioni (fase 10): l'org deve stare in una di quelle
  if (bando.regioni?.length && regioneOrg && !bando.regioni.map(norm).includes(regioneOrg))
    return { punteggio: 0, motivi: [`Riservato a ${bando.regioni.join(', ')}`] };

  // Settore (30)
  const settori = (org.settori || []).map(norm);
  if (!bando.settore) { p += 10; motivi.push('Il bando non indica un settore: +10'); }
  else if (settori.includes(norm(bando.settore))) { p += 30; motivi.push(`Settore ${bando.settore} tra i tuoi: +30`); }
  else motivi.push(`Settore ${bando.settore} non tra i tuoi: +0`);

  // Temi e target nel titolo e nella descrizione (30 se ne trova tre, o tutti se l'org ne ha meno)
  const testo = norm(`${bando.titolo} ${bando.descrizione}`);
  const parole = [...new Set([...(org.temi || []), ...(org.target || [])].filter(Boolean))];
  const trovate = parole.filter(w => contiene(testo, w));
  const pt = parole.length ? Math.round(30 * Math.min(trovate.length, 3) / Math.min(parole.length, 3)) : 0;
  p += pt;
  motivi.push(trovate.length ? `Parla di ${trovate.join(', ')}: +${pt}` : parole.length ? 'Nessuno dei tuoi temi nel testo: +0' : 'Aggiungi temi e target all\'organizzazione per un punteggio migliore: +0');

  // Territorio (20)
  if (!terr || terr === 'ue') { p += 20; motivi.push('Aperto in tutta l\'UE: +20'); }
  else { p += 20; motivi.push(`Aperto in ${bando.territorio}, dove operi: +20`); }

  // Beneficiari (10)
  const ben = bando.beneficiari || [];
  if (!ben.length) { p += 10; motivi.push('Nessuna restrizione sul beneficiario indicata: +10'); }
  else if (org.tipo && ben.some(b => stessoTipo(b, org.tipo))) { p += 10; motivi.push(`Ammette ${org.tipo}: +10`); }
  else motivi.push(`Riservato a ${ben.join(', ')}: +0`);

  // Scadenza (10, oppure penalità sotto i 10 giorni)
  if (!bando.scadenza) { p += 5; motivi.push('Senza scadenza indicata: +5'); }
  else {
    const g = giorniTra(oggi, bando.scadenza);
    if (g >= 10) { p += 10; motivi.push(`Scade tra ${g} giorni, c'è tempo: +10`); }
    else { p -= 20; motivi.push(`Scade tra ${g} giorni, troppo poco per prepararsi: -20`); }
  }

  return { punteggio: Math.max(0, Math.min(100, p)), motivi };
}
