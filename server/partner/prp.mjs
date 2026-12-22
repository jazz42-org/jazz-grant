// Import dalla Erasmus+ Project Results Platform: i CSV ufficiali "Projects lists for download".
// Dal CSV si prendono solo le ORGANIZZAZIONI (nome, tipo, città, paese, sito) e i progetti: nessun nome di persona.
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { oggettiCsv } from './csv.mjs';

export const PAGINA_ELENCHI = 'https://erasmus-plus.ec.europa.eu/projects/projects-lists';
const UA = { 'user-agent': 'Mozilla/5.0 (JazzGrant, strumento open source)' };

// I link ai CSV cambiano ogni giorno (uuid e data nel nome): si leggono dalla pagina ufficiale.
export async function elenchiDisponibili() {
  const r = await fetch(PAGINA_ELENCHI, { headers: UA });
  if (!r.ok) throw new Error(`pagina degli elenchi: HTTP ${r.status}`);
  const html = await r.text();
  const visti = new Map();
  for (const [url] of html.matchAll(/https:\/\/ec\.europa\.eu\/programmes\/\/?erasmus-plus\/project-result-content\/[\w-]+\/(ErasmusPlus_[\w-]+?)_Projects_Overview_[\d-]+\.csv/g)) {
    const nome = url.match(/\/(ErasmusPlus_[\w-]+?)_Projects_Overview/)[1];
    visti.set(nome, { nome, url, file: url.split('/').pop() });
  }
  return [...visti.values()].sort((a, b) => a.nome.localeCompare(b.nome));
}

// Scarica il CSV in dati/prp/ (una volta al giorno: il nome del file contiene la data di pubblicazione).
export async function scaricaCsv(elenco, cartella) {
  fs.mkdirSync(cartella, { recursive: true });
  const dest = path.join(cartella, elenco.file);
  if (fs.existsSync(dest)) return dest;
  const r = await fetch(elenco.url, { headers: UA });
  if (!r.ok) throw new Error(`download CSV: HTTP ${r.status}`);
  await pipeline(Readable.fromWeb(r.body), fs.createWriteStream(dest + '.part'));
  fs.renameSync(dest + '.part', dest);
  const prefisso = elenco.file.replace(/_Projects_Overview_.*/, '');
  for (const f of fs.readdirSync(cartella)) if (f !== elenco.file && f.startsWith(prefisso)) fs.rmSync(path.join(cartella, f), { force: true });
  return dest;
}

const SETTORI = { YOU: 'gioventù', SCH: 'scuola', ADU: 'adulti', VET: 'VET', HED: 'istruzione superiore', SPO: 'sport' };
// I codici paese del CSV sono quelli UE (EL, UK): si portano a ISO 3166.
const PAESE = { EL: 'GR', UK: 'GB' };

export function tipoDa(t = '') {
  if (/Higher education/i.test(t)) return 'università';
  if (/Research/i.test(t)) return 'centro di ricerca';
  if (/General education/i.test(t)) return 'scuola';
  if (/School|Vocational|Adult education|Accreditation|Counselling/i.test(t)) return 'ente di formazione';
  if (/Public body|Public service|territorial cooperation/i.test(t)) return 'ente pubblico';
  if (/Non-governmental|Youth|Social enterprise/i.test(t)) return 'ONG';
  if (/enterprise/i.test(t)) return 'impresa';
  if (/Foundation/i.test(t)) return 'fondazione';
  if (/sport/i.test(t)) return 'sport';
  return t ? 'altro' : '';
}

// Una riga del CSV (un progetto) -> le organizzazioni che vi partecipano, ciascuna con il progetto.
export function organizzazioniDaRiga(o) {
  const codice = o['Project Identifier'];
  const ka = codice.match(/KA\d{3}-[A-Z]{3}/)?.[0];
  const progetto = {
    codice, titolo: o['Project Title'], anno: Number(o['Call year']) || null,
    azione: ka || o['Action Type'] || o['Key Action'], url: o['Results Platform Project Card'] || null,
  };
  const settore = ka && SETTORI[ka.slice(-3)];
  const temi = (o.Topics || '').split(';').map(t => t.trim()).filter(Boolean);
  // [nome, tipo, indirizzo, paese, sito]: il coordinatore ha intestazioni diverse dai partner
  const org = ([nome, tipo, indirizzo, paese, sito], coordinatore) => {
    nome = (o[nome] || '').replace(/\s+/g, ' ').trim();
    if (!nome) return null;
    paese = (o[paese] || '').trim().toUpperCase();
    return {
      nome, paese: PAESE[paese] || paese,
      // l'indirizzo è "via, CAP, Città": si tiene solo la città
      citta: (o[indirizzo] || '').split(',').pop().trim().replace(/^\d[\d\s-]*$/, '') || null,
      tipo: tipoDa(o[tipo]),
      sito: (o[sito] || '').trim() || null,
      settori: settore ? [settore] : [], temi,
      progetto: { ...progetto, coordinatore },
    };
  };
  const out = [org(['Coordinating organisation name', 'Coordinating organisation type', "Coordinator's address", "Coordinator's country", "Coordinator's website"], true)];
  for (let i = 1; `Partner ${i} name` in o; i++)
    out.push(org([`Partner ${i} name`, `Partner ${i} organisation type`, `Partner ${i} address`, `Partner ${i} country`, `Partner ${i} website`], false));
  return out.filter(Boolean);
}

// Legge il CSV e passa a salva() le organizzazioni aggregate. Filtri: anno, azione (prefisso: "KA220", "KA210-YOU").
export async function importaCsv(file, { anno, azione } = {}, salva, avanzamento = () => {}) {
  const orgs = new Map();
  let progetti = 0, righe = 0;
  for await (const o of oggettiCsv(fs.createReadStream(file, { encoding: 'utf8' }))) {
    if (++righe % 2000 === 0) avanzamento(`lette ${righe} righe`);
    if (anno && o['Call year'] !== String(anno)) continue;
    const lista = organizzazioniDaRiga(o);
    if (!lista.length || (azione && !lista[0].progetto.azione?.startsWith(azione))) continue;
    progetti++;
    for (const x of lista) {
      const chiave = chiaveOrg(x.nome, x.paese);
      const g = orgs.get(chiave);
      if (!g) { orgs.set(chiave, { ...x, progetti: [x.progetto] }); continue; }
      g.progetti.push(x.progetto);
      g.settori = [...new Set([...g.settori, ...x.settori])];
      g.temi = [...new Set([...g.temi, ...x.temi])];
      g.citta ||= x.citta; g.sito ||= x.sito; g.tipo ||= x.tipo;
    }
  }
  for (const g of orgs.values()) delete g.progetto;
  const esito = salva([...orgs.values()]);
  return { righe, progetti, organizzazioni: orgs.size, ...esito };
}

export const chiaveOrg = (nome, paese) => String(nome).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, ' ').trim() + '|' + (paese || '');
