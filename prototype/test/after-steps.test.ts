// "Already did it?" steps on the member's verdict card (public/member.js): which step shows for
// which request signal, and that the card without a request is unchanged. No DOM, no network.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { SIGNALS } from '../src/engine/signals.ts';

type Report = { status?: string; verdict: { verdict: string; signals?: string[] } };
type Steps = {
  AFTER_STEPS: [string, string][];
  SUMMARY_OF: Record<string, string>;
  afterSteps: (r: Report) => string[];
  nextSteps: (r: Report) => string[];
  requestKeys: (r: Report) => string[];
  summaryLine: (r: Report) => string;
};

/** Evaluate the step functions of member.js with t() returning the key itself (plus its variables, if any). */
function load(): Steps {
  const src = readFileSync(new URL('../public/member.js', import.meta.url), 'utf8');
  const start = src.indexOf('const AFTER_STEPS');
  const end = src.indexOf('function renderResult(');
  assert.ok(start > 0 && end > start, 'member.js has AFTER_STEPS, afterSteps and nextSteps before renderResult');
  const ctx: Record<string, unknown> = { t: (k: string, vars?: object) => (vars ? `${k}${JSON.stringify(vars)}` : k) };
  runInNewContext(src.slice(start, end) + '\nthis.out = { AFTER_STEPS, SUMMARY_OF, afterSteps, nextSteps, requestKeys, summaryLine };', ctx);
  const out = ctx.out as Steps;
  // Arrays made inside the vm context have another Array prototype: copy them for deepEqual.
  return {
    AFTER_STEPS: out.AFTER_STEPS,
    SUMMARY_OF: out.SUMMARY_OF,
    afterSteps: (r) => Array.from(out.afterSteps(r)),
    nextSteps: (r) => Array.from(out.nextSteps(r)),
    requestKeys: (r) => Array.from(out.requestKeys(r)),
    summaryLine: (r) => out.summaryLine(r),
  };
}

const report = (verdict: string, signals: string[], status = 'new'): Report => ({ status, verdict: { verdict, signals } });

test('every request signal in AFTER_STEPS exists in the engine catalogue', () => {
  const { AFTER_STEPS } = load();
  for (const [id] of AFTER_STEPS) assert.ok(id in SIGNALS, `unknown signal ${id}`);
});

test('a scam without a request keeps the five usual steps and no extra block', () => {
  const { afterSteps, nextSteps } = load();
  const r = report('scam', ['url_shortener', 'urgency']);
  assert.deepEqual(afterSteps(r), []);
  assert.deepEqual(nextSteps(r), ['ns1', 'ns2', 'ns3', 'ns4', 'ns5']);
});

test('a log-in request shows the password step, and the general "already paid?" step moves to the block', () => {
  const { afterSteps, nextSteps } = load();
  const r = report('scam', ['credential_request', 'lookalike_domain']);
  assert.deepEqual(afterSteps(r), ['nsAfterPassword', 'ns5']);
  assert.deepEqual(nextSteps(r), ['ns1', 'ns2', 'ns3', 'ns4']);
});

test('card, fee and transfer requests give one payment step, without repeating ns5', () => {
  const { afterSteps } = load();
  assert.deepEqual(afterSteps(report('scam', ['payment_card_request', 'small_fee_request', 'money_transfer_request'])), ['nsAfterPaid']);
});

test('several requests give their steps in a fixed order (remote access first)', () => {
  const { afterSteps } = load();
  const r = report('scam', ['personal_data_request', 'verification_code_request', 'remote_access_request']);
  assert.deepEqual(afterSteps(r), ['nsAfterRemote', 'nsAfterCode', 'nsAfterData', 'ns5']);
});

test("can't tell with a code request: the block shows, after the usual \"treat it as suspicious\"", () => {
  const { afterSteps, nextSteps } = load();
  const r = report('uncertain', ['verification_code_request']);
  assert.deepEqual(afterSteps(r), ['nsAfterCode', 'ns5']);
  assert.deepEqual(nextSteps(r), ['nsUnsure', 'ns1', 'ns2', 'ns3', 'ns4']);
});

test('no "already did it?" block on a legitimate verdict or after TCS marked the message safe', () => {
  const { afterSteps } = load();
  assert.deepEqual(afterSteps(report('legit', ['credential_request'])), []);
  assert.deepEqual(afterSteps(report('scam', ['credential_request'], 'confirmed_safe')), []);
});

test('the summary line names what the message asks for, from the request signals only', () => {
  const { summaryLine, SUMMARY_OF, AFTER_STEPS } = load();
  for (const [, key] of AFTER_STEPS) assert.ok(key in SUMMARY_OF, `no summary item for ${key}`);
  assert.equal(summaryLine(report('scam', ['credential_request', 'payment_card_request', 'urgency'])), 'sumAsks{"items":"sumPassword, sumPay"}');
  assert.equal(summaryLine(report('scam', ['url_shortener', 'urgency'])), '');
  assert.equal(summaryLine(report('legit', ['credential_request'])), '');
});
