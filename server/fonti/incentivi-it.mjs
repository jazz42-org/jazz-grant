// Incentivi Italia (MIMIT), open data di tutti gli incentivi nazionali e regionali. Licenza CC BY 4.0, aggiornato ogni giorno.
export const nome = 'incentivi-it';
export const ogniOre = 24;

const URL_DATI = 'https://www.incentivitalia.gov.it/open-data/incentivi/OpenData_Incentivi.json';
export const CITAZIONE = 'Incentivi Italia, Ministero delle Imprese e del Made in Italy, open data CC BY 4.0, https://www.incentivitalia.gov.it/open-data/incentivi';

const lista = v => Array.isArray(v) ? v.filter(Boolean) : v ? [v] : [];
const numero = v => (typeof v === 'number' && v > 0 ? v : null);
// "Trentino-Alto Adige/Südtirol" -> "Trentino-Alto Adige"
const regione = s => String(s).split('/')[0].trim();

// Codici ATECO dal testo libero; null se il bando vale per tutti i settori.
export function ateco(testo) {
  if (!testo || /tutti i settori/i.test(testo)) return null;
  const codici = String(testo).replace(/ATECO\s*\d{4}\s*:/gi, '').match(/\b\d{2}(?:\.\d{1,2}){0,2}\b/g);
  return codici ? [...new Set(codici)] : null;
}

export function converti(x, oggi) {
  if (!x?.idBando || !x.Titolo) return null;
  if (x.Data_chiusura && x.Data_chiusura < oggi) return null;   // solo aperti o in arrivo
  const regioni = [...new Set(lista(x.Regioni).filter(r => r !== 'Estero').map(regione))];
  const territorio = regioni.length === 1 ? regioni[0] : 'IT';  // più regioni (o tutte) = misura nazionale
  return {
    id: 'incentivi-it:' + x.idBando, fonte: nome, programma: territorio === 'IT' ? 'Nazionale' : 'Regionale',
    azione: null, settore: null, titolo: x.Titolo.trim(), ente: x.Soggetto_Concedente || x.Amministrazione_responsabile || null,
    url: x.Link_istituzionale || null, apertura: x.Data_apertura || null, scadenza: x.Data_chiusura || null, scadenza_ora: null,
    stato: x.Data_apertura && x.Data_apertura > oggi ? 'in-arrivo' : 'aperto',
    territorio, beneficiari: lista(x.Tipologia_Soggetto),
    importo_min: numero(x.Agevolazione_Concedibile_Min), importo_max: numero(x.Agevolazione_Concedibile_Max),
    dotazione: numero(x.Stanziamento_incentivo), forma: lista(x.Forma_agevolazione).join(', ') || null,
    descrizione: x.Descrizione || '',
    // modello BandoSubito: le regioni restano elencate se non sono tutte; 'tutti' = nessuna restrizione ATECO
    regioni: regioni.length >= 19 ? [] : regioni,
    ateco: /tutti i settori/i.test(x.Codici_ATECO || '') ? ['tutti'] : ateco(x.Codici_ATECO),
    dati: {
      rna: x.idBando, id_incentivo: x.ID_Incentivo, ateco: ateco(x.Codici_ATECO), regioni,
      obiettivi: lista(x.Obiettivo_Finalita), settori_attivita: lista(x.Settore_Attivita), dimensioni: lista(x.Dimensione_beneficiari),
      costi_ammessi: lista(x.Costi_Ammessi), ambito: x.Ambito_territoriale || null, note: x.Note_di_apertura_chiusura || null,
      link_domande: x.Link_piattaforma_domande || null, base_normativa: x.Base_normativa_primaria || null,
      spesa_min: numero(x.Spesa_Ammessa_Min), spesa_max: numero(x.Spesa_Ammessa_Max), citazione: CITAZIONE,
    },
  };
}

// Il server tronca i download lunghi: si riprende con Range finché il file è completo.
async function scarica() {
  const pezzi = [];
  let letti = 0, totale = null;
  for (let tentativo = 0; tentativo < 8 && (totale === null || letti < totale); tentativo++) {
    try {
      const r = await fetch(URL_DATI, { headers: letti ? { Range: `bytes=${letti}-` } : {} });
      if (!r.ok) throw new Error('Incentivi Italia HTTP ' + r.status);
      if (letti && r.status !== 206) { pezzi.length = 0; letti = 0; }   // Range ignorato: si riparte
      if (totale === null) totale = +(r.headers.get('content-range')?.split('/')[1] || r.headers.get('content-length')) || null;
      for await (const pezzo of r.body) { pezzi.push(pezzo); letti += pezzo.length; }
      if (totale === null) break;
    } catch (e) {
      if (tentativo === 7) throw e;
      await new Promise(ok => setTimeout(ok, 2000));
    }
  }
  if (totale && letti < totale) throw new Error(`Incentivi Italia: scaricati ${letti} byte su ${totale}`);
  return JSON.parse(Buffer.concat(pezzi).toString('utf8'));
}

let cache = { quando: 0, bandi: [] };   // il lavoro gira ogni 6 ore, il file cambia una volta al giorno
export async function raccogli() {
  if (Date.now() - cache.quando < ogniOre * 3600e3) return cache.bandi;
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const dati = await scarica();
  if (!Array.isArray(dati)) throw new Error('Incentivi Italia: formato inatteso');
  cache = { quando: Date.now(), bandi: dati.map(x => converti(x, oggi)).filter(Boolean) };
  return cache.bandi;
}
