// LLM_PROTOCOL=gradio: the wording check against a Gradio app with a `/chat` endpoint (e.g. a Hugging Face
// Space serving Apertus). Fake endpoints only — no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzerFromEnv,
  chatUrl,
  createOpenAiCompatibleAnalyzer,
  llmCreditExhausted,
  LlmCreditError,
  llmProtocolFromEnv,
  memoryCache,
  parseLlmJson,
  parseSse,
  resetLlmCreditFlag,
} from '../src/engine/llm.ts';
import { embedderFromEnv } from '../src/engine/llmSemantic.ts';
import { visionConfig } from '../src/engine/ocr.ts';
import { parseInput } from '../src/engine/parse.ts';
import { generateCampaign, llmConfigFromEnv } from '../src/simulator/online.ts';

const GOOD = JSON.stringify({
  language: 'de',
  signals: [{ id: 'verification_code_request', reason: 'asks to send back the SMS code' }],
  opinion: 'scam',
  confidence: 0.9,
  scam_type: 'verification code theft',
  fingerprint: 'TCS breakdown service | close the case | send back SMS code',
});

type Answer = { result?: string; error?: string | null; sse?: string; startStatus?: number };

/** Fake Gradio app: POST /gradio_api/call/chat → {event_id}; GET …/<id> → SSE. Records calls. */
function fakeGradio(answers: Answer[]) {
  const posts: Array<{ url: string; auth: string; data: unknown[] }> = [];
  const gets: string[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    const u = String(url);
    const auth = new Headers(init?.headers).get('authorization') ?? '';
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      posts.push({ url: u, auth, data: body.data });
      const a = answers[Math.min(posts.length - 1, answers.length - 1)];
      if (a.startStatus) return new Response('{}', { status: a.startStatus });
      return new Response(JSON.stringify({ event_id: `ev${posts.length}` }), { status: 200 });
    }
    gets.push(u);
    assert.equal(auth, 'Bearer hf-test');
    const a = answers[Math.min(posts.length - 1, answers.length - 1)];
    const sse =
      a.sse ??
      (a.result !== undefined
        ? `event: heartbeat\ndata: null\n\nevent: complete\ndata: ${JSON.stringify([a.result])}\n\n`
        : `event: error\ndata: ${JSON.stringify(a.error ?? null)}\n\n`);
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  return { fetchImpl, posts, gets };
}

const MSG = parseInput({
  channel: 'whatsapp',
  text: 'Guten Tag, hier ist der TCS Pannendienst. Bitte senden Sie uns den 6-stelligen Code aus der SMS hier zurück. https://tcs-check.example/c/123',
  sender: { handle_or_number: '+41 79 000 00 20' },
});

function gradioAnalyzer(answers: Answer[]) {
  const fake = fakeGradio(answers);
  const a = createOpenAiCompatibleAnalyzer({
    baseUrl: 'https://someone-apertus-api.hf.space/',
    apiKey: 'hf-test',
    model: 'swiss-ai/Apertus-8B-Instruct-2509',
    protocol: 'gradio',
    fetchImpl: fake.fetchImpl,
    cache: memoryCache(),
    retryDelayMs: 1,
  });
  return { a, ...fake };
}

test('protocol from env: openai by default, gradio when LLM_PROTOCOL=gradio', () => {
  assert.equal(llmProtocolFromEnv({}), 'openai');
  assert.equal(llmProtocolFromEnv({ LLM_PROTOCOL: 'something' }), 'openai');
  assert.equal(llmProtocolFromEnv({ LLM_PROTOCOL: ' Gradio ' }), 'gradio');
  assert.equal(chatUrl('https://x.test/v1/'), 'https://x.test/v1/chat/completions');
  assert.equal(chatUrl('https://x.hf.space/', 'gradio'), 'https://x.hf.space/gradio_api/call/chat');
});

test('gradio: two-step call, messages as JSON, usage and opinion parsed, no JSON-mode switch', async () => {
  const usage: number[] = [];
  const fake = fakeGradio([{ result: JSON.stringify({ content: 'Here you go:\n' + GOOD, usage: { prompt_tokens: 700, completion_tokens: 80 } }) }]);
  const a = createOpenAiCompatibleAnalyzer({
    baseUrl: 'https://someone-apertus-api.hf.space',
    apiKey: 'hf-test',
    model: 'm',
    protocol: 'gradio',
    fetchImpl: fake.fetchImpl,
    cache: memoryCache(),
    onUsage: (u) => usage.push(u.prompt_tokens, u.completion_tokens),
  });
  const r = await a.analyze(MSG);
  assert.equal(r.opinion, 'scam');
  assert.deepEqual(r.hits.map((h) => h.signal), ['verification_code_request']);
  assert.equal(r.language, 'de');
  assert.deepEqual(usage, [700, 80]);
  assert.equal(fake.posts.length, 1);
  assert.equal(fake.posts[0].url, 'https://someone-apertus-api.hf.space/gradio_api/call/chat');
  assert.equal(fake.posts[0].auth, 'Bearer hf-test');
  assert.deepEqual(fake.gets, ['https://someone-apertus-api.hf.space/gradio_api/call/chat/ev1']);
  const [messagesJson, maxTokens, temperature] = fake.posts[0].data as [string, number, number];
  const messages = JSON.parse(messagesJson);
  assert.equal(messages[0].role, 'system');
  assert.equal(messages[1].role, 'user');
  assert.ok(!messages[1].content.includes('https://'), 'full URLs are not sent');
  assert.equal(maxTokens, 400);
  assert.equal(temperature, 0);
  assert.equal(fake.posts[0].data.length, 3, 'only messages, max_tokens, temperature');
  // cached on repeat
  const again = await a.analyze(MSG);
  assert.equal(again.cached, true);
  assert.equal(fake.posts.length, 1);
});

test('gradio: plain-text answer accepted; error event and missing result retried once', async () => {
  const plain = gradioAnalyzer([{ result: GOOD }]);
  assert.equal((await plain.a.analyze(MSG)).opinion, 'scam');

  const flaky = gradioAnalyzer([{ error: 'ZeroGPU worker error' }, { result: GOOD }]);
  assert.equal((await flaky.a.analyze(MSG)).opinion, 'scam');
  assert.equal(flaky.posts.length, 2);

  const broken = gradioAnalyzer([{ sse: 'event: heartbeat\ndata: null\n\n' }]);
  await assert.rejects(broken.a.analyze(MSG), /without a result/);
  assert.equal(broken.posts.length, 2);

  const busy = gradioAnalyzer([{ startStatus: 503 }, { result: GOOD }]);
  assert.equal((await busy.a.analyze(MSG)).opinion, 'scam');
});

test('gradio: GPU quota error stops all further calls (like HTTP 402)', async () => {
  resetLlmCreditFlag();
  try {
    const q = gradioAnalyzer([{ error: 'You have exceeded your GPU quota (28s requested vs. 10s left). Try again in 0:05:00' }]);
    await assert.rejects(q.a.analyze(MSG), (err: unknown) => err instanceof LlmCreditError);
    assert.equal(q.posts.length, 1, 'not retried');
    assert.equal(llmCreditExhausted(), true);
    const next = gradioAnalyzer([{ result: GOOD }]);
    await assert.rejects(next.a.analyze(MSG), (err: unknown) => err instanceof LlmCreditError);
    assert.equal(next.posts.length, 0);
  } finally {
    resetLlmCreditFlag();
  }
});

test('gradio from env: analyzer uses the Space endpoint; no embeddings or vision on that endpoint', async () => {
  const env = {
    LLM_PROTOCOL: 'gradio',
    LLM_BASE_URL: 'https://someone-apertus-api.hf.space',
    LLM_MODEL: 'swiss-ai/Apertus-8B-Instruct-2509',
    LLM_API_KEY_ENV: 'HF_TOKEN',
    HF_TOKEN: 'hf-test',
    EMBED_MODEL: 'some-embedder',
    VISION_MODEL: 'some-vision-model',
  };
  const fake = fakeGradio([{ result: GOOD }]);
  const a = analyzerFromEnv(env, { fetchImpl: fake.fetchImpl, cache: memoryCache() })!;
  assert.equal((await a.analyze(MSG)).opinion, 'scam');
  assert.match(fake.posts[0].url, /\/gradio_api\/call\/chat$/);
  assert.equal(embedderFromEnv(env), undefined);
  assert.equal(visionConfig(env), undefined);
  assert.ok(embedderFromEnv({ ...env, EMBED_BASE_URL: 'https://embed.test/v1' }));
  assert.ok(visionConfig({ ...env, VISION_BASE_URL: 'https://vision.test/v1' }));
  // default protocol keeps using the LLM endpoint for both
  const { LLM_PROTOCOL: _p, ...openai } = env;
  assert.ok(embedderFromEnv(openai));
  assert.ok(visionConfig(openai));
});

test('embeddings with their own endpoint and key (EMBED_API_KEY_ENV)', () => {
  const env = { LLM_PROTOCOL: 'gradio', LLM_BASE_URL: 'https://x.hf.space', LLM_MODEL: 'm', LLM_API_KEY_ENV: 'HF_TOKEN', HF_TOKEN: 'hf-test', EMBED_MODEL: 'e', EMBED_BASE_URL: 'https://embed.test/v1' };
  assert.ok(embedderFromEnv(env), 'falls back to the LLM key');
  assert.equal(embedderFromEnv({ ...env, EMBED_API_KEY_ENV: 'EMBED_KEY' }), undefined, 'named key missing → off');
  assert.ok(embedderFromEnv({ ...env, EMBED_API_KEY_ENV: 'EMBED_KEY', EMBED_KEY: 'k2' }));
});

test('scam_type given as a signal-style id is made readable', () => {
  assert.equal(parseLlmJson(JSON.stringify({ opinion: 'scam', scam_type: 'verification_code_request' }))!.scam_type, 'verification code request');
});

test('parseSse: events, multi-line data, CRLF', () => {
  assert.deepEqual(parseSse('event: complete\r\ndata: ["a"]\r\n\r\nevent: heartbeat\ndata: null\n\n'), [
    { event: 'complete', data: '["a"]' },
    { event: 'heartbeat', data: 'null' },
  ]);
  assert.deepEqual(parseSse('data: 1\ndata: 2\n\n'), [{ event: 'message', data: '1\n2' }]);
});

test('simulator online mode over gradio', async () => {
  assert.equal(llmConfigFromEnv({ LLM_BASE_URL: 'https://x.hf.space', LLM_MODEL: 'm', LLM_API_KEY: 'k' })!.protocol, undefined);
  assert.equal(llmConfigFromEnv({ LLM_BASE_URL: 'https://x.hf.space', LLM_MODEL: 'm', LLM_API_KEY: 'k', LLM_PROTOCOL: 'gradio' })!.protocol, 'gradio');
  const content = JSON.stringify({
    label: 'Fake TCS breakdown survey asking for the SMS code',
    channel: 'sms',
    sender_name: 'TCS Assistance',
    sender: '+41 79 000 00 42',
    messages: [
      { language: 'de', text: 'Hallo Jonas, TCS Pannenhilfe: Für die Umfrage zu Ihrer Panne senden Sie uns bitte den 6-stelligen Code aus der SMS.' },
      { language: 'fr', text: 'Bonjour Léa, assistance TCS : pour l’enquête sur votre panne, renvoyez-nous le code à 6 chiffres reçu par SMS.' },
      { language: 'it', text: 'Buongiorno Marco, assistenza TCS: per il sondaggio sul guasto ci rimandi il codice di 6 cifre ricevuto via SMS.' },
    ],
    analyst: { name: 'SMS-code survey', keywords: ['Code aus der SMS'], warning_text: 'TCS never asks for SMS codes.' },
  });
  const fake = fakeGradio([{ result: JSON.stringify({ content, usage: {} }) }]);
  const g = await generateCampaign(
    { baseUrl: 'https://someone-apertus-api.hf.space', apiKey: 'hf-test', model: 'm', protocol: 'gradio', fetchImpl: fake.fetchImpl },
    { prompt: 'TCS breakdown follow-up asking for the SMS code', variants: 1, languages: 'de,fr,it' },
  );
  assert.equal(g.messages.length, 3);
  assert.equal(fake.posts[0].url, 'https://someone-apertus-api.hf.space/gradio_api/call/chat');
  assert.equal(fake.posts[0].data[1], 2500);
});
