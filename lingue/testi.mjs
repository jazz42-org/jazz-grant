// Le lingue dell'interfaccia. Il codice si scrive in italiano, senza funzioni di traduzione: durante la build questo file trova i testi
// e li avvolge in t(). La chiave è la frase italiana; i valori variabili diventano {0}, {1}. Le traduzioni stanno in lingue/<lingua>.json.
import { parseAst } from 'vite';

// Attributi che non sono testo da leggere.
const TECNICI = /^(className|id|type|name|role|href|a|src|key|rel|target|accept|lang|d|viewBox|style|inputMode|autoComplete|pattern|sandbox|form|method|fill|stroke\w*|i|chiave|aria-(controls|labelledby|describedby|hidden|current|live|autocomplete|haspopup|pressed|selected|expanded))$/;
const LETTERE = /\p{L}{2,}/u;
// Una frase o una parola con l'iniziale maiuscola: il resto sono codici, percorsi e classi.
export const sembraTesto = s => LETTERE.test(s) && !/^[/#.?]|^https?:|^[a-z][\w-]*:$/.test(s.trim()) && (/^\s*[\p{Lu}«"“]/u.test(s) || /\p{L}[,.:;…]?\s+\p{L}/u.test(s) || /…$/.test(s));

// Ogni testo: { da, a, chiave, tipo, valori }. valori: gli intervalli delle parti variabili.
export function trovaTesti(codice, lang = 'jsx') {
  const trovati = [];
  const visita = (n, padri) => {
    if (!n || typeof n !== 'object') return;
    if (Array.isArray(n)) return n.forEach(x => visita(x, padri));
    if (!n.type) return;
    const p = padri.at(-1);
    if (/^(Import|Export(All|Named)).*Declaration$/.test(n.type) && n.source) return;
    if (n.type === 'VariableDeclarator' && /_DATI$/.test(n.id?.name)) return; // valori che si salvano: si traducono solo dove si mostrano, con tr()
    if (n.type === 'JSXText') {
      const testo = n.value.replace(/\s*\n\s*/g, m => m.includes('\n') ? '\n' : m).split('\n').filter(x => x.trim()).join(' ');
      if (LETTERE.test(testo)) trovati.push({ da: n.start, a: n.end, tipo: 'jsx', prima: testo.match(/^\s*/)[0], dopo: testo.match(/\s*$/)[0], chiave: testo.trim(), valori: [] });
      return;
    }
    if (n.type === 'JSXAttribute' && TECNICI.test(n.name.name || '')) { if (n.value?.type === 'JSXExpressionContainer' && !/^(className|style|key|id|href|a|src|d)$/.test(n.name.name)) visita(n.value, [...padri, n]); return; }
    if (n.type === 'Literal' && typeof n.value === 'string') {
      const confronto = p?.type === 'BinaryExpression' && /^[!=]=/.test(p.operator), chiaveOggetto = p?.type === 'Property' && p.key === n && !p.computed;
      if (!confronto && !chiaveOggetto && p?.type !== 'SwitchCase' && !(p?.type === 'MemberExpression') && sembraTesto(n.value))
        trovati.push({ da: n.start, a: n.end, tipo: p?.type === 'JSXAttribute' ? 'attributo' : 'testo', chiave: n.value, valori: [] });
      return;
    }
    if (n.type === 'TemplateLiteral' && p?.type !== 'TaggedTemplateExpression') {
      const chiave = n.quasis.map((q, i) => q.value.cooked + (i < n.expressions.length ? `{${i}}` : '')).join('');
      if (sembraTesto(chiave.replace(/\{\d\}/g, '')) && !/^[\w-]*[/?=]/.test(chiave)) trovati.push({ da: n.start, a: n.end, tipo: 'testo', chiave, valori: n.expressions.map(e => [e.start, e.end]) });
      n.expressions.forEach(e => visita(e, [...padri, n]));
      return;
    }
    for (const [k, v] of Object.entries(n)) if (k !== 'type' && v && typeof v === 'object') visita(v, [...padri, n]);
  };
  visita(parseAst(codice, { lang }), []);
  return trovati;
}

// Il codice con i testi avvolti in t(). chiavi: quelle che hanno una traduzione; il resto non si tocca.
export function avvolgi(codice, chiavi, lang) {
  let testi = trovaTesti(codice, lang).filter(x => Object.hasOwn(chiavi, x.chiave));
  if (!testi.length) return codice;
  const scrivi = (da, a) => { // dentro un intervallo, per i testi annidati in un altro testo
    let fuori = '', i = da;
    for (const x of testi.filter(x => x.da >= da && x.a <= a && !testi.some(y => y !== x && y.da >= da && y.a <= a && y.da <= x.da && y.a >= x.a)).sort((x, y) => x.da - y.da)) {
      const chiamata = `__t(${[JSON.stringify(x.chiave), ...x.valori.map(([d, f]) => { const prima = testi; testi = testi.filter(y => y !== x); const s = scrivi(d, f); testi = prima; return s; })].join(', ')})`;
      const pezzo = x.tipo === 'jsx' ? `${x.prima && '{" "}'}{${chiamata}}${x.dopo && '{" "}'}` : x.tipo === 'attributo' ? `{${chiamata}}` : chiamata;
      fuori += codice.slice(i, x.da) + pezzo; i = x.a;
    }
    return fuori + codice.slice(i, a);
  };
  return `import { t as __t } from '/src/lingua.js';\n${scrivi(0, codice.length)}`;
}

export const lingue = chiavi => ({
  name: 'jazz-lingue', enforce: 'pre',
  transform(codice, id) { if (/\/app\/src\/.*\.jsx?$/.test(id.split('?')[0]) && !/lingua\.js/.test(id)) return { code: avvolgi(codice, chiavi, 'jsx'), map: null }; },
});
