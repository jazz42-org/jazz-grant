// Indirizzi che il server apre per conto di un utente (il sito di un'organizzazione): solo internet pubblica,
// mai la rete interna, il computer stesso o i metadati del cloud.
import dns from 'node:dns/promises';
import net from 'node:net';

const PRIVATI = new net.BlockList();
for (const [a, n] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.168.0.0', 16], ['224.0.0.0', 3]]) PRIVATI.addSubnet(a, n, 'ipv4');
// 64:ff9b:: (NAT64), 2002:: (6to4) e 2001:: (Teredo) possono portare a un IPv4 interno.
for (const [a, n] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96], ['64:ff9b:1::', 48], ['2002::', 16], ['2001::', 32], ['100::', 64]]) PRIVATI.addSubnet(a, n, 'ipv6');
// Un IPv4 scritto come IPv6 (::ffff:...) non serve mai a un sito pubblico: si blocca sempre.
export const ipPrivato = ip => /^::ffff:/i.test(ip) || PRIVATI.check(ip, net.isIPv6(ip) ? 'ipv6' : 'ipv4');

// shortcut: il nome si risolve prima della richiesta, quindi un DNS che cambia risposta tra i due momenti passa; se serve, fissare l'IP con un Agent.
export async function apriPubblico(url, opzioni = {}, salti = 0) {
  const u = new URL(url);
  if (!/^https?:$/.test(u.protocol)) throw new Error('indirizzo non valido');
  const ip = net.isIP(u.hostname.replace(/^\[|\]$/g, '')) ? [u.hostname.replace(/^\[|\]$/g, '')] : (await dns.lookup(u.hostname, { all: true })).map(x => x.address);
  if (!ip.length || ip.some(ipPrivato)) throw new Error('indirizzo non pubblico');
  const r = await fetch(u, { ...opzioni, redirect: 'manual' });
  const dove = r.status >= 300 && r.status < 400 && r.headers.get('location');
  if (!dove) return r;
  if (salti >= 3) throw new Error('troppi rimandi');
  await r.body?.cancel();
  return apriPubblico(new URL(dove, u).href, opzioni, salti + 1);
}
