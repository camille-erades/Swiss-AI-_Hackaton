// LLM provider interface. Uses a fake fetch — no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAiCompatibleAnalyzer, llmKeyFromEnv, llmMode, parseLlmJson, analyzerFromEnv } from '../src/engine/llm.ts';
import { analyze } from '../src/engine/index.ts';

function fakeFetch(content: string, status = 200): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    assert.equal(body.messages[0].role, 'system');
    assert.ok(!String(body.messages[1].content).includes('https://'), 'full URLs are not sent to the LLM');
    return new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status });
  }) as typeof fetch;
}

test('parseLlmJson keeps only known signal ids', () => {
  const r = parseLlmJson('Sure: {"signals": ["urgency", "made_up"], "opinion": "scam", "rationale": "x"}');
  assert.deepEqual(r?.signals, ['urgency']);
  assert.equal(r?.opinion, 'scam');
  assert.equal(parseLlmJson('no json'), null);
});

test('key indirection: LLM_API_KEY_ENV names the variable holding the key', () => {
  assert.equal(llmKeyFromEnv({ LLM_API_KEY_ENV: 'MY_KEY', MY_KEY: 'k1' }), 'k1');
  assert.equal(llmKeyFromEnv({ LLM_API_KEY: 'k2' }), 'k2');
  assert.equal(llmKeyFromEnv({}), undefined);
  assert.equal(llmMode({}), 'offline');
  assert.equal(llmMode({ LLM_API_KEY: 'k', LLM_BASE_URL: 'http://localhost:1/v1', LLM_MODEL: 'm' }), 'online');
  assert.equal(analyzerFromEnv({}), undefined);
});

test('LLM signals are merged (with lower weight) and the engine name stays generic', async () => {
  const wording = createOpenAiCompatibleAnalyzer({ baseUrl: 'http://llm.invalid/v1', apiKey: 'k', model: 'some-model', fetchImpl: fakeFetch('{"signals":["verification_code_request"],"opinion":"scam","rationale":"asks for a code"}') });
  const { verdict } = await analyze({ channel: 'whatsapp', text: 'Hi, can you forward me the number that just arrived on your phone? https://x.test/a', sender: { handle_or_number: '+44 7700 900100' } }, { types: [], wording });
  assert.ok(verdict.signals.includes('verification_code_request'));
  assert.ok(verdict.signals.includes('llm_suspicious_wording'));
  assert.equal(verdict.wording_engine, 'llm+offline-rules');
  assert.ok(!JSON.stringify(verdict).includes('some-model'));
});

test('LLM failure falls back to offline rules', async () => {
  const wording = createOpenAiCompatibleAnalyzer({ baseUrl: 'http://llm.invalid/v1', apiKey: 'k', model: 'm', fetchImpl: fakeFetch('{}', 500) });
  const { verdict } = await analyze({ channel: 'sms', text: 'Bitte heute bezahlen: https://x.test/a' }, { types: [], wording });
  assert.match(verdict.wording_engine, /^offline-rules \(LLM failed/);
  assert.ok(verdict.signals.includes('urgency'));
});
