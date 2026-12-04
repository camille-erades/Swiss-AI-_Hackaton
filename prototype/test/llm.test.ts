// LLM provider interface. Uses fake endpoints only — no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createOpenAiCompatibleAnalyzer, llmKeyFromEnv, llmMode, parseLlmJson, analyzerFromEnv, llmCreditExhausted, resetLlmCreditFlag, memoryCache, extraBodyFromEnv } from '../src/engine/llm.ts';
import { llmHits, LLM_MAX_ADD, LLM_MAX_ADD_SHORT } from '../src/engine/llmCombine.ts';
import type { WordingResult } from '../src/engine/llm.ts';
import { analyze } from '../src/engine/index.ts';

function chatResponse(content: string, status = 200): Response {
  return new Response(JSON.stringify({ choices: [{ message: { content } }], usage: { prompt_tokens: 10, completion_tokens: 5 } }), { status });
}

/** Fake chat endpoint: answers from a list (last one repeats), records requests. */
function fakeChat(answers: Array<string | number | 'hang'>) {
  const calls: Array<Record<string, any>> = [];
  const fetchImpl = (async (_url: string | URL | Request, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    calls.push(body);
    assert.equal(body.messages[0].role, 'system');
    assert.ok(!String(body.messages[1].content).includes('https://'), 'full URLs are not sent to the LLM');
    const a = answers[Math.min(calls.length - 1, answers.length - 1)];
    if (a === 'hang') {
      return new Promise<Response>((_res, rej) => init?.signal?.addEventListener('abort', () => rej(Object.assign(new Error('timeout'), { name: 'TimeoutError' }))));
    }
    if (typeof a === 'number') return new Response('{}', { status: a });
    return chatResponse(a);
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const GOOD = JSON.stringify({
  language: 'en',
  signals: [{ id: 'verification_code_request', reason: 'asks to forward the code that just arrived' }],
  opinion: 'scam',
  confidence: 0.9,
  scam_type: 'verification code theft',
  fingerprint: 'unknown contact | code sent by mistake | forward the SMS code',
});

function analyzer(answers: Array<string | number | 'hang'>, extra: Record<string, unknown> = {}) {
  const f = fakeChat(answers);
  const a = createOpenAiCompatibleAnalyzer({ baseUrl: 'http://llm.invalid/v1', apiKey: 'k', model: 'some-model', fetchImpl: f.fetchImpl, retryDelayMs: 1, cache: memoryCache(), ...extra });
  return { a, calls: f.calls };
}

const CODE_MSG = { channel: 'whatsapp' as const, text: 'Hi, can you forward me the number that just arrived on your phone? https://x.test/a', sender: { handle_or_number: '+44 7700 900100' } };

test('parseLlmJson: strict JSON with reasons, fences and think blocks, unknown ids dropped', () => {
  const r = parseLlmJson('<think>hmm</think>```json\n{"signals": [{"id":"urgency","reason":"pay <b>today</b> https://evil.test/x"}, "made_up", "fine_threat"], "opinion": "SCAM", "confidence": 3, "language": "de", "scam_type": "fake fine", "fingerprint": "BAZG | unpaid toll | pay via link"}\n```');
  assert.deepEqual(r?.signals, ['urgency', 'fine_threat']);
  assert.equal(r?.reasons.urgency, 'pay btoday/b', 'markup characters and links are stripped from model text');
  assert.equal(r?.opinion, 'scam');
  assert.equal(r?.confidence, 1, 'confidence is clamped to 0..1');
  assert.equal(r?.language, 'de');
  assert.equal(r?.fingerprint, 'BAZG | unpaid toll | pay via link');
  assert.equal(parseLlmJson('no json'), null);
  assert.equal(parseLlmJson('{"signals": [}'), null);
  assert.equal(parseLlmJson('{"scam_type":"none","language":"xx"}')?.scam_type, undefined);
});

test('key indirection: LLM_API_KEY_ENV names the variable holding the key', () => {
  assert.equal(llmKeyFromEnv({ LLM_API_KEY_ENV: 'MY_KEY', MY_KEY: 'k1' }), 'k1');
  assert.equal(llmKeyFromEnv({ LLM_API_KEY: 'k2' }), 'k2');
  assert.equal(llmKeyFromEnv({}), undefined);
  assert.equal(llmMode({}), 'offline');
  assert.equal(llmMode({ LLM_API_KEY: 'k', LLM_BASE_URL: 'http://localhost:1/v1', LLM_MODEL: 'm' }), 'online');
  assert.equal(analyzerFromEnv({}), undefined);
  assert.deepEqual(extraBodyFromEnv({ LLM_EXTRA_BODY: '{"a":{"b":false}}' }), { a: { b: false } });
  assert.equal(extraBodyFromEnv({ LLM_EXTRA_BODY: 'not json' }), undefined);
});

test('request: JSON mode, temperature 0, token limit, extra body merged', async () => {
  const { a, calls } = analyzer([GOOD], { extraBody: { custom_switch: { flag: false } } });
  const r = await a.analyze((await analyze(CODE_MSG, { types: [], useLlm: false })).parsed);
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].response_format, { type: 'json_object' });
  assert.equal(calls[0].temperature, 0);
  assert.ok(calls[0].max_tokens <= 500);
  assert.deepEqual(calls[0].custom_switch, { flag: false });
  assert.equal(r.fingerprint, 'unknown contact | code sent by mistake | forward the SMS code');
  assert.equal(r.scam_type, 'verification code theft');
  assert.equal(r.hits[0].detail, 'asks to forward the code that just arrived');
});

test('LLM signals are merged (with lower weight), reasons stay plain English, engine name stays generic', async () => {
  const { a } = analyzer([GOOD]);
  const { verdict, wording } = await analyze(CODE_MSG, { types: [], wording: a });
  assert.ok(verdict.signals.includes('verification_code_request'));
  assert.ok(verdict.signals.includes('llm_suspicious_wording'));
  assert.equal(verdict.wording_engine, 'llm+offline-rules');
  assert.ok(!JSON.stringify(verdict).includes('some-model'));
  const r = verdict.reasons.find((x) => x.signal === 'verification_code_request');
  assert.match(r!.text_en, /Never share such codes/);
  assert.ok(verdict.reasons.every((x) => x.text_en.length > 10 && !/https?:\/\//.test(x.text_en)));
  assert.equal(wording?.language, 'en');
});

test('retry once: a 500 followed by a good answer succeeds; a second failure falls back', async () => {
  const ok = analyzer([500, GOOD]);
  const r1 = await analyze(CODE_MSG, { types: [], wording: ok.a });
  assert.equal(ok.calls.length, 2);
  assert.equal(r1.verdict.wording_engine, 'llm+offline-rules');

  const bad = analyzer([500, 503]);
  const r2 = await analyze({ channel: 'sms', text: 'Bitte heute bezahlen: https://x.test/a' }, { types: [], wording: bad.a });
  assert.equal(bad.calls.length, 2, 'exactly one retry');
  assert.match(r2.verdict.wording_engine, /^offline-rules \(LLM failed: LLM HTTP 503\)/);
  assert.ok(r2.verdict.signals.includes('urgency'), 'offline rules still ran');
});

test('no retry on a 400; unparsable output is retried once', async () => {
  const c400 = analyzer([400, GOOD]);
  await analyze(CODE_MSG, { types: [], wording: c400.a });
  assert.equal(c400.calls.length, 1);
  const junk = analyzer(['sorry, I cannot', GOOD]);
  const r = await analyze(CODE_MSG, { types: [], wording: junk.a });
  assert.equal(junk.calls.length, 2);
  assert.equal(r.verdict.wording_engine, 'llm+offline-rules');
});

test('timeout → retry → graceful offline fallback', async () => {
  const { a, calls } = analyzer(['hang'], { timeoutMs: 30 });
  const t0 = Date.now();
  const { verdict } = await analyze(CODE_MSG, { types: [], wording: a });
  assert.equal(calls.length, 2);
  assert.match(verdict.wording_engine, /LLM failed: LLM timeout/);
  assert.ok(Date.now() - t0 < 2000);
});

test('HTTP 402 (no credit) stops all further calls in the process', async () => {
  resetLlmCreditFlag();
  try {
    const { a, calls } = analyzer([402, GOOD]);
    const r1 = await analyze(CODE_MSG, { types: [], wording: a });
    assert.match(r1.verdict.wording_engine, /402/);
    assert.equal(llmCreditExhausted(), true);
    const r2 = await analyze({ ...CODE_MSG, text: `${CODE_MSG.text} please` }, { types: [], wording: a });
    assert.equal(calls.length, 1, 'no call after a 402');
    assert.match(r2.verdict.wording_engine, /offline-rules/);
  } finally {
    resetLlmCreditFlag();
  }
});

test('answers are cached: the same message is sent only once', async () => {
  const { a, calls } = analyzer([GOOD]);
  await analyze(CODE_MSG, { types: [], wording: a });
  await analyze(CODE_MSG, { types: [], wording: a });
  assert.equal(calls.length, 1);
});

test('combination thresholds: weight factor, opinion confidence, caps, no double counting', () => {
  const res = (o: Partial<WordingResult>): WordingResult => ({ hits: [], engine: 'llm', ...o });
  // Rule already found urgency → not added again; LLM-only signal at 0.75×.
  const add = llmHits([{ signal: 'urgency' }], res({ hits: [{ signal: 'urgency' }, { signal: 'refund_lure' }] }));
  assert.deepEqual(add.map((h) => [h.signal, h.weight]), [['refund_lure', 0.75]]);
  // Opinion below the confidence threshold is ignored.
  assert.equal(llmHits([], res({ opinion: 'scam', confidence: 0.5 })).length, 0);
  assert.equal(llmHits([], res({ opinion: 'scam', confidence: 0.9 }))[0].signal, 'llm_suspicious_wording');
  // Benign opinion only without request signals.
  assert.equal(llmHits([], res({ opinion: 'legit', confidence: 0.9 }))[0].signal, 'llm_benign_wording');
  assert.equal(llmHits([], res({ opinion: 'legit', confidence: 0.9, hits: [{ signal: 'credential_request' }] })).some((h) => h.signal === 'llm_benign_wording'), false);
  // Caps on the positive contribution.
  const many = res({ opinion: 'scam', confidence: 1, hits: ['verification_code_request', 'payment_card_request', 'guaranteed_return', 'fine_threat'].map((signal) => ({ signal })) });
  const sum = (hs: ReturnType<typeof llmHits>) => hs.reduce((s, h) => s + (h.weight ?? 1), 0);
  assert.ok(Math.abs(sum(llmHits([], many)) - LLM_MAX_ADD) < 0.05);
  assert.ok(Math.abs(sum(llmHits([], many, { short: true })) - LLM_MAX_ADD_SHORT) < 0.05);
});

test('a short link-only text stays "can\'t tell" even if the model over-reads it', async () => {
  const { a } = analyzer([JSON.stringify({ signals: ['credential_request', 'pretext_recent_service', 'placeholder_footer'], opinion: 'scam', confidence: 0.9 })]);
  const { verdict } = await analyze({ channel: 'email', subject: 'Hi', text: 'Hello, as discussed: https://bit.ly/abc', sender: { name: 'info', address: 'm@example-mail.test' } }, { types: [], wording: a });
  assert.equal(verdict.verdict, 'uncertain');
  assert.ok(verdict.signals.includes('insufficient_context'));
});
