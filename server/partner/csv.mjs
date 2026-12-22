// Parser CSV in streaming (RFC 4180: virgolette, "" come escape, a capo dentro i campi).
// Riceve un iterabile asincrono di pezzi di testo, restituisce le righe come array di stringhe.
export async function* righeCsv(pezzi, sep = ',') {
  let campo = '', riga = [], virgolette = false, dopoVirgoletta = false;
  for await (const pezzo of pezzi) {
    const s = String(pezzo);
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (virgolette) {
        if (c === '"') { virgolette = false; dopoVirgoletta = true; } else campo += c;
        continue;
      }
      if (c === '"') { if (dopoVirgoletta) campo += '"'; virgolette = true; dopoVirgoletta = false; continue; }
      dopoVirgoletta = false;
      if (c === sep) { riga.push(campo); campo = ''; }
      else if (c === '\n') { riga.push(campo.endsWith('\r') ? campo.slice(0, -1) : campo); yield riga; riga = []; campo = ''; }
      else campo += c;
    }
  }
  if (campo || riga.length) { riga.push(campo); yield riga; }
}

// Righe come oggetti, con la prima riga come intestazione. Toglie il BOM.
export async function* oggettiCsv(pezzi, sep = ',') {
  let teste;
  for await (const r of righeCsv(pezzi, sep)) {
    if (!teste) { teste = r.map((t, i) => (i ? t : t.replace(/^﻿/, '')).trim()); continue; }
    if (r.length === 1 && !r[0]) continue;
    yield Object.fromEntries(teste.map((t, i) => [t, r[i] ?? '']));
  }
}
