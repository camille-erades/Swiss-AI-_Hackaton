// Demo story "member first": the member pastes the first message on the member page, then the
// operator clicks "Send wave" without "Launch unseen attack". The wave joins the member's campaign.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import { buildOfflinePlan, createSimulator } from '../src/simulator/index.ts';

test('wave without a prior first phase: only the wave is sent, then the next variant', async () => {
  const svc = createService({ store: new Store(), engine: { useLlm: false } });
  const sim = createSimulator({ submit: svc.submitReport, counters: svc.counters, llm: null, sleep: async () => {} });
  const plan = buildOfflinePlan({ family: 'unseen-sms-code', variants: 5 });
  const member = await svc.submitReport({ ...plan.first.input }); // pasted on the member page

  const s = await sim.simulate({ scenario: 'unseen-sms-code', phase: 'wave', variants: 5, interval_ms: 0, wait: true });
  assert.ok(s.sent.length > 0);
  assert.ok(s.sent.every((m) => m.phase === 'wave'), 'the first message is not sent again');
  assert.equal(s.plan!.family, 'breakdown-verification-code');
  assert.ok(s.sent.some((m) => m.campaign_id === member.verdict.campaign_id), 'the wave joins the member campaign');

  const n = await sim.simulate({ phase: 'next' });
  assert.equal(n.sent.at(-1)!.role, 'next');
});
