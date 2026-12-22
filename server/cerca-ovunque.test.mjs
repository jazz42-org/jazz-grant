// Cerca in alto: trova ovunque, ma solo ciò che chi cerca può vedere.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jg-cerca-'));
Object.assign(process.env, { JG_DATI: tmp, JG_DB: path.join(tmp, 'p.db'), JG_LAVORI: 'off', JG_AUTH: 'on' });
const { esegui } = await import('./db.mjs'), http = await import('./http.mjs');
await import('./rotte/10-organizzazioni.mjs'); await import('./rotte/32-chat.mjs'); await import('./rotte/33-cerca.mjs');
for (const n of ['uno', 'due']) esegui('INSERT INTO organizzazioni (slug, nome) VALUES (?, ?)', n, n);
esegui("INSERT INTO utenti (id, email, nome, ruolo, hash, creato) VALUES (5, 'm@x.it', 'M', 'membro', '', 'x'), (6, 'l@x.it', 'L', 'lettore', '', 'x')");
esegui('INSERT INTO utenti_org (utente_id, org_id) VALUES (5, 1), (6, 1)');
for (const o of [1, 2]) {
  esegui("INSERT INTO posta (org_id, gmail_id, da, oggetto, ricevuta, testo, stato) VALUES (?, ?, 'Ada <a@x.it>', 'Incontro in città', '2026-12-01', 'ceramica', 'bozza'), (?, ?, 'x', 'ceramica eliminata', '2026-12-01', '', 'eliminata')", o, 'a' + o, o, 'b' + o);
  esegui("INSERT INTO progetti (org_id, azione, titolo, stato, dati) VALUES (?, 'KA210', 'Ceramica per tutti', 'scrittura', '{}')", o);
  esegui("INSERT INTO scadenze (org_id, titolo, data) VALUES (?, 'Report ceramica', '2099-01-01')", o);
  esegui("INSERT INTO documenti (org_id, percorso, titolo, testo, stato) VALUES (?, 'a.pdf', 'Accordo', 'laboratorio di ceramica 100%', 'letto')", o);
  esegui("INSERT INTO chat (utente_id, titolo, aggiornata) VALUES (?, 'Domanda sulla ceramica', '2026-12-01')", 4 + o);
}
esegui("INSERT INTO partner (chiave, nome, paese, org_id) VALUES ('a', 'Ceramica Polska', 'PL', NULL), ('b', 'Ceramica privata', 'IT', 2)");
const cerca = async (q, utente) => { let testo; await http.gestisci({ method: 'GET', url: '/api/cerca?q=' + encodeURIComponent(q), headers: {}, utente }, { writeHead() {}, end: t => { testo = t; } }); return JSON.parse(testo); };
const conta = l => l.reduce((n, x) => ({ ...n, [x.gruppo]: (n[x.gruppo] || 0) + 1 }), {});

test('cerca in tutto, solo negli enti e nelle chat di chi cerca', async () => {
  assert.deepEqual(conta(await cerca('ceramiche', { id: 5, ruolo: 'membro' })), { Inbox: 1, Progetti: 1, Scadenze: 1, Documenti: 1, Partner: 1, Chat: 1 });
  assert.deepEqual(conta(await cerca('ceramica', { id: 6, ruolo: 'lettore' })), { Progetti: 1, Scadenze: 1, Documenti: 1, Partner: 1, Chat: 1 });
  const admin = conta(await cerca('ceramica', { id: 1, ruolo: 'admin' })); assert.deepEqual([admin.Inbox, admin.Progetti, admin.Partner, admin.Chat], [2, 2, 2, undefined]);
});
test('accenti, più parole in campi diversi, caratteri speciali', async () => {
  const io = { id: 5, ruolo: 'membro' };
  assert.equal((await cerca('citta ada', io))[0].nome, 'Incontro in città'); assert.equal((await cerca('città', io)).length, 1);
  assert.equal((await cerca('100%', io)).length, 1); assert.equal((await cerca('%%', io)).length, 0);
  assert.deepEqual([await cerca('c', io), await cerca('', io), await cerca("x' OR 1", io)], [[], [], []]);
});
