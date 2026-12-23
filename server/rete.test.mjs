// Il server non apre indirizzi interni per conto degli utenti.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ipPrivato, apriPubblico, cercaPubblico } from './rete.mjs';

test('indirizzi privati e pubblici', async () => {
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.100.1.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '0.0.0.0']) assert.ok(ipPrivato(ip), ip);
  for (const ip of ['8.8.8.8', '151.101.1.1', '2a00:1450:4001::1']) assert.ok(!ipPrivato(ip), ip);
  for (const u of ['http://127.0.0.1:5190/api/stato', 'http://169.254.169.254/latest/meta-data/', 'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[::ffff:7f00:1]/', 'http://localhost/', 'file:///etc/passwd'])
    await assert.rejects(apriPubblico(u), /non pubblico|non valido/, u);
});

test("l'IP controllato è quello a cui ci si collega: una sola risoluzione, e basta un indirizzo interno per fermarsi", async () => {
  let volte = 0;
  const cerca = (l, o = {}) => new Promise((ok, no) => cercaPubblico((h, _, cb) => { volte++; cb(null, l); })('x.it', o, (e, ip) => (e ? no(e) : ok(ip))));
  const buono = { address: '8.8.8.8', family: 4 }, interno = { address: '10.0.0.1', family: 4 };
  assert.equal(await cerca([buono]), '8.8.8.8'); assert.equal(volte, 1);
  assert.deepEqual(await cerca([buono], { all: true }), [buono]);
  await assert.rejects(cerca([buono, interno]), /non pubblico/); await assert.rejects(cerca([]), /non pubblico/);
});
