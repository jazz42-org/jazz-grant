import test from 'node:test';
import assert from 'node:assert/strict';
import { chiedi } from './ai.mjs';

test('quota giornaliera finita: lo dice subito, senza riprovare', async t => {
  const prima = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'finta';
  t.after(() => { if (prima === undefined) delete process.env.GEMINI_API_KEY; else process.env.GEMINI_API_KEY = prima; });
  const f = t.mock.method(globalThis, 'fetch', async () => new Response(
    JSON.stringify({ error: { details: [{ violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] }] } }), { status: 429 }));
  await assert.rejects(chiedi({ testo: 'x' }), e => e.stato === 429 && /domani/.test(e.message));
  assert.equal(f.mock.callCount(), 1);
});

const { modelli, modelloPosta, inOrdine } = await import('./ai.mjs');
function ambiente(t, nuovi) {
  const K = ['GEMINI_API_KEY', 'GEMINI_API_KEY_A_PAGAMENTO', 'AI_PREZZI', 'AI_URL', 'AI_CHIAVE', 'ANTHROPIC_API_KEY', 'OPENAI_API_KEY', 'OPENROUTER_API_KEY', 'AI_MODELLI', 'AI_MODELLO_POSTA'], prima = Object.fromEntries(K.map(k => [k, process.env[k]]));
  const metti = o => { for (const k of K) o[k] === undefined ? delete process.env[k] : process.env[k] = o[k]; };
  metti(nuovi); t.after(() => metti(prima));
  return metti;
}

test('Claude: intestazioni, niente temperature, legge solo il testo, segnala rifiuti e tagli', async t => {
  ambiente(t, { ANTHROPIC_API_KEY: 'k' });
  let chiesto, d = { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '' }, { type: 'text', text: '{"a":1}' }] };
  t.mock.method(globalThis, 'fetch', async (u, o) => { chiesto = { u, h: o.headers, b: JSON.parse(o.body) }; return new Response(JSON.stringify(d)); });
  assert.deepEqual(await chiedi({ sistema: 's', testo: 't', json: true, schemaJson: { type: 'object' }, temperatura: 0.2 }), { a: 1 });
  assert.equal(chiesto.h['x-api-key'], 'k'); assert.equal(chiesto.b.model, 'claude-haiku-5-5');
  assert.ok(!('temperature' in chiesto.b)); assert.equal(chiesto.b.output_config.format.type, 'json_schema');
  d = { stop_reason: 'refusal', content: [] }; await assert.rejects(chiedi({ testo: 't' }), /rifiutato/);
  d = { stop_reason: 'max_tokens', content: [{ type: 'text', text: 'a' }] }; await assert.rejects(chiedi({ testo: 't' }), /troncata/);
});

test('OpenRouter: modello con la barra nel nome e JSON incorniciato', async t => {
  ambiente(t, { OPENROUTER_API_KEY: 'k', AI_MODELLI: 'openrouter/acme/mini, claude/claude-haiku-5-5' });
  assert.deepEqual(modelli(), [{ id: 'openrouter/acme/mini', nome: 'acme/mini' }], 'senza chiave un modello non si offre');
  t.mock.method(globalThis, 'fetch', async (u, o) => { assert.equal(JSON.parse(o.body).model, 'acme/mini'); return new Response(JSON.stringify({ choices: [{ message: { content: '```json\n{"a":1}\n```' } }] })); });
  assert.deepEqual(await chiedi({ testo: 't', json: true }), { a: 1 });
});

test('la posta non usa mai la chiave gratuita di Gemini', t => {
  const metti = ambiente(t, { GEMINI_API_KEY: 'gratis' });
  assert.equal(modelloPosta(), null);
  metti({ GEMINI_API_KEY: 'gratis', AI_MODELLO_POSTA: 'gemini/gemini-flash-latest' }); assert.equal(modelloPosta(), null);
  metti({ GEMINI_API_KEY: 'gratis', GEMINI_API_KEY_A_PAGAMENTO: 'pagata' }); assert.equal(modelloPosta().modello, 'auto');
  metti({ GEMINI_API_KEY: 'gratis', ANTHROPIC_API_KEY: 'k' }); assert.deepEqual(modelloPosta(), { modello: 'auto' });
});

test('ogni richiesta va al modello che costa meno; la chiave gratuita solo se non c\'è altro', t => {
  const metti = ambiente(t, { GEMINI_API_KEY: 'g' });
  assert.deepEqual(inOrdine(1000, true), ['gemini/gemini-flash-lite-latest']);
  metti({ GEMINI_API_KEY: 'g', ANTHROPIC_API_KEY: 'a' }); assert.deepEqual(inOrdine(1000), ['claude/claude-haiku-5-5'], 'Sonnet costa troppo di più per usarlo senza chiedere');
  metti({ ANTHROPIC_API_KEY: 'a', GEMINI_API_KEY_A_PAGAMENTO: 'p', AI_MODELLI: 'gemini/gemini-3.1-flash-lite,claude/claude-haiku-5-5' });
  assert.equal(inOrdine(10_000)[0], 'claude/claude-haiku-5-5'); assert.equal(inOrdine(600_000)[0], 'gemini/gemini-3.1-flash-lite', 'sui testi molto lunghi Haiku costa di più');
  metti({ ANTHROPIC_API_KEY: 'a', OPENROUTER_API_KEY: 'o', AI_MODELLI: 'openrouter/x/ignoto,claude/claude-haiku-5-5,openrouter/x/mini', AI_PREZZI: 'openrouter/x/mini=0.05/0.2' });
  assert.deepEqual(inOrdine(1000), ['openrouter/x/mini', 'claude/claude-haiku-5-5']); assert.equal(modelli()[0].id, 'auto');
});

test('se il più economico non risponde si passa al successivo; un modello scelto a mano non si cambia', async t => {
  ambiente(t, { ANTHROPIC_API_KEY: 'a', AI_URL: 'http://localhost:11434/v1/', AI_MODELLI: 'altro/locale,claude/claude-haiku-5-5', AI_PREZZI: 'altro/locale=0/0' });
  const chiamati = []; t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async u => { chiamati.push(u); return u.includes('11434') ? new Response('{"error":{"message":"giù"}}', { status: 400 }) : new Response(JSON.stringify({ content: [{ type: 'text', text: 'Ecco: {"a":1} fatto' }] })); });
  assert.deepEqual(await chiedi({ testo: 't', json: true }), { a: 1 });
  assert.deepEqual(chiamati, ['http://localhost:11434/v1/chat/completions', 'https://api.anthropic.com/v1/messages']);
  await assert.rejects(chiedi({ testo: 't', modello: 'altro/locale' }), /giù/); assert.equal(chiamati.length, 3);
});
