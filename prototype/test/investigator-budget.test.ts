// Investigator latency cap and trace wording, end to end against a fake Gradio `/chat` endpoint
// (LLM_PROTOCOL=gradio, as on the public demo). No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';
import { askFromEnv, investigate, MAX_MODEL_CALLS, PLANNER_PROMPT } from '../src/engine/investigator/index.ts';
import type { AskFn } from '../src/engine/investigator/index.ts';
import { askWordingModel, WORDING_QUESTION } from '../src/engine/investigator/tools.ts';
import { createOpenAiCompatibleAnalyzer, memoryCache, resetLlmCreditFlag } from '../src/engine/llm.ts';
import { parseInput } from '../src/engine/parse.ts';

/** Fake Gradio app: answers by system prompt (wording check / planner / focused question). Records calls. */
function fakeGradio(answer: (system: string) => string) {
  const calls: string[] = [];
  let pending = '';
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
    if (init?.method === 'POST') {
      const body = JSON.parse(String(init.body)) as { data: [string, number, number] };
      const messages = JSON.parse(body.data[0]) as Array<{ role: string; content: string }>;
      const system = messages.find((m) => m.role === 'system')?.content ?? '';
      calls.push(system.startsWith('You investigate') ? 'planner' : system === WORDING_QUESTION ? 'question' : 'wording');
      pending = answer(system);
      return new Response(JSON.stringify({ event_id: `ev${calls.length}` }), { status: 200 });
    }
    assert.match(String(url), /\/gradio_api\/call\/chat\/ev\d+$/);
    const sse = `event: heartbeat\ndata: null\n\nevent: complete\ndata: ${JSON.stringify([JSON.stringify({ content: pending })])}\n\n`;
    return new Response(sse, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  }) as typeof fetch;
  return { fetchImpl, calls };
}

const ENV = { LLM_BASE_URL: 'https://someone-apertus-api.hf.space', LLM_MODEL: 'swiss-ai/Apertus-8B-Instruct-2509', LLM_API_KEY: 'hf-test', LLM_PROTOCOL: 'gradio', LLM_TIMEOUT_MS: '2000' } as NodeJS.ProcessEnv;

async function withFetch<T>(f: typeof fetch, run: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = f;
  try {
    return await run();
  } finally {
    globalThis.fetch = orig;
  }
}

// An SMS from "TCS" asking to send back a code: rules see the code request; the (fake) model says no.
const SMS_CODE = { channel: 'sms' as const, text: 'TCS: Ihr Code lautet 482913. Bitte senden Sie uns diesen Code per SMS zurück, um Ihre Mitgliedschaft zu bestätigen.', sender: { handle_or_number: 'TCS' } };

test('gradio: one wording call + at most one investigator call; the wording tool reuses the first answer', async () => {
  resetLlmCreditFlag();
  const fake = fakeGradio((system) =>
    system.startsWith('You investigate') ? '{"tool":"ask_wording_model"}' : system === WORDING_QUESTION ? '{"answer":"no","what":""}' : JSON.stringify({ language: 'de', signals: [], opinion: 'uncertain', confidence: 0.5 }),
  );
  const wording = createOpenAiCompatibleAnalyzer({ baseUrl: ENV.LLM_BASE_URL as string, apiKey: 'hf-test', model: ENV.LLM_MODEL as string, protocol: 'gradio', fetchImpl: fake.fetchImpl, cache: memoryCache(), retryDelayMs: 1 });
  const r = await withFetch(fake.fetchImpl, () => analyze(SMS_CODE, { types: [], wording, investigator: true, investigatorAsk: askFromEnv(ENV) }));
  assert.equal(r.verdict.verdict === 'legit', false, 'a code request is never legit');
  const inv = r.verdict.investigation;
  assert.ok(inv, 'investigator ran on the "can\'t tell" verdict');
  assert.deepEqual(fake.calls, ['wording', 'planner'], 'no second wording question, planner capped at one call');
  assert.equal(fake.calls.length - 1 <= MAX_MODEL_CALLS, true);
  assert.equal(inv.planner, 'model');
  const step = inv.steps.find((s) => s.tool === 'ask_wording_model');
  assert.ok(step);
  assert.equal(step.finding, "Rules found a code request (verification_code_request); the model did not — keeping the rules' finding.");
  assert.doesNotMatch(JSON.stringify(inv), /Model not available/);
});

test('gradio: without a first wording answer the single call goes to the focused question (plain "no, what:" reply)', async () => {
  resetLlmCreditFlag();
  const fake = fakeGradio((system) => (system === WORDING_QUESTION ? 'no, what: "nothing sensitive"' : '{"tool":"link_check"}'));
  const parsed = parseInput({ channel: 'sms', text: 'Hallo, hier ist Ihr TCS Team. Bitte rufen Sie uns kurz zurueck. Danke.', sender: { handle_or_number: '+1 202 555 0147' } });
  const inv = await withFetch(fake.fetchImpl, () => investigate({ parsed, hits: [{ signal: 'unofficial_number' }], types: [], ask: askFromEnv(ENV) }));
  assert.deepEqual(fake.calls, ['question']);
  assert.equal(inv.planner, 'fixed-order');
  assert.equal(inv.steps.find((s) => s.tool === 'ask_wording_model')?.finding, 'Model: no.');
});

test('model "no" never removes a request the rules found (focused question path)', async () => {
  const parsed = parseInput(SMS_CODE);
  const f = await askWordingModel({ parsed, hits: [{ signal: 'verification_code_request' }], types: [], ask: async () => '{"answer":"no"}' });
  assert.equal(f.strength, 'request');
  assert.equal(f.finding, "Rules found a code request (verification_code_request); the model did not — keeping the rules' finding.");
});

test('reused first answer: agreement, model-only request, nothing, and no AI configured', async () => {
  const parsed = parseInput(SMS_CODE);
  const agree = await askWordingModel({ parsed, hits: [{ signal: 'verification_code_request' }], types: [], wording: { hits: [{ signal: 'verification_code_request', detail: 'send back code' }] } });
  assert.equal(agree.strength, 'request');
  assert.match(agree.finding, /^Rules found a code request .*agrees/);
  const modelOnly = await askWordingModel({ parsed, hits: [{ signal: 'money_transfer_request', detail: 'language model: wants 1500 francs' }], types: [], wording: { hits: [{ signal: 'money_transfer_request' }] } });
  assert.equal(modelOnly.strength, 'request');
  assert.match(modelOnly.finding, /^Model's wording check found a money-transfer request/);
  const none = await askWordingModel({ parsed, hits: [], types: [], wording: { hits: [{ signal: 'urgency' }] } });
  assert.equal(none.strength, 'none');
  const offline = await askWordingModel({ parsed, hits: [{ signal: 'verification_code_request' }], types: [] });
  assert.equal(offline.finding, 'No AI check here; rules found a code request (verification_code_request).');
  assert.equal(offline.strength, 'request');
});

test('investigator model calls are capped at MAX_MODEL_CALLS even when the planner never stops', async () => {
  let n = 0;
  const ask: AskFn = async (system) => (n++, system === PLANNER_PROMPT ? '{"tool":"link_check"}' : '{"answer":"no"}');
  const parsed = parseInput(SMS_CODE);
  const inv = await investigate({ parsed, hits: [], types: [], ask, wording: { hits: [] } });
  assert.equal(n, MAX_MODEL_CALLS);
  assert.equal(inv.steps[0].tool, 'link_check', 'the model picked the first step');
});

test('sender, link and wording checks always fit in the step cap, even when the planner starts with a lookup', async () => {
  const parsed = parseInput(SMS_CODE);
  const similar = () => [];
  const types = [{ id: 't1', name: 'Fake renewal', keywords: ['renewal'], signals: ['payment_card_request'], examples: [], warning_text: '' }] as never;
  for (const pick of ['known_type_lookup', 'similar_campaign_lookup']) {
    const ask: AskFn = async () => JSON.stringify({ tool: pick });
    const inv = await investigate({ parsed, hits: [{ signal: 'verification_code_request' }], types, similar, ask, wording: { hits: [] } });
    const tools = inv.steps.map((s) => s.tool);
    assert.equal(tools[0], pick);
    for (const core of ['sender_check', 'link_check', 'ask_wording_model']) assert.ok(tools.includes(core as never), `${pick}: ${tools.join(', ')}`);
  }
  // Offline fixed order with lookups that have data: still all three core checks.
  const off = await investigate({ parsed, hits: [], types, similar });
  assert.deepEqual(off.steps.map((s) => s.tool), ['known_type_lookup', 'sender_check', 'link_check', 'ask_wording_model']);
});

test('the investigator does not wait for the model again when the wording check just failed', async () => {
  let asked = 0;
  const r = await analyze(SMS_CODE, {
    types: [],
    investigator: true,
    wording: { name: 'down', analyze: async () => { throw new Error('LLM timeout'); } },
    investigatorAsk: async () => (asked++, '{"tool":"sender_check"}'),
  });
  assert.equal(asked, 0);
  if (r.verdict.investigation) assert.equal(r.verdict.investigation.planner, 'fixed-order');
});
