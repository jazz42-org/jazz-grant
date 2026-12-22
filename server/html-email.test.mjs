import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pulisciHtml as p, testoDi, daTesto } from './html-email.mjs';

test('formattazione: resta ciò che serve a un\'email, sparisce ciò che può eseguire codice', () => {
  const buono = '<div><b>A</b> <i>b</i> <u>c</u> <span style="font-size: x-large; color: rgb(1, 2, 3)">d</span></div><ol><li>uno</li></ol>';
  assert.equal(p(buono), buono); assert.equal(p(p(buono)), p(buono));
  for (const x of ['<img src=x onerror=alert(1)>', '<script>alert(1)</script>', '<a href="javascript:alert(1)">x</a>', '<a href="&#106;avascript:alert(1)">x</a>', '<a href="java\nscript:alert(1)">x</a>', '<svg onload=alert(1)><b>', '<div onclick="alert(1)">x</div>',
    '<div style="background:url(https://x)">x</div>', '<iframe src="https://x"></iframe>', '<b title="><img src=x onerror=alert(1)>">', '<img src="data:image/svg+xml;base64,AAAA">', '<scr<script></script>ipt>alert(1)</script>', '<img src="https://x/a" alt="&quot; onerror=&quot;alert(1)">'])
    assert.doesNotMatch(p(x).replace(/"[^"]*"/g, '""'), /\son\w+=|<script|<svg|<iframe|javascript:|url\(/i, x);
  assert.doesNotMatch(p('<a href="&#106;avascript:alert(1)">x</a><a href="java\nscript:1">'), /href/);
  assert.equal(p('</div><b>a'), '<b>a</b>'); assert.equal(p('1 < 2 & <3'), '1 &lt; 2 &amp; &lt;3');
  assert.match(p('<a href="https://a.it/?x=1&amp;y=2">s</a>'), /href="https:\/\/a\.it\/\?x=1&amp;y=2" target/);
});
test('formattazione: la versione solo testo tiene righe, elenchi e indirizzi', () => {
  const t = 'Cara <Ada>,\n\ngrazie & a presto.\nUno';
  assert.equal(testoDi(daTesto(t)), t);
  assert.equal(testoDi('<div>Punti:</div><ul><li>a</li><li><div>b</div><ol><li>c</li><li>d</li></ol></li></ul><div>fine</div>'), 'Punti:\n- a\n- b\n  1. c\n  2. d\nfine');
  assert.equal(testoDi('<a href="https://a.it/x">sito</a>, <a href="https://a.it">https://a.it</a>, <a href="https://a.it">a.it</a>, <a href="mailto:a@b.it">a@b.it</a>'), 'sito (https://a.it/x), https://a.it, a.it, a@b.it');
  assert.match(testoDi('<div>[da <b>confermare</b>: data]</div>'), /^\[da confermare: data\]$/);
});
