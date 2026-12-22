// Fondazione Compagnia di San Paolo (Torino): bandi, linee guida e scadenze uniche per Piemonte, Liguria e Valle d'Aosta.
// L'API REST di WordPress non ha un tipo "bando": si legge l'elenco HTML "Contributi" (/it/cosa-facciamo/contributi/,
// ?sf_paged=N, 12 schede per pagina, ordinate per data), che dà stato (IN CORSO, CHIUSO), titolo, link, scadenza e obiettivo.
// Il filtro per stato dell'elenco funziona solo via JavaScript: si leggono le pagine finché ne arriva una senza schede in corso.
// robots.txt vieta solo /wp-admin/. Da 2 a 5 richieste al giorno.
import { scarica, testo, dateIt, nuovoBando } from './_comune.mjs';

export const nome = 'compagnia-di-san-paolo';
export const ogniOre = 24;
const ELENCO = 'https://www.compagniadisanpaolo.it/it/cosa-facciamo/contributi/';

// Una pagina -> { bandi (solo in corso e non scaduti), schede, inCorso (quante schede in tutto e in corso), pagine }
export function pagina(html, oggi) {
  const pagine = Math.max(1, ...[...html.matchAll(/sf_paged=(\d+)/g)].map(m => +m[1]));
  const bandi = [];
  let inCorso = 0;
  const schede = html.split('<div class="vco-bando-card">').slice(1);
  for (const x of schede) {
    const t = x.match(/<h3 class="vco-bando-titolo">\s*<a href="([^"]+)">([\s\S]*?)<\/a>/);
    if (!t || testo(x.match(/vco-bando-stato">([^<]*)/)?.[1]).toUpperCase() !== 'IN CORSO') continue;
    inCorso++;
    const scadenza = dateIt(testo(x.match(/vco-bando-scadenza">([^<]*)/)?.[1]))[0] || null;
    if (scadenza && scadenza < oggi) continue;
    const aree = [...x.matchAll(/<span class="vco-bando-area-dot"[^>]*><\/span>\s*([^<]+)/g)].map(m => testo(m[1]));
    bandi.push(nuovoBando({
      id: nome + ':' + t[1].replace(/\/+$/, '').split('/').pop(), fonte: nome, programma: 'Fondazioni', titolo: testo(t[2]),
      ente: 'Fondazione Compagnia di San Paolo', url: t[1], scadenza, territorio: 'IT', forma: 'contributo',
      livello: 'regionale', ente_tipo: 'Fondazione', regioni: ['Piemonte', 'Liguria', "Valle d'Aosta"],
      natura: ['Associazione/ETS', 'Ente pubblico'], forme: ['Fondo perduto'], dati: { obiettivo: aree },
    }));
  }
  return { bandi, schede: schede.length, inCorso, pagine };
}

export async function raccogli() {
  const oggi = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' });
  const tutti = [];
  for (let n = 1, pagine = 1; n <= pagine && n <= 15; n++) {
    const p = pagina(await scarica(n > 1 ? `${ELENCO}?sf_paged=${n}` : ELENCO), oggi);
    if (n === 1 && !p.schede) throw new Error('Compagnia di San Paolo: elenco vuoto, controllare il formato');
    tutti.push(...p.bandi);
    if (!p.inCorso) break;   // da qui in poi solo bandi chiusi
    pagine = p.pagine;
  }
  return tutti;
}
