// Il testo formattato delle risposte. Lo usano il server e l'editor della pagina: niente import, deve girare anche nel browser.
// pulisciHtml riscrive da capo solo i tag, gli attributi e gli stili ammessi: tutto il resto diventa testo o sparisce.
const VIA = /<(script|style|head|title|xml|noscript|iframe|object|svg|math|template|textarea|select)\b[\s\S]*?<\/\1\s*>/gi;
const TAG = /<!--[\s\S]*?-->|<(\/?)([a-z][a-z0-9:]*)((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi;
const ATTR = /([a-z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi;
const AMMESSI = new Set('p div br span b strong i em u s strike del font a ul ol li blockquote h1 h2 h3 h4 pre code hr img table thead tbody tr td th sub sup'.split(' '));
const VUOTI = new Set(['br', 'hr', 'img']), BLOCCHI = new Set('p div ul ol li blockquote h1 h2 h3 h4 pre hr table tr'.split(' '));
const STILI = /^(color|background-color|font-(family|size|weight|style)|text-(decoration(-line)?|align)|(margin|padding|border)(-(left|right|top|bottom))?|line-height|width|max-width|height)$/;
const ENTITA = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const leggi = s => s.replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|([a-z]+));?/gi, (x, d, h, n) => {
  if (n) return ENTITA[n.toLowerCase()] ?? x;
  const c = d ? Number(d) : parseInt(h, 16); return c > 0 && c <= 0x10ffff ? String.fromCodePoint(c) : '';
});
const sicuro = s => s.replace(/[&<>"]/g, x => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[x]);
const testuale = s => s.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const REGOLE = {
  href: v => /^(https?:\/\/|mailto:|tel:)/i.test(v), src: v => /^https:\/\//i.test(v) || /^data:image\/(png|jpeg|gif|webp);base64,[a-z0-9+/=]+$/i.test(v),
  alt: () => true, width: v => /^\d{1,4}%?$/.test(v), height: v => /^\d{1,4}$/.test(v), size: v => /^[1-7]$/.test(v), color: v => /^#?\w+$/.test(v),
  face: v => /^[\w\s,"'-]+$/.test(v), align: v => /^(left|right|center|justify)$/i.test(v), start: v => /^\d{1,4}$/.test(v), colspan: v => /^\d{1,2}$/.test(v), rowspan: v => /^\d{1,2}$/.test(v), border: v => /^\d$/.test(v),
};
const PER_TAG = { href: ['a'], src: ['img'], alt: ['img'], width: ['img', 'table', 'td', 'th'], height: ['img'], size: ['font'], color: ['font'], face: ['font'], start: ['ol'], colspan: ['td', 'th'], rowspan: ['td', 'th'], border: ['table'] };
const stile = v => v.split(';').map(x => { const i = x.indexOf(':'); return [x.slice(0, i).trim().toLowerCase(), x.slice(i + 1).trim()]; })
  .filter(([k, x]) => STILI.test(k) && /^[\w\s#.,%()"'-]+$/.test(x) && !/(url|expression|var|attr|env|image|-set)\s*\(/i.test(x)).map(([k, x]) => `${k}: ${x}`).join('; ');

function attributi(tag, grezzi) {
  let fuori = '';
  for (const m of grezzi.matchAll(ATTR)) {
    const k = m[1].toLowerCase(), v = leggi(m[2] ?? m[3] ?? m[4] ?? '').trim();
    if (k === 'style') { const s = stile(v); if (s) fuori += ` style="${sicuro(s)}"`; }
    else if (Object.hasOwn(REGOLE, k) && (PER_TAG[k]?.includes(tag) ?? true) && REGOLE[k](v)) fuori += ` ${k}="${sicuro(v)}"`;
  }
  return fuori + (tag === 'a' ? ' target="_blank" rel="noopener"' : '');
}

export function pulisciHtml(html) {
  const s = String(html ?? '').replace(VIA, ''), aperti = []; let fuori = '', i = 0;
  for (const m of s.matchAll(TAG)) {
    fuori += testuale(s.slice(i, m.index)); i = m.index + m[0].length;
    const tag = m[2]?.toLowerCase();
    if (!AMMESSI.has(tag)) continue;
    if (VUOTI.has(tag)) { if (!m[1]) { const a = attributi(tag, m[3]); if (tag !== 'img' || a.includes(' src=')) fuori += `<${tag}${a}>`; } }
    else if (!m[1]) { aperti.push(tag); fuori += `<${tag}${attributi(tag, m[3])}>`; }
    else if (aperti.includes(tag)) { let x; do { x = aperti.pop(); fuori += `</${x}>`; } while (x !== tag); }
  }
  return fuori + testuale(s.slice(i)) + aperti.reverse().map(x => `</${x}>`).join('');
}

// La versione solo testo: quella che leggono l'AI, la ricerca, il controllo delle parentesi e chi riceve senza formattazione.
export function testoDi(html) {
  const s = pulisciHtml(html), liste = [], link = []; let t = '', i = 0, punto = false;
  const aCapo = () => { if (t && !t.endsWith('\n') && !punto) t += '\n'; };
  const scrivi = x => { const y = leggi(x.replace(/[ \t\r\n]+/g, ' ')), z = !t || t.endsWith('\n') || punto ? y.replace(/^ /, '') : y; if (z) { t += z; punto = false; } };
  for (const m of s.matchAll(TAG)) {
    scrivi(s.slice(i, m.index)); i = m.index + m[0].length;
    const tag = m[2].toLowerCase(), chiude = Boolean(m[1]);
    if (tag === 'br') { t += '\n'; punto = false; continue; }
    if (tag === 'a') { if (!chiude) link.push([t.length, leggi(m[3].match(/href="([^"]*)"/)?.[1] || '')]);
      else { const [da, url] = link.pop(), nome = t.slice(da).trim(), dove = url.replace(/^(mailto|tel):/i, ''), nudo = x => x.replace(/^https?:\/\//i, '').replace(/\/$/, ''); if (url && nome && nudo(nome) !== nudo(dove)) t += ` (${dove})`; } continue; }
    if ((tag === 'td' || tag === 'th') && chiude) { t += ' '; continue; }
    if (!BLOCCHI.has(tag)) continue;
    if (chiude) punto = false;
    aCapo();
    if (tag === 'ul' || tag === 'ol') chiude ? liste.pop() : liste.push(tag === 'ol' ? Number(m[3].match(/start="(\d+)"/)?.[1] || 1) : 0);
    if (tag === 'li' && !chiude) { const n = liste.at(-1) || 0; t += '  '.repeat(Math.max(0, liste.length - 1)) + (n ? n + '. ' : '- '); if (n) liste[liste.length - 1]++; punto = true; }
  }
  scrivi(s.slice(i));
  return t.replace(/[ \t]+$/gm, '').trim();
}

// Una bozza scritta senza formattazione, riga per riga, come la scrive Gmail.
export const daTesto = t => String(t ?? '').split(/\r?\n/).map(r => `<div>${sicuro(r) || '<br>'}</div>`).join('');
