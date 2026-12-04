// Call Guard: per-turn checks are private and rules-only; only an explicit share_with_tcs:true shares a call.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { createService } from '../src/service.ts';
import type { WordingAnalyzer } from '../src/engine/llm.ts';
import type { ReportInput } from '../src/types.ts';

const CALLER = 'Grüezi Frau Huber, Wachtmeister Keller, Kantonspolizei Zürich. Wir haben eine Bande festgenommen, Ihr Name stand auf deren Liste.';
const sender = { name: 'Kantonspolizei Zürich', handle_or_number: '+41 58 000 00 17' };

function spied() {
  const calls = { wording: 0, ask: 0 };
  const wording: WordingAnalyzer = {
    name: 'spy',
    analyze: async () => {
      calls.wording++;
      return { hits: [], engine: 'spy' } as never;
    },
  };
  const investigatorAsk = async () => {
    calls.ask++;
    return '{"answer":"no"}';
  };
  const store = new Store();
  const svc = createService({ store, engine: { useLlm: true, wording, investigator: true, investigatorAsk: investigatorAsk as never } });
  return { svc, store, calls };
}

test('a call report without share_with_tcs is private: nothing stored', async () => {
  const { svc, store } = spied();
  const r = await svc.submitReport({ channel: 'call', text: CALLER, sender } as ReportInput);
  assert.equal(r.share_with_tcs, false);
  assert.match(r.id, /^private-/);
  assert.equal(Object.keys(store.data.reports).length, 0);
  assert.equal(Object.keys(store.data.campaigns).length, 0);
  assert.equal(Object.keys(store.data.alerts).length, 0);
  assert.throws(() => svc.getReport(r.id));
});

test('a private call check never calls the model or the investigator', async () => {
  const { svc, calls } = spied();
  for (const share of [undefined, false]) {
    const r = await svc.submitReport({ channel: 'call', text: CALLER, sender, share_with_tcs: share } as ReportInput);
    assert.equal(r.verdict.verdict, 'uncertain', 'the police claim alone is "can\'t tell"');
    assert.equal(r.verdict.investigation, undefined);
    assert.equal(r.verdict.wording_engine, 'offline-rules');
  }
  assert.deepEqual(calls, { wording: 0, ask: 0 });
});

test('the shared end-of-call report runs the full pipeline and is stored', async () => {
  const { svc, store, calls } = spied();
  const r = await svc.submitReport({ channel: 'call', text: CALLER, sender, share_with_tcs: true } as ReportInput);
  assert.equal(r.share_with_tcs, true);
  assert.equal(r.channel, 'call');
  assert.ok(store.data.reports[r.id]);
  assert.equal(calls.wording, 1, 'the wording model ran');
  assert.ok(r.verdict.investigation, 'the investigator looked at the "can\'t tell" call');
});

test('text channels keep their default: omitted share_with_tcs still shares', async () => {
  const { svc, store } = spied();
  const r = await svc.submitReport({ channel: 'sms', text: 'Ihr Paket wartet. Zahlen Sie CHF 1.99 Zoll: http://paket-zoll.example', sender: { handle_or_number: '+41 79 000 00 11' } } as ReportInput);
  assert.equal(r.share_with_tcs, true);
  assert.ok(store.data.reports[r.id]);
});
