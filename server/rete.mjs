// Indirizzi che il server apre per conto di un utente (il sito di un'organizzazione): solo internet pubblica,
// mai la rete interna, il computer stesso o i metadati del cloud.
import dns from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { Readable } from 'node:stream';

const PRIVATI = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) PRIVATI.addSubnet(a, n, 'ipv4');
// 64:ff9b:: (NAT64), 2002:: (6to4) e 2001:: (Teredo) possono portare a un IPv4 interno.
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['2001::', 32], ['100::', 64]]) PRIVATI.addSubnet(a, n, 'ipv6');
// Un IPv4 scritto come IPv6 (::ffff:...) non serve mai a un sito pubblico: si blocca sempre.
export const ipPrivato = ip => /^::ffff:/i.test(ip) || PRIVATI.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

// Il nome si risolve una volta sola, mentre ci si collega: l'IP controllato è quello usato, anche se il DNS cambia risposta.
// risolvi: per le prove.
export const cercaPubblico = (risolvi = dns.lookup) => (host, o, ok) => risolvi(host, { ...o, all: true }, (e, l) => {
  if (!e && (!l.length || l.some(x => ipPrivato(x.address)))) e = new Error('indirizzo non pubblico');
  e ? ok(e) : o.all ? ok(null, l) : ok(null, l[0].address, l[0].family);
});
const chiedi = (u, { headers, signal }) => new Promise((ok, no) => (u.protocol === 'https:' ? https : http).get(u, { headers: { accept: '*/*', ...headers, 'accept-encoding': 'identity' }, signal, agent: false, lookup: cercaPubblico() }, r => {
  const h = new Headers();
  for (const [k, v] of Object.entries(r.headersDistinct)) for (const x of v) h.append(k, x);
  const vuoto = [204, 205, 304].includes(r.statusCode);
  if (vuoto) r.resume();
  ok(Object.defineProperty(new Response(vuoto ? null : Readable.toWeb(r), { status: r.statusCode, headers: h }), 'url', { value: u.href }));
}).on('error', no));

export async function apriPubblico(url, opzioni = {}, salti = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('indirizzo non valido');
  const ip = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(ip) && ipPrivato(ip)) throw new Error('indirizzo non pubblico'); // un IP scritto così com'è non passa da lookup
  const r = await chiedi(u, opzioni);
  const dove = r.status >= 300 && r.status < 400 && r.headers.get('location');
  if (!dove) return r;
  if (salti >= 3) throw new Error('troppi rimandi');
  await r.body?.cancel();
  return apriPubblico(new URL(dove, u).href, opzioni, salti + 1);
}
