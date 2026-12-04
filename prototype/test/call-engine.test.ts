// Call Guard engine: signal ids, level rule, gating (channel 'call' only).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CALL_CRITICAL, CALL_PRESSURE, CALL_SIGNAL_IDS } from '../src/engine/patterns-call.ts';
import { CRITICAL, PRESSURE, rawLevel, step, initialState } from '../public/call-guard-lib.js';

test('page level lib and engine agree on CRITICAL and PRESSURE', () => {
  assert.deepEqual([...CRITICAL].sort(), [...CALL_CRITICAL].sort());
  assert.deepEqual([...PRESSURE].sort(), [...CALL_PRESSURE].sort());
  for (const s of CALL_PRESSURE) assert.ok((CALL_SIGNAL_IDS as readonly string[]).includes(s), s);
});

test('raw level rule', () => {
  assert.equal(rawLevel({ verdict: 'uncertain', score: 0, signals: [] }), 0);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 1, signals: ['call_authority_claim'] }), 1);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 0.5, signals: ['call_stay_on_line'] }), 1);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 2.5, signals: ['call_secrecy', 'call_stay_on_line'] }), 2);
  assert.equal(rawLevel({ verdict: 'scam', score: 3.5, signals: ['call_secrecy', 'call_caller_id_proof'] }), 2);
  assert.equal(rawLevel({ verdict: 'scam', score: 6, signals: ['call_cash_handover'] }), 3);
  assert.equal(rawLevel({ verdict: 'uncertain', score: 2.5, signals: ['call_code_readout'] }), 1);
});

test('levels latch and whisper classes', () => {
  let s = initialState();
  let r = step(s, { verdict: 'uncertain', score: 1, signals: ['call_authority_claim'], reasons: [] }, 0);
  assert.equal(r.level, 1);
  assert.equal(r.whisperClass, null);
  r = step(r.state, { verdict: 'scam', score: 5, signals: ['call_secrecy', 'call_stay_on_line'], reasons: [] }, 10000);
  assert.equal(r.level, 2);
  assert.equal(r.whisperClass, 'pressure');
  r = step(r.state, { verdict: 'uncertain', score: 0, signals: [], reasons: [] }, 20000);
  assert.equal(r.level, 2, 'never goes down');
  r = step(r.state, { verdict: 'scam', score: 8, signals: ['call_cash_handover'], reasons: [] }, 25000);
  assert.equal(r.level, 3);
  assert.equal(r.whisperClass, 'handover');
  s = initialState();
  r = step(s, { verdict: 'scam', score: 5, signals: ['call_safe_account'], reasons: [] }, 0);
  assert.equal(r.whisperClass, 'alarm');
});
