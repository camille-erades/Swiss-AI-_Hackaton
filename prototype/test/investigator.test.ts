// Investigator agent: planner validation, step cap, never-legit rule, offline order, trace shape. No network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyze } from '../src/engine/index.ts';
import { decideOutcome, fixedOrder, investigate, MAX_STEPS, parsePlannerReply, TOOL_NAMES } from '../src/engine/investigator/index.ts';
import type { AskFn } from '../src/engine/investigator/index.ts';
import { parseInput } from '../src/engine/parse.ts';
import type { ReportInput } from '../src/types.ts';

const parsed = parseInput({ channel: 'sms', text: 'Hello, please send me the code you just received so I can finish your registration.', sender: { handle_or_number: '+41 79 000 00 00' } });

test('planner reply validation: only a remaining tool or stop, strict JSON', () => {
  const remaining = ['sender_check', 'link_check'] as const;
  assert.equal(parsePlannerReply('{"tool":"link_check"}', [...remaining]), 'link_check');
  assert.equal(parsePlannerReply('{"tool":"stop"}', [...remaining]), 'stop');
  assert.equal(parsePlannerReply('{"tool":"known_type_lookup"}', [...remaining]), undefined); // not remaining
  assert.equal(parsePlannerReply('{"tool":"fetch_url"}', [...remaining]), undefined); // not a tool
  assert.equal(parsePlannerReply('link_check please', [...remaining]), undefined);
  assert.equal(parsePlannerReply('["link_check"]', [...remaining]), undefined);
});

test('invalid planner output falls back to the fixed order', async () => {
  const ask: AskFn = async (system) => (system.startsWith('You investigate') ? 'I think you should look at the sender' : '{"answer":"no"}');
  // A larger model-call budget than the default (1) to exercise the planner on every step.
  const inv = await investigate({ parsed, hits: [], types: [], ask, maxModelCalls: 10 });
  assert.equal(inv.planner, 'model+fallback');
  assert.deepEqual(inv.steps.map((s) => s.tool), fixedOrder({ types: [] }).slice(0, MAX_STEPS));
});

test('model planner chooses the order; step cap holds even if the model never stops', async () => {
  const picks = ['ask_wording_model', 'link_check', 'sender_check', 'known_type_lookup', 'similar_campaign_lookup'];
  let n = 0;
  const ask: AskFn = async (system) => (system.startsWith('You investigate') ? JSON.stringify({ tool: picks[n++] }) : '{"answer":"no"}');
  const inv = await investigate({ parsed, hits: [], types: [], ask, maxModelCalls: 10 });
  assert.equal(inv.planner, 'model');
  assert.equal(inv.steps.length, MAX_STEPS);
  assert.deepEqual(inv.steps.map((s) => s.tool), picks.slice(0, MAX_STEPS));
});

test('offline: deterministic fixed order, at most MAX_STEPS, every tool in the list', async () => {
  const a = await investigate({ parsed, hits: [], types: [] });
  const b = await investigate({ parsed, hits: [], types: [] });
  assert.deepEqual(a, b);
  assert.equal(a.planner, 'fixed-order');
  assert.ok(a.steps.length <= MAX_STEPS);
  assert.deepEqual(a.steps.map((s) => s.tool), ['sender_check', 'link_check', 'ask_wording_model', 'known_type_lookup']);
  for (const s of a.steps) assert.ok((TOOL_NAMES as readonly string[]).includes(s.tool));
});

test('decisive evidence stops early and upgrades to scam', async () => {
  const hits = [{ signal: 'unofficial_number', detail: '+41 79 000 00 00' }, { signal: 'verification_code_request' }];
  const inv = await investigate({ parsed, hits, types: [] });
  assert.equal(inv.outcome, 'scam');
  assert.deepEqual(inv.steps.map((s) => s.tool), ['sender_check', 'link_check', 'ask_wording_model']);
});

test('never legit: outcome is only scam or uncertain, even with official sender and a model saying no', async () => {
  const hits = [{ signal: 'official_number' }, { signal: 'official_links_only' }, { signal: 'verification_code_request' }];
  const ask: AskFn = async (system) => (system.startsWith('You investigate') ? '{"tool":"stop"}' : '{"answer":"no"}');
  for (const a of [undefined, ask]) {
    const inv = await investigate({ parsed, hits, types: [], ask: a });
    assert.ok(inv.outcome === 'scam' || inv.outcome === 'uncertain');
    assert.notEqual(inv.outcome as string, 'legit');
  }
  assert.equal(decideOutcome([]), 'uncertain');
  assert.equal(decideOutcome([{ tool: 'ask_wording_model', strength: 'request' }]), 'uncertain');
  // too little text: request + sender sign does not decide
  const two = [{ tool: 'sender_check', strength: 'strong' }, { tool: 'ask_wording_model', strength: 'request' }] as const;
  assert.equal(decideOutcome([...two]), 'scam');
  assert.equal(decideOutcome([...two], true), 'uncertain');
});

test('trace shape on the verdict; off by default; legit verdicts are never touched', async () => {
  const input: ReportInput = { channel: 'sms', text: 'Hi, it is me, new number. Can you send me the 6-digit code you just got? Urgent.', sender: { handle_or_number: '+44 7700 900123' } };
  const off = await analyze(input, { types: [], useLlm: false });
  assert.equal(off.verdict.investigation, undefined);
  const on = await analyze(input, { types: [], useLlm: false, investigator: true });
  if (off.verdict.verdict === 'uncertain') {
    const inv = on.verdict.investigation;
    assert.ok(inv);
    assert.ok(inv.steps.length >= 1 && inv.steps.length <= MAX_STEPS);
    for (const s of inv.steps) {
      assert.equal(typeof s.tool, 'string');
      assert.equal(typeof s.input_summary, 'string');
      assert.equal(typeof s.finding, 'string');
    }
    assert.ok(['scam', 'uncertain'].includes(on.verdict.verdict));
  } else {
    assert.equal(on.verdict.investigation, undefined);
  }
  const legit = await analyze({ channel: 'email', text: 'Your TCS membership card is in the TCS app.', raw_email: 'From: TCS <info@tcs.ch>\nAuthentication-Results: spf=pass dkim=pass dmarc=pass\nSubject: Card\n\nYour TCS membership card for 2027 is now available in the TCS app. Nothing to do.' }, { types: [], useLlm: false, investigator: true });
  if (legit.verdict.verdict === 'legit') assert.equal(legit.verdict.investigation, undefined);
});

test('tools never receive member identity and never fetch', async () => {
  const seen: string[] = [];
  const ask: AskFn = async (system, user) => {
    seen.push(user);
    return system.startsWith('You investigate') ? '{"tool":"ask_wording_model"}' : '{"answer":"yes","what":"a code"}';
  };
  const origFetch = globalThis.fetch;
  globalThis.fetch = (() => { throw new Error('no fetch allowed'); }) as typeof fetch;
  try {
    const input = { channel: 'sms', text: 'Send me the code you received, quickly please, my phone broke. Link: http://evil.example.xyz/a', reporter: { name: 'Member Max', email: 'max@example.ch' } } as ReportInput;
    const r = await analyze(input, { types: [], useLlm: true, wording: { name: 'fake', analyze: async () => ({ hits: [], engine: 'fake' }) }, investigator: true, investigatorAsk: ask });
    for (const u of seen) assert.ok(!u.includes('Member Max') && !u.includes('max@example.ch'));
    assert.ok(r.verdict.verdict !== 'legit');
  } finally {
    globalThis.fetch = origFetch;
  }
});
